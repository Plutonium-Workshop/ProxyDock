import type { TransportChoice, TransportClient } from "./types";
import { withTimeout } from "./runtime";

export type TransportVersion = {
  version: string;
  api: string | number;
  available: boolean;
  note?: string | null;
  page?: string;
  worker?: string;
  entry?: string | null;
};

export type TransportCatalog = {
  baremux: { versions: TransportVersion[] };
  epoxy: TransportVersion[];
  libcurl: TransportVersion[];
};

export type EngineTransportPlan = {
  kind: "baremux" | "direct" | "none";
  baremuxApi: 1 | 2 | null;
  clients: TransportClient[];
  clientApis: Record<TransportClient, string[]>;
};

const CATALOG_URL = "/transports/status.json";
const BAREMUX_CHANNEL = "bare-mux";
const SELECTED_TRANSPORT = "SelectedTransport";

let catalogPromise: Promise<TransportCatalog | null> | null = null;


function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const [main, pre] = value.split("-");
    return { nums: main.split(".").map(Number), pre: pre ?? "" };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre, "en", { numeric: true });
}

/** Which transport path an engine version can use. */
export function planFor(
  engineId: string,
  engineVersion: string,
): EngineTransportPlan {
  if (engineId === "ultraviolet") {
    if (!engineVersion.startsWith("3.")) {
      return { kind: "none", baremuxApi: null, clients: [], clientApis: { epoxy: [], libcurl: [] } };
    }
    const api2 = compareVersions(engineVersion, "3.2.0") >= 0;
    return {
      kind: "baremux",
      baremuxApi: api2 ? 2 : 1,
      clients: ["epoxy", "libcurl"],
      clientApis: {
        epoxy: api2 ? ["bare2"] : ["bare1", "bare2"],
        libcurl: ["bare"],
      },
    };
  }

  if (engineId === "scramjet-v1") {
    const api2 = compareVersions(engineVersion, "1.1.0") >= 0;
    return {
      kind: "baremux",
      baremuxApi: api2 ? 2 : 1,
      clients: ["epoxy", "libcurl"],
      clientApis: {
        epoxy: api2 ? ["bare2"] : ["bare1", "bare2"],
        libcurl: ["bare"],
      },
    };
  }

  if (engineId === "scramjet-v2") {
    if (compareVersions(engineVersion, "2.0.67-alpha") < 0) {
      return { kind: "none", baremuxApi: null, clients: [], clientApis: { epoxy: [], libcurl: [] } };
    }
    return {
      kind: "direct",
      baremuxApi: null,
      clients: ["epoxy", "libcurl"],
      clientApis: { epoxy: ["proxy"], libcurl: ["proxy"] },
    };
  }

  return { kind: "none", baremuxApi: null, clients: [], clientApis: { epoxy: [], libcurl: [] } };
}

export async function loadTransportCatalog(): Promise<TransportCatalog | null> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      try {
        const response = await fetch(CATALOG_URL, { cache: "no-store" });
        if (!response.ok) return null;
        return (await response.json()) as TransportCatalog;
      } catch {
        return null;
      }
    })();
  }
  return catalogPromise;
}

export function versionsFor(
  catalog: TransportCatalog | null,
  client: TransportClient,
  apis: string[],
): TransportVersion[] {
  if (!catalog) return [];
  return catalog[client]
    .filter((entry) => entry.available && apis.includes(String(entry.api)))
    .sort((a, b) => compareVersions(a.version, b.version));
}

export function bareMuxVersions(
  catalog: TransportCatalog | null,
  api: 2,
): TransportVersion[] {
  if (!catalog) return [];
  return catalog.baremux.versions
    .filter((entry) => entry.available && Number(entry.api) === api)
    .sort((a, b) => compareVersions(a.version, b.version));
}

export function latestVersion(list: TransportVersion[]): string {
  return list.at(-1)?.version ?? "";
}

