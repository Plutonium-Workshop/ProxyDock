import type { Engine } from "../types";
import { registerEngineWorker, withTimeout } from "../runtime";
import { createDirectTransport, planFor } from "../transports";

/**
 * Scramjet v2, one service worker scope per version.
 *
 * Every build is downloaded at build time. Each version's core and controller
 * are a pair: the controller asserts the core version it expects, so both
 * scripts must come from the same directory.
 *
 * Scramjet v2 takes a proxy-transports client directly, so the selected
 * transport is Epoxy 3.x or Libcurl 2.x (no bare-mux in the middle).
 */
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

  async open({ target, wisp, iframe, version, transport }) {
    const base = `/engines/scramjet-v2/${version}/`;
    const plan = planFor("scramjet-v2", version);
    if (plan.kind !== "direct") {
      throw new Error("This Scramjet v2 alpha is archived but not selectable.");
    }

    const api = await loadControllerApi(base);

    // The controller reads its defaults from this shared object, so set the
    // versioned locations before constructing it.
    api.config.prefix = `${base}service/`;
    api.config.scramjetPath = `${base}scramjet.js`;
    api.config.wasmPath = `${base}scramjet.wasm.wasm`;
    api.config.injectPath = `${base}controller.inject.js`;

    const proxyTransport = await createDirectTransport(wisp, transport);

    const serviceworker = await registerEngineWorker(`${base}sw.js`, base);
    const controller = new api.Controller({
      serviceworker,
      transport: proxyTransport,
    });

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
