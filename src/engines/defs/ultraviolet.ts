import type { Engine } from "../types";
import {
  broadcastTransport,
  connectBareMux,
  delay,
  registerEngineWorker,
} from "../runtime";

/**
 * Ultraviolet 3.x, one service worker scope per version.
 *
 * UV lives under /engines/ultraviolet/<version>/ and proxied pages live at
 * .../service/<url>. The generated module worker imports the bundle, config
 * and sw file, then exposes Epoxy so both bare-mux generations work:
 *  - UV 3.2.x bundles bare-mux 2.x (SharedWorker transport set by the page).
 *  - UV 3.0.x/3.1.x bundles bare-mux 1.x (transport name broadcast by the
 *    page and evaluated inside the worker).
 */
export default {
  id: "ultraviolet",
  name: "Ultraviolet",
  summary: "Mature rewriter with wide support. No longer maintained upstream.",
  order: 1,

  async open({ target, wisp, iframe, version }) {
    const base = `/engines/ultraviolet/${version}/`;

    // Register first, then set the transport: unregistering the previous
    // engine's worker can restart the bare-mux SharedWorker.
    await registerEngineWorker(`${base}sw.js`, base, { module: true });
    await connectBareMux(wisp);

    if (version.startsWith("3.0.") || version.startsWith("3.1.")) {
      broadcastTransport(wisp);
      // Give the worker a moment to process the broadcast before its first fetch.
      await delay(200);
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
