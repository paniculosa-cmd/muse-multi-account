'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const MAX_ACCOUNTS = 10;
const MUSE_URL = 'https://muse.ai/';
let win = null;
let activeId = null;
let bounds = { x: 250, y: 160, width: 900, height: 600 };
const views = new Map();
const openedAt = new Map();
const statusById = new Map();
const tokenUsageById = new Map();
const tokenCheckById = new Map();
let tokenCacheLoaded = false;

function defaults() {
  return {
    owner: 'Admin',
    theme: 'dark',
    autoTokenRefresh: true,
    accounts: [
      { id: 'account-01', name: 'Panic' },
      { id: 'account-02', name: 'Kero' }
    ]
  };
}
function cleanId(value, fallback) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value)
    ? value : fallback;
}
function clean(value) {
  const base = defaults();
  const raw = Array.isArray(value?.accounts) ? value.accounts : base.accounts;
  const unique = new Set();
  const accounts = [];
  for (let i = 0; i < raw.length && accounts.length < MAX_ACCOUNTS; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const fallbackId = 'account-' + String(i + 1).padStart(2, '0');
    const id = cleanId(item.id, fallbackId);
    if (unique.has(id)) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 48) : '';
    // Migrate the old ten empty placeholder slots to a short configured list.
    if (!name || /^account\s+\d+$/i.test(name)) continue;
    unique.add(id);
    accounts.push({ id, name });
  }
  return {
    owner: typeof value?.owner === 'string' ? (value.owner.trim().slice(0, 40) || 'Admin') : 'Admin',
    theme: value?.theme === 'light' ? 'light' : 'dark',
    autoTokenRefresh: value?.autoTokenRefresh !== false,
    accounts: accounts.length ? accounts : base.accounts
  };
}
function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function tokenFile() {
  return path.join(app.getPath('userData'), 'token-usage.json');
}
function loadTokenCache() {
  if (tokenCacheLoaded) return;
  tokenCacheLoaded = true;
  try {
    const cached = JSON.parse(fs.readFileSync(tokenFile(), 'utf8'));
    if (cached && typeof cached === 'object' && !Array.isArray(cached)) {
      for (const [id, value] of Object.entries(cached)) {
        if (!/^[a-zA-Z0-9_-]{1,40}$/.test(id) || value?.available !== true ||
            !Number.isFinite(value.checkedAt)) continue;
        tokenUsageById.set(id, {
          available: true,
          planName: typeof value.planName === 'string' ? value.planName.slice(0, 40) : null,
          weekUsedPercent: Number.isFinite(value.weekUsedPercent) ? Math.min(100, Math.max(0, value.weekUsedPercent)) : null,
          weekResetText: typeof value.weekResetText === 'string' ? value.weekResetText.slice(0, 80) : null,
          additionalTokensRemaining: typeof value.additionalTokensRemaining === 'string' ? value.additionalTokensRemaining.slice(0, 80) : (typeof value.remainingText === 'string' ? value.remainingText.slice(0, 80) : null),
          additionalUsedPercent: Number.isFinite(value.additionalUsedPercent) ? Math.min(100, Math.max(0, value.additionalUsedPercent)) : (Number.isFinite(value.usedPercent) ? Math.min(100, Math.max(0, value.usedPercent)) : null),
          additionalDoesNotExpire: value.additionalDoesNotExpire === true,
          remainingText: typeof value.remainingText === 'string' ? value.remainingText.slice(0, 80) : null,
          usedPercent: Number.isFinite(value.usedPercent) ? Math.min(100, Math.max(0, value.usedPercent)) : null,
          resetText: typeof value.resetText === 'string' ? value.resetText.slice(0, 80) : null,
          checkedAt: value.checkedAt,
          source: 'Muse Settings > General > Usage'
        });
      }
    }
  } catch {}
}
function saveTokenCache() {
  const serializable = {};
  for (const [id, value] of tokenUsageById.entries()) {
    if (value?.available === true) serializable[id] = value;
  }
  const file = tokenFile();
  const temporary = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temporary, JSON.stringify(serializable, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, file);
}
function readSettings() {
  try { return clean(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); }
  catch { return defaults(); }
}
function saveSettings(value) {
  const data = clean(value);
  const file = settingsFile();
  const temporary = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, file);
  return data;
}
function currentAccountIds() {
  return new Set(readSettings().accounts.map(account => account.id));
}
function status(id, state, detail = '') {
  statusById.set(id, { id, state, detail, updatedAt: Date.now() });
  if (win && !win.isDestroyed()) win.webContents.send('muse:status', { id, state, detail, updatedAt: Date.now() });
}
function getSessionStats() {
  loadTokenCache();
  const configured = readSettings().accounts;
  return {
    activeId,
    accounts: configured.map(account => {
      const id = account.id;
      return {
        id,
        opened: views.has(id),
        active: activeId === id,
        openedAt: openedAt.get(id) || null,
        state: statusById.get(id)?.state || (views.has(id) ? 'opened' : 'not-opened'),
        detail: statusById.get(id)?.detail || '',
        token: tokenUsageById.get(id) || null,
        tokenCheck: tokenCheckById.get(id) || null
      };
    })
  };
}
function httpsOnly(raw) {
  try { return new URL(raw).protocol === 'https:'; }
  catch { return false; }
}
function partitionForAccount(id) {
  const legacySlot = /^account-(\\d{2})$/.exec(id);
  return legacySlot
    ? 'persist:azwa-muse-account-' + legacySlot[1]
    : 'persist:azwa-canvas-' + id;
}

