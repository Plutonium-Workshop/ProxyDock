# ProxyDock

ProxyDock is one clean front end for client-side web proxy engines. Pick an
engine, pick a version, type a website URL, give a Wisp server, and the site
loads in place inside an iframe the engine controls.

- No accounts, no ads, no telemetry.
- Nothing is sent anywhere except the Wisp server you type.
- Static site: no backend, no database.
- Every published version of each engine is available in the picker (latest by
  default). Builds that cannot run with Wisp are listed but disabled.
- BareMux, Epoxy and Libcurl are selectable. Every bare-mux release is archived
  in the repo; every Epoxy and Libcurl release is downloaded on build.

## Engines and versions

| Engine | Versions | Selectable | Where the files come from |
| --- | --- | --- | --- |
| Ultraviolet | 43 (`1.0.2` … `3.2.10`) | 20 (`3.0.0` and newer) | Committed under `vendor/engines/ultraviolet/` |
| Scramjet v1 | 4 (`1.0.0` … `1.1.0`) | 4 | Committed under `vendor/engines/scramjet-v1/` |
| Scramjet v2 | 9 (`2.0.0-alpha` … `2.1.0`) | 4 (`2.0.67-alpha` and newer) | Downloaded on every build into `public/engines/scramjet-v2/` |

Ultraviolet and Scramjet v1 are frozen: UV is unmaintained and the 1.x line is
over. Their runtime builds are archived in the repo so a build never depends on
npm for them. Scramjet v2 is still moving, so every published 2.x build is
pulled during the build.

The picker lists versions newest first. Your engine, version and transport
choice is saved in `localStorage` along with the Wisp URL. If a saved version
disappears, the app falls back to the latest available one.

### Transports

BareMux is a transport manager, not a network transport. It needs a client:
Epoxy or Libcurl. Scramjet v2 does not use BareMux at all; it takes a direct
Epoxy 3.x or Libcurl 2.x client.

| Engine line | Manager | Epoxy | Libcurl |
| --- | --- | --- | --- |
| Ultraviolet 3.0.x–3.1.x | bare-mux 1.x, inside the engine | 1.x or 2.x | 1.x |
| Ultraviolet 3.2.x | bare-mux 2.x, version selectable | 2.x | 1.x |
| Scramjet v1 1.0.x | bare-mux 1.x, inside the engine | 1.x or 2.x | 1.x |
| Scramjet v1 1.1.0 | bare-mux 2.1.9, inside the engine | 2.x | 1.x |
| Scramjet v2 2.0.67+ | none (direct client) | 3.x | 2.x |

The app ships every published version:

- bare-mux: 35 (15 with API 1, 20 with API 2), committed under
  `vendor/baremux/` and copied to `/vendor/baremux/<version>/` at build.
- Epoxy: 43 (4 bare-mux 1.x, 36 bare-mux 2.x, 3 direct), downloaded on build.
- Libcurl: 33 (26 bare-mux 1.x, 7 direct), downloaded on build.

The picker enables only the API line that the engine version supports. An older
or newer release on the same API line stays selectable, but its note says "not
tested". Switching engines re-registers the worker, so a stale transport cannot
answer the next engine.

### Compatibility results

Every selectable engine version was opened through `https://example.com` with a
local Wisp server and the newest client in its line. All 56 combinations passed:

| Engine versions | Transport | Result |
| --- | --- | --- |
| Ultraviolet 3.0.0–3.0.2, 3.1.0–3.1.5 (9) | bare-mux 1.x + Epoxy 2.1.29 | pass |
| Ultraviolet 3.0.0–3.0.2, 3.1.0–3.1.5 (9) | bare-mux 1.x + Libcurl 1.5.2 | pass |
| Ultraviolet 3.2.0–3.2.10 (11) | bare-mux 2.1.9 + Epoxy 2.1.29 | pass |
| Ultraviolet 3.2.0–3.2.10 (11) | bare-mux 2.1.9 + Libcurl 1.5.2 | pass |
| Scramjet v1 1.0.0–1.0.2 (3) | bare-mux 1.x + Epoxy 2.1.29 | pass |
| Scramjet v1 1.0.0–1.0.2 (3) | bare-mux 1.x + Libcurl 1.5.2 | pass |
| Scramjet v1 1.1.0 | bare-mux 2.1.9 + Epoxy 2.1.29 | pass |
| Scramjet v1 1.1.0 | bare-mux 2.1.9 + Libcurl 1.5.2 | pass |
| Scramjet v2 2.0.67-alpha–2.1.0 (4) | Epoxy 3.0.2 | pass |
| Scramjet v2 2.0.67-alpha–2.1.0 (4) | Libcurl 2.0.6 | pass |

