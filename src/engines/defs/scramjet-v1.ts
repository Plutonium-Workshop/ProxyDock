import type { Engine } from "../types";
import { registerEngineWorker, resetLegacyScramjetDatabase } from "../runtime";
import {
  configureBareMux1,
  connectBareMux2,
  planFor,
} from "../transports";

/**
 * Scramjet v1, all four published versions, each in its own scope.
 *
 * 1.0.0/1.0.1/1.0.2 use a classic ScramjetServiceWorker and bare-mux 1.x.
 * 1.1.0 uses the controller/worker split, ScramjetController and the
 * bare-mux 2.1.9 worker it bundles. Both accept the selected transport.
 */
const CONTROLLER_VERSION = "1.1.0";

type EngineFrame = {
  go(url: string): void;
};

type ScramjetControllerInstance = {
  init(): Promise<void> | void;
  createFrame(element: HTMLIFrameElement): EngineFrame;
};

type ScramjetControllerClass = new (init: {
  prefix: string;
  files: { all: string; wasm: string; sync: string };
}) => ScramjetControllerInstance;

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

export default {
  id: "scramjet-v1",
  name: "Scramjet v1",
  summary: "Early Scramjet pipeline. Useful as a compatibility fallback.",
  order: 2,

  async open({ target, wisp, iframe, version, transport }) {
    const base = `/engines/scramjet-v1/${version}/`;
    const plan = planFor("scramjet-v1", version);
    if (plan.kind !== "baremux") {
      throw new Error("This Scramjet v1 version is not selectable.");
    }

    if (version !== CONTROLLER_VERSION) {
      // 1.0.x bundles bare-mux 1.x: register the worker that imports the
      // chosen transport, then broadcast its name.
      await registerEngineWorker(
        `${base}sw-${transport.client}-${transport.clientVersion}.js`,
        base,
        { module: true },
      );
      await configureBareMux1(wisp);

      let current = target;
      const navigate = (url: string) => {
        current = url;
        iframe.src = `${base}service/${encodeURIComponent(url)}`;
      };

      navigate(target);

      return {
        navigate,
        reload: () => navigate(current),
        destroy: () => {
          // Switching engines unregisters this worker.
        },
      };
    }

    // 1.1.0: the page needs the core/controller bundle, and the worker loads
    // the same bundle for its own service-worker runtime.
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
      throw new Error("Scramjet v1.1.0 did not register its controller.");
    }

    const loaded = loader();
    const Controller =
      typeof loaded === "function" ? loaded : loaded.ScramjetController;
    if (!Controller) {
      throw new Error("Scramjet v1.1.0 did not register its controller.");
    }

    const controller = new Controller({
      prefix: `${base}service/`,
      files: {
        all: `${base}scramjet.all.js`,
        wasm: `${base}scramjet.wasm.wasm`,
        sync: `${base}scramjet.sync.js`,
      },
    });

    await resetLegacyScramjetDatabase();
    await controller.init();
    await connectBareMux2(wisp, transport);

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
  },
} satisfies Engine;