function createView(id) {
  if (views.has(id)) return views.get(id);
  const partition = partitionForAccount(id);
  const accountSession = session.fromPartition(partition);
  accountSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  accountSession.setPermissionCheckHandler(() => false);

  const view = new WebContentsView({
    webPreferences: {
      partition,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: true
    }
  });
  view.setBackgroundColor('#ffffff');
  view.setBounds(bounds);
  view.setVisible(false);

  const contents = view.webContents;
  contents.setWindowOpenHandler(({ url }) => httpsOnly(url)
    ? {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 980,
          height: 760,
          autoHideMenuBar: true,
          webPreferences: {
            partition,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false
          }
        }
      }
    : { action: 'deny' });
  contents.on('will-navigate', (event, url) => {
    if (!httpsOnly(url)) event.preventDefault();
  });
  contents.on('did-start-loading', () => status(id, 'loading', 'Memuat Muse…'));
  contents.on('did-finish-load', () => status(id, 'loaded', 'Halaman Muse selesai dimuat. Login belum diverifikasi.'));
  contents.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
    if (mainFrame && code !== -3) status(id, 'error', description + ' (' + code + ')');
  });
  contents.on('render-process-gone', () => status(id, 'error', 'Proses halaman berhenti. Coba muat ulang.'));
  views.set(id, view);
  win.contentView.addChildView(view);
  contents.loadURL(MUSE_URL).catch(error => status(id, 'error', error.message));
  return view;
}
function hideViews() {
  for (const view of views.values()) view.setVisible(false);
  activeId = null;
}
function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1040,
    minHeight: 700,
    title: 'AZWA CANVAS',
    autoHideMenuBar: true,
    backgroundColor: '#0c0a14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('resize', () => {
    if (activeId !== null) views.get(activeId)?.setBounds(bounds);
  });
  win.on('closed', () => {
    for (const view of views.values()) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    }
    views.clear();
    win = null;
  });
}

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:save', (_event, value) => saveSettings(value));
ipcMain.handle('muse:session-stats', () => getSessionStats());