Reload was spot-checked, not repeated for all 56. The opened site fills the
window and has no toolbar, so its URLs are not shown. Press Escape, or use the
button on the error overlay, to return home. The tab shows the site's title.
Its icon is copied too when the engine serves images through the proxy, as
Scramjet v2 does; Ultraviolet leaves the icon URL alone, so the tab keeps the
ProxyDock icon rather than fetching from the site directly. The
older client releases have the same API as the tested one but were not opened;
the UI marks them "not tested". Bare-mux 2.0.0 and 2.1.0 were also opened with
Ultraviolet 3.2.10 and Scramjet v1 1.1.0 and passed. A spot check of older
clients found Libcurl 1.0.0 stuck on "Still loading" with Ultraviolet 3.0.0;
Libcurl 1.5.1 and 1.5.2 worked. Use the newest client unless you are testing.

### Which versions run

- **Ultraviolet 3.x** runs. `3.0.x`/`3.1.x` use bare-mux 1.x; `3.2.x` uses
  bare-mux 2.x. Both paths accept Epoxy and Libcurl.
- **Ultraviolet 1.x and 2.x** are archived and listed, but disabled. They use
  `@tomphttp/bare-client` and need a Bare server, which this app does not run.
  The version note in the picker says so.
- **Scramjet v1** all four versions run. `1.0.x` uses the classic worker and
  bare-mux 1.x. `1.1.0` uses `ScramjetController`, its bundled worker loader and
  bare-mux 2.1.9. Both use Epoxy or Libcurl.
- **Scramjet v2** `2.0.67-alpha`, `2.0.67-alpha.1`, `2.0.67-alpha.2` and `2.1.0`
  run with the matching controller and a direct Epoxy 3.x or Libcurl 2.x client. The five earlier alphas
  (`2.0.0-alpha` … `2.0.6-alpha`) are still downloaded and archived, but
  disabled: they predate the current controller API (or, for `2.0.0-alpha`, use
  an obsolete bare-mux generation). Each one carries that note in the picker.

### Paths and scopes

Every engine version has its own directory and service worker scope:

```
/engines/ultraviolet/<version>/          scope /engines/ultraviolet/<version>/
/engines/scramjet-v1/<version>/          scope /engines/scramjet-v1/<version>/
/engines/scramjet-v2/<version>/          scope /engines/scramjet-v2/<version>/
```

Proxied pages live under `<version>/service/`. When you open an engine,
ProxyDock unregisters every other engine worker first. Two versions of the same
engine therefore never answer the same request.

`public/engines/status.json` is generated at build time and lists, for every
engine, each version with `available` and an optional `note`. The UI reads that
file; it does not guess.

## Build inputs

### Archived engines (committed)

`vendor/engines/` contains the `dist` runtime files for all 43 Ultraviolet
versions and all 4 Scramjet v1 versions, plus `manifest.json` with the adapter
and support flag for each. The folder is about 33 MB and is part of the repo.

`npm run vendor:legacy` rebuilds the archive from npm. Run it only when you want
to refresh or extend the archive; the normal build reads the committed files.
If the archive is missing, the build fails with a clear message.

### Scramjet v2 (downloaded at build)

`scripts/fetch-scramjet-v2.mjs` lists the published 2.x versions from the npm
registry, pairs each with a controller, downloads both tarballs, and copies the
core, wasm, controller and a generated `sw.js` into
`public/engines/scramjet-v2/<version>/`. Tarballs are cached in
`node_modules/.cache/proxydock/tarballs`, so a second build works offline.
Downloads are limited to three at a time, and one failed version becomes a
disabled entry instead of failing the whole build.

The controller pairings are frozen for the old alphas (some controllers assert
the exact core version). A future 2.x version is paired with the newest
controller on the same `0.x` line.

### bare-mux archive (committed)

`vendor/baremux/` holds all 35 published bare-mux releases, each with its page
and worker files and a `manifest.json` entry (`version`, `api`, `page`,
`worker`). It is about 1.4 MB and is part of the repo. The build copies every
release to `/vendor/baremux/<version>/`; 2.x releases also get a small
`page.mjs` that exports `BareMuxConnection`.

