# The shared delivery layer

probablyfine-site and personal-site are built and served the same way: an
Astro static build in an nginx container on Kubernetes, a Cloudflare Pages
mirror, and a Worker that fails over between them. Their designs are
separate on purpose. They share plumbing and the response lifecycle, while each site owns its visual treatment.

The shared files are listed in `manifest.json`. **probablyfine-site is the
source of truth.** Change a shared file there, then sync it into
personal-site. A shared file edited only in personal-site is drift, and the
check below reports it.

## What is shared, and how

| Mode | Meaning |
|---|---|
| `verbatim` | Copied byte for byte from probablyfine-site. |
| `template` | Rendered from `templates/<path>`, with `%{domain}` replaced by the site's domain in `manifest.json`. probablyfine-site's own copy is rendered from the same template. |
| `generated` | `nginx.conf` and `public/_headers`, rendered by `headers.mjs` from the site's own `security-policy.mjs`. |
| `hold` | Listed but not synced yet; the manifest gives the reason. |

`perSite` in the manifest lists what stays separate on purpose: the layout,
global CSS, icons, Astro config, Worker routes, and each site's security
policy.

## Deployment workflows

Both sites use the same `deploy.yml` and `sync-to-gitlab.yml`. The GitHub
repository name supplies the Cloudflare Pages project, the image name on GHCR,
and the project name in the `probablyfine` GitLab group.

Review and land Dependabot updates to shared workflows in probablyfine-site,
then sync personal-site. If Dependabot opens the same update in personal-site,
close the duplicate once the sync brings over the pin. Dependabot still tracks
site-specific dependencies in personal-site.

## Visitor response behavior

`public/js/response-effect.js`, `reading-places.js` and `site-response.js` share the finite-motion lifecycle, explicit browser bookmarks and Astro navigation cleanup. Their markup and CSS remain per-site. Chronochasm builds on the same finite-response controller with its own published relationships and optional path storage. Neither reading bookmarks nor path state add an analytics event.

## Command palette

`public/js/palette.js` is the keyboard palette (Ctrl+K, Cmd+K or `/`). It is
shared verbatim; each site supplies its own list through `src/pages/palette.json.ts`
(the page list, the link to the other site, and whether a search page exists) and
its own look through `.palette*` rules in `src/styles/global.css`. The trigger
button lives in each site's `Nav.astro` and stays hidden until the script reveals
it. `scripts/check-palette.mjs` drives it in a browser against `astro preview`
(`pnpm check:palette`, with `CHROMIUM_PATH` and `SITE_ORIGIN` set).

## Security headers

Each site defines its headers once, in `security-policy.mjs` at the repository
root. `headers.mjs` renders both places that serve them:

- `nginx.conf`, for the Kubernetes origin. Any nginx location that sets a
  header drops every inherited one, so the generator restates the full set in
  each scoped location.
- `public/_headers`, for the Pages mirror. Pages applies every matching rule
  and joins repeated headers with a comma, so a scoped rule carries only what
  differs from `/*` and detaches (`! Name`) any header it replaces.

Do not edit either generated file by hand. Edit the policy and run:

```sh
pnpm headers          # rewrite nginx.conf and public/_headers
pnpm check:headers    # what the build runs; exits 1 if they are stale
```

The build runs the check in both repositories, so it needs nothing outside
the repository being built.

## Which copy served the page

Each site's footer carries a line saying whether the homelab origin or the
Cloudflare Pages copy served the page. `public/js/served-from.js` fetches
`/served.json` and fills the footer's `[data-served-from]` element; it shows
nothing when the request fails. The two copies answer differently on purpose:
the nginx template returns `{"from":"homelab"}` from an exact-match location
(no `add_header` there, so it inherits the security headers, and the cache map
makes it `no-store`), and Pages serves `public/served.json`, `{"from":"pages"}`,
with the `no-store` rule that `headers.mjs` writes into `public/_headers`.

## Syncing and checking

From a probablyfine-site checkout:

```sh
node scripts/shared/sync-shared.mjs ../personal-site           # write
node scripts/shared/sync-shared.mjs ../personal-site --check   # exit 1 on drift
node scripts/shared/sync-shared.mjs . --check                  # templated files here
```

From a personal-site checkout, against a probablyfine-site checkout:

```sh
node scripts/shared/sync-shared.mjs --check --source ../probablyfine-site
```

The package scripts wrap the same commands: `pnpm shared:sync ../personal-site`
and `pnpm shared:check ../personal-site` in probablyfine-site, and
`pnpm shared:check ../probablyfine-site` in personal-site.

Whichever copy of the script runs, the manifest, templates and generator come
from the source checkout, so a stale copy cannot pass itself.

The cross-repository check is manual. It needs both checkouts, and neither
repository's CI has the other one.

Node standard library only; no dependencies.
