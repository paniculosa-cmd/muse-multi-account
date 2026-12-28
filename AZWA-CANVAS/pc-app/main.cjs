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
const teamJobs = new Map();
let teamBridgeScript = null;
let teamJobRunning = false;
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
      { id: 'account-01', name: 'Panic', teamRole: TEAM_ROLES[0] },
      { id: 'account-02', name: 'Kero', teamRole: TEAM_ROLES[1] }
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
    const teamRole = typeof item.teamRole === 'string' && item.teamRole.trim()
      ? item.teamRole.trim().slice(0, 40)
      : (TEAM_ROLES[accounts.length] || 'Anggota Tim');
    accounts.push({ id, name, teamRole });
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
async function inspectTeamAccount(id, runId) {
  const view = await getTeamView(id);
  const loginRequired = await view.webContents.executeJavaScript(
    "!!document.querySelector('input[type=password],input[autocomplete=one-time-code]')",
    true
  );
  if (loginRequired) throw new Error('Akun Muse belum login. Buka akun dari sidebar dan login langsung di Muse terlebih dahulu.');
  const review = runId + '-' + id + '-' + crypto.randomBytes(6).toString('hex');
  for (let attempt = 0; attempt < 25; attempt++) {
    const result = await callTeamMuse(id, view, { op: 'inspect', idle: true, review });
    if (result === 'wait' || result === 'missing') {
      if (result === 'missing') {
        teamBridgeState(id).installedForUrl = '';
        await installTeamBridge(id, view);
      }
      await delay(500);
      continue;
    }
    if (result && typeof result === 'object' && result.ticket) {
      return {
        accountId: id,
        account: String(result.account || '').slice(0, 100),
        thread: String(result.thread || '').slice(0, 100),
        ticket: result.ticket,
        view
      };
    }
    const reason = result === 'draft' ? 'Masih ada draf atau lampiran di kolom pesan akun ini.'
      : result === 'approval' ? 'Ada permintaan izin yang perlu diperiksa di akun ini.'
      : result === 'ambiguous' ? 'Ada lebih dari satu kolom pesan; pilih percakapan secara manual.'
      : result === 'manual' ? 'Percakapan atau identitas akun belum dapat diverifikasi.'
      : result === 'busy' ? 'Akun masih menjalankan tugas lain.'
      : 'Muse belum siap (' + String(result) + ').';
    throw new Error(reason);
  }
  throw new Error('Kolom pesan Muse belum siap. Buka akun, pastikan login, lalu coba lagi.');
}
function teamEvent(jobId, data) {
  if (win && !win.isDestroyed()) win.webContents.send('ai-team:event', { jobId, ...data });
}
function agentPrompt(job, agent, previous) {
  const role = agent.teamRole || 'Anggota Tim';
  const handoffFull = previous.map(item =>
    '\\n\\nHASIL KERJA ANGGOTA SEBELUMNYA — ' + item.teamRole + ' (' + item.accountName + '):\\n' + item.response
  ).join('');
  const handoff = handoffFull.length > 18000
    ? handoffFull.slice(0, 18000) + '\\n[Ringkasan serah-terima dipotong agar prompt tetap terkendali.]'
    : handoffFull;
  return [
    'KAMU ADALAH ' + role.toUpperCase() + ' di tim AZWA CANVAS.',
    'Kerjakan hanya tanggung jawab khusus yang diberikan pada pesan ini. Jangan mengambil alih tugas anggota lain.',
    '',
    'BRIEF ASLI DARI BOS:',
    job.brief,
    '',
    'TUGAS SPESIFIK UNTUK KAMU:',
    agent.task,
    '',
    handoff ? 'BAHAN SERAH TERIMA DARI ANGGOTA SEBELUMNYA:' + handoff : 'Belum ada hasil anggota sebelumnya.',
    '',
    'ATURAN HASIL:',
    '- Berikan hasil kerja yang jelas, terstruktur, dan bisa diteruskan.',
    '- Tandai asumsi atau informasi yang belum terverifikasi.',
    '- Jangan mengaku sudah membuat file, gambar, atau video bila belum benar-benar dihasilkan di Muse.',
    '- Jika membutuhkan keputusan bos, ajukan pertanyaan secara spesifik.',
    '- Fokus hanya pada tugasmu.'
  ].join('\n');
}
async function sendTeamMessage(job, agent, prompt) {
  if (job.stopRequested) throw new Error('Dihentikan oleh bos sebelum tahap ini dikirim.');
  const target = await inspectTeamAccount(agent.accountId, job.id);
  if (job.stopRequested) throw new Error('Dihentikan oleh bos sebelum tugas dikirim.');
  if ((agent.expectedThread && target.thread !== agent.expectedThread) ||
      (agent.expectedAccountLabel && target.account !== agent.expectedAccountLabel)) {
    throw new Error('Tujuan percakapan berubah setelah preview. Periksa kembali akun dan thread sebelum membuat job baru.');
  }
  const view = target.view;
  const deliveryId = crypto.randomUUID();
  const batchId = job.id;
  let result = await callTeamMuse(agent.accountId, view, {
    op: 'prepare', id: deliveryId, ticket: target.ticket, batch: batchId
  });
  if (result !== 'ok') throw new Error('Pemeriksaan persiapan gagal: ' + String(result));
  result = await callTeamMuse(agent.accountId, view, { op: 'fill', id: deliveryId, text: prompt });
  if (result !== 'ok') throw new Error('Teks tugas tidak dapat disiapkan: ' + String(result));
  let clicked = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    if (job.stopRequested) {
      await callTeamMuse(agent.accountId, view, { op: 'clear', id: deliveryId, force: true });
      throw new Error('Dihentikan oleh bos sebelum tombol kirim ditekan.');
    }
    result = await callTeamMuse(agent.accountId, view, { op: 'send', id: deliveryId });
    if (result === 'clicked') { clicked = true; break; }
    if (result === 'wait') { await delay(650); continue; }
    throw new Error('Pengiriman dihentikan dengan status: ' + String(result));
  }
  if (!clicked) throw new Error('Tombol kirim belum siap. Tidak ada pengulangan otomatis setelah status tidak pasti.');
  let verified = false;
  for (let attempt = 0; attempt < 18; attempt++) {
    result = await callTeamMuse(agent.accountId, view, { op: 'verify', id: deliveryId });
    if (result === 'confirmed') { verified = true; break; }
    if (result === 'wait') { await delay(750); continue; }
    throw new Error(result === 'uncertain'
      ? 'Pesan mungkin sudah terkirim, tetapi belum dapat diverifikasi. Periksa percakapan sebelum mencoba lagi.'
      : 'Konfirmasi pengiriman gagal: ' + String(result));
  }
  if (!verified) throw new Error('Pesan dikirim tetapi konfirmasi tidak diterima. Periksa percakapan; AZWA tidak akan mengirim ulang otomatis.');
  teamEvent(job.id, { kind: 'agent-sent', accountId: agent.accountId, accountName: agent.accountName, teamRole: agent.teamRole });
  let lastResponse = '';
  let stableCount = 0;
  for (let attempt = 0; attempt < 100; attempt++) {
    await delay(2500);
    result = await callTeamMuse(agent.accountId, view, { op: 'teamResult', id: deliveryId });
    if (result?.state === 'interrupted') {
      throw new Error('Percakapan berubah saat agen bekerja. Jawaban tidak diteruskan; periksa percakapan akun ini secara manual.');
    }
    if (result && typeof result === 'object' && result.response) {
      if (result.state === 'candidate' && result.response === lastResponse) stableCount++;
      else stableCount = result.state === 'candidate' ? 1 : 0;
      lastResponse = result.response;
      teamEvent(job.id, {
        kind: 'agent-progress',
        accountId: agent.accountId,
        accountName: agent.accountName,
        teamRole: agent.teamRole,
        state: result.state
      });
      if (stableCount >= 2) return result.response.slice(0, 12000);
    }
  }
  throw new Error('Muse belum memberikan jawaban yang stabil dalam batas waktu. Tahap berikutnya dihentikan agar tidak memakai hasil yang belum pasti.');
}
async function runTeamJob(job) {
  const completed = [];
  try {
    for (let index = 0; index < job.agents.length; index++) {
      if (job.stopRequested) {
        teamEvent(job.id, { kind: 'job-stopped', completed: completed.length });
        return;
      }
      const agent = job.agents[index];
      teamEvent(job.id, {
        kind: 'agent-working',
        index,
        total: job.agents.length,
        accountId: agent.accountId,
        accountName: agent.accountName,
        teamRole: agent.teamRole,
        task: agent.task
      });
      const prompt = agentPrompt(job, agent, completed);
      const response = await sendTeamMessage(job, agent, prompt);
      const completedAgent = { accountId: agent.accountId, accountName: agent.accountName, teamRole: agent.teamRole, response };
      completed.push(completedAgent);
      teamEvent(job.id, { kind: 'agent-completed', ...completedAgent, index, total: job.agents.length });
    }
    teamEvent(job.id, { kind: 'job-completed', completed: completed.length });
  } catch (error) {
    if (job.stopRequested) teamEvent(job.id, { kind: 'job-stopped', completed: completed.length });
    else teamEvent(job.id, { kind: 'job-failed', message: String(error.message || error), completed: completed.length });
  } finally {
    teamJobs.delete(job.id);
    teamJobRunning = false;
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

ipcMain.handle('ai-team:preview', async (event, payload) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  const agents = Array.isArray(payload?.agents) ? payload.agents.slice(0, MAX_ACCOUNTS) : [];
  if (!agents.length) throw new Error('Pilih minimal satu anggota tim.');
  const output = [];
  const previewId = crypto.randomUUID();
  for (const agent of agents) {
    const account = readSettings().accounts.find(item => item.id === agent.accountId);
    if (!account) {
      output.push({ accountId: agent.accountId, ok: false, reason: 'Akun belum ditambahkan di menu Accounts.' });
      continue;
    }
    try {
      const target = await inspectTeamAccount(account.id, previewId);
      output.push({
        accountId: account.id,
        accountName: account.name,
        teamRole: account.teamRole,
        ok: true,
        destination: target.thread || 'Percakapan aktif Muse',
        accountLabel: target.account
      });
    } catch (error) {
      output.push({ accountId: account.id, accountName: account.name, teamRole: account.teamRole, ok: false, reason: String(error.message || error) });
    }
  }
  return { ready: output.length === agents.length && output.every(item => item.ok), agents: output };
});
ipcMain.handle('ai-team:start', async (event, payload) => {
  if (!win || event.sender !== win.webContents) throw new Error('Permintaan tidak sah.');
  if (teamJobRunning) throw new Error('Masih ada pekerjaan AI Team yang berjalan.');
  const brief = typeof payload?.brief === 'string' ? payload.brief.trim().slice(0, 12000) : '';
  const raw = Array.isArray(payload?.agents) ? payload.agents.slice(0, MAX_ACCOUNTS) : [];
  if (!brief || !raw.length) throw new Error('Brief atau daftar anggota kosong.');
  const settings = readSettings();
  const unique = new Set();
  const agents = [];
  for (const item of raw) {
    if (!item || typeof item.accountId !== 'string' || unique.has(item.accountId)) continue;
    unique.add(item.accountId);
    const account = settings.accounts.find(row => row.id === item.accountId);
    if (!account) throw new Error('Akun ' + item.accountId + ' belum dikonfigurasi.');
    agents.push({
      accountId: account.id,
      accountName: account.name,
      teamRole: account.teamRole,
      task: typeof item.task === 'string' ? item.task.slice(0, 5000) : '',
      expectedThread: typeof item.expectedThread === 'string' ? item.expectedThread.slice(0, 200) : '',
      expectedAccountLabel: typeof item.expectedAccountLabel === 'string' ? item.expectedAccountLabel.slice(0, 100) : ''
    });
  }
  if (!agents.length || agents.length !== raw.length) throw new Error('Daftar anggota tidak valid.');
  const job = { id: crypto.randomUUID(), brief, agents, stopRequested: false };
  teamJobs.set(job.id, job);
  teamJobRunning = true;
  teamEvent(job.id, { kind: 'job-started', total: agents.length, agents: agents.map(({accountId,accountName,teamRole,task})=>({accountId,accountName,teamRole,task})) });
  runTeamJob(job);
  return { jobId: job.id, started: true };
});
ipcMain.handle('ai-team:stop', (event, jobId) => {
  if (!win || event.sender !== win.webContents) return false;
  const job = teamJobs.get(jobId);
  if (!job) return false;
  job.stopRequested = true;
  teamEvent(job.id, { kind: 'stop-requested' });
  return true;
});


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
