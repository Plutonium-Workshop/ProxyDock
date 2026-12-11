import "./styles.css";
import { engines } from "./engines/registry";
import type { Engine, EngineSession } from "./engines/types";
import { checkWisp, normalizeTarget, normalizeWisp } from "./engines/urls";

const STORAGE_KEY = "proxydock.settings.v1";
const DEFAULT_WISP = "wss://wisp.plutoniumnet.work/";
const PUBLIC_WISP = "wss://wisp.mercurywork.shop/";

type VersionInfo = {
  version: string;
  available: boolean;
  note?: string | null;
};

type StatusMap = Record<string, VersionInfo[]>;

type SavedSettings = {
  engineId: string;
  version: string;
  wisp: string;
  remember: boolean;
};

type OverlayAction = {
  label: string;
  primary?: boolean;
  run: () => void;
};

function query<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const home = query<HTMLElement>("#home");
const proxyView = query<HTMLElement>("#proxy-view");
const engineList = query<HTMLElement>("#engine-list");
const proxyForm = query<HTMLFormElement>("#proxy-form");
const versionSelect = query<HTMLSelectElement>("#version-select");
const versionNote = query<HTMLElement>("#version-note");
const targetInput = query<HTMLInputElement>("#target-input");
const wispInput = query<HTMLInputElement>("#wisp-input");
const formError = query<HTMLElement>("#form-error");
const publicWispButton = query<HTMLButtonElement>("#public-wisp-btn");

const engineBadge = query<HTMLElement>("#engine-badge");
const backButton = query<HTMLButtonElement>("#back-btn");
const reloadButton = query<HTMLButtonElement>("#reload-btn");
const proxyUrlForm = query<HTMLFormElement>("#proxy-url-form");
const proxyUrlInput = query<HTMLInputElement>("#proxy-url");
const proxyFrame = query<HTMLIFrameElement>("#proxy-frame");

const overlay = query<HTMLElement>("#overlay");
const overlayTitle = query<HTMLElement>("#overlay-title");
const overlayDetail = query<HTMLElement>("#overlay-detail");
const overlayActions = query<HTMLElement>("#overlay-actions");
const spinner = query<HTMLElement>("#spinner");

const settingsButton = query<HTMLButtonElement>("#settings-btn");
const settingsDialog = query<HTMLDialogElement>("#settings-dialog");
const settingsForm = query<HTMLFormElement>("#settings-form");
const settingsEngine = query<HTMLSelectElement>("#settings-engine");
const settingsVersion = query<HTMLSelectElement>("#settings-version");
const settingsWisp = query<HTMLInputElement>("#settings-wisp");
const settingsRemember = query<HTMLInputElement>("#settings-remember");
const settingsClear = query<HTMLButtonElement>("#settings-clear");
const settingsClose = query<HTMLButtonElement>("#settings-close");
const settingsError = query<HTMLElement>("#settings-error");

let status: StatusMap = {};
let session: EngineSession | null = null;
let remember = true;
let runId = 0;
let slowLoadTimer: number | undefined;
let overlayHideOnLoad = false;

/* ------------------------------- storage ------------------------------- */

function readSaved(): SavedSettings | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSettings>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      engineId: typeof parsed.engineId === "string" ? parsed.engineId : "",
      version: typeof parsed.version === "string" ? parsed.version : "",
      wisp: typeof parsed.wisp === "string" ? parsed.wisp : "",
      remember: parsed.remember !== false,
    };
  } catch {
    return null;
  }
}

function writeSaved(value: SavedSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: settings just do not persist.
  }
}

function clearSaved(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do.
  }
}

/* ------------------------------ versions ------------------------------- */

function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const [main, pre] = value.split("-");
    const nums = main.split(".").map(Number);
    return { nums, pre: pre ?? "" };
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

function versionsOf(engineId: string): VersionInfo[] {
  return [...(status[engineId] ?? [])].sort((a, b) =>
    compareVersions(a.version, b.version),
  );
}

function latestAvailable(engineId: string): string {
  const list = versionsOf(engineId);
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].available) return list[i].version;
  }
  return "";
}

function pickVersion(engineId: string, candidate?: string): string {
  const list = versionsOf(engineId);
  if (
    candidate &&
    list.some((entry) => entry.version === candidate && entry.available)
  ) {
    return candidate;
  }
  return latestAvailable(engineId);
}

function isVersionAvailable(engineId: string, version: string): boolean {
  return versionsOf(engineId).some(
    (entry) => entry.version === version && entry.available,
  );
}

