'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_ACCOUNTS = 10;
const MUSE_URL = 'https://muse.ai/';
const TEAM_ROLES = [
  'Bos', 'Wakil Bos', 'Manager', 'SPV', 'Team Leader',
  'Copywriter', 'Desainer Grafis', 'Video Editor 1', 'Video Editor 2', 'Video Editor 3'
];
const teamBridgeStates = new Map();
const groupJobs = new Map();
// Track per-room New Chat creation promises; shared by IPC handlers and the job runner.
const roomProvisionJobs = new Map();
let teamBridgeScript = null;
let groupJobRunning = false;
let win = null;
let activeId = null;
let activeGroupViewKey = null;
let bounds = { x: 250, y: 160, width: 900, height: 600 };
const views = new Map();
// Group threads use isolated WebContentsViews that share only the account's
// authenticated session partition; they never navigate the account's main workspace.
const groupViews = new Map();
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
    groupName: 'Chat grup',
    groupChats: [{ id: 'group-main', title: 'Chat grup', createdAt: Date.now(), fresh: false, threads: {} }],
    activeGroupChatId: 'group-main',
    accounts: [
      { id: 'account-01', name: 'Panic', nameMode: 'manual', teamRole: TEAM_ROLES[0] },
      { id: 'account-02', name: 'Kero', nameMode: 'manual', teamRole: TEAM_ROLES[1] }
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
    const rawName = typeof item.name === 'string' ? item.name.trim().slice(0, 48) : '';
    if (!rawName || /^account\s+\d+$/i.test(rawName)) continue;
    const name = rawName;
    const nameMode = item.nameMode === 'auto' || /^akun\s+\d+$/i.test(name) ? 'auto' : 'manual';
    unique.add(id);
    const teamRole = typeof item.teamRole === 'string' && item.teamRole.trim()
      ? item.teamRole.trim().slice(0, 40)
      : (TEAM_ROLES[accounts.length] || 'Anggota Tim');
    accounts.push({ id, name, nameMode, teamRole });
  }
  const finalAccounts = accounts.length ? accounts : base.accounts;
  const accountIds = new Set(finalAccounts.map(item => item.id));
  const rawGroups = Array.isArray(value?.groupChats) && value.groupChats.length
    ? value.groupChats : [{ id: 'group-main', title: value?.groupName || 'Chat grup', fresh: false, threads: {} }];
  const groupIds = new Set();
  const groupChats = [];
  for (let i = 0; i < rawGroups.length && groupChats.length < 50; i++) {
    const item = rawGroups[i];
    if (!item || typeof item !== 'object') continue;
    const id = cleanId(item.id, 'group-' + String(i + 1).padStart(2, '0'));
    if (groupIds.has(id) || !id.startsWith('group-')) continue;
    groupIds.add(id);
    const threads = {};
    if (item.threads && typeof item.threads === 'object' && !Array.isArray(item.threads)) {
      for (const [accountId, rawUrl] of Object.entries(item.threads)) {
        if (!accountIds.has(accountId) || typeof rawUrl !== 'string' || rawUrl.length > 2048) continue;
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === 'https:' && ['muse.ai','www.muse.ai'].includes(parsed.hostname)) {
            threads[accountId] = parsed.href;
          }
        } catch {}
      }
    }
    groupChats.push({
      id,
      title: typeof item.title === 'string' ? (item.title.trim().slice(0, 60) || 'Chat baru') : 'Chat baru',
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
      fresh: item.fresh === true,
      archived: item.archived === true,
      threadMode: item.threadMode === 'isolated' ? 'isolated' : 'legacy',
      threads
    });
  }
  if (!groupChats.length) groupChats.push(...base.groupChats);
  const activeGroupChatId = groupChats.some(item => item.id === value?.activeGroupChatId)
    ? value.activeGroupChatId : groupChats[0].id;
  return {
    owner: typeof value?.owner === 'string' ? (value.owner.trim().slice(0, 40) || 'Admin') : 'Admin',
    theme: value?.theme === 'light' ? 'light' : 'dark',
    autoTokenRefresh: value?.autoTokenRefresh !== false,
    groupName: typeof value?.groupName === 'string' ? (value.groupName.trim().slice(0, 60) || 'Chat grup') : 'Chat grup',
    groupChats,
    activeGroupChatId,
    accounts: finalAccounts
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
  const legacySlot = /^account-(\d{2})$/.exec(id);
  return legacySlot
    ? 'persist:azwa-muse-account-' + legacySlot[1]
    : 'persist:azwa-canvas-' + id;
}

