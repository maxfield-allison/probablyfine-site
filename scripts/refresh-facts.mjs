// Refresh the two live-measured figures in src/data/facts.ts from Prometheus:
// the Argo CD application count and the Ceph raw capacity. Every other figure
// in that file is hand-set hardware and is never touched.
//
//   PROMETHEUS_URL=<base url> node scripts/refresh-facts.mjs [--write] [--accept-drop] [--only argo|ceph]
//
// PROMETHEUS_URL is the base of a Prometheus server (the script appends
// /api/v1/...). It has no default because this repository is public and must
// not name an internal host. The script only reads.
//
// Each figure is the highest value over the last 7 days (a 1h-step subquery),
// not the latest sample. A node, an exporter or a scrape that is down for a few
// hours lowers the instantaneous figure, and a temporary outage must never
// change the public site. The 7-day maximum rides through that.
//
// Guards, applied before anything is written (a refusal exits 1 and changes
// nothing):
//   - Argo must be 30-150 applications and Ceph 150-300 TiB.
//   - A value below 0.9 times the figure now in facts.ts is refused unless
//     --accept-drop is passed. A real shrink is rare; a long outage is not.
//
// The default is a dry run that prints old -> new and the date. --write edits
// facts.ts in place and changes only the two values, their verified dates and
// the Ceph exact-value comment. --only limits the run to one figure.

import { readFile, writeFile } from 'node:fs/promises';

const FACTS = new URL('../src/data/facts.ts', import.meta.url);
const REQUEST_TIMEOUT_MS = 20_000;
const DROP_FLOOR = 0.9;

const FIGURES = {
  argo: {
    label: 'Argo CD applications',
    constName: 'argoApplications',
    query: 'max_over_time(count(argocd_app_info)[7d:1h])',
    min: 30,
    max: 150,
    unit: 'apps',
  },
  ceph: {
    label: 'Ceph raw capacity',
    constName: 'cephRawTiB',
    query: 'max_over_time((ceph_cluster_total_bytes/2^40)[7d:1h])',
    min: 150,
    max: 300,
    unit: 'TiB',
  },
};

const USAGE = `Usage: PROMETHEUS_URL=<base url> node scripts/refresh-facts.mjs [--write] [--accept-drop] [--only argo|ceph]

  PROMETHEUS_URL  Prometheus base URL (required; the script appends /api/v1/...)
  --write         edit src/data/facts.ts (default: dry run)
  --accept-drop   allow a value below ${DROP_FLOOR} times the current one
  --only <name>   refresh just one figure: argo or ceph`;

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function parseArgs(argv) {
  const opts = { write: false, acceptDrop: false, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--write') opts.write = true;
    else if (arg === '--accept-drop') opts.acceptDrop = true;
    else if (arg === '--only') {
      opts.only = argv[(i += 1)];
      if (!(opts.only in FIGURES)) fail(`--only takes argo or ceph\n\n${USAGE}`, 2);
    } else fail(`Unknown argument: ${arg}\n\n${USAGE}`, 2);
  }
  return opts;
}