function pickEngineId(candidate?: string): string {
  const available = engines.filter(
    (engine) => latestAvailable(engine.id) !== "",
  );
  const match = available.find((engine) => engine.id === candidate);
  return (match ?? available[0] ?? engines[0])?.id ?? "";
}

/* -------------------------------- home --------------------------------- */

function escapeHtml(value: string): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => map[character] ?? character);
}

function renderVersionOptions(
  engineId: string,
  preferredVersion?: string,
): void {
  const list = versionsOf(engineId);
  versionSelect.replaceChildren();

  if (!list.length) {
    versionSelect.append(new Option("No builds available", ""));
    versionSelect.disabled = true;
    versionNote.textContent =
      "This engine has no builds. Run the build first, then reload.";
    return;
  }

  for (const info of [...list].reverse()) {
    const label =
      `v${info.version}` +
      (info.version === latestAvailable(engineId) ? " · latest" : "") +
      (info.available ? "" : " · unavailable");
    const option = new Option(label, info.version);
    option.disabled = !info.available;
    if (info.note) option.title = info.note;
    versionSelect.append(option);
  }

  versionSelect.value = pickVersion(engineId, preferredVersion);
  versionSelect.disabled = !latestAvailable(engineId);
  updateVersionNote();
}

function updateVersionNote(): void {
  const info = versionsOf(selectedEngineId()).find(
    (entry) => entry.version === versionSelect.value,
  );

  if (info?.note) {
    versionNote.textContent = info.note;
  } else if (!info) {
    versionNote.textContent =
      "No builds for this engine. Run the build first, then reload.";
  } else {
    versionNote.textContent = "Latest is selected by default.";
  }
}

function renderEngines(
  preferredId: string,
  preferredVersion?: string,
): void {
  engineList.innerHTML = engines
    .map((engine) => {
      const latest = latestAvailable(engine.id);
      const ok = latest !== "";
      const checked = ok && engine.id === preferredId;
      return `
        <label class="engine-card${ok ? "" : " is-missing"}">
          <input type="radio" name="engine" value="${engine.id}"
            ${checked ? "checked" : ""} ${ok ? "" : "disabled"} />
          <span class="engine-body">
            <span class="engine-head">
              <strong>${escapeHtml(engine.name)}</strong>
              <span class="engine-version">${
                ok ? `v${escapeHtml(latest)}` : "No builds"
              }</span>
            </span>
            <span class="engine-note">${
              ok ? escapeHtml(engine.summary) : "Engine files are not built."
            }</span>
          </span>
        </label>`;
    })
    .join("");

  renderVersionOptions(preferredId, preferredVersion);
}

function selectedEngineId(): string {
  const checked = engineList.querySelector<HTMLInputElement>(
    'input[name="engine"]:checked',
  );
  return checked?.value ?? pickEngineId();
}

function selectedVersion(): string {
  return versionSelect.value;
}

function persistCurrent(): void {
  if (!remember) return;
  writeSaved({
    engineId: selectedEngineId(),
    version: selectedVersion(),
    wisp: wispInput.value,
    remember: true,
  });
}

function showFormError(message: string): void {
  formError.textContent = message;
  formError.hidden = false;
}

function hideFormError(): void {
  formError.hidden = true;
}

/* ------------------------------- overlay ------------------------------- */

function setOverlay(options: {
  title: string;
  detail?: string;
  busy: boolean;
  hideOnLoad?: boolean;
  actions?: OverlayAction[];
}): void {
  overlayTitle.textContent = options.title;
  overlayDetail.textContent = options.detail ?? "";
  overlayDetail.hidden = !options.detail;
  spinner.hidden = !options.busy;
  overlayHideOnLoad = options.hideOnLoad ?? options.busy;

  overlayActions.replaceChildren(
    ...(options.actions ?? []).map((action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = action.primary
        ? "primary-button small"
        : "ghost-button";
      button.textContent = action.label;
      button.addEventListener("click", action.run);
      return button;
    }),
  );

  overlay.hidden = false;
}