function teamBridgeState(id) {
  if (!teamBridgeStates.has(id)) {
    teamBridgeStates.set(id, {
      slot: '__rm_' + crypto.randomBytes(16).toString('hex'),
      probe: crypto.randomBytes(16).toString('hex'),
      proof: crypto.randomBytes(16).toString('hex'),
      nonce: crypto.randomBytes(32).toString('hex'),
      installedForUrl: '',
      compromised: false
    });
  }
  return teamBridgeStates.get(id);
}
function loadTeamBridgeScript() {
  if (teamBridgeScript !== null) return teamBridgeScript;
  teamBridgeScript = fs.readFileSync(path.join(__dirname, 'renderer', 'muse-bridge.js'), 'utf8');
  return teamBridgeScript;
}
function trustedMuseView(view) {
  if (!view || view.webContents.isDestroyed()) return false;
  try { return new Set(['https://muse.ai', 'https://www.muse.ai']).has(new URL(view.webContents.getURL()).origin); }
  catch { return false; }
}
async function installTeamBridge(id, view) {
  if (!trustedMuseView(view)) throw new Error('Halaman akun bukan muse.ai.');
  const state = teamBridgeState(id);
  if (state.compromised) throw new Error('Pemeriksaan keamanan halaman gagal. Muat ulang akun sebelum melanjutkan.');
  const currentUrl = view.webContents.getURL();
  if (state.installedForUrl === currentUrl) return;
  const source = loadTeamBridgeScript();
  const code = `(() => {
    "use strict";
    if (!['https://muse.ai','https://www.muse.ai'].includes(location.origin) || top !== self) return 'origin';
    const d = Object.getOwnPropertyDescriptor(window, ${JSON.stringify(state.slot)});
    if (d) {
      if (typeof d.value === 'function' && !d.writable && !d.configurable) {
        try { if (d.value(${JSON.stringify(state.probe)}) === ${JSON.stringify(state.proof)}) return 'ok'; } catch {}
      }
      return 'conflict';
    }
    const init = (\n${source}\n);
    return init(${JSON.stringify(state.slot)}, ${JSON.stringify(state.probe)}, ${JSON.stringify(state.proof)}, ${JSON.stringify(state.nonce)}) ? 'ok' : 'conflict';
  })()`;
  const result = await view.webContents.executeJavaScript(code, true);
  if (result !== 'ok') {
    if (result === 'conflict') state.compromised = true;
    throw new Error('Jembatan Muse tidak dapat dipasang (' + String(result) + ').');
  }
  state.installedForUrl = currentUrl;
}
async function callTeamMuse(id, view, args) {
  if (!trustedMuseView(view)) return 'blocked';
  const state = teamBridgeState(id);
  if (state.compromised) return 'blocked';
  if (state.installedForUrl !== view.webContents.getURL()) {
    try { await installTeamBridge(id, view); }
    catch (error) { return 'missing'; }
  }
  const payload = { ...args, nonce: state.nonce };
  const value = JSON.stringify(payload).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const code = `(() => {
    "use strict";
    if (!['https://muse.ai','https://www.muse.ai'].includes(location.origin) || top !== self) return 'blocked';
    const d = Object.getOwnPropertyDescriptor(window, ${JSON.stringify(state.slot)});
    if (!d) return 'missing';
    if (typeof d.value !== 'function' || d.writable || d.configurable) return 'blocked';
    try {
      if (d.value(${JSON.stringify(state.probe)}) !== ${JSON.stringify(state.proof)}) return 'blocked';
      return d.value(${value});
    } catch { return 'invalid'; }
  })()`;
  return view.webContents.executeJavaScript(code, true);
}
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
async function waitForMusePage(view, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (view.webContents.isDestroyed()) throw new Error('Workspace akun tertutup.');
    if (trustedMuseView(view)) {
      try {
        const ready = await view.webContents.executeJavaScript('document.readyState', true);
        if (ready === 'complete' || ready === 'interactive') return;
      } catch {}
    }
    await delay(400);
  }
  throw new Error('Muse belum selesai dimuat. Periksa koneksi atau login akun.');
}
async function getTeamView(id) {
  if (!currentAccountIds().has(id)) throw new Error('Akun tidak terdaftar.');
  const view = views.get(id) || createView(id);
  await waitForMusePage(view);
  await installTeamBridge(id, view);
  return view;
}
async function readVisibleMuseEmail(view) {
  const script = [
    '(() => {',
    '  const visible = element => {',
    '    if (!element || !element.isConnected) return false;',
    '    const rect = element.getBoundingClientRect();',
    '    const style = getComputedStyle(element);',
    '    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && !element.closest("[hidden],[aria-hidden=true]");',
    '  };',
    '  const roots = Array.from(document.querySelectorAll("header,nav,[role=navigation],[data-testid*=profile i],[data-testid*=account i],[aria-label*=profile i],[aria-label*=account i]")).filter(visible);',
    '  const values = [];',
    '  for (const root of roots) {',
    '    values.push(root.innerText || "");',
    '    for (const node of [root, ...root.querySelectorAll("[aria-label],[title],[alt]")]) {',
    '      if (!visible(node)) continue;',
    '      for (const key of ["aria-label","title","alt"]) { const value=node.getAttribute?.(key); if(value) values.push(value); }',
    '    }',
    '  }',
    '  const matches = values.join(" ").match(/[A-Z0-9._%+-]+@(?:[A-Z0-9.-]+\\.[A-Z]{2,}|gmail|yahoo|outlook|hotmail)/ig) || [];',
    '  return matches.length ? matches[0].toLowerCase() : "";',
    '})()'
  ].join('\n');
  try {
    const email = await view.webContents.executeJavaScript(script, true);
    return typeof email === 'string' ? email.slice(0, 160) : '';
  } catch {
    return '';
  }
}
function emailDisplayName(email) {
  const local = String(email || '').split('@')[0] || '';
  const cleaned = local.replace(/[._+-]+/g, ' ').replace(/\d+$/g, '').trim();
  if (!cleaned) return '';
  return cleaned.split(/\s+/).map(part => part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : '').join(' ');
}
function resolveGroupDisplayName(account, email) {
  if (account.nameMode !== 'auto' && account.name) return account.name;
  return emailDisplayName(email) || account.name || 'Akun Muse';
}
function groupRoomById(id, settings = readSettings()) {
  return settings.groupChats.find(room => room.id === id) || null;
}
function groupTopicTitle(prompt) {
  const value = String(prompt || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = value.toLowerCase();
  if (/daging|ayam|ikan|sapi|masak|makanan|makan|kulkas|suhu|layak dimakan/.test(lower) && /sisa|kulkas|suhu|semalam|kemarin|jam|layak|basi|masak/.test(lower)) return 'Keamanan Daging Sisa';
  if (/jadwal|agenda|meeting|rapat|kamis|jumat|senin|selasa|rabu|sabtu|minggu/.test(lower)) return 'Jadwal dan Agenda';
  if (/anak|bayi|balita|sekolah|parenting/.test(lower)) return 'Kesehatan dan Perawatan Anak';
  if (/hamil|kehamilan|bumil|janin/.test(lower)) return 'Konsultasi Kehamilan';
  if (/video|konten|youtube|tiktok|reels|caption|thumbnail/.test(lower)) return 'Ide dan Produksi Konten';
  if (/aplikasi|program|kode|coding|bug|error|software|exe/.test(lower)) return 'Pengembangan Aplikasi';
  if (/harga|budget|biaya|murah|mahal|beli|belanja/.test(lower)) return 'Perbandingan Harga dan Budget';
  const words = value.replace(/[^a-zA-Z0-9\s-]/g, ' ').split(/\s+/).filter(word => word.length > 2 && !/^(yang|dan|atau|untuk|dengan|pada|dari|apakah|bagaimana|tolong|saya|aku|ini|itu|the|and|for|what|how)$/i.test(word));
  if (!words.length) return 'Diskusi Baru';
  return words.slice(0, 5).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ').slice(0, 54);
}
function validMuseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['muse.ai','www.muse.ai'].includes(url.hostname);
  } catch {
    return false;
  }
}
function saveGroupThread(groupChatId, accountId, url) {
  if (!validMuseUrl(url)) throw new Error('URL percakapan Muse tidak valid.');
  const settings = readSettings();
  const room = groupRoomById(groupChatId, settings);
  if (!room) throw new Error('Ruang grup tidak ditemukan.');
  if (!settings.accounts.some(account => account.id === accountId)) throw new Error('Akun tidak terdaftar.');
  room.threads[accountId] = new URL(url).href;
  room.threadMode = 'isolated';
  saveSettings(settings);
  return room;
}
async function assertMuseLoggedIn(view) {
  const loginScript = [
    '(() => {',
    '  const password = !!document.querySelector("input[type=password],input[autocomplete=one-time-code]");',
    '  const labels = Array.from(document.querySelectorAll("button,[role=button],a")).filter(element => {',
    '    const rect = element.getBoundingClientRect(); const style = getComputedStyle(element);',
    '    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";',
    '  }).map(element => (element.innerText || element.getAttribute("aria-label") || element.title || "").trim());',
    '  const signIn = labels.some(label => /^(sign in|log in|login|masuk|continue with google)$/i.test(label));',
    '  return { loginRequired: password || signIn };',
    '})()'
  ].join('\n');
  const result = await view.webContents.executeJavaScript(loginScript, true);
  if (result?.loginRequired) throw new Error('Belum login ke Muse.');
}
function groupViewKey(groupChatId, accountId) {
  return groupChatId + "::" + accountId;
}
function groupBridgeId(groupChatId, accountId) {
  return accountId + "__group__" + groupChatId;
}
async function getGroupView(groupChatId, account) {
  if (!groupRoomById(groupChatId)) throw new Error('Ruang grup tidak ditemukan.');
  if (!currentAccountIds().has(account.id)) throw new Error('Akun tidak terdaftar.');
  const key = groupViewKey(groupChatId, account.id);
  if (groupViews.has(key)) {
    const existing = groupViews.get(key);
    await waitForMusePage(existing);
    return existing;
  }
  const partition = partitionForAccount(account.id);
  const accountSession = session.fromPartition(partition);
  accountSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  accountSession.setPermissionCheckHandler(() => false);
  const view = new WebContentsView({ webPreferences: {
    partition, nodeIntegration: false, contextIsolation: true, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, spellcheck: true
  }});
  view.setBackgroundColor('#ffffff');
  view.setBounds(bounds);
  view.setVisible(false);
  const contents = view.webContents;
  contents.setWindowOpenHandler(({ url }) => httpsOnly(url) ? {
    action: 'allow',
    overrideBrowserWindowOptions: { width: 980, height: 760, autoHideMenuBar: true,
      webPreferences: { partition, nodeIntegration: false, contextIsolation: true,
        sandbox: true, webSecurity: true, allowRunningInsecureContent: false } }
  } : { action: 'deny' });
  contents.on('will-navigate', (event, url) => { if (!httpsOnly(url)) event.preventDefault(); });
  const bridgeId = groupBridgeId(groupChatId, account.id);
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) teamBridgeState(bridgeId).installedForUrl = '';
  });
  contents.on('render-process-gone', () => roomEvent(groupChatId, {
    kind: 'group-view-error', accountId: account.id, message: 'Proses workspace grup berhenti. Coba ulang.'
  }));
  groupViews.set(key, view);
  win.contentView.addChildView(view);
  contents.loadURL(MUSE_URL).catch(error => roomEvent(groupChatId, {
    kind: 'group-view-error', accountId: account.id, message: String(error.message || error)
  }));
  await waitForMusePage(view);
  return view;
}
async function navigateGroupToThread(groupChatId, account, url) {
  if (!validMuseUrl(url)) throw new Error('Alamat percakapan grup Muse tidak valid.');
  const view = await getGroupView(groupChatId, account);
  const target = new URL(url).href;
  if (view.webContents.getURL() !== target) {
    await view.webContents.loadURL(target);
    await waitForMusePage(view, 60000);
    teamBridgeState(groupBridgeId(groupChatId, account.id)).installedForUrl = '';
    await installTeamBridge(groupBridgeId(groupChatId, account.id), view);
  }
  return view;
}
async function createMuseChatForAccount(account, groupChatId) {
  const view = await getGroupView(groupChatId, account);
  const bridgeId = groupBridgeId(groupChatId, account.id);
  // Native click coordinates work against the active WebContentsView. Show this account
  // only for the duration of the New Chat click, then hide it again.
  hideViews();
  view.setBounds(bounds);
  view.setVisible(true);
  view.webContents.focus();
  activeId = null;
  activeGroupViewKey = groupViewKey(groupChatId, account.id);
  try {
    await assertMuseLoggedIn(view);
    let prepared = null;
    let navigationClicked = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      prepared = await callTeamMuse(bridgeId, view, { op: 'newChatPrepare' });
      if (prepared?.state === 'ready') break;
      if (prepared?.state === 'navigate-main' || prepared?.state === 'navigate-chats') {
        if (!navigationClicked) {
          const x = Math.round(prepared.x), y = Math.round(prepared.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Posisi tombol kembali ke Chat utama tidak valid.');
          view.webContents.sendInputEvent({ type: 'mouseMove', x, y });
          view.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
          view.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
          navigationClicked = true;
        }
        await delay(900);
        continue;
      }
      if (prepared?.state === 'ambiguous-navigation') {
        throw new Error('Muse menampilkan lebih dari satu kontrol kembali ke Chat utama; AZWA tidak memilih secara acak.');
      }
      if (prepared?.state === 'history-loading' || prepared?.state === 'not-ready' || prepared === 'missing') {
        await delay(500);
        continue;
      }
      if (prepared?.state === 'not-found') {
        const visible = Array.isArray(prepared.candidates)
          ? prepared.candidates.map(item => [item.label, item.pel, item.testid].filter(Boolean).join(' / ')).filter(Boolean).join('; ')
          : '';
        throw new Error('Tombol New Chat tidak dikenali pada halaman Muse. Kontrol yang terlihat: ' +
          (visible || 'tidak ada label tombol yang terbaca') +
          '. Pastikan Muse berada di halaman Chat utama, bukan Feed, Ideas, atau Settings.');
      }
      if (prepared?.state === 'ambiguous') {
        throw new Error('Ada lebih dari satu tombol New Chat; AZWA tidak memilih tombol secara acak.');
      }
      if (prepared?.state === 'draft') throw new Error('Ada draf pesan di Muse. Kirim atau hapus draf terlebih dahulu.');
      if (prepared?.state === 'approval') throw new Error('Muse sedang menunggu persetujuan.');
      if (prepared?.state === 'busy') throw new Error('Muse masih menghasilkan jawaban. Tunggu sampai selesai sebelum membuat ruang baru.');
      throw new Error('Tidak bisa menyiapkan New Chat Muse (' + String(prepared?.state || prepared) + ').');
    }
    if (prepared?.state !== 'ready') throw new Error('Halaman Muse belum siap untuk membuat percakapan baru.');
    const x = Math.round(prepared.x), y = Math.round(prepared.y);
    try {
      view.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      view.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      view.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    } catch (error) {
      throw new Error('Klik New Chat gagal: ' + String(error.message || error));
    }
    const started = Date.now();
    while (Date.now() - started < 30000) {
      if (!trustedMuseView(view)) {
        await delay(300);
        continue;
      }
      const state = await callTeamMuse(bridgeId, view, {
        op: 'newChatState',
        beforeUrl: prepared.beforeUrl,
        beforeThread: prepared.beforeThread
      });
      if (state && typeof state === 'object' && state.state === 'ready' && validMuseUrl(state.url)) {
        return { url: new URL(state.url).href, thread: String(state.thread || '').slice(0, 180) };
      }
      await delay(350);
    }
    throw new Error('Muse tidak mengonfirmasi percakapan baru. Riwayat lama tidak dihapus; AZWA tidak akan mengirim ke ruang yang belum terverifikasi.');
  } finally {
    view.setVisible(false);
    if (activeGroupViewKey === groupViewKey(groupChatId, account.id)) activeGroupViewKey = null;
    if (activeId === account.id) activeId = null;
  }
}
async function inspectGroupAccount(account, runId, groupChatId) {
  const settings = readSettings();
  const room = groupRoomById(groupChatId, settings);
  if (!room) throw new Error('Ruang grup tidak ditemukan.');
  const bridgeId = groupBridgeId(groupChatId, account.id);
  let view = await getGroupView(groupChatId, account);
  let threadUrl = room.threads[account.id] || '';
  if (!threadUrl) throw new Error('Percakapan Muse khusus ruang grup ini belum tersedia. Buat ulang ruang atau coba provisioning.');
  if (view.webContents.getURL() !== threadUrl) view = await navigateGroupToThread(groupChatId, account, threadUrl);
  await assertMuseLoggedIn(view);
  await installTeamBridge(bridgeId, view);

  const email = await readVisibleMuseEmail(view);
  const review = runId + '-' + account.id + '-' + crypto.randomBytes(6).toString('hex');
  for (let attempt = 0; attempt < 25; attempt++) {
    const result = await callTeamMuse(bridgeId, view, { op: 'inspect', idle: true, review });
    if (result === 'wait' || result === 'missing') {
      if (result === 'missing') {
        teamBridgeState(bridgeId).installedForUrl = '';
        await installTeamBridge(bridgeId, view);
      }
      await delay(500);
      continue;
    }
    if (result && typeof result === 'object' && result.ticket) {
      return {
        accountId: account.id,
        accountName: account.name,
        displayName: resolveGroupDisplayName(account, email),
        email,
        account: String(result.account || '').slice(0, 100),
        thread: String(result.thread || '').slice(0, 100),
        threadUrl: view.webContents.getURL(),
        bridgeId,
        ticket: result.ticket,
        view
      };
    }
    const reason = result === 'draft' ? 'Ada draf atau lampiran yang belum dikirim.'
      : result === 'approval' ? 'Muse sedang menunggu persetujuan.'
      : result === 'ambiguous' ? 'Ada lebih dari satu kolom pesan.'
      : result === 'manual' ? 'Tujuan percakapan belum dapat diverifikasi.'
      : result === 'busy' ? 'Akun sedang menjalankan pekerjaan lain.'
      : 'Kolom chat Muse belum siap (' + String(result) + ').';
    throw new Error(reason);
  }
  const diagnosis = await callTeamMuse(bridgeId, view, { op: 'diagnose' });
  const candidates = Array.isArray(diagnosis?.candidates) ? diagnosis.candidates : [];
  const details = candidates.map(item => [item.tag, item.role, item.placeholder, item.aria, item.testid]
    .filter(Boolean).join('/')).filter(Boolean).join(', ');
  throw new Error('Kolom chat Muse belum dikenali. Ditemukan ' + candidates.length +
    ' kolom teks yang terlihat' + (details ? ': ' + details : '') +
    '. Pastikan akun berada di tab Chat utama Muse, bukan Feed, Ideas, Settings, atau jendela login.');
}
function groupEvent(jobId, data) {
  const job = groupJobs.get(jobId);
  if (win && !win.isDestroyed()) win.webContents.send('group-chat:event', {
    jobId, groupChatId: job?.groupChatId || data.groupChatId || '', ...data
  });
}
function roomEvent(groupChatId, data) {
  if (win && !win.isDestroyed()) win.webContents.send('group-chat:room-event', { groupChatId, ...data });
}
function captureActiveMuseThreads() {
  const settings = readSettings();
  const room = groupRoomById(settings.activeGroupChatId, settings);
  if (!room || room.fresh) return room;
  let changed = false;
  for (const account of settings.accounts) {
    if (room.threads[account.id]) continue;
    const view = views.get(account.id);
    if (!view || !trustedMuseView(view)) continue;
    const url = view.webContents.getURL();
    if (validMuseUrl(url)) {
      room.threads[account.id] = new URL(url).href;
      changed = true;
    }
  }
  if (changed) saveSettings(settings);
  return room;
}
async function provisionGroupChatThreads(groupChatId) {
  let settings = readSettings();
  let room = groupRoomById(groupChatId, settings);
  if (!room) return;
  const accounts = settings.accounts;
  if (room.threadMode !== 'isolated') {
    // Legacy room URLs pointed into the visible account workspace. Keep Muse history
    // untouched, but unlink those URLs so this room receives its own private threads.
    room.threads = {};
    room.threadMode = 'isolated';
    saveSettings(settings);
  }
  roomEvent(groupChatId, { kind: 'provision-started', total: accounts.length });
  // New Chat clicks require a real, focused WebContentsView. Provision sequentially so
  // account views never compete for the one visible/native-input surface.
  for (const account of accounts) {
    settings = readSettings();
    room = groupRoomById(groupChatId, settings);
    if (!room) break;
    if (room.threads[account.id] && validMuseUrl(room.threads[account.id])) {
      roomEvent(groupChatId, {
        kind: 'provision-account', accountId: account.id, displayName: account.name,
        status: 'existing'
      });
      continue;
    }
    try {
      const created = await createMuseChatForAccount(account, groupChatId);
      saveGroupThread(groupChatId, account.id, created.url);
      roomEvent(groupChatId, {
        kind: 'provision-account', accountId: account.id, displayName: account.name,
        status: 'ready'
      });
    } catch (error) {
      roomEvent(groupChatId, {
        kind: 'provision-account', accountId: account.id, displayName: account.name,
        status: 'skipped', reason: String(error.message || error)
      });
    }
  }
  settings = readSettings();
  room = groupRoomById(groupChatId, settings);
  if (room) {
    room.fresh = !settings.accounts.every(account => validMuseUrl(room.threads[account.id] || ''));
    room.threadMode = 'isolated';
    saveSettings(settings);
  }
  roomEvent(groupChatId, { kind: 'provision-completed', threads: groupRoomById(groupChatId)?.threads || {} });
}
async function activateGroupChat(groupChatId) {
  const settings = readSettings();
  const room = groupRoomById(groupChatId, settings);
  if (!room) throw new Error('Ruang grup tidak ditemukan.');
  settings.activeGroupChatId = groupChatId;
  saveSettings(settings);
  // Selecting a group only changes AZWA's room pointer. It never navigates any
  // account's visible Muse workspace.
  const results = settings.accounts.map(account => ({
    accountId: account.id,
    status: room.threads[account.id] ? 'group-thread-saved' : 'not-created'
  }));
  return { groupChatId, results };
}
async function sendGroupMessageToAccount(job, target) {
  const view = target.view;
  const deliveryId = crypto.randomUUID();
  let result = await callTeamMuse(target.bridgeId, view, {
    op: 'prepare', id: deliveryId, ticket: target.ticket, batch: job.id
  });
  if (result !== 'ok') throw new Error(
    result === 'changed'
      ? 'Composer Muse berubah saat menyiapkan pesan. Tunggu sampai Chat selesai dimuat lalu kirim ulang.'
      : 'Persiapan pesan gagal: ' + String(result)
  );
  result = await callTeamMuse(target.bridgeId, view, { op: 'fill', id: deliveryId, text: job.prompt });
  if (result !== 'ok') throw new Error('Kolom pesan tidak dapat diisi: ' + String(result));

  let clicked = false;
  let sendResult = 'wait';
  for (let attempt = 0; attempt < 90; attempt++) {
    if (job.stopRequested) {
      await callTeamMuse(target.bridgeId, view, { op: 'clear', id: deliveryId, force: true });
      throw new Error('Pengiriman dihentikan sebelum tombol kirim ditekan.');
    }
    result = await callTeamMuse(target.bridgeId, view, { op: 'send', id: deliveryId });
    sendResult = result;
    if (result && typeof result === 'object' && result.state === 'ready') {
      const x = Math.round(result.x), y = Math.round(result.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error('Posisi tombol Kirim Muse tidak valid; pesan belum dikirim.');
      }
      try {
        // Send a trusted native Electron mouse click. HTMLElement.click() from
        // page JS is untrusted and Muse may ignore it.
        view.webContents.sendInputEvent({ type: 'mouseMove', x, y });
        view.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        view.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      } catch (error) {
        throw new Error('Input mouse native gagal. Hasil pengiriman tidak dipastikan: ' + String(error.message || error));
      }
      const marked = await callTeamMuse(target.bridgeId, view, { op: 'markSent', id: deliveryId });
      if (marked !== 'clicked') {
        throw new Error('Klik native sudah dikirim tetapi konfirmasi internal tidak cocok (' + String(marked) + '). Periksa chat Muse; AZWA tidak akan mengirim ulang.');
      }
      clicked = true;
      break;
    }
    if (result === 'wait') { await delay(650); continue; }
    if (result === 'send-missing') break;
    throw new Error('Status pengiriman: ' + String(result));
  }
  if (!clicked) {
    const diagnosis = await callTeamMuse(target.bridgeId, view, { op: 'diagnose' }).catch(() => null);
    const candidates = Array.isArray(diagnosis?.sendCandidates) ? diagnosis.sendCandidates : [];
    const candidateText = candidates.length
      ? candidates.map(item =>
          (item.label || '(tanpa label)') +
          (item.testid ? ' [' + item.testid + ']' : '') +
          (item.disabled ? ' (nonaktif)' : '')
        ).join(', ')
      : 'tidak ada tombol Send yang terlihat';
    if (sendResult === 'send-missing') {
      throw new Error('Kolom pesan Muse ditemukan, tetapi tombol kirim tidak ditemukan. Kandidat: ' + candidateText);
    }
    throw new Error('Tombol kirim Muse masih nonaktif setelah menunggu hingga 60 detik. Kandidat: ' + candidateText);
  }

  let verified = false;
  let verifyLast = '';
  let verifyStarted = Date.now();
  for (let attempt = 0; attempt < 40; attempt++) {
    result = await callTeamMuse(target.bridgeId, view, { op: 'verify', id: deliveryId });
    if (result === 'confirmed' || result === 'confirmed-reply-fallback') {
      verified = true;
      break;
    }
    if (result === 'wait') { await delay(750); continue; }
    throw new Error(result === 'uncertain'
      ? 'Pesan mungkin terkirim tetapi konteks Muse berubah. Periksa chat akun ini; AZWA tidak akan mengirim ulang otomatis.'
      : 'Konfirmasi pengiriman gagal: ' + String(result));
  }
  if (!verified) {
    const diagnosis = await callTeamMuse(target.bridgeId, view, { op: 'diagnose' }).catch(() => null);
    throw new Error(
      'Muse menerima klik, tetapi bubble pesan pengguna belum dapat diverifikasi dalam 30 detik. ' +
      'Baris chat terdeteksi: ' + String(diagnosis?.messageCount ?? 'tidak tersedia') +
      '. Periksa workspace akun ini sebelum mengulang pertanyaan.'
    );
  }
  groupEvent(job.id, {
    kind: 'account-status', accountId: target.accountId,
    displayName: target.displayName, email: target.email, status: 'thinking'
  });

  let lastResponse = '';
  let stableSince = 0;
  let responseReceived = false;
  let lastDiagnostics = null;
  for (let attempt = 0; attempt < 360; attempt++) {
    await delay(1000);
    result = await callTeamMuse(target.bridgeId, view, { op: 'teamResult', id: deliveryId });
    if (result && typeof result === 'object' && result.diagnostics) lastDiagnostics = result.diagnostics;
    if (result?.state === 'interrupted') {
      throw new Error('Percakapan berubah saat Muse menjawab. Jawaban tidak diteruskan; periksa chat akun ini.');
    }
    if (result && typeof result === 'object' && result.response) {
      responseReceived = true;
      if (result.state === 'candidate' && result.response === lastResponse) {
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= 6000) return result.response.slice(0, 16000);
      } else {
        lastResponse = result.response;
        stableSince = result.state === 'candidate' ? Date.now() : 0;
      }
    } else if (result?.state === 'working' || result?.state === 'waiting') {
      stableSince = 0;
      if (typeof result.response === 'string' && result.response) lastResponse = result.response;
    }
  }
  const diagnosticSummary = lastDiagnostics
    ? ' Diagnostik: ' + JSON.stringify({
        messageRows: lastDiagnostics.messageRows,
        baselineRows: lastDiagnostics.baselineRows,
        userRows: lastDiagnostics.userRows,
        assistantRows: lastDiagnostics.assistantRows,
        matchedUserChars: lastDiagnostics.matchedUserChars,
        replyBubbles: lastDiagnostics.replyBubbles,
        lastRoles: lastDiagnostics.lastRoles
      })
    : '';
  throw new Error((responseReceived
    ? 'Muse mulai menjawab tetapi teksnya belum stabil dalam 6 menit.'
    : 'Pesan sudah diverifikasi terkirim, tetapi Muse belum memberikan bubble jawaban dalam 6 menit.') +
    diagnosticSummary + ' Periksa workspace akun ini; AZWA tidak mengirim ulang otomatis.');
}

