import "./styles.css";
import { engines } from "./engines/registry";
import type {
  EngineSession,
  TransportChoice,
  TransportClient,
} from "./engines/types";
import {
  bareMuxVersions,
  defaultChoice,
  loadTransportCatalog,
  planFor,
  versionsFor,
  type EngineTransportPlan,
  type TransportCatalog,
  type TransportVersion,
} from "./engines/transports";
import { checkWisp, normalizeTarget, normalizeWisp } from "./engines/urls";

function query<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

const flow = query<HTMLElement>("#flow");
const proxyList = query<HTMLOListElement>("#proxy-list");
const versionStep = query<HTMLElement>("#version-step");
const versionTitle = query<HTMLElement>("#version-title");
const versionList = query<HTMLElement>("#version-list");
const versionForm = query<HTMLFormElement>("#version-form");
const versionInput = query<HTMLInputElement>("#version-input");
const versionError = query<HTMLElement>("#version-error");
const transportStep = query<HTMLElement>("#transport-step");
const transportTitle = query<HTMLElement>("#transport-title");
const transportList = query<HTMLOListElement>("#transport-list");
const transportVersionStep = query<HTMLElement>("#transport-version-step");
const transportVersionTitle = query<HTMLElement>("#transport-version-title");
const transportVersionList = query<HTMLElement>("#transport-version-list");
const transportVersionForm = query<HTMLFormElement>("#transport-version-form");
const transportVersionInput = query<HTMLInputElement>("#transport-version-input");
const transportVersionError = query<HTMLElement>("#transport-version-error");
const wispStep = query<HTMLElement>("#wisp-step");
const wispForm = query<HTMLFormElement>("#wisp-form");
const wispInput = query<HTMLInputElement>("#wisp-input");
const wispError = query<HTMLElement>("#wisp-error");
const urlStep = query<HTMLElement>("#url-step");
const urlForm = query<HTMLFormElement>("#url-form");
const urlInput = query<HTMLInputElement>("#url-input");
const urlError = query<HTMLElement>("#url-error");
const doneStep = query<HTMLElement>("#done-step");
const setupLink = query<HTMLAnchorElement>("#setup-link");
const home = query<HTMLElement>("#home");
const proxyView = query<HTMLElement>("#proxy-view");
const proxyFrame = query<HTMLIFrameElement>("#proxy-frame");
const overlay = query<HTMLElement>("#overlay");
const overlayTitle = query<HTMLElement>("#overlay-title");
const overlayConfig = query<HTMLElement>("#overlay-config");
const overlayDetail = query<HTMLElement>("#overlay-detail");
const overlayActions = query<HTMLElement>("#overlay-actions");
const loadingBar = query<HTMLElement>("#loading-bar");

type VersionInfo = { version: string; available: boolean; note?: string | null };

let status: Record<string, VersionInfo[]> = {};
let catalog: TransportCatalog | null = null;
let selectedEngineId = "";
let selectedVersion = "";
let plan: EngineTransportPlan | null = null;
let selectedTransport = "";
let selectedTransportVersion = "";
let selectedWisp = "";
let selectedUrl = "";
let session: EngineSession | null = null;

/* ------------------------------- versions ------------------------------ */

