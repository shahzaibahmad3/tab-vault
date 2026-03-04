/* ── Tab Vault ── popup.js ── */

// ── Helpers ──────────────────────────────────────────────

function sendMsg(msg) {
  return new Promise(resolve => chrome.runtime.sendMessage(msg, resolve));
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

function faviconUrl(url) {
  try {
    const u = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32`;
  } catch {
    return '';
  }
}

function domainFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function timeAgo(timestamp) {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function bindFaviconFallbacks(container) {
  container.querySelectorAll('img').forEach(img => {
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
  });
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function showConfirm(message) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box">
        <p>${escapeHtml(message)}</p>
        <div class="confirm-actions">
          <button class="btn-secondary btn-sm cancel-btn">Cancel</button>
          <button class="btn-danger btn-sm confirm-btn">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.querySelector('.confirm-btn').addEventListener('click', () => {
      overlay.remove();
      resolve(true);
    });
    overlay.querySelector('.cancel-btn').addEventListener('click', () => {
      overlay.remove();
      resolve(false);
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { overlay.remove(); resolve(false); }
    });
  });
}

// ── State ────────────────────────────────────────────────

let allTabs = [];
let bookmarkedUrls = new Set();
let settings = {};

// ── Init ─────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  initNavTabs();

  settings = await sendMsg({ action: 'GET_SETTINGS' });
  document.getElementById('closeOnSaveCheck').checked = settings.closeOnSave || false;
  document.getElementById('defaultCloseOnSave').checked = settings.closeOnSave || false;

  await refreshOpenTabs();
  await refreshSessions();
  await refreshBookmarks();
  bindAllEvents();

  const dashBtn = document.getElementById('openDashboard');
  if (dashBtn) {
    dashBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
      window.close();
    });
  }
});

// ── Theme ────────────────────────────────────────────────

function initTheme() {
  const saved = localStorage.getItem('tv-theme') || 'light';
  applyTheme(saved);

  document.getElementById('themePicker').addEventListener('click', (e) => {
    const dot = e.target.closest('.theme-dot');
    if (!dot) return;
    applyTheme(dot.dataset.theme);
    localStorage.setItem('tv-theme', dot.dataset.theme);
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('.theme-dot').forEach(d => {
    d.classList.toggle('active', d.dataset.theme === theme);
  });
}

// ── Nav Tabs ─────────────────────────────────────────────

function initNavTabs() {
  // Works for both popup (.tabs .tab) and dashboard (.nav-item)
  const navButtons = document.querySelectorAll('.tabs .tab, .nav-item');
  navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      navButtons.forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });
}

// ══════════════════════════════════════════════════════════
// ── OPEN TABS VIEW ───────────────────────────────────────
// ══════════════════════════════════════════════════════════

async function refreshOpenTabs() {
  allTabs = await sendMsg({ action: 'GET_ALL_TABS' }) || [];
  const bookmarks = await sendMsg({ action: 'GET_BOOKMARKS' }) || [];
  bookmarkedUrls = new Set(bookmarks.map(b => b.url));

  document.getElementById('tabCount').textContent = allTabs.length;
  renderOpenTabs(allTabs);
}

function renderOpenTabs(tabs) {
  const container = document.getElementById('openTabsList');
  const query = document.getElementById('searchTabs').value.toLowerCase().trim();

  let filtered = tabs;
  if (query) {
    filtered = tabs.filter(t =>
      (t.title || '').toLowerCase().includes(query) ||
      (t.url || '').toLowerCase().includes(query)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `<p class="empty-state">${query ? 'No tabs match your search.' : 'No tabs open.'}</p>`;
    return;
  }

  // Detect duplicates
  const urlCount = {};
  for (const t of tabs) {
    if (t.url) urlCount[t.url] = (urlCount[t.url] || 0) + 1;
  }

  // Group by window
  const windows = {};
  for (const t of filtered) {
    if (!windows[t.windowId]) windows[t.windowId] = [];
    windows[t.windowId].push(t);
  }

  const windowIds = Object.keys(windows);
  const multiWindow = windowIds.length > 1;

  let html = '';
  windowIds.forEach((wId, idx) => {
    const wTabs = windows[wId];

    if (multiWindow) {
      html += `<div class="window-group">
        <div class="window-header">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="2" y1="7" x2="22" y2="7"/></svg>
          Window ${idx + 1} &middot; ${wTabs.length} tab${wTabs.length !== 1 ? 's' : ''}
        </div>`;
    }

    for (const t of wTabs) {
      const isDup = urlCount[t.url] > 1;
      const isBookmarked = bookmarkedUrls.has(t.url);
      const isActive = t.active;

      html += `
        <div class="tab-row${isActive ? ' active-tab' : ''}${isDup ? ' duplicate' : ''}"
             data-tab-id="${t.id}" data-window-id="${t.windowId}">
          <img class="tab-favicon" src="${escapeHtml(faviconUrl(t.url))}" alt="" loading="lazy">
          <div class="tab-info">
            <div class="tab-title">${escapeHtml(t.title || 'Untitled')}</div>
            <div class="tab-url">${escapeHtml(domainFromUrl(t.url || ''))}</div>
          </div>
          <div class="tab-actions">
            <button class="tab-action-btn bookmark-btn${isBookmarked ? ' bookmarked' : ''}"
                    data-url="${escapeHtml(t.url)}"
                    data-title="${escapeHtml(t.title || '')}"
                    title="${isBookmarked ? 'Bookmarked' : 'Bookmark this tab'}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="${isBookmarked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
            </button>
            <button class="tab-action-btn close-btn" data-tab-id="${t.id}" title="Close tab">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        </div>`;
    }

    if (multiWindow) html += '</div>';
  });

  container.innerHTML = html;
  bindFaviconFallbacks(container);
  bindOpenTabEvents();
}

function bindOpenTabEvents() {
  const container = document.getElementById('openTabsList');

  container.querySelectorAll('.tab-row').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('.tab-action-btn')) return;
      const tabId = parseInt(row.dataset.tabId);
      const windowId = parseInt(row.dataset.windowId);
      sendMsg({ action: 'SWITCH_TO_TAB', tabId, windowId });
    });
  });

  container.querySelectorAll('.close-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const tabId = parseInt(btn.dataset.tabId);
      await sendMsg({ action: 'CLOSE_TAB', tabId });
      await refreshOpenTabs();
      showToast('Tab closed');
    });
  });

  container.querySelectorAll('.bookmark-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const url = btn.dataset.url;
      const title = btn.dataset.title;

      if (bookmarkedUrls.has(url)) {
        showToast('Already bookmarked');
        return;
      }

      const result = await sendMsg({
        action: 'ADD_BOOKMARK',
        url,
        title,
        favicon: faviconUrl(url),
        tags: [],
      });

      if (result && !result.error) {
        bookmarkedUrls.add(url);
        showToast('Bookmarked!');
        renderOpenTabs(allTabs);
        await refreshBookmarks();
      } else {
        showToast(result?.error || 'Failed to bookmark');
      }
    });
  });
}

// ══════════════════════════════════════════════════════════
// ── SESSIONS VIEW ────────────────────────────────────────
// ══════════════════════════════════════════════════════════

async function refreshSessions() {
  const sessions = await sendMsg({ action: 'GET_SESSIONS' }) || [];
  renderSessions(sessions);
}

function renderSessions(sessions) {
  const container = document.getElementById('sessionsList');

  if (sessions.length === 0) {
    container.innerHTML = '<p class="empty-state">No saved sessions yet.</p>';
    return;
  }

  container.innerHTML = sessions.map(s => `
    <div class="session-card" data-session-id="${s.id}">
      <div class="session-header">
        <svg class="session-expand-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="9 18 15 12 9 6"/>
        </svg>
        <div class="session-info">
          <div class="session-name">${escapeHtml(s.name)}</div>
          <div class="session-meta">${s.tabs.length} tab${s.tabs.length !== 1 ? 's' : ''} &middot; ${timeAgo(s.createdAt)}</div>
        </div>
        <div class="session-actions">
          <button class="tab-action-btn restore-btn" title="Restore tabs" data-id="${s.id}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 105.64-11.36L1 10"/>
            </svg>
          </button>
          <button class="tab-action-btn edit-name-btn" title="Rename" data-id="${s.id}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17 3a2.83 2.83 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>
            </svg>
          </button>
          <button class="tab-action-btn close-btn delete-session-btn" title="Delete" data-id="${s.id}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
            </svg>
          </button>
        </div>
      </div>
      <div class="session-tabs">
        ${s.tabs.map(t => `
          <div class="session-tab-row" data-url="${escapeHtml(t.url)}">
            <img src="${escapeHtml(t.favicon || faviconUrl(t.url))}" alt="" loading="lazy">
            <span title="${escapeHtml(t.url)}">${escapeHtml(t.title || domainFromUrl(t.url))}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');

  bindFaviconFallbacks(container);
  bindSessionEvents();
}

function bindSessionEvents() {
  document.querySelectorAll('.session-header').forEach(header => {
    header.addEventListener('click', (e) => {
      if (e.target.closest('.tab-action-btn')) return;
      header.closest('.session-card').classList.toggle('expanded');
    });
  });

  document.querySelectorAll('.session-tab-row').forEach(row => {
    row.addEventListener('click', () => {
      chrome.tabs.create({ url: row.dataset.url });
    });
  });

  document.querySelectorAll('.restore-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await sendMsg({ action: 'RESTORE_SESSION', sessionId: btn.dataset.id, deleteAfter: false });
      showToast('Session restored!');
    });
  });

  document.querySelectorAll('.edit-name-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = btn.closest('.session-card');
      const nameEl = card.querySelector('.session-name');
      const currentName = nameEl.textContent;

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'session-name-input';
      input.value = currentName;
      nameEl.replaceWith(input);
      input.focus();
      input.select();

      const save = async () => {
        const newName = input.value.trim() || currentName;
        await sendMsg({ action: 'RENAME_SESSION', sessionId: btn.dataset.id, name: newName });
        await refreshSessions();
        showToast('Renamed');
      };

      input.addEventListener('blur', save);
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { input.blur(); }
        if (ev.key === 'Escape') { input.value = currentName; input.blur(); }
      });
    });
  });

  document.querySelectorAll('.delete-session-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await showConfirm('Delete this session? This cannot be undone.');
      if (!ok) return;
      await sendMsg({ action: 'DELETE_SESSION', sessionId: btn.dataset.id });
      await refreshSessions();
      showToast('Session deleted');
    });
  });
}

// ══════════════════════════════════════════════════════════
// ── BOOKMARKS VIEW ───────────────────────────────────────
// ══════════════════════════════════════════════════════════

let activeTagFilter = null;

async function refreshBookmarks() {
  const bookmarks = await sendMsg({ action: 'GET_BOOKMARKS' }) || [];
  bookmarkedUrls = new Set(bookmarks.map(b => b.url));
  renderTagFilters(bookmarks);
  renderBookmarks(bookmarks);
}

function renderTagFilters(bookmarks) {
  const container = document.getElementById('tagFilters');
  const allTags = new Set();
  bookmarks.forEach(b => (b.tags || []).forEach(t => allTags.add(t)));

  if (allTags.size === 0) {
    container.innerHTML = '';
    return;
  }

  const sorted = [...allTags].sort();
  container.innerHTML =
    `<span class="tag-chip${!activeTagFilter ? ' active' : ''}" data-tag="">All</span>` +
    sorted.map(tag =>
      `<span class="tag-chip${activeTagFilter === tag ? ' active' : ''}" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</span>`
    ).join('');

  container.querySelectorAll('.tag-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      activeTagFilter = chip.dataset.tag || null;
      refreshBookmarks();
    });
  });
}

function renderBookmarks(bookmarks) {
  const container = document.getElementById('bookmarksList');
  const query = document.getElementById('searchBookmarks').value.toLowerCase().trim();

  let filtered = bookmarks;
  if (query) {
    filtered = filtered.filter(b =>
      (b.title || '').toLowerCase().includes(query) ||
      (b.url || '').toLowerCase().includes(query)
    );
  }
  if (activeTagFilter) {
    filtered = filtered.filter(b => (b.tags || []).includes(activeTagFilter));
  }

  if (filtered.length === 0) {
    container.innerHTML = `<p class="empty-state">${
      bookmarks.length === 0 ? 'No bookmarks yet. Star a tab to save it.' : 'No bookmarks match your filter.'
    }</p>`;
    return;
  }

  container.innerHTML = filtered.map(b => `
    <div class="bookmark-row" data-bookmark-id="${b.id}">
      <img class="tab-favicon" src="${escapeHtml(b.favicon || faviconUrl(b.url))}" alt="" loading="lazy">
      <div class="bookmark-info" data-url="${escapeHtml(b.url)}">
        <div class="bookmark-title">${escapeHtml(b.title)}</div>
        <div class="bookmark-url">${escapeHtml(domainFromUrl(b.url))}</div>
        ${(b.tags && b.tags.length) ? `<div class="bookmark-tags">${b.tags.map(t => `<span class="bookmark-tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="bookmark-actions">
        <button class="tab-action-btn edit-tags-btn" title="Edit tags" data-id="${b.id}" data-tags="${escapeHtml((b.tags || []).join(', '))}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/>
            <line x1="7" y1="7" x2="7.01" y2="7"/>
          </svg>
        </button>
        <button class="tab-action-btn close-btn delete-bookmark-btn" title="Delete" data-id="${b.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    </div>
  `).join('');

  bindFaviconFallbacks(container);
  bindBookmarkEvents();
}

function bindBookmarkEvents() {
  document.querySelectorAll('.bookmark-info').forEach(info => {
    info.addEventListener('click', () => {
      chrome.tabs.create({ url: info.dataset.url });
    });
  });

  document.querySelectorAll('.delete-bookmark-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      await sendMsg({ action: 'DELETE_BOOKMARK', bookmarkId: btn.dataset.id });
      await refreshBookmarks();
      renderOpenTabs(allTabs);
      showToast('Bookmark removed');
    });
  });

  document.querySelectorAll('.edit-tags-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const row = btn.closest('.bookmark-row');
      const actionsDiv = row.querySelector('.bookmark-actions');
      const currentTags = btn.dataset.tags;

      if (row.querySelector('.tag-edit-input')) return;

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'tag-edit-input';
      input.value = currentTags;
      input.placeholder = 'tag1, tag2, ...';
      actionsDiv.before(input);
      input.focus();

      const save = async () => {
        const tags = input.value.split(',').map(t => t.trim()).filter(Boolean);
        await sendMsg({ action: 'UPDATE_BOOKMARK_TAGS', bookmarkId: btn.dataset.id, tags });
        await refreshBookmarks();
        showToast('Tags updated');
      };

      input.addEventListener('blur', save);
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') input.blur();
        if (ev.key === 'Escape') { input.remove(); }
      });
    });
  });
}

// ══════════════════════════════════════════════════════════
// ── ALL EVENT BINDINGS ───────────────────────────────────
// ══════════════════════════════════════════════════════════

function bindAllEvents() {
  // Search open tabs
  document.getElementById('searchTabs').addEventListener('input', debounce(() => {
    renderOpenTabs(allTabs);
  }, 150));

  // Search bookmarks
  document.getElementById('searchBookmarks').addEventListener('input', debounce(() => {
    refreshBookmarks();
  }, 150));

  // Close duplicates
  document.getElementById('closeDuplicates').addEventListener('click', async () => {
    const result = await sendMsg({ action: 'CLOSE_DUPLICATES' });
    await refreshOpenTabs();
    showToast(result.closed > 0 ? `Closed ${result.closed} duplicate${result.closed !== 1 ? 's' : ''}` : 'No duplicates found');
  });

  // Save all as session (from open tabs view)
  document.getElementById('saveAllSession').addEventListener('click', () => {
    showSaveSessionForm();
  });

  // Save session button (sessions view)
  document.getElementById('saveSessionBtn').addEventListener('click', () => {
    showSaveSessionForm();
    // Switch to sessions tab (works for both popup and dashboard nav)
    document.querySelectorAll('.tabs .tab, .nav-item').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.querySelector('[data-tab="sessions"]').classList.add('active');
    document.getElementById('tab-sessions').classList.add('active');
  });

  // Save session form
  document.getElementById('confirmSaveSession').addEventListener('click', async () => {
    const name = document.getElementById('sessionName').value.trim();
    const closeTabs = document.getElementById('closeOnSaveCheck').checked;
    const currentWindowOnly = document.getElementById('currentWindowOnly').checked;

    if (!name) {
      showToast('Enter a session name');
      return;
    }

    const session = await sendMsg({
      action: 'SAVE_SESSION',
      name,
      closeTabs,
      currentWindowOnly,
    });

    if (session) {
      hideSaveSessionForm();
      await refreshSessions();
      await refreshOpenTabs();
      showToast(`Saved "${name}" (${session.tabs.length} tabs)`);
    } else {
      showToast('No tabs to save');
    }
  });

  document.getElementById('cancelSaveSession').addEventListener('click', hideSaveSessionForm);

  // Add bookmark manually
  document.getElementById('addBookmarkBtn').addEventListener('click', async () => {
    let url = document.getElementById('newBookmarkUrl').value.trim();
    const tagsStr = document.getElementById('newBookmarkTags').value.trim();

    if (!url) { showToast('Enter a URL'); return; }
    if (!url.includes('://')) url = 'https://' + url;

    const tags = tagsStr ? tagsStr.split(',').map(t => t.trim()).filter(Boolean) : [];

    const result = await sendMsg({
      action: 'ADD_BOOKMARK',
      url,
      title: domainFromUrl(url),
      favicon: faviconUrl(url),
      tags,
    });

    if (result && !result.error) {
      document.getElementById('newBookmarkUrl').value = '';
      document.getElementById('newBookmarkTags').value = '';
      await refreshBookmarks();
      renderOpenTabs(allTabs);
      showToast('Bookmark added');
    } else {
      showToast(result?.error || 'Failed');
    }
  });

  // Settings: default close on save
  document.getElementById('defaultCloseOnSave').addEventListener('change', async (e) => {
    settings.closeOnSave = e.target.checked;
    await sendMsg({ action: 'SAVE_SETTINGS', settings });
    showToast('Setting saved');
  });

  // Export data
  document.getElementById('exportDataBtn').addEventListener('click', async () => {
    const data = await sendMsg({ action: 'EXPORT_DATA' });
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tab-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported');
  });

  // Import data
  document.getElementById('importDataInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const ok = await showConfirm('Import will merge with existing data. Continue?');
      if (!ok) return;

      await sendMsg({ action: 'IMPORT_DATA', data });
      await refreshSessions();
      await refreshBookmarks();
      settings = await sendMsg({ action: 'GET_SETTINGS' });
      showToast('Data imported!');
    } catch {
      showToast('Invalid JSON file');
    }

    e.target.value = '';
  });

  // Clear data
  document.getElementById('clearDataBtn').addEventListener('click', async () => {
    const ok = await showConfirm('Delete ALL sessions and bookmarks? This cannot be undone.');
    if (!ok) return;

    await sendMsg({ action: 'CLEAR_DATA' });
    await refreshSessions();
    await refreshBookmarks();
    settings = {};
    document.getElementById('defaultCloseOnSave').checked = false;
    showToast('All data cleared');
  });
}

// ── Save session form toggle ─────────────────────────────

function showSaveSessionForm() {
  const form = document.getElementById('saveSessionForm');
  form.hidden = false;
  document.getElementById('sessionName').value = '';
  document.getElementById('closeOnSaveCheck').checked = settings.closeOnSave || false;
  document.getElementById('currentWindowOnly').checked = false;
  document.getElementById('sessionName').focus();
}

function hideSaveSessionForm() {
  document.getElementById('saveSessionForm').hidden = true;
}
