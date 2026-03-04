# Tab Vault — Technical Breakdown

## Architecture Overview

```
manifest.json
├── background.js        ← Service worker: tab operations, session/bookmark CRUD,
│                           message routing, badge updates
├── popup.html/js/css    ← Toolbar popup: open tabs, sessions, bookmarks, settings
├── dashboard.html/js/css← Full-page dashboard (same features, more space)
└── (no content scripts, no offscreen document)
```

Tab Vault is one of the simpler extensions architecturally — it has no content scripts and no offscreen documents. It only interacts with Chrome's tab and storage APIs from the background and popup/dashboard pages.

## Data Model — `chrome.storage.local`

### Sessions

```js
{
  sessions: [
    {
      id: crypto.randomUUID(),
      name: "Work Session",
      tabs: [
        { url: "https://...", title: "Page Title", favicon: "https://google.com/s2/favicons?..." },
        ...
      ],
      createdAt: Date.now()
    },
    ...
  ]
}
```

### Bookmarks

```js
{
  bookmarks: [
    {
      id: crypto.randomUUID(),
      url: "https://...",
      title: "Page Title",
      favicon: "https://...",
      tags: ["work", "reference"],
      createdAt: Date.now()
    },
    ...
  ]
}
```

### Settings

```js
{
  settings: {
    closeOnSave: false   // close tabs after saving as session
  }
}
```

## Background Service Worker

### Tab Operations

All tab operations go through the background service worker via message passing:

```
Popup/Dashboard                      background.js
    │                                     │
    ├── { action: 'GET_ALL_TABS' }       │
    │                                     ├── chrome.tabs.query({})
    │<── [tab objects] ──────────────────│
    │                                     │
    ├── { action: 'SWITCH_TO_TAB',       │
    │     tabId, windowId }              │
    │                                     ├── chrome.tabs.update(tabId, { active: true })
    │                                     ├── chrome.windows.update(windowId, { focused: true })
    │                                     │
    ├── { action: 'CLOSE_TAB', tabId }   │
    │                                     ├── chrome.tabs.remove(tabId)
    │                                     └── updateBadge()
```

### Duplicate Tab Detection

```js
async function closeDuplicateTabs() {
  const tabs = await getAllTabs();
  const seen = new Map();      // url → first tabId
  const toClose = [];

  for (const tab of tabs) {
    if (seen.has(tab.url)) {
      toClose.push(tab.id);    // close duplicates, keep the first
    } else {
      seen.set(tab.url, tab.id);
    }
  }

  await chrome.tabs.remove(toClose);
  return toClose.length;
}
```

Uses a Map for O(1) URL lookup. Keeps the first occurrence of each URL and marks subsequent ones for closure.

### Session Save Flow

```
SAVE_SESSION message { name, currentWindowOnly, closeTabs }
    │
    ├── query tabs (all windows or current window only)
    │
    ├── filter: exclude chrome://, chrome-extension:// URLs
    │
    ├── map to { url, title, favicon }
    │     favicon = google.com/s2/favicons?domain=hostname&sz=32
    │
    ├── create session object with UUID, push to front of sessions array
    │
    ├── save to chrome.storage.local
    │
    └── if closeTabs:
          ├── identify tabs to close
          ├── per-window safety: if ALL tabs in a window would close,
          │   create a new blank tab first (prevents window from closing)
          └── chrome.tabs.remove(tabIds)
```

The per-window safety check is important: Chrome closes a window when its last tab is removed. The extension creates a new tab in any window that would otherwise become empty.

### Session Restore

```
RESTORE_SESSION { sessionId, deleteAfter }
    │
    ├── find session in storage by ID
    ├── for each tab in session:
    │     chrome.tabs.create({ url: tab.url })
    │
    └── if deleteAfter: remove session from storage
```

Tabs are created sequentially (awaited in a loop) rather than in parallel. This ensures they appear in the tab bar in the same order they were saved.

### Bookmark Operations

Standard CRUD with duplicate detection:

```js
async function addBookmark(url, title, favicon, tags) {
  const bookmarks = await getBookmarks();
  if (bookmarks.some(b => b.url === url)) {
    return { error: 'Already bookmarked' };  // prevent duplicates
  }
  // ... create and save
}
```

Tags are stored as a string array, enabling client-side filtering.

## Badge

The toolbar badge shows the **total number of open tabs** across all windows:

```js
chrome.tabs.onCreated.addListener(() => updateBadge());
chrome.tabs.onRemoved.addListener(() => updateBadge());

async function updateBadge() {
  const tabs = await getAllTabs();
  chrome.action.setBadgeText({ text: String(tabs.length) });
  chrome.action.setBadgeBackgroundColor({ color: '#6366f1' });
}
```

Updates in real-time as tabs are opened/closed.

## Popup UI

### Four Sections

1. **Open Tabs**: lists all tabs with favicon, title, and close button. Clicking a tab switches to it.
2. **Sessions**: saved tab groups. Can restore (re-open all tabs), rename, or delete.
3. **Bookmarks**: individual saved URLs with tag support. Search/filter by text or tag.
4. **Settings**: theme picker, close-on-save toggle, import/export data, clear all data.

### Data Flow

The popup communicates with the background via `chrome.runtime.sendMessage()`:

```js
function sendMessage(msg) {
  return new Promise(resolve =>
    chrome.runtime.sendMessage(msg, resolve)
  );
}
```

Every operation (get tabs, save session, add bookmark, etc.) goes through this pattern. The popup re-fetches and re-renders after each mutation.

### Import / Export

Export serializes all storage data (`sessions`, `bookmarks`, `settings`) as JSON and triggers a download via blob URL:

```js
const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
const url = URL.createObjectURL(blob);
// trigger download via <a> click
```

Import reads a JSON file via `<input type="file">` + `FileReader`, then writes directly to `chrome.storage.local`.

### Favicon Resolution

Favicons are resolved via Google's public favicon service:

```js
function faviconUrl(url) {
  const u = new URL(url);
  return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32`;
}
```

This avoids needing the `favicon` permission and works for any public domain.

## Permissions Used

| Permission | Why |
|---|---|
| `tabs` | Query, create, update, remove, and switch between tabs across all windows |
| `storage` | Persist sessions, bookmarks, and settings |