const MUSE_ORIGINS = new Set(['https://muse.ai', 'https://www.muse.ai']);
function safeMuseUrl(raw) {
  try {
    const parsed = new URL(raw, MUSE_URL);
    return MUSE_ORIGINS.has(parsed.origin) ? parsed.href : null;
  } catch {
    return null;
  }
}
const unifiedChatScan = `(() => {
  const norm = value => (value || '').replace(/\\s+/g, ' ').trim();
  const origin = location.origin;
  if (!['https://muse.ai', 'https://www.muse.ai'].includes(origin)) {
    return { ready: false, chats: [] };
  }
  const chats = [{ title: 'Main Chat', url: 'https://muse.ai/', kind: 'main' }];
  const seen = new Set(chats.map(item => item.url));
  const candidates = Array.from(document.querySelectorAll('a[href]'));
  for (const anchor of candidates) {
    if (!anchor || !anchor.href) continue;
    let target;
    try { target = new URL(anchor.href, location.href); } catch { continue; }
    if (target.origin !== origin) continue;
    const route = target.pathname.toLowerCase();
    const marker = [
      anchor.getAttribute('data-testid'),
      anchor.getAttribute('aria-label'),
      anchor.getAttribute('data-conversation-id'),
      anchor.getAttribute('data-thread-id')
    ].filter(Boolean).join(' ');
    const isChatRoute = /(?:^|\\/)(?:chats?|conversations?|threads?|side[-_]?chats?|c)(?:\\/|$)/i.test(route);
    const isChatMarker = /chat|conversation|thread/i.test(marker);
    if (!isChatRoute && !isChatMarker) continue;
    if (/settings|usage|billing|profile|logout|login/i.test(route)) continue;
    const title = norm(anchor.innerText || anchor.getAttribute('aria-label') || anchor.title || '');
    if (!title || title.length > 100 || /^(chats?|new chat|settings|search|menu)$/i.test(title)) continue;
    const url = target.href;
    if (seen.has(url)) continue;
    seen.add(url);
    chats.push({ title, url, kind: 'conversation' });
    if (chats.length >= 100) break;
  }
  return { ready: true, chats };
})()`;
ipcMain.handle('muse:unified-chats', async event => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  const result = [];
  for (const account of readSettings().accounts) {
    const view = views.get(account.id);
    if (!view || view.webContents.isDestroyed()) {
      result.push({ accountId: account.id, accountName: account.name, state: 'not-opened', chats: [] });
      continue;
    }
    try {
      const currentUrl = safeMuseUrl(view.webContents.getURL());
      if (!currentUrl) {
        result.push({ accountId: account.id, accountName: account.name, state: 'not-muse', chats: [] });
        continue;
      }
      const scanned = await view.webContents.executeJavaScript(unifiedChatScan, true);
      result.push({
        accountId: account.id,
        accountName: account.name,
        state: scanned?.ready ? 'ready' : 'unavailable',
        chats: Array.isArray(scanned?.chats) ? scanned.chats.slice(0, 100) : []
      });
    } catch {
      result.push({ accountId: account.id, accountName: account.name, state: 'unavailable', chats: [] });
    }
  }
  return result;
});
ipcMain.handle('muse:open-chat', async (event, payload) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  const id = payload?.accountId;
  if (typeof id !== 'string' || !currentAccountIds().has(id)) throw new Error('Akun tidak terdaftar.');
  const target = safeMuseUrl(payload?.url || MUSE_URL);
  if (!target) throw new Error('Tautan percakapan tidak valid.');
  hideViews();
  const view = createView(id);
  view.setBounds(bounds);
  view.setVisible(true);
  activeId = id;
  if (!openedAt.has(id)) openedAt.set(id, Date.now());
  if (view.webContents.getURL() !== target) {
    await view.webContents.loadURL(target);
  }
  status(id, 'opened', 'Percakapan dibuka dari Chat Gabungan. Login belum diverifikasi.');
  return { id, url: target };
});


