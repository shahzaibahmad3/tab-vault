/* ── Tab Vault ── background service worker ── */

const DEFAULT_SETTINGS = {
  closeOnSave: false,
};

// ── Storage helpers ──────────────────────────────────────

async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

async function setStorage(obj) {
  return chrome.storage.local.set(obj);
}

async function getSessions() {
  const { sessions = [] } = await getStorage('sessions');
  return sessions;
}

async function saveSessions(sessions) {
  await setStorage({ sessions });
}

async function getBookmarks() {
  const { bookmarks = [] } = await getStorage('bookmarks');
  return bookmarks;
}

async function saveBookmarks(bookmarks) {
  await setStorage({ bookmarks });
}

async function getSettings() {
  const { settings } = await getStorage('settings');
  return { ...DEFAULT_SETTINGS, ...settings };
}

// ── Tab operations ───────────────────────────────────────

async function getAllTabs() {
  return chrome.tabs.query({});
}

async function getCurrentWindowTabs() {
  return chrome.tabs.query({ currentWindow: true });
}

async function switchToTab(tabId, windowId) {
  await chrome.tabs.update(tabId, { active: true });
  if (windowId) {
    await chrome.windows.update(windowId, { focused: true });
  }
}

async function closeTab(tabId) {
  await chrome.tabs.remove(tabId);
}

async function closeDuplicateTabs() {
  const tabs = await getAllTabs();
  const seen = new Map();
  const toClose = [];

  for (const tab of tabs) {
    if (!tab.url) continue;
    if (seen.has(tab.url)) {
      toClose.push(tab.id);
    } else {
      seen.set(tab.url, tab.id);
    }
  }

  if (toClose.length > 0) {
    await chrome.tabs.remove(toClose);
  }
  return toClose.length;
}

// ── Session operations ───────────────────────────────────

