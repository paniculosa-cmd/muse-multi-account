'use strict';
const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const defaultState = { owner: 'Admin', theme: 'dark', autoTokenRefresh: true, accounts: [{ id: 'account-01', name: 'Panic' }, { id: 'account-02', name: 'Kero' }] };
let state = clone(defaultState);
let page = 'dashboard';
let accountId = null;
let tab = 'workspace';
let sessionStats = { activeId: null, accounts: [] };
let logs = [];
let unifiedChats = [];
let unifiedFilter = 'all';
let fullWorkspace = false;
let tokenRefreshInProgress = false;

const esc = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function currentAccount() {
  return state.accounts.find(item => item.id === accountId) || state.accounts[0] || null;
}
function statsFor(id) {
  return sessionStats.accounts.find(item => item.id === id) || {};
}
function durationText(startedAt) {
  if (!startedAt) return 'Belum dibuka';
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const hours = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const rest = String(seconds % 60).padStart(2, '0');
  return hours + ':' + minutes + ':' + rest;
}
function addLog(message) {
  logs.push({ time: new Date().toISOString(), message: String(message) });
  logs = logs.slice(-100);
  try { localStorage.setItem('azwa-pc-log', JSON.stringify(logs)); } catch {}
  renderLogs();
}
function renderLogs() {
  const output = logs.slice().reverse().map(item =>
    '<div class="feed"><i></i><span>' + esc(item.message) +
    ' <small>· ' + esc(new Date(item.time).toLocaleString('id-ID')) + '</small></span></div>'
  ).join('') || '<p>Belum ada aktivitas lokal.</p>';
  ['recent', 'allActivity', 'accountFeed'].forEach(id => { $(id).innerHTML = output; });
}
async function saveState() {
  state = await window.azwa.saveSettings(state);
  renderAll();
}
function applyTheme() {
  document.body.dataset.theme = state.theme;
  $('themeSelect').value = state.theme;
}
function renderSidebar() {
  $('accountCountPill').textContent = state.accounts.length;
  $('sidebarCount').textContent = state.accounts.length + '/10';
  $('sidebarAccounts').innerHTML = state.accounts.map((item, index) => {
    const stat = statsFor(item.id);
    const status = stat.token?.available ? 'Usage dibaca' : (stat.opened ? 'Workspace dibuka' : 'Belum dibuka');
    return '<button class="account-nav-item ' + (page === 'account' && accountId === item.id ? 'active' : '') +
      '" data-switch="' + esc(item.id) + '"><span class="mini-avatar">' +
      String(index + 1).padStart(2, '0') + '</span><span class="account-nav-label"><b>' +
      esc(item.name) + '</b><small>' + status + '</small></span><span class="nav-time">' +
      (stat.opened ? '●' : '○') + '</span></button>';
  }).join('') || '<p class="muted-small">Belum ada akun.</p>';
  document.querySelectorAll('[data-switch]').forEach(button => {
    button.onclick = () => openAccount(button.dataset.switch);
  });
}
function renderCards() {
  const root = $('cards');
  if (!root) return;
  root.innerHTML = state.accounts.map((item, index) => {
    const stat = statsFor(item.id);
    return '<button class="card" data-card="' + esc(item.id) + '">' +
      '<div class="cardtop"><span class="avatar">' + String(index + 1).padStart(2, '0') +
      '</span><span class="state">' + (stat.token?.available ? 'Login terkonfirmasi' : (stat.opened ? 'Workspace dibuka' : 'Belum dibuka')) +
      '</span></div><b>' + esc(item.name) + '</b><small>Profil sesi terpisah</small>' +
      '<div class="cardbottom"><span>' + durationText(stat.openedAt) +
      '</span><em>Pilih →</em></div></button>';
  }).join('');
  document.querySelectorAll('[data-card]').forEach(button => {
    button.onclick = () => openAccount(button.dataset.card);
  });
}
function renderUsage() {
  const opened = sessionStats.accounts.filter(item => item.opened).length;
  const usable = sessionStats.accounts.filter(item => item.token?.available === true).length;
  $('accountTotal').textContent = state.accounts.length + ' / 10';
  $('openCount').textContent = opened + ' / ' + state.accounts.length;
  $('totalTokens').textContent = 'Per akun';
  $('verifiedCount').textContent = usable + ' / ' + state.accounts.length;
  $('tokenSource').textContent = usable
    ? usable + ' akun punya data kuota terakhir'
    : 'Belum ada data kuota yang berhasil dibaca';
  if ($('autoTokenRefresh')) $('autoTokenRefresh').checked = state.autoTokenRefresh !== false;

  $('usageRows').innerHTML = state.accounts.map((item, index) => {
    const stat = statsFor(item.id);
    const token = stat.token;
    const available = token?.available === true;
    const weekUsed = Number.isFinite(token?.weekUsedPercent) ? token.weekUsedPercent : null;
    const extraUsed = Number.isFinite(token?.additionalUsedPercent) ? token.additionalUsedPercent : null;
    const timer = durationText(stat.openedAt);
    const checkedAt = available && token.checkedAt
      ? new Date(token.checkedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      : 'Belum diperbarui';
    const plan = available && token.planName ? token.planName : 'Plan belum terbaca';
    const weekLabel = weekUsed === null
      ? 'Belum tersedia'
      : weekUsed + '% used' + (token.weekResetText ? ' · resets ' + token.weekResetText : '');
    const extraLabel = available
      ? (token.additionalTokensRemaining || 'Tidak ada saldo tambahan yang ditampilkan')
      : 'Belum tersedia';
    const extraUsage = extraUsed === null ? 'Pemakaian —' : extraUsed + '% used';
    const stateLabel = stat.opened ? 'Workspace active' : 'Belum dibuka';
    const checkFailed = !!(stat.tokenCheck?.checkedAt &&
      (!token?.checkedAt || stat.tokenCheck.checkedAt > token.checkedAt) &&
      stat.tokenCheck.available === false);
    const checkReason = checkFailed
      ? 'Refresh terakhir gagal: ' + (stat.tokenCheck.reason || 'data tidak terbaca')
      : (!available && stat.tokenCheck?.reason
        ? stat.tokenCheck.reason
        : (!available ? 'Menunggu pembacaan kuota Muse.' : ''));
    return '<article class="quota-card">' +
      '<header class="quota-card-head">' +
        '<div class="quota-avatar">' + String(index + 1).padStart(2, '0') + '</div>' +
        '<div class="quota-account-title"><h3>' + esc(item.name) + '</h3>' +
          '<div class="quota-status"><span class="status-dot ' + (stat.opened ? 'online' : '') + '"></span>' +
          esc(stateLabel) + ' <span class="quota-active-time" data-active-id="' + esc(item.id) + '">· Active ' + esc(timer) + '</span></div></div>' +
        '<button class="quota-refresh" data-refresh-token="' + esc(item.id) + '" title="Refresh kuota akun ini">↻</button>' +
      '</header>' +
      '<div class="quota-card-body">' +
        '<section class="quota-block">' +
          '<div class="quota-block-head"><b>◉ Muse quota</b><span>' + esc(plan) + '</span></div>' +
          '<div class="quota-line"><span>Week</span><b>' + esc(weekLabel) + '</b></div>' +
          '<div class="quota-track"><div class="quota-progress weekly" style="width:' + (weekUsed === null ? 0 : Math.min(100, Math.max(0, weekUsed))) + '%"></div></div>' +
          '<div class="quota-line muted-line"><span>Weekly allowance</span><small>' + (weekUsed === null ? 'Data belum dibaca' : (100 - weekUsed) + '% remaining') + '</small></div>' +
        '</section>' +
        '<section class="quota-block additional-block">' +
          '<div class="quota-block-head"><b>◈ Additional tokens</b><span>' + (token?.additionalDoesNotExpire ? 'Does not expire' : 'Separate balance') + '</span></div>' +
          '<div class="additional-balance">' + esc(extraLabel) + '</div>' +
          '<div class="quota-line muted-line"><span>Additional tokens usage</span><b>' + esc(extraUsage) + '</b></div>' +
          '<div class="quota-track"><div class="quota-progress additional" style="width:' + (extraUsed === null ? 0 : Math.min(100, Math.max(0, extraUsed))) + '%"></div></div>' +
        '</section>' +
      '</div>' +
      '<footer class="quota-card-foot"><span>Retrieved ' + esc(checkedAt) + '</span>' +
        '<span class="quota-foot-status">' + (checkFailed ? esc(checkReason) : (available ? 'Data Usage terbaca' : esc(checkReason))) + '</span></footer>' +
    '</article>';
  }).join('') || '<div class="empty-state"><h2>Belum ada akun</h2><p>Tambahkan akun Muse melalui menu Accounts.</p></div>';

  document.querySelectorAll('[data-refresh-token]').forEach(button => {
    button.onclick = () => refreshTokenData(button.dataset.refreshToken, false);
  });
}
function renderRows() {
  $('rows').innerHTML = state.accounts.map((item, index) =>
    '<div class="accountrow"><b class="num">' + String(index + 1).padStart(2, '0') +
    '</b><div class="account-row-main"><input data-name="' + esc(item.id) +
    '" maxlength="48" value="' + esc(item.name) + '"><small>' +
    (statsFor(item.id).opened ? 'Workspace dibuka · ' + durationText(statsFor(item.id).openedAt) : 'Belum dibuka') +
    '</small></div><button class="ghost open-row" data-open="' + esc(item.id) + '">Buka</button></div>'
  ).join('');
  document.querySelectorAll('[data-open]').forEach(button => {
    button.onclick = () => openAccount(button.dataset.open);
  });
}
function renderMonitor() {
  $('monitorRows').innerHTML = state.accounts.map(item => {
    const stat = statsFor(item.id);
    return '<div class="monitor-row"><b>' + esc(item.name) + '</b><span>' +
      (stat.opened ? 'Workspace dibuka · ' + durationText(stat.openedAt) : 'Belum dibuka') +
      '</span></div>';
  }).join('') || '<p class="muted-small">Belum ada akun.</p>';
}
function renderAll() {
  $('welcome').textContent = state.owner;
  $('ownerInput').value = state.owner;
  applyTheme();
  renderSidebar();
  renderCards();
  renderRows();
  renderUsage();
  renderLogs();
  renderUnifiedChats();
  if (page === 'monitor') renderMonitor();
}
function measureView() {
  if (page !== 'account' || tab !== 'workspace') return;
  const rect = $('museHost').getBoundingClientRect();
  window.azwa.setViewBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
}
function setFullWorkspace(enabled) {
  fullWorkspace = !!enabled;
  document.body.classList.toggle('workspace-full', fullWorkspace);
  $('fullToggle').textContent = fullWorkspace ? '↙ Normal' : '⛶ Penuh';
  $('fullToggle').title = fullWorkspace ? 'Kembali ke tampilan normal' : 'Perbesar ruang Muse';
  requestAnimationFrame(() => requestAnimationFrame(measureView));
}
function renderUnifiedChats() {
  const filter = $('unifiedFilter');
  if (!filter) return;
  const currentValue = unifiedFilter;
  filter.innerHTML = '<option value="all">Semua akun</option>' +
    state.accounts.map(item => '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>').join('');
  filter.value = state.accounts.some(item => item.id === currentValue) ? currentValue : 'all';
  unifiedFilter = filter.value;
  const search = ($('unifiedSearch')?.value || '').trim().toLowerCase();
  const entries = unifiedChats.flatMap(group => (group.chats || []).map(chat => ({
    accountId: group.accountId,
    accountName: group.accountName,
    state: group.state,
    title: chat.title,
    url: chat.url,
    kind: chat.kind
  }))).filter(item =>
    (unifiedFilter === 'all' || item.accountId === unifiedFilter) &&
    (!search || (item.title + ' ' + item.accountName).toLowerCase().includes(search))
  );
  $('unifiedCount').textContent = entries.length + ' percakapan';
  if (!entries.length) {
    const opened = unifiedChats.some(group => group.state === 'ready');
    $('unifiedList').innerHTML = '<div class="empty-state"><div class="symbol">▤</div><h2>' +
      (opened ? 'Belum ada side chat yang ditemukan' : 'Buka akun Muse terlebih dahulu') +
      '</h2><p>' + (opened
        ? 'Main Chat akun yang terbuka akan muncul di sini. Jika side chat tidak terdeteksi, buka percakapan langsung dari workspace akun.'
        : 'Buka Panic dan Kero dari sidebar minimal satu kali, lalu tekan Perbarui daftar. Inbox akan menggabungkan percakapan yang bisa dikenali dari sesi tersebut.') +
      '</p></div>';
    return;
  }
  $('unifiedList').innerHTML = entries.map(item =>
    '<button class="unified-chat-row" data-unified-account="' + esc(item.accountId) +
    '" data-unified-url="' + esc(item.url) + '"><span class="unified-chat-icon">▤</span>' +
    '<span class="unified-chat-copy"><b>' + esc(item.title) + '</b><small>' +
    esc(item.accountName) + ' · ' + (item.kind === 'main' ? 'Main Chat' : 'Percakapan') +
    '</small></span><span class="unified-open">Buka →</span></button>'
  ).join('');
  document.querySelectorAll('[data-unified-account]').forEach(button => {
    button.onclick = () => openUnifiedChat(button.dataset.unifiedAccount, button.dataset.unifiedUrl);
  });
}
async function refreshUnifiedChats() {
  const button = $('refreshUnified');
  button.disabled = true;
  button.textContent = 'Memindai…';
  try {
    unifiedChats = await window.azwa.getUnifiedChats();
    renderUnifiedChats();
    const count = unifiedChats.reduce((total, group) => total + (group.chats?.length || 0), 0);
    addLog('Memperbarui Chat Gabungan: ' + count + ' item dari ' + unifiedChats.length + ' akun.');
  } catch (error) {
    $('unifiedCount').textContent = 'Gagal memuat';
    $('unifiedList').innerHTML = '<div class="empty-state"><h2>Daftar chat gagal dimuat</h2><p>' + esc(error.message) + '</p></div>';
  } finally {
    button.disabled = false;
    button.textContent = '↻ Perbarui daftar';
  }
}
async function openUnifiedChat(id, url) {
  const item = state.accounts.find(account => account.id === id);
  if (!item) return;
  accountId = id;
  tab = 'workspace';
  $('number').textContent = String(state.accounts.indexOf(item) + 1).padStart(2, '0');
  $('accountTitle').textContent = item.name;
  $('accountSub').textContent = 'Workspace ' + item.name + ' · sesi browser terpisah';
  $('placeholderName').textContent = item.name;
  $('workTitle').textContent = item.name + ' · Muse Workspace';
  showTab('workspace');
  setFullWorkspace(true);
  setPage('account');
  $('pageStatus').textContent = 'Membuka percakapan…';
  try {
    await window.azwa.openChat(id, url);
    await refreshSessionStats();
    $('accountState').textContent = 'Percakapan dibuka · login belum diverifikasi';
    $('placeholder').classList.add('hidden');
    addLog('Membuka percakapan ' + item.name + ' dari Chat Gabungan.');
  } catch (error) {
    $('pageStatus').textContent = 'Gagal membuka percakapan: ' + error.message;
  }
}
function pageLabel(next) {
  return next === 'account' ? (currentAccount()?.name || 'Workspace') :
    ({ dashboard: 'Dashboard', accounts: 'Accounts', monitor: 'Monitor',
       'unified-chat': 'Chat Gabungan', activity: 'Activity Log', media: 'Media Downloader', skills: 'Skills',
       settings: 'Settings' }[next] || next);
}
function setPage(next) {
  page = next;
  document.querySelectorAll('.page').forEach(element => element.classList.remove('active'));
  $('p-' + next).classList.add('active');
  document.querySelectorAll('[data-page]').forEach(button =>
    button.classList.toggle('active', button.dataset.page === next)
  );
  $('crumb').textContent = pageLabel(next);
  if (next !== 'account') {
    setFullWorkspace(false);
    window.azwa.hideMuse();
  }
  if (next === 'account') requestAnimationFrame(measureView);
  if (next === 'unified-chat') renderUnifiedChats();
  if (next === 'monitor') renderMonitor();
  renderSidebar();
}
function showTab(which) {
  tab = which;
  document.querySelectorAll('[data-tab]').forEach(button =>
    button.classList.toggle('active', button.dataset.tab === which)
  );
  $('workspaceCard').classList.toggle('hidden', which !== 'workspace');
  $('accountActivity').classList.toggle('hidden', which !== 'activity');
  $('accountSettings').classList.toggle('hidden', which !== 'settings');
  if (which === 'settings') $('singleName').value = currentAccount()?.name || '';
  if (which === 'workspace') {
    setFullWorkspace(true);
    requestAnimationFrame(measureView);
  } else {
    setFullWorkspace(false);
    window.azwa.hideMuse();
  }
}
async function openAccount(id) {
  const item = state.accounts.find(account => account.id === id);
  if (!item) return;
  accountId = id;
  tab = 'workspace';
  $('number').textContent = String(state.accounts.indexOf(item) + 1).padStart(2, '0');
  $('accountTitle').textContent = item.name;
  $('accountSub').textContent = 'Workspace ' + item.name + ' · sesi browser terpisah';
  $('placeholderName').textContent = item.name;
  $('workTitle').textContent = item.name + ' · Muse Workspace';
  showTab('workspace');
  setFullWorkspace(true);
  setPage('account');
  const stat = statsFor(id);
  $('pageStatus').textContent = stat.opened ? 'Mengaktifkan sesi akun…' : 'Membuka sesi akun…';
  try {
    await window.azwa.openAccount(id);
    await refreshSessionStats(true);
    $('accountState').textContent = statsFor(id).token?.available
      ? 'Login terkonfirmasi'
      : 'Workspace dibuka · login belum diverifikasi';
    $('placeholder').classList.add('hidden');
    addLog('Beralih ke akun ' + item.name + '.');
  } catch (error) {
    $('pageStatus').textContent = 'Gagal membuka: ' + error.message;
    $('accountState').textContent = 'Gagal membuka';
  }
}
async function addAccount() {
  if (state.accounts.length >= 10) {
    alert('Maksimal 10 akun.');
    return;
  }
  const name = prompt('Nama akun Muse baru:');
  if (!name || !name.trim()) return;
  const normalized = name.trim().slice(0, 48);
  if (state.accounts.some(item => item.name.toLowerCase() === normalized.toLowerCase())) {
    alert('Nama akun tersebut sudah ada.');
    return;
  }
  const id = 'acct-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  state.accounts.push({ id, name: normalized });
  await saveState();
  addLog('Menambahkan akun ' + normalized + '.');
}
function formatClock() {
  const date = new Date();
  $('clock').textContent = date.toLocaleTimeString('id-ID');
  $('date').textContent = date.toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });
}
function updateActiveTimers() {
  document.querySelectorAll('[data-active-id]').forEach(element => {
    const stat = statsFor(element.dataset.activeId);
    element.textContent = '· Active ' + durationText(stat.openedAt);
  });
}
async function refreshSessionStats(forceRender = false) {
  try {
    sessionStats = await window.azwa.getSessionStats();
    renderSidebar();
    updateActiveTimers();
    if (forceRender) renderUsage();
    if (page === 'accounts') renderRows();
    if (page === 'monitor') renderMonitor();
  } catch (error) {
    console.error('Tidak dapat membaca status workspace:', error);
  }
}

