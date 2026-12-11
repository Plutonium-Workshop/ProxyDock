import type { Engine } from "../types";
import {
  broadcastTransport,
  delay,
  registerEngineWorker,
  resetLegacyScramjetDatabase,
  withTimeout,
} from "../runtime";

/**
 * Scramjet v2, one service worker scope per version.
 *
 * Every build is downloaded at build time. Each version's core and controller
 * are a pair: the controller asserts the core version it expects, so both
 * scripts must come from the same directory.
 *
 * The page keeps the transport (libcurl 2, proxy-transports era) and talks to
 * the service worker over a MessagePort. The controller adds a random id under
 * the configured prefix for every frame it makes.
 */
type EngineFrame = {
  go(url: string): void;
  reload(): void;
};

type ScramjetControllerClass = new (init: {
  prefix: string;
  files: { all: string; wasm: string; sync: string };
  codec?: {
    encode: (value: string) => string;
    decode: (value: string) => string;
  };
}) => {
  init(): Promise<void> | void;
  createFrame(element: HTMLIFrameElement): EngineFrame;
};

type ScramjetControllerApi = {
  Controller: new (init: {
    serviceworker: ServiceWorker;
    transport: unknown;
  }) => {
    wait(): Promise<void>;
    createFrame(element: HTMLIFrameElement): EngineFrame;
  };
  config: {
    prefix: string;
    scramjetPath: string;
    wasmPath: string;
    injectPath: string;
  };
};

function loadScript(src: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(
        new Error(`Could not load ${src}. Run the build so engine files exist.`),
      );
    document.head.append(script);
  });
}

async function loadControllerApi(
  base: string,
): Promise<ScramjetControllerApi> {
  // Order matters: the controller bundle reads the `$scramjet` global. Load
  // both again for every open so switching versions never uses a stale core.
  await loadScript(`${base}scramjet.js`);
  await loadScript(`${base}controller.api.js`);

  const api = (
    window as unknown as { $scramjetController?: ScramjetControllerApi }
  ).$scramjetController;
  if (!api?.Controller) {
    throw new Error("Scramjet v2 did not register its controller.");
  }
  return api;
}

export default {
  id: "scramjet-v2",
  name: "Scramjet v2",
  summary: "Current Scramjet. Best on modern, script-heavy sites.",
  order: 3,

  async open({ target, wisp, iframe, version }) {
    const base = `/engines/scramjet-v2/${version}/`;

    // 2.0.0-alpha predates the separate controller package. Its
    // scramjet.all.js carries the controller, the worker loader and the
    // client, so the page uses the same loadController() path as v1.1.0.
    if (version === "2.0.0-alpha") {
      await registerEngineWorker(`${base}sw.js`, base);
      await loadScript(`${base}scramjet.all.js`);

      const loader = (
        window as unknown as {
          $scramjetLoadController?: () =>
            | ScramjetControllerClass
            | { ScramjetController: ScramjetControllerClass };
        }
      ).$scramjetLoadController;
      if (!loader) {
        throw new Error("Scramjet v2.0.0-alpha did not register its controller.");
      }

      const loaded = loader();
      const Controller =
        typeof loaded === "function" ? loaded : loaded.ScramjetController;
      if (!Controller) {
        throw new Error("Scramjet v2.0.0-alpha did not register its controller.");
      }

      const controller = new Controller({
        prefix: `${base}service/`,
        files: {
          all: `${base}scramjet.all.js`,
          wasm: `${base}scramjet.wasm.wasm`,
          sync: `${base}scramjet.sync.js`,
        },
        // 2.0.0-alpha defaults to an XOR codec; our URLs use plain
        // encodeURIComponent so the worker can read the target scheme.
        codec: {
          encode: (value: string) => encodeURIComponent(value),
          decode: (value: string) => decodeURIComponent(value),
        },
      });

      // 2.0.0-alpha's config shape differs from v1.1.0, so start clean.
      await resetLegacyScramjetDatabase(true);
      await controller.init();
      // This build bundles bare-mux 1.x, so the page broadcasts the transport
      // name and the classic worker evaluates it after importScripts().
      broadcastTransport(wisp);
      await delay(200);

      const frame = controller.createFrame(iframe);
      let current = target;
      const navigate = (url: string) => {
        current = url;
        frame.go(url);
      };

      frame.go(target);

      return {
        navigate,
        reload: () => navigate(current),
        destroy: () => {
          // Switching engines unregisters this worker.
        },
      };
    }

    const api = await loadControllerApi(base);

    // The controller reads its defaults from this shared object, so set the
    // versioned locations before constructing it.
    api.config.prefix = `${base}service/`;
    api.config.scramjetPath = `${base}scramjet.js`;
    api.config.wasmPath = `${base}scramjet.wasm.wasm`;
    api.config.injectPath = `${base}controller.inject.js`;

    // libcurl 2 speaks proxy-transports, not bare-mux. Keep it out of the
    // main bundle: it carries its own wasm.
    const { default: LibcurlClient } = await import(
      "@mercuryworkshop/libcurl-transport"
    );
    const transport = new LibcurlClient({ wisp });

    const serviceworker = await registerEngineWorker(`${base}sw.js`, base);
    const controller = new api.Controller({ serviceworker, transport });

    await withTimeout(
      controller.wait(),
      25000,
      "Scramjet v2 did not become ready. The Wisp server may not answer.",
    );

    const frame = controller.createFrame(iframe);
    frame.go(target);

    return {
      navigate: (url: string) => frame.go(url),
      reload: () => frame.reload(),
      destroy: () => {
        // The iframe is blanked by the caller; the controller is dropped when
        // the app creates the next one.
      },
    };
  },
} satisfies Engine;
