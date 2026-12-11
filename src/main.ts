import "./styles.css";
import { engines } from "./engines/registry";
import type { Engine, EngineSession } from "./engines/types";
import { checkWisp, normalizeTarget, normalizeWisp } from "./engines/urls";

const STORAGE_KEY = "proxydock.settings.v1";
const DEFAULT_WISP = "wss://wisp.plutoniumnet.work/";
const PUBLIC_WISP = "wss://wisp.mercurywork.shop/";

type SavedSettings = {
  engineId: string;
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
const settingsWisp = query<HTMLInputElement>("#settings-wisp");
const settingsRemember = query<HTMLInputElement>("#settings-remember");
const settingsClear = query<HTMLButtonElement>("#settings-clear");
const settingsClose = query<HTMLButtonElement>("#settings-close");
const settingsError = query<HTMLElement>("#settings-error");

let availability: Record<string, boolean> = {};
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

function pickEngineId(candidate?: string): string {
  const available = engines.filter((engine) => availability[engine.id] !== false);
  const match = available.find((engine) => engine.id === candidate);
  return (match ?? available[0] ?? engines[0])?.id ?? "";
}

function renderEngines(preferredId: string): void {
  engineList.innerHTML = engines
    .map((engine) => {
      const ok = availability[engine.id] !== false;
      const checked = ok && engine.id === preferredId;
      return `
        <label class="engine-card${ok ? "" : " is-missing"}">
          <input type="radio" name="engine" value="${engine.id}"
            ${checked ? "checked" : ""} ${ok ? "" : "disabled"} />
          <span class="engine-body">
            <span class="engine-head">
              <strong>${escapeHtml(engine.name)}</strong>
              <span class="engine-version">v${escapeHtml(engine.version)}</span>
            </span>
            <span class="engine-note">${
              ok ? escapeHtml(engine.summary) : "Not available yet"
            }</span>
          </span>
        </label>`;
    })
    .join("");
}

function selectedEngineId(): string {
  const checked = engineList.querySelector<HTMLInputElement>(
    'input[name="engine"]:checked',
  );
  return checked?.value ?? pickEngineId();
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

async function openProxy(engine: Engine, target: string, wisp: string): Promise<void> {
  const id = ++runId;

  session = null;

  home.hidden = true;
  proxyView.hidden = false;
  engineBadge.textContent = `${engine.name} · v${engine.version}`;
  proxyUrlInput.value = target;
  document.title = `${engine.name} — ProxyDock`;
  proxyFrame.src = "about:blank";

  setOverlay({
    title: `Starting ${engine.name}`,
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
        { label: "Try again", primary: true, run: () => void openProxy(engine, target, wisp) },
        { label: "Back to home", run: goHome },
      ],
    });
    return;
  }

  if (id !== runId) return;

  // Save the Wisp only after it has answered, so a typo does not stick.
  if (remember) writeSaved({ engineId: engine.id, wisp, remember: true });

  setOverlay({
    title: `Loading ${hostOf(target)}`,
    detail: "The page loads through your Wisp server.",
    busy: true,
  });
  armSlowLoadHint();

  try {
    const opened = await engine.open({ target, wisp, iframe: proxyFrame });
    if (id !== runId) {
      opened.destroy();
      return;
    }
    session = opened;
  } catch (error) {
    if (id !== runId) return;
    clearTimeout(slowLoadTimer);
    setOverlay({
      title: `Could not start ${engine.name}`,
      detail: messageOf(error),
      busy: false,
      actions: [
        { label: "Try again", primary: true, run: () => void openProxy(engine, target, wisp) },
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
      actions: [
        { label: "Back to home", primary: true, run: goHome },
      ],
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

function openSettings(): void {
  settingsEngine.innerHTML = engines
    .map((engine) => {
      const ok = availability[engine.id] !== false;
      return `<option value="${engine.id}" ${ok ? "" : "disabled"}>${escapeHtml(
        engine.name,
      )}${ok ? "" : " — not available yet"}</option>`;
    })
    .join("");
  settingsEngine.value = selectedEngineId();
  settingsWisp.value = wispInput.value;
  settingsRemember.checked = remember;
  settingsError.hidden = true;
  settingsDialog.showModal();
}

function saveSettings(): void {
  const engineId = settingsEngine.value;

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
    writeSaved({ engineId, wisp, remember: true });
  } else {
    clearSaved();
  }

  wispInput.value = wisp;
  renderEngines(availability[engineId] === false ? pickEngineId() : engineId);
  settingsDialog.close();
}

/* --------------------------------- init -------------------------------- */

async function loadAvailability(): Promise<void> {
  try {
    const response = await fetch("/engines/status.json", { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as Record<
      string,
      { available?: boolean }
    >;
    for (const [id, value] of Object.entries(data)) {
      availability[id] = value.available !== false;
    }
  } catch {
    // Keep every engine visible; a real failure is reported on Go.
  }
}

async function init(): Promise<void> {
  const saved = readSaved();
  remember = saved?.remember ?? true;

  await loadAvailability();

  renderEngines(pickEngineId(saved?.engineId));
  targetInput.value = "";
  wispInput.value = saved?.wisp?.trim() ? saved.wisp : DEFAULT_WISP;
  clearTimeout(slowLoadTimer);
}

/* ------------------------------- events -------------------------------- */

proxyForm.addEventListener("submit", (event) => {
  event.preventDefault();
  hideFormError();

  const engine = engines.find((item) => item.id === selectedEngineId());
  if (!engine) {
    showFormError("No proxy engine is available.");
    return;
  }
  if (availability[engine.id] === false) {
    showFormError(`${engine.name} is not available yet. Choose another engine.`);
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

  void openProxy(engine, target, wisp);
});

engineList.addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  if (input.name !== "engine" || !remember) return;
  writeSaved({
    engineId: input.value,
    wisp: wispInput.value,
    remember: true,
  });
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
