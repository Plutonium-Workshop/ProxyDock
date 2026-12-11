import type { Engine } from "../types";
import { registerEngineWorker, withTimeout } from "../runtime";

/**
 * Scramjet v2 (@mercuryworkshop/scramjet 2.1.0 + scramjet-controller 0.1.0).
 *
 * v2 works differently from UV and v1:
 *  - `scramjet.js` defines the global `$scramjet` (the rewriter).
 *  - `controller.api.js` defines `$scramjetController` with the Controller
 *    class. It must load AFTER the core.
 *  - The page keeps the transport (libcurl 2, proxy-transports era) and
 *    talks to the service worker over a MessagePort. The controller adds a
 *    random id under the configured prefix for every frame it makes.
 *
 * All four paths below must be under this engine's service worker scope.
 */
const SERVICE_PREFIX = "/engines/scramjet-v2/service/";
const SW_PATH = "/engines/scramjet-v2/sw.js";
const SCOPE = "/engines/scramjet-v2/";
const CORE_SCRIPT = "/engines/scramjet-v2/scramjet.js";
const CONTROLLER_SCRIPT = "/engines/scramjet-v2/controller.api.js";

type EngineFrame = {
  go(url: string): void;
  reload(): void;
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

let apiPromise: Promise<ScramjetControllerApi> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error(`Could not load ${src}. Run the build so engine files exist.`));
    document.head.append(script);
  });
}

async function loadControllerApi(): Promise<ScramjetControllerApi> {
  if (!apiPromise) {
    apiPromise = (async () => {
      // Order matters: the controller bundle reads the `$scramjet` global.
      await loadScript(CORE_SCRIPT);
      await loadScript(CONTROLLER_SCRIPT);

      const api = (window as unknown as { $scramjetController?: ScramjetControllerApi })
        .$scramjetController;
      if (!api?.Controller) {
        throw new Error("Scramjet v2 did not register its controller.");
      }
      return api;
    })().catch((error: unknown) => {
      apiPromise = null; // Retry on the next attempt.
      throw error;
    });
  }
  return apiPromise;
}

export default {
  id: "scramjet-v2",
  name: "Scramjet v2",
  version: "2.1.0",
  summary: "Current Scramjet. Best on modern, script-heavy sites.",
  order: 3,

  async open({ target, wisp, iframe }) {
    const api = await loadControllerApi();

    // The controller reads its defaults from this shared object, so set the
    // sub-path locations before constructing it.
    api.config.prefix = SERVICE_PREFIX;
    api.config.scramjetPath = CORE_SCRIPT;
    api.config.wasmPath = "/engines/scramjet-v2/scramjet.wasm";
    api.config.injectPath = "/engines/scramjet-v2/controller.inject.js";

    // libcurl 2 speaks proxy-transports, not bare-mux. Keep it out of the
    // main bundle: it carries its own wasm.
    const { default: LibcurlClient } = await import(
      "@mercuryworkshop/libcurl-transport"
    );
    const transport = new LibcurlClient({ wisp });

    const serviceworker = await registerEngineWorker(SW_PATH, SCOPE);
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