document.querySelectorAll('[data-page]').forEach(button => button.onclick = () => setPage(button.dataset.page));
document.querySelectorAll('[data-goto]').forEach(button => button.onclick = () => setPage(button.dataset.goto));
document.querySelectorAll('[data-tab]').forEach(button => button.onclick = () => showTab(button.dataset.tab));
$('addAccount').onclick = addAccount;
$('addAccountPage').onclick = addAccount;
$('themeBtn').onclick = async () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  await saveState();
  addLog('Mengganti tema.');
};
$('saveSettings').onclick = async () => {
  state.owner = $('ownerInput').value.trim().slice(0, 40) || 'Admin';
  state.theme = $('themeSelect').value === 'light' ? 'light' : 'dark';
  await saveState();
  addLog('Menyimpan pengaturan.');
};
$('saveNames').onclick = async () => {
  document.querySelectorAll('[data-name]').forEach(input => {
    const item = state.accounts.find(account => account.id === input.dataset.name);
    if (item) item.name = input.value.trim().slice(0, 48) || item.name;
  });
  await saveState();
  if (page === 'account') {
    const item = currentAccount();
    if (item) {
      $('accountTitle').textContent = item.name;
      $('workTitle').textContent = item.name + ' · Muse Workspace';
      $('accountSub').textContent = 'Workspace ' + item.name + ' · sesi browser terpisah';
    }
  }
  addLog('Mengubah nama akun.');
};
$('saveSingle').onclick = async () => {
  const item = currentAccount();
  if (!item) return;
  item.name = $('singleName').value.trim().slice(0, 48) || item.name;
  await saveState();
  $('accountTitle').textContent = item.name;
  $('workTitle').textContent = item.name + ' · Muse Workspace';
  addLog('Mengubah nama akun ' + item.name + '.');
};
$('openMuse').onclick = () => openAccount(accountId);
$('openMuse2').onclick = () => openAccount(accountId);
$('fullToggle').onclick = () => setFullWorkspace(!fullWorkspace);
$('refreshUnified').onclick = refreshUnifiedChats;
$('unifiedSearch').addEventListener('input', renderUnifiedChats);
$('unifiedFilter').addEventListener('change', event => {
  unifiedFilter = event.target.value;
  renderUnifiedChats();
});
async function refreshTokenData(accountId = null, silent = false) {
  if (tokenRefreshInProgress) return;
  tokenRefreshInProgress = true;
  const button = accountId
    ? document.querySelector('[data-refresh-token="' + CSS.escape(accountId) + '"]')
    : $('refreshTokenData');
  const oldLabel = button?.textContent || '';
  if (button) { button.disabled = true; button.textContent = '…'; }
  try {
    sessionStats = await window.azwa.refreshTokenData(accountId);
    renderSidebar();
    renderUsage();
    const target = accountId ? sessionStats.accounts.find(item => item.id === accountId) : null;
    const updatedCount = sessionStats.updated?.length || 0;
    if (accountId) {
      const name = state.accounts.find(item => item.id === accountId)?.name || 'akun';
      if (target?.token?.available) addLog('Kuota ' + name + ' diperbarui.');
      else if (!silent) alert(target?.tokenCheck?.reason || 'Panel Muse quota belum terbaca. Buka Settings > General > Usage pada akun ini, lalu refresh lagi.');
    } else {
      if (!silent) {
        addLog('Refresh kuota selesai: ' + updatedCount + ' akun berhasil dibaca.');
        if (!updatedCount) alert('Belum ada panel Usage yang terbaca. Periksa apakah akun sudah login dan Menu > Settings > General > Usage masih dapat dibuka di Muse. AZWA tidak mengubah halaman chat utama saat pemeriksaan berjalan.');
      }
    }
  } catch (error) {
    if (!silent) alert('Gagal membaca kuota Muse: ' + error.message);
  } finally {
    if (button) { button.disabled = false; button.textContent = oldLabel || (accountId ? '↻' : '↻ Refresh semua'); }
    tokenRefreshInProgress = false;
  }
}
$('refreshTokenData').onclick = () => refreshTokenData(null, false);
$('autoTokenRefresh').onchange = async event => {
  state.autoTokenRefresh = event.target.checked;
  await saveState();
  addLog('Auto refresh kuota ' + (state.autoTokenRefresh ? 'diaktifkan (5 menit).' : 'dimatikan.'));
};
$('goBack').onclick = () => window.azwa.back();
$('goForward').onclick = () => window.azwa.forward();
$('reload').onclick = () => window.azwa.reload();
$('clearLog').onclick = () => {
  if (confirm('Hapus riwayat lokal AZWA?')) {
    logs = [];
    localStorage.removeItem('azwa-pc-log');
    renderLogs();
  }
};
window.azwa.onMuseStatus(async payload => {
  if (payload.id === accountId) {
    $('pageStatus').textContent = payload.state === 'loaded'
      ? 'Muse selesai dimuat · login belum diverifikasi'
      : (payload.detail || payload.state);
  }
  await refreshSessionStats();
});
new ResizeObserver(measureView).observe($('museHost'));
window.addEventListener('resize', measureView);
document.querySelectorAll('.page').forEach(element => element.addEventListener('scroll', measureView));

(async () => {
  try { state = await window.azwa.getSettings(); } catch (error) { console.error(error); }
  try {
    const stored = JSON.parse(localStorage.getItem('azwa-pc-log') || '[]');
    if (Array.isArray(stored)) logs = stored.slice(-100);
  } catch {}
  try { sessionStats = await window.azwa.getSessionStats(); } catch {}
  renderAll();
  setPage('dashboard');
  formatClock();
  setInterval(formatClock, 1000);
  setInterval(refreshSessionStats, 1000);
  setInterval(() => {
    if (state.autoTokenRefresh !== false && document.visibilityState === 'visible') {
      refreshTokenData(null, true);
    }
  }, 5 * 60 * 1000);
})();