ipcMain.handle('muse:refresh-token-data', async (event, accountId = null) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  const configured = readSettings().accounts;
  const targets = accountId
    ? configured.filter(item => item.id === accountId)
    : configured;
  if (accountId && !targets.length) throw new Error('Akun tidak terdaftar.');
  const updated = [];
  for (const account of targets) {
    const id = account.id;
    let checker = null;
    try {
      const checkerSession = session.fromPartition(partitionForAccount(id));
      checkerSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      checkerSession.setPermissionCheckHandler(() => false);
      checker = new BrowserWindow({
        show: false,
        skipTaskbar: true,
        width: 1120,
        height: 820,
        autoHideMenuBar: true,
        webPreferences: {
          partition: partitionForAccount(id),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
          backgroundThrottling: false
        }
      });
      checker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      checker.webContents.on('will-navigate', (navEvent, url) => {
        if (!url.startsWith('https://muse.ai/') && !url.startsWith('https://www.muse.ai/')) navEvent.preventDefault();
      });
      await checker.loadURL(MUSE_URL);
      const result = await checker.webContents.executeJavaScript(`(async () => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const norm = value => (value || '').replace(/\\s+/g, ' ').trim();
  const visible = element => {
    if (!element || !element.isConnected) return false;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const controls = () => Array.from(document.querySelectorAll('button,[role=button],a,[aria-label],[title]')).filter(visible);
  const labelOf = element => norm([element.innerText, element.getAttribute('aria-label'), element.getAttribute('title')].filter(Boolean).join(' ')).toLowerCase();
  const findAction = labels => controls().find(element => {
    const label = labelOf(element);
    return labels.some(candidate => label === candidate || label.startsWith(candidate + ' '));
  });
  const clickAndWait = async (labels, timeout = 7000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const element = findAction(labels);
      if (element) { element.click(); await sleep(650); return true; }
      await sleep(250);
    }
    return false;
  };
  const parseUsage = () => {
    const text = norm(document.body?.innerText || '');
    const lower = text.toLowerCase();
    const additionalIndex = lower.lastIndexOf('additional tokens');
    if (!/(week|weekly)/i.test(text)) return null;
    const weeklyEnd = additionalIndex >= 0 ? additionalIndex : text.length;
    const before = text.slice(0, weeklyEnd);
    const after = additionalIndex >= 0 ? text.slice(additionalIndex) : '';
    const weekIndex = lower.lastIndexOf('week', weeklyEnd);
    const weeklyText = weekIndex >= 0 ? text.slice(weekIndex, weeklyEnd) : before;
    const weekMatch = weeklyText.match(/(?:week|weekly limit)[^%]{0,90}?([0-9]{1,3}(?:[.,][0-9]+)?)\\s*%\\s*used/i) || weeklyText.match(/([0-9]{1,3}(?:[.,][0-9]+)?)\\s*%\\s*used/i);
    const resetMatch = weeklyText.match(/(?:weekly limit resets(?: on)?|resets?)\\s+([^.;·|]{1,60})/i);
    const extraBalance = after.match(/([0-9][0-9,.]*\\s*(?:[KMBT]|million|billion|trillion)?\\s*tokens?\\s*(?:remaining|left))/i);
    const extraPercent = after.match(/([0-9]{1,3}(?:[.,][0-9]+)?)\\s*%\\s*used/i);
    const planMatch = before.match(/\\b(Free plan|Power plan|Maximum plan|Free|Power|Maximum)\\b/i);
    if (!weekMatch && !extraBalance && !extraPercent) return null;
    const asNumber = value => value == null ? null : Number(String(value).replace(',', '.'));
    return { available: true, planName: planMatch ? planMatch[1] : null,
      weekUsedPercent: weekMatch ? Math.min(100, Math.max(0, asNumber(weekMatch[1]))) : null,
      weekResetText: resetMatch ? norm(resetMatch[1]) : null,
      additionalTokensRemaining: extraBalance ? norm(extraBalance[1]) : null,
      additionalUsedPercent: extraPercent ? Math.min(100, Math.max(0, asNumber(extraPercent[1]))) : null,
      additionalDoesNotExpire: /does not expire|never expires|tidak kedaluwarsa/i.test(after),
      remainingText: extraBalance ? norm(extraBalance[1]) : null,
      usedPercent: extraPercent ? Math.min(100, Math.max(0, asNumber(extraPercent[1]))) : null,
      resetText: resetMatch ? norm(resetMatch[1]) : null,
      source: 'Muse Settings > General > Usage', checkedAt: Date.now() };
  };
  let result = null;
  const menuOpened = await clickAndWait(['menu', 'open menu', 'navigation menu', 'main menu']);
  if (!menuOpened) return { available: false, reason: 'Menu Muse tidak ditemukan pada halaman latar.' };
  const settingsOpened = await clickAndWait(['settings', 'open settings']);
  if (!settingsOpened) return { available: false, reason: 'Menu terbuka, tetapi tombol Settings tidak ditemukan.' };
  const general = findAction(['general']);
  if (general) { general.click(); await sleep(500); }
  const start = Date.now();
  while (Date.now() - start < 12000) {
    result = parseUsage();
    if (result) return result;
    await sleep(300);
  }
  return { available: false, reason: 'Settings terbuka, tetapi bagian Usage belum terbaca. Struktur Muse mungkin berubah.' };
})()`, true);
      tokenCheckById.set(id, {
        checkedAt: Date.now(),
        available: result?.available === true,
        reason: result?.reason || null
      });
      if (result?.available === true) {
        tokenUsageById.set(id, result);
        updated.push(id);
      }
    } catch (error) {
      tokenCheckById.set(id, {
        checkedAt: Date.now(),
        available: false,
        reason: 'Pemeriksaan latar gagal: ' + String(error.message || error).slice(0, 100)
      });
    } finally {
      if (checker && !checker.isDestroyed()) checker.destroy();
    }
  }
  saveTokenCache();
  return { ...getSessionStats(), updated };
});