export function defaultChoice(
  plan: EngineTransportPlan,
  catalog: TransportCatalog | null,
): TransportChoice {
  if (plan.kind === "baremux") {
    const client: TransportClient = plan.clients.includes("epoxy")
      ? "epoxy"
      : "libcurl";
    return {
      mode: "baremux",
      baremuxVersion:
        plan.baremuxApi === 2
          ? latestVersion(bareMuxVersions(catalog, 2))
          : "",
      client,
      clientVersion: latestVersion(
        versionsFor(catalog, client, plan.clientApis[client]),
      ),
    };
  }

  if (plan.kind === "direct") {
    return {
      mode: "libcurl",
      baremuxVersion: "",
      client: "libcurl",
      clientVersion: latestVersion(
        versionsFor(catalog, "libcurl", plan.clientApis.libcurl),
      ),
    };
  }

  return { mode: "baremux", baremuxVersion: "", client: "epoxy", clientVersion: "" };
}

export function isChoiceCompatible(
  choice: TransportChoice,
  plan: EngineTransportPlan,
  catalog: TransportCatalog | null,
): boolean {
  if (plan.kind === "baremux") {
    if (choice.mode !== "baremux") return false;
    if (!plan.clients.includes(choice.client)) return false;
    const clients = versionsFor(
      catalog,
      choice.client,
      plan.clientApis[choice.client],
    );
    if (!clients.some((entry) => entry.version === choice.clientVersion)) {
      return false;
    }
    if (plan.baremuxApi === 2) {
      return bareMuxVersions(catalog, 2).some(
        (entry) => entry.version === choice.baremuxVersion,
      );
    }
    return true;
  }

  if (plan.kind === "direct") {
    if (choice.mode === "baremux") return false;
    const client = choice.mode;
    if (!plan.clients.includes(client)) return false;
    return versionsFor(catalog, client, plan.clientApis[client]).some(
      (entry) => entry.version === choice.clientVersion,
    );
  }

  return false;
}

export function transportUrl(client: TransportClient, version: string): string {
  return `/vendor/${client}/${version}/transport.mjs`;
}

/**
 * Load a file from `/vendor/`. Vite serves `/public` as-is and blocks plain
 * dynamic imports of it in dev, so the import runs through a hidden function.
 */
const loadVendorModule = new Function(
  "url",
  "return import(url)",
) as (url: string) => Promise<unknown>;

function broadcastTransport(wisp: string): void {
  const channel = new BroadcastChannel(BAREMUX_CHANNEL);
  channel.postMessage({
    type: "set",
    data: { name: SELECTED_TRANSPORT, config: [{ wisp }] },
  });
  channel.close();
}

/** bare-mux 2.x: set the chosen module on the page's SharedWorker connection. */
export async function connectBareMux2(
  wisp: string,
  choice: TransportChoice,
): Promise<void> {
  const version = choice.baremuxVersion;
  const page = `/vendor/baremux/${version}/page.mjs`;
  const module = (await loadVendorModule(page)) as {
    BareMuxConnection: new (worker: string) => {
      setTransport(module: string, args: unknown[]): Promise<void>;
    };
  };

  if (!module.BareMuxConnection) {
    throw new Error("The selected BareMux version did not load.");
  }

  // Do not cache this connection: unregistering a worker can restart the
  // bare-mux SharedWorker, and a restart loses the transport.
  const connection = new module.BareMuxConnection(
    `/vendor/baremux/${version}/worker.js`,
  );

  await withTimeout(
    connection.setTransport(
      transportUrl(choice.client, choice.clientVersion),
      [{ wisp }],
    ),
    15000,
    "The selected transport did not start. Try another version.",
  );
}

/**
 * bare-mux 1.x: the registered worker already imported the chosen transport
 * and exposed it as `SelectedTransport`. The page broadcasts that name and
 * bare-mux evaluates it inside the worker.
 */