async function runGroupChatJob(job) {
  try {
    const initialRoom = groupRoomById(job.groupChatId);
    if (!initialRoom) throw new Error('Ruang Chat grup tidak ditemukan.');
    const initialSettings = readSettings();
    const needsProvision = initialRoom.fresh || initialRoom.threadMode !== 'isolated' ||
      initialSettings.accounts.some(account => !validMuseUrl(initialRoom.threads[account.id] || ''));
    if (needsProvision) {
      let provisioning = roomProvisionJobs.get(job.groupChatId);
      if (!provisioning) {
        provisioning = provisionGroupChatThreads(job.groupChatId).finally(() => roomProvisionJobs.delete(job.groupChatId));
        roomProvisionJobs.set(job.groupChatId, provisioning);
      }
      await provisioning;
    }
    const titleSettings = readSettings();
    const titleRoom = groupRoomById(job.groupChatId, titleSettings);
    if (titleRoom && titleRoom.titleMode !== 'manual' && (!titleRoom.title || /^chat baru [0-9]+$/i.test(titleRoom.title) || /^chat grup$/i.test(titleRoom.title))) {
      titleRoom.title = groupTopicTitle(job.prompt);
      titleRoom.titleMode = 'auto';
      saveSettings(titleSettings);
      roomEvent(job.groupChatId, { kind: 'room-title-updated', title: titleRoom.title, titleMode: 'auto' });
    }
    const accounts = readSettings().accounts;
    groupEvent(job.id, { kind: 'job-started', total: accounts.length, prompt: job.prompt });
    const checked = await Promise.all(accounts.map(async account => {
      try {
        const target = await inspectGroupAccount(account, job.id, job.groupChatId);
        return { ok: true, account, target };
      } catch (error) {
        return { ok: false, account, reason: String(error.message || error) };
      }
    }));
    const ready = checked.filter(item => item.ok);
    for (const item of checked) {
      if (item.ok) {
        groupEvent(job.id, {
          kind: 'account-status',
          accountId: item.account.id,
          displayName: item.target.displayName,
          email: item.target.email,
          status: 'ready'
        });
      } else {
        groupEvent(job.id, {
          kind: 'account-status',
          accountId: item.account.id,
          displayName: resolveGroupDisplayName(item.account, ''),
          status: 'skipped',
          reason: item.reason
        });
      }
    }
    if (!ready.length) {
      groupEvent(job.id, { kind: 'job-completed', active: 0, skipped: checked.length });
      return;
    }
    groupEvent(job.id, { kind: 'sending-started', active: ready.length, skipped: checked.length - ready.length });
    // Muse native input is delivered only to the focused, visible WebContentsView.
    // Serialize account sends; concurrent hidden views can receive no click or race.
    for (const item of ready) {
      const target = item.target;
      hideViews();
      target.view.setBounds(bounds);
      target.view.setVisible(true);
      target.view.webContents.focus();
      activeId = null;
      activeGroupViewKey = groupViewKey(job.groupChatId, target.accountId);
      await delay(250);
      groupEvent(job.id, {
        kind: 'account-status', accountId: target.accountId,
        displayName: target.displayName, email: target.email, status: 'sending'
      });
      try {
        const response = await sendGroupMessageToAccount(job, target);
        groupEvent(job.id, {
          kind: 'reply', accountId: target.accountId,
          displayName: target.displayName, email: target.email,
          teamRole: item.account.teamRole, response
        });
        groupEvent(job.id, {
          kind: 'account-status', accountId: target.accountId,
          displayName: target.displayName, email: target.email, status: 'done'
        });
      } catch (error) {
        groupEvent(job.id, {
          kind: 'account-status', accountId: target.accountId,
          displayName: target.displayName, email: target.email,
          status: 'failed', reason: String(error.message || error)
        });
      } finally {
        target.view.setVisible(false);
        if (activeGroupViewKey === groupViewKey(job.groupChatId, target.accountId)) activeGroupViewKey = null;
        if (activeId === target.accountId) activeId = null;
      }
    }
    groupEvent(job.id, { kind: 'job-completed', active: ready.length, skipped: checked.length - ready.length });
  } catch (error) {
    groupEvent(job.id, { kind: 'job-failed', message: String(error.message || error) });
  } finally {
    groupJobs.delete(job.id);
    groupJobRunning = false;
  }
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
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) teamBridgeState(id).installedForUrl = '';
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
  for (const view of groupViews.values()) view.setVisible(false);
  activeId = null;
  activeGroupViewKey = null;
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
    for (const view of groupViews.values()) view.setBounds(bounds);
  });
  win.on('closed', () => {
    for (const view of views.values()) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    }
    views.clear();
    for (const view of groupViews.values()) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    }
    groupViews.clear();
    win = null;
  });
}

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:save', (_event, value) => saveSettings(value));
ipcMain.handle('muse:session-stats', () => getSessionStats());