async function prometheusGet(base, path, params = {}) {
  const url = new URL(path.replace(/^\//, ''), base.endsWith('/') ? base : `${base}/`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Prometheus answered HTTP ${response.status} for ${url.pathname}`);
  const body = await response.json();
  if (body.status !== 'success') throw new Error(`Prometheus query failed: ${body.error ?? 'unknown error'}`);
  return body.data;
}

/** Returns the single numeric result of an instant query, or null when there is no series. */
async function queryScalar(base, query) {
  const data = await prometheusGet(base, '/api/v1/query', { query });
  if (data.resultType !== 'vector' || data.result.length === 0) return null;
  if (data.result.length > 1) throw new Error(`Query returned ${data.result.length} series, expected one: ${query}`);
  const value = Number(data.result[0].value[1]);
  if (!Number.isFinite(value)) throw new Error(`Query returned a non-numeric value: ${query}`);
  return value;
}

/** The Argo count, falling back to other argocd_app metrics when argocd_app_info has no series. */
async function queryArgo(base) {
  const primary = await queryScalar(base, FIGURES.argo.query);
  if (primary !== null) return { value: primary, metric: 'argocd_app_info' };

  console.error('argocd_app_info returned no series; looking for other argocd_app metrics.');
  const names = (await prometheusGet(base, '/api/v1/label/__name__/values')).filter((n) => n.startsWith('argocd_app'));
  console.error(`Candidates: ${names.join(', ') || '(none)'}`);
  for (const name of names.filter((n) => n !== 'argocd_app_info')) {
    // Count distinct applications, so a metric with several series per app is not counted several times.
    const value = await queryScalar(base, `max_over_time(count(count by (name) (${name}))[7d:1h])`);
    if (value !== null) return { value, metric: name };
  }
  return null;
}

function readCurrent(source, figure) {
  const pattern = new RegExp(
    `export const ${figure.constName} = fact\\(\\s*(\\d+(?:\\.\\d+)?),\\s*'(\\d{4}-\\d{2}-\\d{2})'`,
  );
  const match = source.match(pattern);
  if (!match) fail(`Could not find ${figure.constName} in src/data/facts.ts; the file's shape changed.`);
  return { value: Number(match[1]), verified: match[2] };
}

function checkGuards(figure, current, next, acceptDrop) {
  if (next < figure.min || next > figure.max) {
    return `${figure.label}: ${next} ${figure.unit} is outside the sane range ${figure.min}-${figure.max}.`;
  }
  if (!acceptDrop && next < current * DROP_FLOOR) {
    return `${figure.label}: ${next} ${figure.unit} is below ${DROP_FLOOR} times the current ${current}. A drop may be an outage; pass --accept-drop if the capacity really shrank.`;
  }
  return null;
}

function applyArgo(source, figure, value, date) {
  const pattern = new RegExp(
    `(export const ${figure.constName} = fact\\(\\s*)\\d+(?:\\.\\d+)?(,\\s*')\\d{4}-\\d{2}-\\d{2}(')`,
  );
  return source.replace(pattern, `$1${value}$2${date}$3`);
}

function applyCeph(source, figure, rounded, exact, date) {
  const valuePattern = new RegExp(
    `(export const ${figure.constName} = fact\\(\\s*)\\d+(?:\\.\\d+)?(,\\s*')\\d{4}-\\d{2}-\\d{2}(')`,
  );
  const commentPattern = /(\/\*\* Ceph raw capacity, rounded\. )[\d.]+( TiB on )\d{4}-\d{2}-\d{2}(\.)/;
  if (!commentPattern.test(source)) fail("Could not find the Ceph exact-value comment in src/data/facts.ts.");
  return source
    .replace(valuePattern, `$1${rounded}$2${date}$3`)
    .replace(commentPattern, `$1${exact.toFixed(1)}$2${date}$3`);
}

async function main() {
  if (process.argv.slice(2).includes('--help')) {
    console.log(USAGE);
    return;
  }
  const opts = parseArgs(process.argv.slice(2));
  const base = process.env.PROMETHEUS_URL;
  if (!base) {
    console.error(`PROMETHEUS_URL is not set.\n\n${USAGE}`);
    process.exit(2);
  }
  try {
    new URL(base);
  } catch {
    fail('PROMETHEUS_URL is not a valid URL.', 2);
  }

  const date = new Date().toISOString().slice(0, 10);
  let source = await readFile(FACTS, 'utf8');
  const wanted = opts.only ? [opts.only] : ['argo', 'ceph'];
  const refusals = [];
  const results = {};

  for (const key of wanted) {
    const figure = FIGURES[key];
    const current = readCurrent(source, figure);
    let measured;
    try {
      measured = key === 'argo' ? await queryArgo(base) : { value: await queryScalar(base, figure.query), metric: 'ceph_cluster_total_bytes' };
    } catch (error) {
      fail(`${figure.label}: ${error.message}`);
    }
    if (!measured || measured.value === null) {
      refusals.push(`${figure.label}: Prometheus returned no data.`);
      continue;
    }
    const exact = measured.value;
    const next = Math.round(exact);
    console.log(`${figure.label}: ${current.value} (${current.verified}) -> ${next} (${date})  [7d max ${exact} from ${measured.metric}]`);
    const refusal = checkGuards(figure, current.value, next, opts.acceptDrop);
    if (refusal) refusals.push(refusal);
    results[key] = { next, exact };
  }

  if (refusals.length > 0) {
    for (const line of refusals) console.error(`Refused: ${line}`);
    fail('Nothing was changed.');
  }

  if (!opts.write) {
    console.log('Dry run: nothing was changed. Pass --write to edit src/data/facts.ts.');
    return;
  }

  if (results.argo) source = applyArgo(source, FIGURES.argo, results.argo.next, date);
  if (results.ceph) source = applyCeph(source, FIGURES.ceph, results.ceph.next, results.ceph.exact, date);
  await writeFile(FACTS, source);
  console.log('Wrote src/data/facts.ts.');
}

await main();