`npm run vendor:baremux` refreshes the archive from npm. Normal builds read the
committed files and do not touch npm for bare-mux.

### Epoxy and Libcurl (downloaded at build)

`scripts/fetch-transports.mjs` lists every published Epoxy and Libcurl release
from the npm registry, downloads the tarballs, copies the ES module entry, and
writes a uniform `transport.mjs` that default-exports the right class. Files go
to `/vendor/epoxy/<version>/` and `/vendor/libcurl/<version>/`. Tarballs are
cached with the Scramjet v2 downloads under `node_modules/.cache/proxydock`, so
a second build works offline.

`public/transports/status.json` records `version`, `api`, `available` and a
`note` for each release. The UI reads it and offers only APIs the selected
engine version can use.

### Transport loading

- **bare-mux 2.x (UV 3.2.x, Scramjet v1 1.1.0)**: the page imports
  `/vendor/baremux/<version>/page.mjs`, creates a `BareMuxConnection` with that
  version's worker, and calls `setTransport()` with the selected client's
  `transport.mjs` and `{ wisp }`.
- **bare-mux 1.x (UV 3.0/3.1, Scramjet 1.0.x)**: service workers cannot use
  dynamic `import()`, so the build writes one small worker per compatible
  transport version, `sw-<client>-<version>.js`. It statically imports the
  client and sets `self.SelectedTransport`; the page then broadcasts
  `SelectedTransport` on the `bare-mux` channel, which bare-mux 1.x evaluates
  inside the worker.
- **Scramjet v2**: the page dynamically imports the selected client's
  `transport.mjs` and passes the instance to the controller as its proxy
  transport. BareMux is not involved.

Transport modules are same-origin static files under `/vendor`, not Vite
imports, because service workers and SharedWorkers fetch them themselves.

bare-mux 1.x resolves the transport constructor name inside the worker. Hosts
that set a Content-Security-Policy for worker scripts must allow `'unsafe-eval'`
and `'wasm-unsafe-eval'` for those engines.

The page loads its bare-mux and transport modules through a hidden `import()`,
because Vite serves `/public` as-is and blocks plain dynamic imports of it in
dev. A CSP for page scripts must also allow `'unsafe-eval'`.

## Run it

Requirements: Node.js 20 or newer, and a Wisp server.

```sh
npm install
npm run dev
```

Open the URL that Vite prints (normally `http://127.0.0.1:5173`).

The Wisp field is prefilled with `wss://wisp.plutoniumnet.work/`. You can change
it. The **Use a public demo server** link fills in
`wss://wisp.mercurywork.shop/`, a shared demo server with bandwidth limits. For
real use, run your own Wisp server.

### Test with a local Wisp server

```sh
npm run wisp
```

That starts `ws://127.0.0.1:6001/wisp/`. Put that in the Wisp field. This local
server is for testing only (`wisp-server-node` is deprecated upstream).

### Build and preview

```sh
npm run build
npm run preview
```

`npm run build` type-checks, rebuilds `public/engines/` and `public/vendor/`
(including the Scramjet v2, Epoxy and Libcurl downloads), and writes a static
site to `dist/`. The first build needs network access for those tarballs; later
builds use the cache. Expect `dist/` to be about 176 MB: every archived engine
plus all 43 Epoxy and 33 Libcurl modules. `public/vendor/` alone is about
134 MB.

## Deploy (static site)

Upload the contents of `dist/` to any static host. ProxyDock needs no server
code. The host must do these things:

1. **Serve the site from the domain root.** Engine paths are absolute
   (`/engines/...`). A sub-path deploy needs code changes.
2. **Use HTTPS.** Service workers only run in a secure context (HTTPS or
   `localhost`).
3. **Do not rewrite engine URLs to `index.html`.** Requests to
   `/engines/<engine>/<version>/service/...` are handled by a service worker.
   If a host still rewrites them (SPA fallback), proxied pages load the home
   screen. Exclude `/engines/` from any catch-all rewrite.
4. **Serve JavaScript and WebAssembly with the right MIME types.**
   `.js`/`.mjs` as `text/javascript`, `.wasm` as `application/wasm`.
5. **Allow service worker scope.** Every worker is registered with a scope equal
   to its own version directory, so no `Service-Worker-Allowed` header is
   needed. Do not block `/engines/*/*/sw.js`.
