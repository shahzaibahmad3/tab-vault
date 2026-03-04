# Tab Vault

A Chrome extension to manage, bookmark, and save browser tabs. Persist sessions across restarts and reboots, reduce tab clutter, and find any tab instantly.

## Features

### Open Tabs
- View all open tabs across every Chrome window, grouped by window
- **Instant search** -- filter tabs by title or URL as you type
- **Duplicate detection** -- duplicate tabs are highlighted with a yellow border
- **Close Duplicates** -- one-click removal of all duplicate tabs
- **Bookmark** any tab with the star icon (saves it to the Bookmarks section)
- **Close** individual tabs directly from the popup
- Click any tab row to switch to it

### Sessions
- **Save all open tabs** as a named session (e.g. "Work - Cars24", "Research")
- Choose to save all windows or just the current window
- **Close tabs after saving** (optional toggle) to instantly declutter
- Saved sessions persist in `chrome.storage.local` -- they survive browser restarts, reboots, and crashes
- **Restore** a session to reopen all its tabs
- **Rename** sessions inline
- **Expand** a session card to preview individual tabs inside
- **Delete** sessions you no longer need (with confirmation)

### Bookmarks
- Star individual tabs from the Open Tabs view to bookmark them
- Add **tags** to bookmarks for organization (e.g. "work", "reference", "tools")
- **Filter by tag** using the tag chips at the top
- **Search** bookmarks by title or URL
- **Manually add** bookmarks by URL from the form at the bottom
- **Edit tags** inline on any bookmark
- Click a bookmark to open it in a new tab

### Settings
- **Default close-on-save** -- set whether "close tabs after saving" is checked by default
- **Export** all data (sessions, bookmarks, settings) as a JSON file
- **Import** data from a previously exported JSON backup
- **Clear all data** (with confirmation dialog)

### Full-Page Dashboard
- Click the expand icon in the popup header to open Tab Vault as a full browser tab
- Sidebar navigation with icons
- Sessions displayed in a responsive grid layout
- Bookmarks in a multi-column grid
- All actions always visible (no hover required)
- Responsive -- sidebar collapses to icons on narrow screens

### Themes
5 built-in themes, each with a unique header logo:

| Theme  | Logo    | Palette                |
|--------|---------|------------------------|
| Light  | Vault   | Indigo on white        |
| Dark   | Vault   | Indigo on slate        |
| Ocean  | Anchor  | Sky blue on light cyan |
| Rose   | Heart   | Pink on soft rose      |
| Violet | Diamond | Purple on lavender     |

Select a theme from the colored dots in the header (popup) or sidebar footer (dashboard).

## Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (toggle in the top-right corner)
4. Click **Load unpacked**
5. Select the `tab-vault` folder
6. The Tab Vault icon appears in your toolbar -- click it to open the popup

## File Structure

```
tab-vault/
  manifest.json       Chrome MV3 manifest
  background.js       Service worker -- storage CRUD, tab operations, badge
  popup.html          Popup UI (4 tabs: Open Tabs, Sessions, Bookmarks, Settings)
  popup.css           Shared styles, theming, all component styles
  popup.js            All popup + dashboard logic (shared between both views)
  dashboard.html      Full-page view with sidebar layout
  dashboard.css       Full-page overrides (sidebar, grid, wider content)
  icons/
    icon16.png        Toolbar icon
    icon48.png        Extensions page icon
    icon128.png       Chrome Web Store icon
```

## Permissions

| Permission | Why |
|------------|-----|
| `tabs`     | Query, switch, close, and create tabs |
| `storage`  | Persist sessions, bookmarks, and settings across restarts |

No host permissions. No content scripts. No network requests (except Google's favicon service for tab icons).

## Data Storage

All data is stored locally in `chrome.storage.local`:

```
sessions:  [{ id, name, tabs: [{ url, title, favicon }], createdAt }]
bookmarks: [{ id, url, title, favicon, tags: [], createdAt }]
settings:  { closeOnSave: boolean }
```

Theme preference is stored in `localStorage` (per-view, instant access).

## Keyboard Shortcuts

- **Search**: Just start typing in the search bar (auto-focused)
- **Session name**: Press `Enter` to save, `Escape` to cancel
- **Tag editing**: Press `Enter` to save tags, `Escape` to cancel

## Backup & Restore

1. Go to **Settings** > **Export All Data (JSON)** to download a backup
2. To restore, go to **Settings** > **Import Data (JSON)** and select the backup file
3. Imported data merges with existing data

## License

MIT
