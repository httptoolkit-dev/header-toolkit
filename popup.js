const statusEl = document.getElementById("status");
const pageUrlEl = document.getElementById("pageUrl");
const headersValueEl = document.getElementById("headersValue");
const headerMetaEl = document.getElementById("headerMeta");
const headersInputEl = document.getElementById("headersInput");
const overrideStatusEl = document.getElementById("overrideStatus");
const copyAllButton = document.getElementById("copyAllButton");
const saveButton = document.getElementById("saveButton");
const clearButton = document.getElementById("clearButton");
const reloadButton = document.getElementById("reloadButton");
const viewTabButton = document.getElementById("viewTabButton");
const setTabButton = document.getElementById("setTabButton");
const viewPage = document.getElementById("viewPage");
const setPage = document.getElementById("setPage");
const themeToggleButton = document.getElementById("themeToggleButton");
const themeIconButton = document.getElementById("themeIconButton");
const lightModeIcon = document.getElementById("lightModeIcon");
const darkModeIcon = document.getElementById("darkModeIcon");
const THEME_STORAGE_KEY = "popupTheme";

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function copyText(text, successMessage) {
  await navigator.clipboard.writeText(text);
  statusEl.textContent = successMessage;
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  lightModeIcon.classList.toggle("isActive", theme !== "dark");
  darkModeIcon.classList.toggle("isActive", theme === "dark");
  themeToggleButton.setAttribute(
    "aria-label",
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
  );
  themeToggleButton.title =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  themeIconButton.setAttribute(
    "aria-label",
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
  );
  themeIconButton.title =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
}

async function loadTheme() {
  const data = await chrome.storage.local.get(THEME_STORAGE_KEY);
  applyTheme(data[THEME_STORAGE_KEY] === "dark" ? "dark" : "light");
}

async function toggleTheme() {
  const nextTheme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  await chrome.storage.local.set({ [THEME_STORAGE_KEY]: nextTheme });
}

function setActivePage(pageName) {
  const showingView = pageName === "view";
  viewPage.classList.toggle("isActive", showingView);
  setPage.classList.toggle("isActive", !showingView);
  viewTabButton.classList.toggle("isActive", showingView);
  setTabButton.classList.toggle("isActive", !showingView);
}

function renderHeaders(data, tab) {
  pageUrlEl.textContent = data?.url || tab?.url || "-";
  headersValueEl.textContent =
    data?.lastRequestHeadersText || "No request headers captured yet.";
  headersInputEl.value = data?.overrideHeadersText || "";
  overrideStatusEl.textContent = data?.overrideHeadersText
    ? "Custom headers are active for this tab."
    : "No custom headers applied.";

  if (!data) {
    statusEl.textContent = "Unable to read headers for this tab.";
    headerMetaEl.textContent = "Open a normal web page and reload it.";
    return;
  }

  if (!/^https?:\/\//i.test(data.url || "")) {
    statusEl.textContent = "Only http and https pages are supported.";
    headerMetaEl.textContent = "Special browser pages do not expose headers.";
    return;
  }

  const capturedAt = new Date(data.capturedAt).toLocaleString("en-US");
  statusEl.textContent = `Last update: ${capturedAt}`;
  headerMetaEl.textContent = data?.lastRequestHeaders?.length
    ? `${data.lastRequestHeaders.length} headers captured from the latest request.`
    : "Reload the page, then reopen this popup to capture headers.";
}

async function loadHeaders() {
  const tab = await getActiveTab();

  if (!tab?.id) {
    statusEl.textContent = "No active tab found.";
    return;
  }

  const data = await chrome.runtime.sendMessage({
    type: "GET_TAB_STATE",
    tabId: tab.id
  });

  renderHeaders(data, tab);
}

saveButton.addEventListener("click", async () => {
  const tab = await getActiveTab();
  const value = headersInputEl.value.trim();

  if (!tab?.id || !value) {
    overrideStatusEl.textContent =
      "Add one header per line. Example: Authorization: Bearer token";
    return;
  }

  try {
    const result = await chrome.runtime.sendMessage({
      type: "SET_COOKIE_OVERRIDE",
      tabId: tab.id,
      value
    });

    if (!result?.ok) {
      throw new Error(result?.error || "Header apply failed");
    }

    overrideStatusEl.textContent =
      "Headers saved. Reload the page to apply them. Some protected Chrome headers may still ignore overrides.";
  } catch (_error) {
    overrideStatusEl.textContent =
      "Invalid format. Each line must be `Header-Name: value`.";
  }
});

clearButton.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    return;
  }

  await chrome.runtime.sendMessage({
    type: "CLEAR_COOKIE_OVERRIDE",
    tabId: tab.id
  });

  headersInputEl.value = "";
  overrideStatusEl.textContent =
    "Custom headers cleared. Reload the page to restore normal requests.";
});

reloadButton.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    return;
  }

  headersValueEl.textContent = "Waiting for the next request...";
  headerMetaEl.textContent = "Reload in progress. Reopen the popup after the page finishes loading.";
  statusEl.textContent = "Reloading page to capture fresh headers.";
  await chrome.runtime.sendMessage({
    type: "RELOAD_TAB",
    tabId: tab.id
  });
});

copyAllButton.addEventListener("click", async () => {
  await copyText(headersValueEl.textContent, "Captured headers copied.");
});

viewTabButton.addEventListener("click", () => {
  setActivePage("view");
});

setTabButton.addEventListener("click", () => {
  setActivePage("set");
});

themeToggleButton.addEventListener("click", () => {
  toggleTheme();
});

themeIconButton.addEventListener("click", () => {
  toggleTheme();
});

setActivePage("view");
loadTheme();
loadHeaders();
