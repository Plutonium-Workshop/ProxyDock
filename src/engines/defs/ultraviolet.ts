import type { Engine } from "../types";
import { registerEngineWorker } from "../runtime";
import {
  configureBareMux1,
  connectBareMux2,
  planFor,
} from "../transports";

/**
 * Ultraviolet 3.x, one service worker scope per version.
 *
 * UV lives under /engines/ultraviolet/<version>/ and proxied pages live at
 * .../service/<url>. The generated module worker imports the bundle, config
 * and sw file. The transport is chosen at runtime:
 *  - UV 3.2.x bundles bare-mux 2.x (SharedWorker transport set by the page).
 *  - UV 3.0.x/3.1.x bundles bare-mux 1.x (the page sends a transport module
 *    to the worker and broadcasts its name).
 */
export default {
  id: "ultraviolet",
  name: "Ultraviolet",
  summary: "Mature rewriter with wide support. No longer maintained upstream.",
  order: 1,

  async open({ target, wisp, iframe, version, transport }) {
    const base = `/engines/ultraviolet/${version}/`;
    const plan = planFor("ultraviolet", version);
    if (plan.kind !== "baremux") {
      throw new Error("This Ultraviolet version is archived but not selectable.");
    }

    // Register first, then set the transport: unregistering the previous
    // engine's worker can restart the bare-mux SharedWorker. bare-mux 1.x
    // needs the worker that statically imports the selected transport.
    const workerFile =
      plan.baremuxApi === 2
        ? "sw.js"
        : `sw-${transport.client}-${transport.clientVersion}.js`;
    await registerEngineWorker(`${base}${workerFile}`, base, {
      module: true,
    });

    if (plan.baremuxApi === 2) {
      await connectBareMux2(wisp, transport);
    } else {
      await configureBareMux1(wisp);
    }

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
        // The worker stays registered; switching engines unregisters it.
      },
    };
  },
} satisfies Engine;
