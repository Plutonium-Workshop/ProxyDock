export type TransportMode = "baremux" | "epoxy" | "libcurl";
export type TransportClient = "epoxy" | "libcurl";

export type TransportChoice = {
  mode: TransportMode;
  /** Only used by the BareMux path with a 2.x manager. */
  baremuxVersion: string;
  /** The transport client. For direct engines this equals `mode`. */
  client: TransportClient;
  clientVersion: string;
};

/** Contract every engine in src/engines/defs must satisfy. */
export type EngineOpenInput = {
  /** Fully validated http(s) URL. */
  target: string;
  /** Fully validated ws(s) Wisp URL. */
  wisp: string;
  /** The iframe the engine controls. It is already attached and blank. */
  iframe: HTMLIFrameElement;
  /** One of the versions listed in /engines/status.json. */
  version: string;
  /** The selected transport stack and versions. */
  transport: TransportChoice;
};

export type EngineSession = {
  /** Load another URL with the same engine and service worker. */
  navigate(url: string): void;
  reload(): void;
  /** Called when the user leaves the proxy view. */
  destroy(): void;
};

export type Engine = {
  id: string;
  name: string;
  /** One short line shown on the engine card. */
  summary: string;
  /** Sort order on the home screen. */
  order: number;
  /**
   * Register this engine's service worker, start its transport, and point
   * the iframe at `target`. Throw a short Error on failure.
   */
  open(input: EngineOpenInput): Promise<EngineSession>;
};
