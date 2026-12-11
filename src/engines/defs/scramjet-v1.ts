import type { Engine } from "../types";
import { registerEngineWorker } from "../runtime";

/**
 * Scramjet v1 (npm @mercuryworkshop/scramjet@1.0.2, installed under the
 * alias `scramjet-v1` so it can sit beside v2).
 *
 * v1 is service-worker based. Its worker is a thin wrapper (written by
 * scripts/sync-engines.mjs) that imports the bundle, codecs, config and
 * worker, then routes prefixed URLs. The prefix uses the "plain" codec, so
 * the encoded URL is just encodeURIComponent(target).
 */
const SERVICE_PREFIX = "/engines/scramjet-v1/service/";
const SW_PATH = "/engines/scramjet-v1/sw.js";
const SCOPE = "/engines/scramjet-v1/";

/**
 * Scramjet v1 bundles bare-mux 1.x. That version has no SharedWorker: the
 * page broadcasts { type: "set", name } on the "bare-mux" channel and the
 * worker evaluates `name` as a constructor. Our v1 worker is a module worker
 * that imports Epoxy and exposes it as `self.EpoxyTransport`, so this name
 * resolves inside the worker.
 */
function broadcastTransport(wisp: string): void {
  const channel = new BroadcastChannel("bare-mux");
  channel.postMessage({
    type: "set",
    data: { name: "EpoxyTransport.EpoxyClient", config: [{ wisp }] },
  });
  channel.close();
}

export default {
  id: "scramjet-v1",
  name: "Scramjet v1",
  version: "1.0.2",
  summary: "Early Scramjet pipeline. Useful as a compatibility fallback.",
  order: 2,

  async open({ target, wisp, iframe }) {
    await registerEngineWorker(SW_PATH, SCOPE, { module: true });

    let current = target;
    const navigate = (url: string) => {
      current = url;
      broadcastTransport(wisp);
      iframe.src = SERVICE_PREFIX + encodeURIComponent(url);
    };

    // Give the worker a moment to process the broadcast before its first fetch.
    broadcastTransport(wisp);
    await new Promise((resolve) => setTimeout(resolve, 200));
    navigate(target);

    return {
      navigate,
      reload: () => navigate(current),
      destroy: () => {
        // Switching engines unregisters this worker.
      },
    };
  },
} satisfies Engine;
