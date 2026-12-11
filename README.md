# ProxyDock

ProxyDock is one clean front end for client-side web proxy engines. Pick an
engine, type a website URL, give a Wisp server, and the site loads in place
inside an iframe the engine controls.

- No accounts, no ads, no telemetry.
- Nothing is sent anywhere except the Wisp server you type.
- Static site: no backend, no database.

## Engines

| Engine | Package | Version | Notes |
| --- | --- | --- | --- |
| Ultraviolet | `@titaniumnetwork-dev/ultraviolet` | 3.2.10 | Works, but upstream marks it deprecated and unmaintained. |
| Scramjet v1 | `@mercuryworkshop/scramjet@1.0.2` (installed as `scramjet-v1`) | 1.0.2 | Still on npm. Old pipeline; many modern sites break. Needs module service workers. |
| Scramjet v2 | `@mercuryworkshop/scramjet` + `@mercuryworkshop/scramjet-controller` | 2.1.0 / 0.1.0 | Current engine. Best on modern sites. |

Each engine lives under its own path and has its own service worker scope:

```
/engines/ultraviolet/       scope /engines/ultraviolet/
/engines/scramjet-v1/       scope /engines/scramjet-v1/
/engines/scramjet-v2/       scope /engines/scramjet-v2/
```

When you open an engine, ProxyDock unregisters the other engine workers first.
That is why switching engines works: two engine workers never answer the same
request.

Engine runtime files are copied from `node_modules` into `public/engines/` (and
`public/vendor/` for bare-mux and the epoxy transport) by
`scripts/sync-engines.mjs`. The script runs automatically before `dev` and
`build`. If a package is missing, that engine card shows **Not available yet**
instead of pretending to work.

Engine transport generations differ:

- Ultraviolet uses bare-mux 2.x (SharedWorker, page sets the transport).
- Scramjet v1 bundles bare-mux 1.x. Its worker is registered as a **module
  service worker**, imports Epoxy, and receives the transport name over a
  `BroadcastChannel`. bare-mux 1.x then evaluates that name inside the worker.
- Scramjet v2 uses proxy-transports/libcurl 2 and keeps the transport in the
  page, with the worker forwarding requests over a `MessagePort`.

## Run it

Requirements: Node.js 20 or newer, and a Wisp server.

```sh
npm install
npm run dev
```

Open the URL that Vite prints (normally `http://127.0.0.1:5173`).

The Wisp field is prefilled with `wss://wisp.plutoniumnet.work/`. You can change
it. The **Use a public demo server** link fills in
`wss://wisp.mercurywork.shop/`, which is a shared demo server with bandwidth
limits. For real use, run your own Wisp server.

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

`npm run build` type-checks, copies the engine files, and writes a static site
to `dist/`.

## Deploy (static site)

Upload the contents of `dist/` to any static host. ProxyDock needs no server
code. The host must do these things:

1. **Serve the site from the domain root.** The engine paths are absolute
   (`/engines/...`). A sub-path deploy needs code changes.
2. **Use HTTPS.** Service workers only run in a secure context (HTTPS or
   `localhost`).
3. **Do not rewrite engine URLs to `index.html`.** Requests to
   `/engines/<engine>/service/...` are handled by the service worker. If a host
   still rewrites them (SPA fallback), proxied pages will load the home screen.
   Exclude `/engines/` from any catch-all rewrite.
4. **Serve JavaScript and WebAssembly with the right MIME types.**
   `.js`/`.mjs` as `text/javascript`, `.wasm` as `application/wasm`.
5. **Allow service worker scope.** Each worker is registered with a scope equal
   to its own directory, so no `Service-Worker-Allowed` header is needed. Do not
   add headers that block `/engines/*/sw.js`.
6. **Allow module service workers for Scramjet v1.** That worker uses
   `import` and is registered with `{ type: "module" }`. Use a current browser.
   If you set a Content-Security-Policy on service worker scripts, it must allow
   `eval` and WebAssembly (`'unsafe-eval'` / `'wasm-unsafe-eval'`), because
   Scramjet v1's bare-mux 1.x evaluates the transport constructor by name.
   Without eval, v1 reports an error; the other engines still work.
7. **Let the browser reach your Wisp server over `wss://`.** An HTTPS page
   cannot open a `ws://` connection. Mixed content is blocked.

Cross-origin headers (CORS, COOP/COEP) are **not** required for the default
setup: the service worker fetches through the Wisp tunnel, not directly from
the host. Some individual sites may still fail for their own reasons.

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

- `index.html` is the whole UI: home screen, proxy view, settings dialog.
- `src/main.ts` handles validation, the Wisp check, the frame, and errors.
- `src/engines/registry.ts` auto-loads every file in `src/engines/defs/`, so a
  new engine is one file to add.
- Each engine definition owns its service worker registration and its URL
  scheme:
  - Ultraviolet uses bare-mux 2.x plus Epoxy and navigates the iframe to
    `/engines/ultraviolet/service/<encoded URL>`.
  - Scramjet v1 runs as a module worker, imports Epoxy there, and gets its
    transport from a `bare-mux` BroadcastChannel. It navigates to
    `/engines/scramjet-v1/service/<encoded URL>`.
  - Scramjet v2 uses libcurl 2 (proxy-transports) and the Scramjet controller.
    The controller makes a fresh prefixed URL for each frame.
- Errors are shown as short messages in an overlay. A dead Wisp server is
  detected with a real WebSocket before the engine starts.

## Limits

- Ultraviolet is deprecated upstream. It still proxies sites, but expect bugs.
- Scramjet v1 is old and incomplete by its own README. It is kept as a
  compatibility option, not as the default choice.
- Some sites block proxies, require logins, or break under rewriting. No proxy
  engine works everywhere.
- Captchas and bot checks can appear. ProxyDock does not solve them.
- There is no download, upload, or cookie manager UI beyond what the engine
  does itself.

## Licensing

ProxyDock is MIT licensed; see `LICENSE`.

The engine bundles keep their own licences. At the time of writing:

- Ultraviolet: MIT.
- Scramjet v1 and v2, Scramjet controller, epoxy transport, libcurl transport:
  AGPL-3.0-only.
- bare-mux: see its package licence.

If you publish a built site, you distribute those engine files too, so you must
comply with their licences. In particular, the AGPL requires you to offer the
corresponding source to users of the deployed site. Check each package's
`LICENSE` file before you deploy.

## Lawful use

These proxies are for lawful use only. Use ProxyDock only on sites and networks
where you have permission. Do not use it to break the law, to attack a service,
or to violate a site's rules. You are responsible for the traffic you route.
