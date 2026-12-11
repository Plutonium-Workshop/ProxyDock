# Contributing

## Add an engine (or another version)

The registry auto-loads every file in `src/engines/defs/`, so you do not edit a
central engine list. Versions are data, not new engine files: one definition
handles every version of its engine.

### 1. Get the runtime files

Decide whether the engine is frozen or still moving.

- **Frozen** (no more releases, or you want a fixed archive): add it to
  `scripts/vendor-legacy.mjs` and commit the downloaded `dist` files under
  `vendor/engines/<id>/<version>/`. Add an entry to the generated
  `vendor/engines/manifest.json` with `adapter` and an optional `note`.
- **Live** (new releases matter): write a fetch step like
  `scripts/fetch-scramjet-v2.mjs` that downloads the versions during the build,
  caches tarballs under `node_modules/.cache`, and returns
  `{ version, available, note }` entries.

Do not commit `public/engines/`; it is generated. Do commit `vendor/`.

### 2. Create the engine file

Create `src/engines/defs/<id>.ts` and default-export an object that satisfies
`Engine`:

```ts
import type { Engine } from "../types";
import { registerEngineWorker, connectBareMux } from "../runtime";

export default {
  id: "<id>",
  name: "My Engine",
  summary: "One short line for the card.",
  order: 4,

  async open({ target, wisp, iframe, version }) {
    // Every version has its own directory and worker scope.
    const base = `/engines/<id>/${version}/`;

    await connectBareMux(wisp);
    await registerEngineWorker(`${base}sw.js`, base);

    let current = target;
    const navigate = (url: string) => {
      current = url;
      iframe.src = `${base}service/${encodeURIComponent(url)}`;
    };
    navigate(target);

    return {
      navigate,
      reload: () => navigate(current),
      destroy: () => {},
    };
  },
} satisfies Engine;
```

Rules:

- `id` must match the folder name under `public/engines/` and
  `vendor/engines/`.
- The service prefix must start with the worker scope, or the worker will not
  see the navigation request.
- Do not share a scope between versions or engines. The version is part of the
  scope.
- `open` must throw a short `Error` on failure. The UI shows its message.
- `destroy` must not break the next engine. Leaving the worker registered is
  fine; the next `open` unregisters it.
- If a version cannot work with Wisp, return it in the status with
  `available: false` and a note. Do not pretend it works.

### 3. Publish it from the build

Add a block to `scripts/sync-engines.mjs` (for archived engines) or call your
fetch step from there (for live engines). Each version needs:

1. its runtime files in `public/engines/<id>/<version>/`;
2. a config file, if the engine has one, with absolute paths under that
   version directory;
3. a `sw.js` wrapper if the package does not ship a usable worker.

The script writes `public/engines/status.json` as
`{ engineId: { versions: [{ version, available, note }] } }`. The UI renders
one option per entry and disables unavailable ones.

Some older engines need a module worker. Scramjet 1.0.x and UV 3.0.x/3.1.0 are
examples: bare-mux 1.x evaluates a transport constructor by name inside the
worker, so `sw.js` imports Epoxy, sets `self.EpoxyTransport`, and the page
broadcasts that name. Register those workers with
`registerEngineWorker(path, scope, { module: true })`. Document any CSP
requirements in the README.

Reuse the shared `/vendor/baremux/worker.js` and `/vendor/epoxy/index.mjs` only
for bare-mux era engines. A classic worker cannot import the ES module; use the
UMD `/vendor/epoxy/index.js` build and `self.EpxMod.default` instead. Newer
engines may need their own transport.

### 4. Test several versions

```sh
npm run dev
npm run wisp      # in a second terminal, for a local Wisp server
```

Open the app, pick the engine, then test the latest version and at least one
old version. Load `https://example.com`, try a second site and a reload, and
switch engines. Confirm only one worker is registered in DevTools →
Application → Service Workers. Check `public/engines/status.json` to make sure
the disabled versions have honest notes.

Then check the production build:

```sh
npm run build
npm run preview
```

`npm run build` downloads Scramjet v2 from npm on the first run. If you are
offline, the cache under `node_modules/.cache/proxydock` must already exist.

### 5. Document it

- Add the engine and its version range to the table in `README.md`.
- Note which versions run and which are archived but disabled.
- Note any extra host requirements (headers, MIME types, CSP, files).
- Note each version line's licence. UV is MIT, Scramjet 1.x is ISC/MIT, and
  Scramjet 2.0.67+ is AGPL-3.0-only.

### 6. Commit

Keep the engine file, the archive or fetch script, the status changes, and the
README row in the same commit. Commit `vendor/engines/` for archived engines;
never commit `public/engines/` or `public/vendor/`, because they are generated.
