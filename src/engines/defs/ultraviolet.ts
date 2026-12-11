import type { Engine } from "../types";
import { connectBareMux, registerEngineWorker } from "../runtime";

/**
 * Ultraviolet 3.x.
 *
 * UV lives entirely under /engines/ultraviolet/ so its service worker scope
 * is /engines/ultraviolet/ and its proxied pages live at .../service/<url>.
 * The stock sw.js imports uv.bundle.js + uv.config.js relative to its own
 * directory; the config (written by scripts/sync-engines.mjs) points at the
 * sub-path copies instead of the classic root paths.
 */
const SERVICE_PREFIX = "/engines/ultraviolet/service/";
const SW_PATH = "/engines/ultraviolet/sw.js";
const SCOPE = "/engines/ultraviolet/";

export default {
  id: "ultraviolet",
  name: "Ultraviolet",
  version: "3.2.10",
  summary: "Mature rewriter with wide support. No longer maintained upstream.",
  order: 1,

  async open({ target, wisp, iframe }) {
    // Register first, then set the transport: unregistering the previous
    // engine's worker can restart the bare-mux SharedWorker.
    await registerEngineWorker(SW_PATH, SCOPE);
    await connectBareMux(wisp);

    let current = target;
    const navigate = (url: string) => {
      current = url;
      iframe.src = SERVICE_PREFIX + encodeURIComponent(url);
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