async function loadStatus(): Promise<void> {
  try {
    const response = await fetch("/engines/status.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as Record<
      string,
      { versions?: VersionInfo[] }
    >;
    for (const [id, value] of Object.entries(data)) {
      status[id] = Array.isArray(value.versions) ? value.versions : [];
    }
  } catch {
    status = {};
  }
}

/** Newest first, and only the builds this copy can run. */
function builtVersions(): VersionInfo[] {
  return (status[selectedEngineId] ?? [])
    .filter((info) => info.available)
    .reverse();
}

function renderVersions(): void {
  versionError.hidden = true;

  if (!selectedEngineId) {
    versionStep.hidden = true;
    versionList.replaceChildren();
    return;
  }

  const engine = engines.find((item) => item.id === selectedEngineId);
  versionStep.hidden = false;
  versionTitle.textContent = `${engine?.name ?? "This proxy"}: type a version, then press Enter.`;

  const versions = builtVersions();
  versionList.replaceChildren(
    ...versions.map((info) => {
      const item = document.createElement("span");
      item.className = "version-item";
      if (info.version === selectedVersion) item.classList.add("is-selected");
      item.textContent = info.version;
      return item;
    }),
  );

  if (!versions.length) {
    versionList.textContent = "No builds found. Run the build first.";
  }
}

function chooseVersion(raw: string): void {
  const typed = raw.trim().replace(/^v/i, "");
  if (!typed) return;

  const match = builtVersions().find(
    (info) => info.version.toLowerCase() === typed.toLowerCase(),
  );

  if (!match) {
    versionError.textContent = `No built version matches "${typed}".`;
    versionError.hidden = false;
    return;
  }

  selectedVersion = match.version;
  versionInput.value = "";
  versionInput.blur();
  plan = planFor(selectedEngineId, selectedVersion);
  selectedTransport = "";
  selectedTransportVersion = "";
  renderAll();
  cueScroll();
}

/* -------------------------------- proxies ------------------------------ */

function renderProxies(): void {
  proxyList.replaceChildren(
    ...engines.map((engine, index) => {
      const item = document.createElement("li");
      item.className = "proxy-option";
      if (engine.id === selectedEngineId) item.classList.add("is-selected");

      const key = document.createElement("span");
      key.className = "proxy-key";
      key.textContent = String(index + 1);

      const name = document.createElement("span");
      name.className = "proxy-name";
      name.textContent = engine.name;

      item.append(key, name);
      return item;
    }),
  );
}

function selectProxy(index: number): void {
  const engine = engines[index];
  if (!engine) return;
  if (engine.id !== selectedEngineId) {
    selectedVersion = "";
    selectedTransport = "";
    selectedTransportVersion = "";
    plan = null;
  }
  selectedEngineId = engine.id;
  renderAll();
  cueScroll();
  versionInput.focus();
}

/* ------------------------------ transports ----------------------------- */

type TransportOption = { id: string; label: string };

/** Only the transports the chosen engine version can use. */
function transportOptions(): TransportOption[] {
  if (!plan) return [];
  if (plan.kind === "baremux") return [{ id: "baremux", label: "BareMux" }];
  if (plan.kind === "direct") {
    return plan.clients.map((client) => ({
      id: client,
      label: client === "epoxy" ? "Epoxy" : "Libcurl",
    }));
  }
  return [];
}

function renderTransports(): void {
  const options = transportOptions();
  if (!options.length) {
    transportStep.hidden = true;
    transportList.replaceChildren();
    return;
  }

  transportStep.hidden = false;
  transportTitle.textContent = "Select a transport.";
  transportList.replaceChildren(
    ...options.map((option, index) => {
      const item = document.createElement("li");
      item.className = "proxy-option";
      if (option.id === selectedTransport) item.classList.add("is-selected");

      const key = document.createElement("span");
      key.className = "proxy-key";
      key.textContent = String(index + 1);

      const name = document.createElement("span");
      name.className = "proxy-name";
      name.textContent = option.label;

      item.append(key, name);
      return item;
    }),
  );
}

/* -------------------------- transport versions ------------------------- */

function transportName(): string {
  if (selectedTransport === "baremux") return "BareMux";
  return selectedTransport === "epoxy" ? "Epoxy" : "Libcurl";
}

/** BareMux 1.x ships inside the engine, so it has no version of its own. */
function baremuxIsBundled(): boolean {
  return selectedTransport === "baremux" && plan?.baremuxApi === 1;
}

function transportVersions(): TransportVersion[] {
  if (!plan || !selectedTransport) return [];
  if (selectedTransport === "baremux") {
    return plan.baremuxApi === 2
      ? bareMuxVersions(catalog, 2).slice().reverse()
      : [];
  }
  const client = selectedTransport as TransportClient;
  return versionsFor(catalog, client, plan.clientApis[client]).slice().reverse();
}

function renderTransportVersions(): void {
  transportVersionError.hidden = true;

  if (!plan || !selectedTransport) {
    transportVersionStep.hidden = true;
    transportVersionList.replaceChildren();
    return;
  }

  transportVersionStep.hidden = false;

  if (baremuxIsBundled()) {
    transportVersionTitle.textContent =
      "BareMux 1.x is built into this engine, so there is no version to pick.";
    transportVersionList.replaceChildren();
    transportVersionList.hidden = true;
    transportVersionForm.hidden = true;
    return;
  }

  transportVersionList.hidden = false;
  transportVersionForm.hidden = false;
  transportVersionTitle.textContent = `${transportName()}: type a version, then press Enter.`;

  const versions = transportVersions();
  transportVersionList.replaceChildren(
    ...versions.map((info) => {
      const item = document.createElement("span");
      item.className = "version-item";
      if (info.version === selectedTransportVersion) {
        item.classList.add("is-selected");
      }
      item.textContent = info.version;
      return item;
    }),
  );

  if (!versions.length) {
    transportVersionList.textContent = "No builds found. Run the build first.";
  }
}

function chooseTransportVersion(raw: string): void {
  const typed = raw.trim().replace(/^v/i, "");
  if (!typed) return;

  const match = transportVersions().find(
    (info) => info.version.toLowerCase() === typed.toLowerCase(),
  );

  if (!match) {
    transportVersionError.textContent = `No built version matches "${typed}".`;
    transportVersionError.hidden = false;
    return;
  }

  selectedTransportVersion = match.version;
  transportVersionInput.value = "";
  renderAll();
  cueScroll();
  if (!wispStep.hidden) focusWisp();
}

/* ----------------------------- wisp and url ---------------------------- */

/** True once the transport choice is complete. */
function transportReady(): boolean {
  if (!plan || !selectedTransport) return false;
  return baremuxIsBundled() || Boolean(selectedTransportVersion);
}

function focusWisp(): void {
  wispInput.focus();
  wispInput.setSelectionRange(wispInput.value.length, wispInput.value.length);
}

function renderWisp(): void {
  wispError.hidden = true;

  if (!transportReady()) {
    wispStep.hidden = true;
    return;
  }

  wispStep.hidden = false;
  if (!wispInput.value.trim()) wispInput.value = "wss://";
}

function renderUrl(): void {
  urlError.hidden = true;
  urlStep.hidden = !(transportReady() && Boolean(selectedWisp));
}

function chooseWisp(raw: string): void {
  wispError.hidden = true;

  let value: string;
  try {
    value = normalizeWisp(raw);
  } catch (error) {
    wispError.textContent = messageOf(error);
    wispError.hidden = false;
    return;
  }

  selectedWisp = value;
  wispInput.value = value;
  wispInput.blur();
  renderAll();
  cueScroll();
  if (!urlStep.hidden) urlInput.focus();
}

function chooseUrl(raw: string): void {
  urlError.hidden = true;

  let value: string;
  try {
    value = normalizeTarget(raw);
  } catch (error) {
    urlError.textContent = messageOf(error);
    urlError.hidden = false;
    return;
  }

  selectedUrl = value;
  urlInput.value = value;
  urlInput.blur();
  renderAll();
  cueScroll();
}

/* -------------------------------- result ------------------------------- */

function ready(): boolean {
  return (
    transportReady() && Boolean(selectedWisp) && Boolean(selectedUrl)
  );
}

/** The whole setup, encoded into one shareable link. */
function setupLinkUrl(): string {
  const params = new URLSearchParams({
    engine: selectedEngineId,
    version: selectedVersion,
    transport: selectedTransport,
    transportVersion: selectedTransportVersion,
    wisp: selectedWisp,
    url: selectedUrl,
  });
  return `${location.origin}${location.pathname}#${params.toString()}`;
}

function renderDone(): void {
  if (!ready()) {
    doneStep.hidden = true;
    return;
  }

  doneStep.hidden = false;
  const link = setupLinkUrl();
  setupLink.href = link;
  setupLink.textContent = link;
}

function renderAll(): void {
  renderProxies();
  renderVersions();
  renderTransports();
  renderTransportVersions();
  renderWisp();
  renderUrl();
  renderDone();
}

/** Keep the newest step in view inside the scrolling area. */
function cueScroll(): void {
  requestAnimationFrame(() => {
    flow.scrollTo({ top: flow.scrollHeight, behavior: "smooth" });
  });
}

function restart(): void {
  selectedEngineId = "";
  selectedVersion = "";
  plan = null;
  selectedTransport = "";
  selectedTransportVersion = "";
  selectedWisp = "";
  selectedUrl = "";

  versionInput.value = "";
  transportVersionInput.value = "";
  wispInput.value = "wss://";
  urlInput.value = "";

  for (const error of [versionError, transportVersionError, wispError, urlError]) {
    error.hidden = true;
  }

  history.replaceState(null, "", location.pathname + location.search);
  renderAll();
  flow.scrollTo({ top: 0, behavior: "smooth" });
}

/* -------------------------------- steps -------------------------------- */

/** Escape clears the last choice, so the flow is never a dead end. */
function stepBack(): void {
  versionError.hidden = true;

  if (selectedUrl) {
    selectedUrl = "";
    urlInput.value = "";
    renderAll();
    cueScroll();
    return;
  }

  if (!urlStep.hidden) {
    selectedWisp = "";
    wispInput.value = "wss://";
    renderAll();
    focusWisp();
    return;
  }

  if (selectedTransportVersion) {
    selectedTransportVersion = "";
    transportVersionInput.value = "";
    renderAll();
    cueScroll();
    return;
  }

  if (selectedTransport) {
    selectedTransport = "";
    renderAll();
    cueScroll();
    return;
  }

  if (selectedVersion) {
    selectedVersion = "";
    plan = null;
    versionInput.value = "";
    renderAll();
    versionInput.blur();
    cueScroll();
    return;
  }

  if (selectedEngineId) {
    selectedEngineId = "";
    renderAll();
    cueScroll();
  }
}

document.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;

  if (event.key === "Escape") {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (!proxyView.hidden) closeProxy();
    else stepBack();
    return;
  }

  if (event.target instanceof HTMLInputElement) return;
  if (!proxyView.hidden) return;

  if (event.key === "Enter") {
    if (doneStep.hidden) return;
    event.preventDefault();
    void openSetup();
    return;
  }

  if (event.key === " ") {
    if (doneStep.hidden) return;
    event.preventDefault();
    restart();
    return;
  }

  const digit = Number(event.key);
  if (!Number.isInteger(digit)) return;

  // While no transport is chosen, the number keys pick one. After that they
  // pick a proxy again, so the flow never traps you in one step.
  const options = selectedTransport ? [] : transportOptions();
  if (options.length) {
    const option = options[digit - 1];
    if (!option) return;
    event.preventDefault();
    selectedTransport = option.id;
    selectedTransportVersion = "";
    renderAll();
    cueScroll();
    if (!transportVersionForm.hidden) transportVersionInput.focus();
    return;
  }

  if (digit < 1 || digit > engines.length) return;
  event.preventDefault();
  selectProxy(digit - 1);
});

versionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  chooseVersion(versionInput.value);
});

transportVersionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  chooseTransportVersion(transportVersionInput.value);
});

wispForm.addEventListener("submit", (event) => {
  event.preventDefault();
  chooseWisp(wispInput.value);
});

urlForm.addEventListener("submit", (event) => {
  event.preventDefault();
  chooseUrl(urlInput.value);
});

proxyFrame.addEventListener("load", () => {
  if (proxyFrame.src === "about:blank" || !session) return;
  hideOverlay();
  try {
    const title = proxyFrame.contentDocument?.title.trim();
    if (title) document.title = title;
  } catch {
    // A frame that cannot be read keeps the engine title.
  }
});

/* ------------------------------ open site ------------------------------ */

const DASH_COUNT = 10;
const dashes = Array.from({ length: DASH_COUNT }, () => {
  const dash = document.createElement("span");
  dash.className = "dash";
  dash.textContent = "-";
  return dash;
});
loadingBar.replaceChildren(...dashes);

let dashTimer: number | undefined;
let dashStep = 0;
let dashDir = 1;

/** One dash is lit and runs to each end of the row, then back. */
function startDashes(): void {
  stopDashes();
  dashStep = 0;
  dashDir = 1;
  dashes[0].classList.add("on");
  dashTimer = window.setInterval(() => {
    dashes[dashStep].classList.remove("on");
    if (dashStep + dashDir < 0 || dashStep + dashDir > DASH_COUNT - 1) {
      dashDir = -dashDir;
    }
    dashStep += dashDir;
    dashes[dashStep].classList.add("on");
  }, 90);
}