function hideOverlay(): void {
  overlay.hidden = true;
  overlayHideOnLoad = false;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/* ------------------------------ proxy view ----------------------------- */

function armSlowLoadHint(): void {
  clearTimeout(slowLoadTimer);
  slowLoadTimer = window.setTimeout(() => {
    if (!overlayHideOnLoad) return;
    setOverlay({
      title: "Still loading…",
      detail: "The site or the Wisp server is slow. Wait a moment, or reload.",
      busy: false,
      hideOnLoad: true,
      actions: [
        { label: "Reload", primary: true, run: runReload },
        { label: "Back to home", run: goHome },
      ],
    });
  }, 30000);
}

async function openProxy(
  engine: Engine,
  version: string,
  target: string,
  wisp: string,
): Promise<void> {
  const id = ++runId;

  session = null;

  home.hidden = true;
  proxyView.hidden = false;
  engineBadge.textContent = `${engine.name} · v${version}`;
  proxyUrlInput.value = target;
  document.title = `${engine.name} ${version} — ProxyDock`;
  proxyFrame.src = "about:blank";

  setOverlay({
    title: `Starting ${engine.name} ${version}`,
    detail: "Checking your Wisp server…",
    busy: true,
  });

  try {
    await checkWisp(wisp);
  } catch (error) {
    if (id !== runId) return;
    setOverlay({
      title: "The Wisp server did not answer.",
      detail: messageOf(error),
      busy: false,
      actions: [
        {
          label: "Try again",
          primary: true,
          run: () => void openProxy(engine, version, target, wisp),
        },
        { label: "Back to home", run: goHome },
      ],
    });
    return;
  }

  if (id !== runId) return;

  // Save only after the Wisp has answered, so a typo does not stick.
  if (remember) {
    writeSaved({ engineId: engine.id, version, wisp, remember: true });
  }

  setOverlay({
    title: `Loading ${hostOf(target)}`,
    detail: "The page loads through your Wisp server.",
    busy: true,
  });
  armSlowLoadHint();

  try {
    const opened = await engine.open({
      target,
      wisp,
      iframe: proxyFrame,
      version,
    });
    if (id !== runId) {
      opened.destroy();
      return;
    }
    session = opened;
  } catch (error) {
    if (id !== runId) return;
    clearTimeout(slowLoadTimer);
    setOverlay({
      title: `Could not start ${engine.name} ${version}`,
      detail: messageOf(error),
      busy: false,
      actions: [
        {
          label: "Try again",
          primary: true,
          run: () => void openProxy(engine, version, target, wisp),
        },
        { label: "Back to home", run: goHome },
      ],
    });
  }
}

function goHome(): void {
  runId += 1;
  clearTimeout(slowLoadTimer);

  session?.destroy();
  session = null;

  hideOverlay();
  proxyFrame.src = "about:blank";
  proxyView.hidden = true;
  home.hidden = false;
  document.title = "ProxyDock";
  hideFormError();
  targetInput.focus();
}

function runReload(): void {
  if (!session) return;
  setOverlay({ title: "Reloading…", busy: true });
  try {
    session.reload();
    armSlowLoadHint();
  } catch (error) {
    setOverlay({
      title: "Reload failed",
      detail: messageOf(error),
      busy: false,
      actions: [{ label: "Back to home", primary: true, run: goHome }],
    });
  }
}

function navigateInProxy(raw: string): void {
  if (!session) {
    setOverlay({
      title: "The engine is not running.",
      detail: "Go back home and start it again.",
      busy: false,
      actions: [{ label: "Back to home", primary: true, run: goHome }],
    });
    return;
  }

  let target: string;
  try {
    target = normalizeTarget(raw);
  } catch (error) {
    setOverlay({
      title: "That URL is not valid.",
      detail: messageOf(error),
      busy: false,
      actions: [{ label: "Back to page", primary: true, run: hideOverlay }],
    });
    return;
  }

  proxyUrlInput.value = target;
  setOverlay({
    title: `Loading ${hostOf(target)}`,
    detail: "The page loads through your Wisp server.",
    busy: true,
  });

  try {
    session.navigate(target);
    armSlowLoadHint();
  } catch (error) {
    setOverlay({
      title: "Could not load that URL.",
      detail: messageOf(error),
      busy: false,
      actions: [{ label: "Back to page", primary: true, run: hideOverlay }],
    });
  }
}

/* ------------------------------- settings ------------------------------ */

function renderSettingsVersions(engineId: string, preferred?: string): void {
  const list = versionsOf(engineId);
  settingsVersion.replaceChildren();

  if (!list.length) {
    settingsVersion.append(new Option("No builds available", ""));
    settingsVersion.disabled = true;
    return;
  }

  for (const info of [...list].reverse()) {
    const option = new Option(
      `v${info.version}` + (info.available ? "" : " · unavailable"),
      info.version,
    );
    option.disabled = !info.available;
    if (info.note) option.title = info.note;
    settingsVersion.append(option);
  }

  settingsVersion.value = pickVersion(engineId, preferred);
  settingsVersion.disabled = !latestAvailable(engineId);
}

function openSettings(): void {
  settingsEngine.innerHTML = engines
    .map((engine) => {
      const ok = latestAvailable(engine.id) !== "";
      return `<option value="${engine.id}" ${ok ? "" : "disabled"}>${escapeHtml(
        engine.name,
      )}${ok ? "" : " — no builds"}</option>`;
    })
    .join("");
  settingsEngine.value = selectedEngineId();
  renderSettingsVersions(settingsEngine.value, selectedVersion());
  settingsWisp.value = wispInput.value;
  settingsRemember.checked = remember;
  settingsError.hidden = true;
  settingsDialog.showModal();
}

function saveSettings(): void {
  const engineId = settingsEngine.value;
  const version = settingsVersion.value;

  if (!isVersionAvailable(engineId, version)) {
    settingsError.textContent = "Choose an engine version that is available.";
    settingsError.hidden = false;
    return;
  }

  let wisp: string;
  try {
    wisp = normalizeWisp(settingsWisp.value || DEFAULT_WISP);
  } catch (error) {
    settingsError.textContent = messageOf(error);
    settingsError.hidden = false;
    return;
  }

  remember = settingsRemember.checked;
  if (remember) {
    writeSaved({ engineId, version, wisp, remember: true });
  } else {
    clearSaved();
  }

  wispInput.value = wisp;
  renderEngines(engineId, version);
  settingsDialog.close();
}

/* --------------------------------- init -------------------------------- */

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

async function init(): Promise<void> {
  const saved = readSaved();
  remember = saved?.remember ?? true;

  await loadStatus();

  const engineId = pickEngineId(saved?.engineId);
  renderEngines(engineId, saved?.version);
  targetInput.value = "";
  wispInput.value = saved?.wisp?.trim() ? saved.wisp : DEFAULT_WISP;
  clearTimeout(slowLoadTimer);

  if (!latestAvailable(engineId)) {
    showFormError(
      "No engine builds were found. Run `npm run build` first, then reload.",
    );
  }
}

/* ------------------------------- events -------------------------------- */

proxyForm.addEventListener("submit", (event) => {
  event.preventDefault();
  hideFormError();

  const engine = engines.find((item) => item.id === selectedEngineId());
  if (!engine || latestAvailable(engine.id) === "") {
    showFormError("No proxy engine is available. Run the build first.");
    return;
  }

  const version = selectedVersion();
  if (!isVersionAvailable(engine.id, version)) {
    showFormError("That engine version is not available. Choose another one.");
    return;
  }

  let target: string;
  let wisp: string;
  try {
    target = normalizeTarget(targetInput.value);
    wisp = normalizeWisp(wispInput.value || DEFAULT_WISP);
  } catch (error) {
    showFormError(messageOf(error));
    return;
  }

  targetInput.value = target;
  wispInput.value = wisp;

  void openProxy(engine, version, target, wisp);
});

engineList.addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  if (input.name !== "engine") return;
  hideFormError();
  renderVersionOptions(input.value);
  persistCurrent();
});

