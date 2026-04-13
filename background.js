const STORAGE_KEY = "tabState";
const RULE_ID_OFFSET = 100000;

async function getTabState() {
  const data = await chrome.storage.session.get(STORAGE_KEY);
  return data[STORAGE_KEY] || {};
}

async function setTabState(nextState) {
  await chrome.storage.session.set({ [STORAGE_KEY]: nextState });
}

function getRuleId(tabId) {
  return RULE_ID_OFFSET + tabId;
}

async function setExtraHeaders(tabId, headers) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [getRuleId(tabId)],
    addRules: [
      {
        id: getRuleId(tabId),
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: Object.entries(headers).map(([header, value]) => ({
            header,
            operation: "set",
            value
          }))
        },
        condition: {
          tabIds: [tabId],
          resourceTypes: [
            "main_frame",
            "sub_frame",
            "xmlhttprequest",
            "script",
            "image",
            "font",
            "stylesheet",
            "media",
            "object",
            "ping",
            "csp_report",
            "websocket",
            "webtransport",
            "webbundle",
            "other"
          ]
        }
      }
    ]
  });
}

async function clearAttachedDebugger(tabId) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [getRuleId(tabId)]
  });
}

function parseHeaderLines(text) {
  const headers = {};

  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) {
      throw new Error(`Invalid header line: ${line}`);
    }

    const name = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (!name) {
      throw new Error(`Invalid header line: ${line}`);
    }

    headers[name] = value;
  }

  return headers;
}

function isSupportedTabUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

function normalizeCapturedHeaders(headers) {
  return (headers || []).map((header) => ({
    name: header.name,
    value: header.value || ""
  }));
}

function formatHeadersText(headers) {
  if (!headers?.length) {
    return "";
  }

  return headers.map((header) => `${header.name}: ${header.value}`).join("\n");
}

async function storeCapturedHeaders(tabId, url, requestHeaders) {
  const state = await getTabState();
  const tabKey = String(tabId);
  const headers = normalizeCapturedHeaders(requestHeaders);

  state[tabKey] = {
    ...(state[tabKey] || {}),
    url,
    lastRequestHeaders: headers,
    lastRequestHeadersText: formatHeadersText(headers),
    capturedAt: new Date().toISOString()
  };
  await setTabState(state);
}

async function readCookieHeaderForUrl(url) {
  if (!isSupportedTabUrl(url)) {
    return "";
  }

  const cookies = await chrome.cookies.getAll({ url });
  return cookies.map((item) => `${item.name}=${item.value}`).join("; ");
}

async function refreshTabCookieState(tabId, fallbackUrl) {
  let url = fallbackUrl || "";

  if (!url) {
    const tab = await chrome.tabs.get(tabId);
    url = tab.url || "";
  }

  const state = await getTabState();
  const tabKey = String(tabId);
  state[tabKey] = {
    ...(state[tabKey] || {}),
    url,
    cookie: await readCookieHeaderForUrl(url),
    cookieReadAt: new Date().toISOString()
  };
  await setTabState(state);
  return state[tabKey];
}

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0 || !isSupportedTabUrl(details.url)) {
      return;
    }

    storeCapturedHeaders(details.tabId, details.url, details.requestHeaders).catch(
      () => {}
    );
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !isSupportedTabUrl(tab.url)) {
    return;
  }

  await refreshTabCookieState(tabId, tab.url);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await clearAttachedDebugger(tabId);

  const state = await getTabState();
  if (!state[String(tabId)]) {
    return;
  }

  delete state[String(tabId)];
  await setTabState(state);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GET_TAB_STATE") {
    (async () => {
      try {
        const nextState = await refreshTabCookieState(message.tabId);
        const state = await getTabState();
        sendResponse({
          ...(state[String(message.tabId)] || {}),
          ...nextState
        });
      } catch (_error) {
        const state = await getTabState();
        sendResponse(state[String(message.tabId)] || null);
      }
    })();
    return true;
  }

  if (message?.type === "SET_COOKIE_OVERRIDE") {
    (async () => {
      try {
        const state = await getTabState();
        const tabKey = String(message.tabId);
        const headers = parseHeaderLines(message.value);
        state[tabKey] = {
          ...(state[tabKey] || {}),
          overrideHeadersText: message.value
        };
        await setTabState(state);
        await setExtraHeaders(message.tabId, headers);
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({
          ok: false,
          error: String(error?.message || error)
        });
      }
    })();
    return true;
  }

  if (message?.type === "CLEAR_COOKIE_OVERRIDE") {
    (async () => {
      const state = await getTabState();
      const tabKey = String(message.tabId);
      if (state[tabKey]) {
        delete state[tabKey].overrideHeadersText;
        await setTabState(state);
      }
      await clearAttachedDebugger(message.tabId);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message?.type === "RELOAD_TAB") {
    chrome.tabs.reload(message.tabId);
    sendResponse({ ok: true });
  }
});