function stopDashes(): void {
  window.clearInterval(dashTimer);
  dashTimer = undefined;
  for (const dash of dashes) dash.classList.remove("on");
}

type OverlayAction = { label: string; run: () => void };

function showOverlay(options: {
  title: string;
  rows?: Array<[string, string]>;
  detail?: string;
  busy: boolean;
  actions?: OverlayAction[];
}): void {
  overlayTitle.textContent = options.title;
  overlayDetail.textContent = options.detail ?? "";
  overlayDetail.hidden = !options.detail;

  overlayConfig.replaceChildren(
    ...(options.rows ?? []).flatMap(([label, value]) => {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      return [term, description];
    }),
  );
  overlayConfig.hidden = !options.rows?.length;

  overlayActions.replaceChildren(
    ...(options.actions ?? []).map((action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghost-button";
      button.textContent = action.label;
      button.addEventListener("click", action.run);
      return button;
    }),
  );

  loadingBar.hidden = !options.busy;
  if (options.busy) startDashes();
  else stopDashes();

  overlay.hidden = false;
}

function hideOverlay(): void {
  overlay.hidden = true;
  stopDashes();
}

/** The transport choice that matches the wizard, for the engine to use. */
function currentChoice(): TransportChoice | null {
  if (!plan) return null;

  if (selectedTransport === "baremux") {
    const fallback = defaultChoice(plan, catalog);
    return {
      mode: "baremux",
      baremuxVersion: selectedTransportVersion,
      client: fallback.client,
      clientVersion: fallback.clientVersion,
    };
  }

  if (selectedTransport === "epoxy" || selectedTransport === "libcurl") {
    return {
      mode: selectedTransport,
      baremuxVersion: "",
      client: selectedTransport,
      clientVersion: selectedTransportVersion,
    };
  }

  return null;
}

