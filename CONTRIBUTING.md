# Contributing

## Add a fourth engine

The registry auto-loads every file in `src/engines/defs/`, so you do not edit a
central list. The steps below add one engine, start to finish.

### 1. Install the engine package

```sh
npm install <package-name>
```

Pin the version in `package.json`. If you need two versions of the same package
(for example v1 and v2), use an npm alias:

```sh
npm install "myengine-v1@npm:@scope/myengine@1.2.3"
```

### 2. Create the engine file

Create `src/engines/defs/<id>.ts` and default-export an object that satisfies
`Engine`:

```ts
import type { Engine } from "../types";
import { registerEngineWorker, connectBareMux } from "../runtime";

const SERVICE_PREFIX = "/engines/<id>/service/";
const SW_PATH = "/engines/<id>/sw.js";
const SCOPE = "/engines/<id>/";

export default {
  id: "<id>",
  name: "My Engine",
  version: "1.2.3",
  summary: "One short line for the card.",
  order: 4,

  async open({ target, wisp, iframe }) {
    // Pick the transport that matches the engine generation:
    //  - bare-mux era: await connectBareMux(wisp)
    //  - proxy-transports era: create the transport in the page
    await connectBareMux(wisp);

    // Register the worker and remove the other engines' workers.
    await registerEngineWorker(SW_PATH, SCOPE);

    let current = target;
    const navigate = (url: string) => {
      current = url;
      iframe.src = SERVICE_PREFIX + encodeURIComponent(url);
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

- `id` must match the folder name under `public/engines/`.
- The service prefix must start with the worker scope, or the worker will not
  see the navigation request.
- Do not share a scope with another engine.
- `open` must throw a short `Error` on failure. The UI shows its message.
- `destroy` must not break the next engine. Leaving the worker registered is
  fine; the next `open` unregisters it.

### 3. Make the engine files available

Edit `scripts/sync-engines.mjs` and add a `publish("<id>", ...)` block that:

1. copies the package's runtime files to `public/engines/<id>/`;
2. writes the engine's config file, if it has one, with absolute paths under
   `/engines/<id>/`;
3. writes `sw.js` if the package does not ship a stock worker. The worker must
   import the engine files and call its own `route` / `fetch` pair.

The script writes `public/engines/status.json`. If a required file is missing,
the new engine's card automatically shows **Not available yet**. Do not fake
availability.

Some older engines need a module worker. Scramjet v1 is the example: its
bare-mux 1.x evaluates a transport constructor by name inside the worker, so
`sw.js` imports Epoxy and sets `self.EpoxyTransport` before routing. Register
that worker with `registerEngineWorker(path, scope, { module: true })`. Document
any CSP requirements in the README.

Reuse the shared `/vendor/baremux/worker.js` and `/vendor/epoxy/index.mjs` only
for bare-mux era engines. A newer engine may need its own transport under
`public/vendor/`.

### 4. Test locally

```sh
npm run dev
npm run wisp      # in a second terminal, for a local Wisp server
```

Open the app, choose the engine, load `https://example.com`, then try a second
site and a reload. Switch engines and confirm the previous worker is gone
(DevTools → Application → Service Workers).

Then check the production build:

```sh
npm run build
npm run preview
```

### 5. Document it

- Add a row to the engine table in `README.md`.
- Note any extra host requirements (headers, MIME types, files).
- Note the engine's licence in the README licensing section. Most proxy engines
  are AGPL-3.0, not MIT.

### 6. Commit

Keep the engine file, the sync-script block, and the README row in the same
commit. Do not commit `public/engines/` or `public/vendor/`; they are generated.