export async function configureBareMux1(wisp: string): Promise<void> {
  broadcastTransport(wisp);
  // Give bare-mux 1.x time to construct the transport before the first fetch.
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/** Scramjet v2 takes a proxy-transports client directly. */
export async function createDirectTransport(
  wisp: string,
  choice: TransportChoice,
): Promise<unknown> {
  const module = (await loadVendorModule(
    transportUrl(choice.client, choice.clientVersion),
  )) as { default: new (options: { wisp: string }) => unknown };

  if (!module.default) {
    throw new Error("The selected transport did not load.");
  }
  return new module.default({ wisp });
}

/**
 * Exact combinations exercised in a browser with the local Wisp. Anything
 * else is allowed only when its API line matches, and the UI marks it
 * "not tested".
 */
type TestedPair = {
  engineId: string;
  versions: string[];
  mode: "baremux" | "epoxy" | "libcurl";
  /** Empty means the bare-mux 1.x manager bundled inside the engine. */
  baremux: string;
  client: TransportClient;
  clientVersions: string[];
};

const UV_30 = ["3.0.0", "3.0.1", "3.0.2"];
const UV_31 = ["3.1.0", "3.1.1", "3.1.2", "3.1.3", "3.1.4", "3.1.5"];
const UV_32 = [
  "3.2.0",
  "3.2.1",
  "3.2.2",
  "3.2.3",
  "3.2.4",
  "3.2.5",
  "3.2.6",
  "3.2.7",
  "3.2.8",
  "3.2.9",
  "3.2.10",
];
const SJ1_CLASSIC = ["1.0.0", "1.0.1", "1.0.2"];
const SJ2 = [
  "2.0.67-alpha",
  "2.0.67-alpha.1",
  "2.0.67-alpha.2",
  "2.1.0",
];

// Every selectable engine version was opened through example.com with the
// newest client in its line. Older client versions keep the same API but are
// marked "not tested" because they were not opened here.
const TESTED: TestedPair[] = [
  {
    engineId: "ultraviolet",
    versions: UV_32,
    mode: "baremux",
    baremux: "2.1.9",
    client: "epoxy",
    clientVersions: ["2.1.29"],
  },
  {
    engineId: "ultraviolet",
    versions: UV_32,
    mode: "baremux",
    baremux: "2.1.9",
    client: "libcurl",
    clientVersions: ["1.5.2"],
  },
  {
    engineId: "ultraviolet",
    versions: [...UV_30, ...UV_31],
    mode: "baremux",
    baremux: "",
    client: "epoxy",
    clientVersions: ["2.1.29"],
  },
  {
    engineId: "ultraviolet",
    versions: [...UV_30, ...UV_31],
    mode: "baremux",
    baremux: "",
    client: "libcurl",
    clientVersions: ["1.5.2"],
  },
  {
    engineId: "scramjet-v1",
    versions: ["1.1.0"],
    mode: "baremux",
    baremux: "2.1.9",
    client: "epoxy",
    clientVersions: ["2.1.29"],
  },
  {
    engineId: "scramjet-v1",
    versions: ["1.1.0"],
    mode: "baremux",
    baremux: "2.1.9",
    client: "libcurl",
    clientVersions: ["1.5.2"],
  },
  {
    engineId: "scramjet-v1",
    versions: SJ1_CLASSIC,
    mode: "baremux",
    baremux: "",
    client: "epoxy",
    clientVersions: ["2.1.29"],
  },
  {
    engineId: "scramjet-v1",
    versions: SJ1_CLASSIC,
    mode: "baremux",
    baremux: "",
    client: "libcurl",
    clientVersions: ["1.5.2"],
  },
  {
    engineId: "scramjet-v2",
    versions: SJ2,
    mode: "epoxy",
    baremux: "",
    client: "epoxy",
    clientVersions: ["3.0.2"],
  },
  {
    engineId: "scramjet-v2",
    versions: SJ2,
    mode: "libcurl",
    baremux: "",
    client: "libcurl",
    clientVersions: ["2.0.6"],
  },
];

export function isTestedPair(
  engineId: string,
  engineVersion: string,
  choice: TransportChoice,
): boolean {
  return TESTED.some(
    (pair) =>
      pair.engineId === engineId &&
      pair.versions.includes(engineVersion) &&
      pair.mode === choice.mode &&
      (choice.mode !== "baremux" ||
        choice.baremuxVersion === "" ||
        pair.baremux === choice.baremuxVersion) &&
      pair.client === choice.client &&
      pair.clientVersions.includes(choice.clientVersion),
  );
}