versionSelect.addEventListener("change", () => {
  updateVersionNote();
  persistCurrent();
});

publicWispButton.addEventListener("click", () => {
  wispInput.value = PUBLIC_WISP;
  wispInput.focus();
});

backButton.addEventListener("click", goHome);
reloadButton.addEventListener("click", runReload);

proxyUrlForm.addEventListener("submit", (event) => {
  event.preventDefault();
  navigateInProxy(proxyUrlInput.value);
});

proxyFrame.addEventListener("load", () => {
  if (proxyFrame.src === "about:blank") return;
  if (!overlayHideOnLoad) return;
  hideOverlay();
});

settingsButton.addEventListener("click", openSettings);
settingsClose.addEventListener("click", () => settingsDialog.close());

settingsEngine.addEventListener("change", () => {
  renderSettingsVersions(settingsEngine.value);
});

settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  saveSettings();
});

settingsClear.addEventListener("click", () => {
  clearSaved();
  remember = true;
  settingsRemember.checked = true;
  settingsWisp.value = DEFAULT_WISP;
  wispInput.value = DEFAULT_WISP;
  renderEngines(pickEngineId());
  settingsDialog.close();
});

void init().catch((error: unknown) => {
  showFormError(`ProxyDock did not start: ${messageOf(error)}`);
});
