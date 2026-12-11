/**
 * Scramjet 1.1.0 and 2.0.0-alpha store config in an IndexedDB named
 * "$scramjet" and only create its object stores during the first upgrade.
 * A database left by a different Scramjet build can exist at the same
 * version with other stores, which makes controller.init() fail with
 * "object store was not found". Drop it only when the config store is absent.
 */
export async function resetLegacyScramjetDatabase(
  force = false,
): Promise<void> {
  if (!("indexedDB" in window)) return;

  const db = await new Promise<IDBDatabase | null>((resolve) => {
    const request = indexedDB.open("$scramjet");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  if (!db) return;
  const hasConfig = db.objectStoreNames.contains("config");
  db.close();
  if (hasConfig && !force) return;

  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase("$scramjet");
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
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
 * Register the service worker for one engine version and unregister every
 * other engine worker. Each version has its own scope, so only one may be
 * live: a stale worker from the previous engine would otherwise keep
 * answering requests for its own prefix.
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

  const scriptUrl = new URL(swPath, location.origin).href;
  const registrations = await navigator.serviceWorker.getRegistrations();
  for (const registration of registrations) {
    if (!registration.scope.startsWith(engineRoot)) continue;
    if (registration.scope !== scopeUrl) {
      await registration.unregister();
      continue;
    }
    // Same scope but a different transport worker: drop the old registration
    // instead of leaving the new worker in `waiting` behind the old one.
    if (registration.active && registration.active.scriptURL !== scriptUrl) {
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
      "The engine's service worker did not load. Run `npm run build` so the engine files exist.",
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
  // A registration at the same scope can keep an old active worker while a new
  // script installs. Wait for the pending worker; returning the old one would
  // apply the previous transport.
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