ipcMain.handle('group-chat:create', async event => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (groupJobRunning || roomProvisionJobs.size) throw new Error('Selesaikan pekerjaan ruang aktif sebelum membuat Chat baru.');
  let settings = readSettings();
  if (settings.groupChats.length >= 50) throw new Error('Batas 50 ruang Chat grup sudah tercapai.');
  const id = 'group-' + crypto.randomBytes(10).toString('hex');
  const room = {
    id,
    title: 'Chat baru ' + (settings.groupChats.length + 1),
    createdAt: Date.now(),
    fresh: true,
    threadMode: 'isolated',
    titleMode: 'auto',
    threads: {}
  };
  settings.groupChats.unshift(room);
  settings.activeGroupChatId = id;
  saveSettings(settings);
  const provision = provisionGroupChatThreads(id).finally(() => roomProvisionJobs.delete(id));
  roomProvisionJobs.set(id, provision);
  return { room, provisioning: true };
});
ipcMain.handle('group-chat:activate', async (event, groupChatId) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (groupJobRunning) throw new Error('Tunggu sampai jawaban di Chat grup selesai sebelum berpindah ruang.');
  if (roomProvisionJobs.size) await Promise.all([...roomProvisionJobs.values()]);
  return activateGroupChat(groupChatId);
});
ipcMain.handle('group-chat:archive', async (event, payload) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (groupJobRunning || roomProvisionJobs.size) throw new Error('Tunggu pekerjaan Chat grup selesai sebelum mengelola ruang.');
  const settings = readSettings();
  const room = groupRoomById(payload?.groupChatId, settings);
  if (!room) throw new Error('Ruang Chat grup tidak ditemukan.');
  const archived = payload?.archived === true;
  if (archived && room.id === settings.activeGroupChatId) {
    const fallback = settings.groupChats.find(item => item.id !== room.id && !item.archived);
    if (!fallback) throw new Error('Buat atau pulihkan ruang aktif lain sebelum mengarsipkan ruang terakhir.');
    settings.activeGroupChatId = fallback.id;
  }
  room.archived = archived;
  saveSettings(settings);
  if (archived && settings.activeGroupChatId !== room.id) await activateGroupChat(settings.activeGroupChatId);
  return readSettings();
});
ipcMain.handle('group-chat:delete', async (event, groupChatId) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (groupJobRunning || roomProvisionJobs.size) throw new Error('Tunggu pekerjaan Chat grup selesai sebelum menghapus ruang.');
  const settings = readSettings();
  const room = groupRoomById(groupChatId, settings);
  if (!room) throw new Error('Ruang Chat grup tidak ditemukan.');
  if (settings.groupChats.length <= 1) throw new Error('Ruang terakhir tidak dapat dihapus. Buat ruang baru terlebih dahulu.');
  const fallback = settings.activeGroupChatId === room.id
    ? (settings.groupChats.find(item => item.id !== room.id && !item.archived) ||
       settings.groupChats.find(item => item.id !== room.id))
    : null;
  settings.groupChats = settings.groupChats.filter(item => item.id !== room.id);
  if (fallback) settings.activeGroupChatId = fallback.id;
  else if (settings.activeGroupChatId === room.id) settings.activeGroupChatId = settings.groupChats[0].id;
  saveSettings(settings);
  for (const [key, view] of groupViews.entries()) {
    if (key.startsWith(room.id + "::")) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
      groupViews.delete(key);
    }
  }
  if (fallback || settings.activeGroupChatId !== room.id) await activateGroupChat(settings.activeGroupChatId);
  // Deleting the AZWA room leaves every Muse account workspace and its history untouched.
  return { deletedGroupChatId: room.id, settings: readSettings(), museHistoryPreserved: true };
});
ipcMain.handle('group-chat:send', async (event, payload) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (groupJobRunning) throw new Error('Tunggu sampai semua jawaban akun selesai.');
  if (roomProvisionJobs.size) await Promise.all([...roomProvisionJobs.values()]);
  const prompt = typeof payload?.prompt === 'string' ? payload.prompt.trim().slice(0, 12000) : '';
  if (!prompt) throw new Error('Tulis pertanyaan terlebih dahulu.');
  const settings = readSettings();
  if (!settings.accounts.length) throw new Error('Belum ada akun Muse di Accounts.');
  const groupChatId = typeof payload?.groupChatId === 'string' ? payload.groupChatId : settings.activeGroupChatId;
  if (!groupRoomById(groupChatId, settings)) throw new Error('Ruang Chat grup tidak ditemukan.');
  const job = { id: crypto.randomUUID(), groupChatId, prompt, stopRequested: false };
  groupJobs.set(job.id, job);
  groupJobRunning = true;
  runGroupChatJob(job);
  return { jobId: job.id, groupChatId, started: true };
});
ipcMain.handle('group-chat:stop', (event, jobId) => {
  if (!win || event.sender !== win.webContents) return false;
  const job = groupJobs.get(jobId);
  if (!job) return false;
  job.stopRequested = true;
  groupEvent(job.id, { kind: 'stop-requested' });
  return true;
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

ipcMain.handle('muse:open-account', async (event, id) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (typeof id !== 'string' || !currentAccountIds().has(id)) throw new Error('Akun tidak terdaftar.');
  if (roomProvisionJobs.size) await Promise.all([...roomProvisionJobs.values()]);
  hideViews();
  const view = createView(id);
  const settings = readSettings();
  const room = groupRoomById(settings.activeGroupChatId, settings);
  // Account columns always open their own workspace; group URLs live only in groupViews.
  view.setBounds(bounds);
  view.setVisible(true);
  activeId = id;
  if (!openedAt.has(id)) openedAt.set(id, Date.now());
  status(id, 'opened', 'Workspace aktif di dalam AZWA CANVAS. Login belum diverifikasi.');
  const legacySlot = /^account-(\d{2})$/.exec(id);
  const partition = legacySlot
    ? 'azwa-muse-account-' + legacySlot[1]
    : 'azwa-canvas-' + id;
  return { id, partition, groupChatId: room?.id || null, threadRestored: false };
});
ipcMain.handle('muse:hide', async event => {
  if (!win || event.sender !== win.webContents) return false;
  if (roomProvisionJobs.size) await Promise.all([...roomProvisionJobs.values()]);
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