6. **Allow module service workers and eval where noted.** UV and Scramjet v1
   workers are registered as modules. If you set CSP for worker scripts, allow
   `eval` and WebAssembly (`'unsafe-eval'` / `'wasm-unsafe-eval'`) for the
   bare-mux 1.x engines. Without eval those versions report an error; newer
   versions still work. Serve `/vendor/` as static files; do not rewrite it to
   `index.html`.
7. **Let the browser reach your Wisp server over `wss://`.** An HTTPS page
   cannot open a `ws://` connection. Mixed content is blocked.

Cross-origin headers (CORS, COOP/COEP) are **not** required for the default
setup: the service worker fetches through the Wisp tunnel, not directly from the
host. Some individual sites may still fail for their own reasons.

No build-time environment variables or secrets are used.

## Wisp server

ProxyDock does not include a production Wisp server. You must supply one. The
app opens a WebSocket to it and sends the proxied traffic through it. Use your
own server, or a public server you are allowed to use.

Minimal Wisp servers:

- `wisp-server-node` (test-grade, deprecated)
- `wisp-js` / `wisp-server-python` (current Mercury Workshop options)
- `finalwisp` or `holyWisp` (other implementations)

## How it works

- `index.html` is the whole UI: home screen and proxy view.
- `src/main.ts` loads `/engines/status.json`, renders the engine and version
  pickers, validates input, checks the Wisp, and shows errors.
- `src/engines/registry.ts` auto-loads every file in `src/engines/defs/`, so a
  new engine is one file to add.
- Each engine definition receives the chosen `version` and `transport`, builds
  its versioned paths, registers its worker, starts the transport, and
  navigates.
- `src/engines/transports.ts` loads `/transports/status.json`, maps engine
  versions to compatible transport APIs, picks defaults, and starts bare-mux
  1.x, bare-mux 2.x or a direct client.
- `scripts/sync-engines.mjs` publishes the archived engines, writes the
  per-version configs and workers, and writes the bare-mux 1.x worker variants.
- `scripts/fetch-scramjet-v2.mjs` pulls the v2 builds.
- `scripts/fetch-transports.mjs` pulls every Epoxy and Libcurl release.
- `scripts/vendor-legacy.mjs` rebuilds the committed UV/Scramjet v1 archive.
- `scripts/vendor-baremux.mjs` rebuilds the committed bare-mux archive.
- Errors are shown as short messages in an overlay. A dead Wisp server is
  detected with a real WebSocket before the engine starts.

## Limits

- Ultraviolet is deprecated upstream. It still proxies sites, but expect bugs.
- Scramjet v1 is old and incomplete by its own README. It is kept as a
  compatibility option, not as the default choice.
- Archived versions are snapshots. Older engines may fail on modern sites even
  when the engine itself starts. The version picker is for testing and
  compatibility, not a promise that every site works on every build.
- Scramjet v1.1.0 writes its config to an IndexedDB database named
  `$scramjet`. ProxyDock resets that database when its schema does not match,
  which can clear proxied cookies for that engine.
- Some sites block proxies, require logins, or break under rewriting. No proxy
  engine works everywhere.
- Captchas and bot checks can appear. ProxyDock does not solve them.
- Only the newest client release in each line was opened in a browser. Older
  releases on the same API stay selectable and are labelled "not tested".
- There is no download, upload, or cookie manager UI beyond what the engine
  does itself.

## Licensing

ProxyDock is MIT licensed; see `LICENSE`.

The engine bundles keep their own licences. At the time of writing:

- Ultraviolet: MIT.
- Scramjet 1.0.x: ISC. Scramjet 1.1.0 and 2.0.0-alpha: MIT.
- Scramjet 2.0.67+ and the controllers for those builds: AGPL-3.0-only.
- bare-mux (35 releases), Epoxy (43) and Libcurl (33): see each package's
  licence. The built site redistributes all of them.

If you publish a built site, you distribute those engine files too, so you must
comply with their licences. In particular, the AGPL requires you to offer the
corresponding source to users of the deployed site. Check each package's
`LICENSE` file before you deploy.

## Lawful use

These proxies are for lawful use only. Use ProxyDock only on sites and networks
where you have permission. Do not use it to break the law, to attack a service,
or to violate a site's rules. You are responsible for the traffic you route.