function choiceLabel(choice: TransportChoice): string {
  const client = choice.client === "epoxy" ? "Epoxy" : "Libcurl";
  if (choice.mode === "baremux") {
    const manager = choice.baremuxVersion
      ? `BareMux ${choice.baremuxVersion}`
      : "BareMux 1.x";
    return `${manager} + ${client} ${choice.clientVersion}`;
  }
  return `${client} ${choice.clientVersion}`;
}

async function openSetup(): Promise<void> {
  const engine = engines.find((item) => item.id === selectedEngineId);
  const choice = currentChoice();
  if (!engine || !choice || !ready()) return;

  home.hidden = true;
  proxyView.hidden = false;
  proxyFrame.src = "about:blank";
  document.title = "Loading…";

  const rows: Array<[string, string]> = [
    ["Proxy", `${engine.name} ${selectedVersion}`],
    ["Transport", choiceLabel(choice)],
    ["Website", selectedUrl],
    ["Wisp", selectedWisp],
  ];

  showOverlay({
    title: "Loading",
    rows,
    detail: "Checking the Wisp server…",
    busy: true,
  });

  try {
    await checkWisp(selectedWisp);
  } catch (error) {
    showOverlay({
      title: "The Wisp server did not answer.",
      rows,
      detail: messageOf(error),
      busy: false,
      actions: [{ label: "Back to setup", run: closeProxy }],
    });
    return;
  }

  if (proxyView.hidden) return;

  try {
    showOverlay({
      title: "Loading",
      rows,
      detail: "Starting the engine…",
      busy: true,
    });

    session = await engine.open({
      target: selectedUrl,
      wisp: selectedWisp,
      iframe: proxyFrame,
      version: selectedVersion,
      transport: choice,
    });
  } catch (error) {
    session = null;
    showOverlay({
      title: `Could not start ${engine.name} ${selectedVersion}`,
      rows,
      detail: messageOf(error),
      busy: false,
      actions: [{ label: "Back to setup", run: closeProxy }],
    });
  }
}

function closeProxy(): void {
  session?.destroy();
  session = null;
  hideOverlay();
  proxyFrame.src = "about:blank";
  proxyView.hidden = true;
  home.hidden = false;
  document.title = "ProxyDock";
}

/* --------------------------- link on load ------------------------------ */

/** Fill the flow from a link, so a shared setup opens fully chosen. */
function applyHash(): boolean {
  const raw = location.hash.replace(/^#/, "");
  if (!raw) return false;

  const params = new URLSearchParams(raw);
  const engineId = params.get("engine") ?? "";
  const version = params.get("version") ?? "";
  const transport = params.get("transport") ?? "";
  const transportVersion = params.get("transportVersion") ?? "";
  const wisp = params.get("wisp") ?? "";
  const url = params.get("url") ?? "";

  if (!engines.some((engine) => engine.id === engineId)) return false;
  if (!builtVersionsFor(engineId).some((info) => info.version === version)) {
    return false;
  }

  selectedEngineId = engineId;
  selectedVersion = version;
  plan = planFor(engineId, version);

  const options = transportOptions();
  if (!options.some((option) => option.id === transport)) return false;
  selectedTransport = transport;
  selectedTransportVersion = "";

  if (!baremuxIsBundled()) {
    if (!transportVersions().some((info) => info.version === transportVersion)) {
      return false;
    }
    selectedTransportVersion = transportVersion;
  }

  try {
    selectedWisp = normalizeWisp(wisp);
    selectedUrl = normalizeTarget(url);
  } catch {
    return false;
  }

  wispInput.value = selectedWisp;
  urlInput.value = selectedUrl;
  return true;
}

function builtVersionsFor(engineId: string): VersionInfo[] {
  return (status[engineId] ?? []).filter((info) => info.available);
}

window.addEventListener("hashchange", () => {
  if (!applyHash()) return;
  renderAll();
  void openSetup();
});

void (async () => {
  catalog = await loadTransportCatalog();
  await loadStatus();

  // A link carries the whole setup, so it starts the proxy straight away.
  if (applyHash()) {
    renderAll();
    void openSetup();
    return;
  }

  renderAll();
})();