ipcMain.handle('muse:open-account', (event, id) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (typeof id !== 'string' || !currentAccountIds().has(id)) throw new Error('Akun tidak terdaftar.');
  hideViews();
  const view = createView(id);
  view.setBounds(bounds);
  view.setVisible(true);
  activeId = id;
  if (!openedAt.has(id)) openedAt.set(id, Date.now());
  status(id, 'opened', 'Workspace aktif di dalam AZWA CANVAS. Login belum diverifikasi.');
  const legacySlot = /^account-(\d{2})$/.exec(id);
  const partition = legacySlot
    ? 'azwa-muse-account-' + legacySlot[1]
    : 'azwa-canvas-' + id;
  return { id, partition };
});
ipcMain.handle('muse:hide', event => {
  if (!win || event.sender !== win.webContents) return false;
  hideViews();
  return true;
});
ipcMain.on('muse:set-bounds', (event, rect) => {
  if (!win || event.sender !== win.webContents || activeId === null || !rect) return;
  const values = ['x', 'y', 'width', 'height'].map(key => Number(rect[key]));
  if (!values.every(Number.isFinite)) return;
  const [x, y, width, height] = values;
  const size = win.getContentBounds();
  if (width < 160 || height < 120 || x < 0 || y < 0 || x > size.width || y > size.height) return;
  bounds = {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(Math.min(width, size.width - x))),
    height: Math.max(1, Math.round(Math.min(height, size.height - y)))
  };
  views.get(activeId)?.setBounds(bounds);
});
for (const [channel, action] of [
  ['muse:back', contents => { if (contents.canGoBack()) contents.goBack(); }],
  ['muse:forward', contents => { if (contents.canGoForward()) contents.goForward(); }],
  ['muse:reload', contents => contents.reload()]
]) {
  ipcMain.handle(channel, event => {
    if (!win || event.sender !== win.webContents || activeId === null) return false;
    const contents = views.get(activeId)?.webContents;
    if (!contents) return false;
    action(contents);
    return true;
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('id.azwacanvas.pc');
  app.setName('AZWA CANVAS');
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
