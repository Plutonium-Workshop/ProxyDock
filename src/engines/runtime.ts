import { BareMuxConnection } from "@mercuryworkshop/bare-mux";

/**
 * Shared plumbing for the bare-mux era engines (Ultraviolet and Scramjet v1).
 *
 * bare-mux keeps ONE transport in a SharedWorker. The page opens the
 * connection and picks the transport module; the service worker gets a
 * MessagePort over a BroadcastChannel named "bare-mux". That is why the
 * worker and the transport must be same-origin static files under /vendor,
 * not Vite imports: the SharedWorker fetches them itself.
 */
const BAREMUX_WORKER = "/vendor/baremux/worker.js";
const EPOXY_MODULE = "/vendor/epoxy/index.mjs";

type BareMuxLike = {
  setTransport(module: string, args: unknown[]): Promise<void>;
};

let connection: BareMuxLike | null = null;

/**
 * Set the transport on every engine start. Do not cache this: registering or
 * unregistering a worker can restart the bare-mux SharedWorker, and a restart
 * loses the transport. Re-setting it is cheap and makes switching reliable.
 */
export async function connectBareMux(wisp: string): Promise<void> {
  if (!connection) {
    connection = new BareMuxConnection(
      BAREMUX_WORKER,
    ) as unknown as BareMuxLike;
  }

  await withTimeout(
    connection.setTransport(EPOXY_MODULE, [{ wisp }]),
    15000,
    "The proxy transport did not start. Reload the page and try again.",
  );
}

/** Wrap a promise so a silent engine never leaves the user waiting forever. */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

const ENGINE_ROOT = "/engines/";

/**
 * Register the service worker for one engine and unregister every other
 * engine worker. Each engine has its own scope, so only one may be live:
 * a stale worker from the previous engine would otherwise keep answering
 * requests for its own prefix.
 */
export async function registerEngineWorker(
  swPath: string,
  scope: string,
  options: { module?: boolean } = {},
): Promise<ServiceWorker> {
  if (!("serviceWorker" in navigator)) {
    throw new Error(
      "This browser does not support service workers. Use a current Chrome, Edge or Firefox.",
    );
  }

  const scopeUrl = new URL(scope, location.origin).href;
  const engineRoot = new URL(ENGINE_ROOT, location.origin).href;

  const registrations = await navigator.serviceWorker.getRegistrations();
  for (const registration of registrations) {
    if (
      registration.scope.startsWith(engineRoot) &&
      registration.scope !== scopeUrl
    ) {
      await registration.unregister();
    }
  }

  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register(swPath, {
      scope,
      updateViaCache: "none",
      // Scramjet v1's worker imports its transport as a module.
      type: options.module ? "module" : "classic",
    } as RegistrationOptions & { type: "classic" | "module" });
  } catch (error) {
    throw new Error(
      "The engine's service worker did not load. Run `npm install && npm run build` so the engine files exist.",
      { cause: error },
    );
  }

  // Pick up a new worker build; an offline update failure is not fatal.
  try {
    await registration.update();
  } catch {
    // Ignore: the registered worker can still be current.
  }

  return waitForActivation(registration);
}

async function waitForActivation(
  registration: ServiceWorkerRegistration,
): Promise<ServiceWorker> {
  if (registration.active?.state === "activated") {
    return registration.active;
  }

  const worker =
    registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error("The service worker did not start.");
  if (worker.state === "activated") return worker;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("The service worker did not activate in time."));
    }, 15000);

    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  return worker;
}
