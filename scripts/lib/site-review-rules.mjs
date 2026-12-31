const GUARDED = /^(?:\.github\/|Dockerfile[^/]*$|worker\/|public\/(?:\.well-known|_worker\.js)\/)/;
const GUARDED_FILES = new Set([
  'nginx.conf', 'arcade-nginx.conf', 'astro.config.mjs', 'tsconfig.json',
  'security-policy.mjs', 'pnpm-lock.yaml', 'public/_headers', 'public/_redirects',
  'public/_routes.json', 'public/_worker.js',
]);
const UNGUARDED_SCRIPTS = new Set([
  'scripts/arcade/smoke.mjs',
  'scripts/check-palette.mjs',
  'scripts/check-terminal.mjs',
  'scripts/null-article-smoke.mjs',
  'scripts/responsive-smoke.mjs',
  'scripts/shared/README.md',
  'scripts/shared/manifest.json',
]);
const CONTENT = /^(?:(?:src|public|docs)\/|[^/.][^/]*\.(?:md|txt|rst)$|LICENSE(?:-CONTENT)?$)/;
const CODE = /\.(?:[cm]?[jt]sx?|astro|mdx|py|sh)$/;
const TEST = /\.test\.[^/]+$/;
const NETWORK = /(?<![\w.])(?:(?:(?:globalThis|window|self)\.)?fetch|navigator\.sendBeacon|(?:new\s+)?(?:WebSocket|EventSource)|axios|(?:axios|https?|requests)\.(?:get|post|put|patch|delete|request)|(?:urllib\.request\.)?urlopen)\s*\(/g;
const LITERAL = /^\s*(?:"([^"\\\r\n]*)"|'([^'\\\r\n]*)'|\x60([^\x60\\\r\n]*)\x60)(?=\s*[,)])/;
const SYSTEM_IMPORT = /\b(?:import\s*(?:\(\s*)?|require\s*\(\s*|from\s*)(["'\x60])(?:node:)?(?:child_process|net|https?|http2|dns|tls|process|vm)(?:\/[^"'\x60\s]+)?\1/;
const PROCESS_ENV = /\b(?:process|import\s*\.\s*meta)\s*(?:(?:\?\.|\.)\s*env\b|(?:\?\.\s*)?\[\s*(["'\x60])env\1\s*\])/;
const DYNAMIC_CODE = /(?<![\w.])(?:(?:(?:globalThis|window|self)\s*\.\s*)?eval|new\s+Function)\s*\(/;
const PROCESS = /(?<![\w.])(?:(?:spawn(?:Sync)?|execFile(?:Sync)?|execSync|fork)|(?:childProcess|child_process)\s*\.\s*exec(?:File)?(?:Sync)?|Bun\.spawn(?:Sync)?|subprocess\.(?:run|call|Popen|check_call|check_output))\s*\(/;
const SITE = new URL('https://probablyfine.dev');
const SITE_HOSTS = new Set([SITE.hostname, 'www.probablyfine.dev']);

export function classify(path, entry, addedLines) {
  if (GUARDED_FILES.has(path) || GUARDED.test(path)) return 'build, serving or routing file';
  if (path === 'package.json') return 'package configuration';
  if (path.startsWith('scripts/')) {
    return TEST.test(path) || UNGUARDED_SCRIPTS.has(path) ? null : 'guarded script or script input';
  }
  if (!CONTENT.test(path)) return 'unknown path';
  if (!path.startsWith('src/') || !CODE.test(path) || !entry.current) return null;

  const prior = entry.old ?? (entry.renamed?.path.startsWith('src/') && CODE.test(entry.renamed.path)
    ? entry.renamed.old : null);
  const added = addedLines(prior, entry.current, path);
  if (SYSTEM_IMPORT.test(added)) return 'system module import';
  if (PROCESS_ENV.test(added)) return 'process environment';
  if (DYNAMIC_CODE.test(added)) return 'dynamic code';
  for (const call of added.matchAll(NETWORK)) {
    if (!isLocalLiteral(added.slice(call.index + call[0].length))) return 'outside or unresolved network call';
  }
  if (PROCESS.test(added)) return 'process launch';
  return null;
}

function isLocalLiteral(args) {
  const literal = LITERAL.exec(args);
  if (!literal || literal[3]?.includes('\x24{')) return false;
  const url = URL.parse(literal[1] ?? literal[2] ?? literal[3], SITE);
  return url !== null && /^(?:https?|wss?):$/.test(url.protocol) && SITE_HOSTS.has(url.hostname);
}