function faviconUrl(url) {
  try {
    const u = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32`;
  } catch {
    return '';
  }
}

async function saveTabsAsSession(name, currentWindowOnly, closeTabs) {
  const tabs = currentWindowOnly ? await getCurrentWindowTabs() : await getAllTabs();

  const filteredTabs = tabs
    .filter(t => t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://'))
    .map(t => ({
      url: t.url,
      title: t.title || t.url,
      favicon: faviconUrl(t.url),
    }));

  if (filteredTabs.length === 0) return null;

  const session = {
    id: crypto.randomUUID(),
    name: name || `Session ${new Date().toLocaleString()}`,
    tabs: filteredTabs,
    createdAt: Date.now(),
  };

  const sessions = await getSessions();
  sessions.unshift(session);
  await saveSessions(sessions);

  if (closeTabs) {
    const tabIds = tabs
      .filter(t => t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://'))
      .map(t => t.id);

    // Keep at least one tab open per window
    const windowTabs = {};
    for (const t of tabs) {
      if (!windowTabs[t.windowId]) windowTabs[t.windowId] = [];
      windowTabs[t.windowId].push(t);
    }

    for (const wId of Object.keys(windowTabs)) {
      const wTabs = windowTabs[wId];
      const closeable = wTabs.filter(t => tabIds.includes(t.id));
      if (closeable.length === wTabs.length) {
        await chrome.tabs.create({ windowId: parseInt(wId) });
      }
    }

    await chrome.tabs.remove(tabIds);
  }

  return session;
}

async function restoreSession(sessionId, deleteAfter) {
  const sessions = await getSessions();
  const session = sessions.find(s => s.id === sessionId);
  if (!session) return false;

  for (const tab of session.tabs) {
    await chrome.tabs.create({ url: tab.url });
  }

  if (deleteAfter) {
    const idx = sessions.findIndex(s => s.id === sessionId);
    if (idx !== -1) sessions.splice(idx, 1);
    await saveSessions(sessions);
  }

  return true;
}

async function deleteSession(sessionId) {
  const sessions = await getSessions();
  const idx = sessions.findIndex(s => s.id === sessionId);
  if (idx !== -1) {
    sessions.splice(idx, 1);
    await saveSessions(sessions);
  }
  return true;
}

async function renameSession(sessionId, newName) {
  const sessions = await getSessions();
  const session = sessions.find(s => s.id === sessionId);
  if (session) {
    session.name = newName;
    await saveSessions(sessions);
  }
  return true;
}

// ── Bookmark operations ──────────────────────────────────

async function addBookmark(url, title, favicon, tags) {
  const bookmarks = await getBookmarks();

  if (bookmarks.some(b => b.url === url)) {
    return { error: 'Already bookmarked' };
  }

  const bookmark = {
    id: crypto.randomUUID(),
    url,
    title: title || url,
    favicon: favicon || faviconUrl(url),
    tags: tags || [],
    createdAt: Date.now(),
  };

  bookmarks.unshift(bookmark);
  await saveBookmarks(bookmarks);
  return bookmark;
}

async function deleteBookmark(bookmarkId) {
  const bookmarks = await getBookmarks();
  const idx = bookmarks.findIndex(b => b.id === bookmarkId);
  if (idx !== -1) {
    bookmarks.splice(idx, 1);
    await saveBookmarks(bookmarks);
  }
  return true;
}

async function updateBookmarkTags(bookmarkId, tags) {
  const bookmarks = await getBookmarks();
  const bookmark = bookmarks.find(b => b.id === bookmarkId);
  if (bookmark) {
    bookmark.tags = tags;
    await saveBookmarks(bookmarks);
  }
  return true;
}

// ── Badge update ─────────────────────────────────────────

async function updateBadge() {
  const tabs = await getAllTabs();
  const count = tabs.length;
  chrome.action.setBadgeText({ text: String(count) });
  chrome.action.setBadgeBackgroundColor({ color: '#6366f1' });
}

// ── Message handling ─────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg).then(sendResponse);
  return true;
});

async function handleMessage(msg) {
  switch (msg.action) {
    case 'GET_ALL_TABS':
      return getAllTabs();

    case 'GET_CURRENT_WINDOW_TABS':
      return getCurrentWindowTabs();

    case 'SWITCH_TO_TAB':
      await switchToTab(msg.tabId, msg.windowId);
      return { ok: true };

    case 'CLOSE_TAB':
      await closeTab(msg.tabId);
      await updateBadge();
      return { ok: true };

    case 'CLOSE_DUPLICATES':
      const closed = await closeDuplicateTabs();
      await updateBadge();
      return { closed };

    case 'SAVE_SESSION':
      const session = await saveTabsAsSession(msg.name, msg.currentWindowOnly, msg.closeTabs);
      await updateBadge();
      return session;

    case 'GET_SESSIONS':
      return getSessions();

    case 'RESTORE_SESSION':
      await restoreSession(msg.sessionId, msg.deleteAfter);
      await updateBadge();
      return { ok: true };

    case 'DELETE_SESSION':
      await deleteSession(msg.sessionId);
      return { ok: true };

    case 'RENAME_SESSION':
      await renameSession(msg.sessionId, msg.name);
      return { ok: true };

    case 'ADD_BOOKMARK':
      return addBookmark(msg.url, msg.title, msg.favicon, msg.tags);

    case 'GET_BOOKMARKS':
      return getBookmarks();

    case 'DELETE_BOOKMARK':
      await deleteBookmark(msg.bookmarkId);
      return { ok: true };

    case 'UPDATE_BOOKMARK_TAGS':
      await updateBookmarkTags(msg.bookmarkId, msg.tags);
      return { ok: true };

    case 'GET_SETTINGS':
      return getSettings();

    case 'SAVE_SETTINGS':
      await setStorage({ settings: msg.settings });
      return { ok: true };

    case 'EXPORT_DATA':
      const data = await getStorage(['sessions', 'bookmarks', 'settings']);
      return data;

    case 'IMPORT_DATA':
      await setStorage(msg.data);
      return { ok: true };

    case 'CLEAR_DATA':
      await chrome.storage.local.clear();
      return { ok: true };

    default:
      return { error: 'Unknown action' };
  }
}

// ── Tab event listeners for badge updates ────────────────

chrome.tabs.onCreated.addListener(() => updateBadge());
chrome.tabs.onRemoved.addListener(() => updateBadge());

// ── Bootstrap ────────────────────────────────────────────

updateBadge();
