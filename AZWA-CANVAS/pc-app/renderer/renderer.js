'use strict';
const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const TEAM_ROLE_DEFAULTS = ['Bos', 'Wakil Bos', 'Manager', 'SPV', 'Team Leader', 'Copywriter', 'Desainer Grafis', 'Video Editor 1', 'Video Editor 2', 'Video Editor 3'];
const defaultState = {
  owner: 'Admin',
  theme: 'dark',
  autoTokenRefresh: true,
  groupName: 'Chat grup',
  groupChats: [{ id: 'group-main', title: 'Chat grup', createdAt: Date.now(), fresh: false, threads: {} }],
  activeGroupChatId: 'group-main',
  accounts: [
    { id: 'account-01', name: 'Panic', nameMode: 'manual', teamRole: 'Bos' },
    { id: 'account-02', name: 'Kero', nameMode: 'manual', teamRole: 'Wakil Bos' }
  ]
};
let state = clone(defaultState);
let page = 'dashboard';
let accountId = null;
let tab = 'workspace';
let sessionStats = { activeId: null, accounts: [] };
let logs = [];
let fullWorkspace = false;
let tokenRefreshInProgress = false;
let groupMessages = [];
let activeGroupChatId = 'group-main';
let groupMembersByRoom = new Map();
let groupJobId = null;
let groupJobRoomId = null;
let groupAwaitingJob = false;
let groupBusy = false;
let groupPendingMessages = new Map();
let roomProvisionStatus = new Map();
let showArchivedRooms = false;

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
  $('rows').innerHTML = state.accounts.map((item, index) => {
    const selectedRole = item.teamRole || TEAM_ROLE_DEFAULTS[index] || 'Anggota Tim';
    const roleOptions = [...TEAM_ROLE_DEFAULTS, ...(TEAM_ROLE_DEFAULTS.includes(selectedRole) ? [] : [selectedRole])];
    return '<div class="accountrow team-account-row"><b class="num">' + String(index + 1).padStart(2, '0') +
      '</b><div class="account-row-main"><input data-name="' + esc(item.id) +
      '" maxlength="48" value="' + esc(item.name) + '"><select data-role="' + esc(item.id) + '" aria-label="Jabatan ' + esc(item.name) + '">' +
      roleOptions.map(role => '<option value="' + esc(role) + '"' + (role === selectedRole ? ' selected' : '') + '>' + esc(role) + '</option>').join('') +
      '</select><small>' + (item.nameMode === 'auto' ? 'Nama mengikuti email Muse jika terlihat · ' : 'Nama manual · ') +
      (statsFor(item.id).opened ? 'Workspace dibuka · ' + durationText(statsFor(item.id).openedAt) : 'Belum dibuka') +
      '</small></div><button class="ghost open-row" data-open="' + esc(item.id) + '">Buka</button></div>';
  }).join('');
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
  renderGroupChat();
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
function emailDisplayName(email) {
  const local = String(email || '').split('@')[0] || '';
  const cleaned = local.replace(/[._+-]+/g, ' ').replace(/\d+$/g, '').trim();
  if (!cleaned) return '';
  return cleaned.split(/\s+/).map(part => part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : '').join(' ');
}
function currentGroupRoom() {
  return state.groupChats?.find(room => room.id === activeGroupChatId) ||
    state.groupChats?.[0] || { id: 'group-main', title: state.groupName || 'Chat grup', threads: {} };
}
function groupMessagesKey(roomId) {
  return 'azwa-group-chat-messages:' + roomId;
}
function getGroupRoomMembers(roomId = activeGroupChatId) {
  if (!groupMembersByRoom.has(roomId)) groupMembersByRoom.set(roomId, new Map());
  return groupMembersByRoom.get(roomId);
}
function groupDisplayName(account, email = '') {
  if (account.nameMode !== 'auto' && account.name) return account.name;
  return emailDisplayName(email) || account.name || 'Akun Muse';
}
function renderGroupTitle() {
  const room = currentGroupRoom();
  const title = $('groupChatTitle');
  if (title) title.textContent = room.title || 'Chat grup';
}
function renderGroupTabs() {
  const host = $('groupChatTabs');
  if (!host) return;
  const rooms = Array.isArray(state.groupChats) ? state.groupChats : [];
  const visibleRooms = rooms.filter(room => !!room.archived === showArchivedRooms);
  host.innerHTML = visibleRooms.map(room =>
    '<div class="group-room-item ' + (room.archived ? 'archived' : '') + '">' +
      '<button type="button" class="group-room-tab ' + (room.id === activeGroupChatId ? 'active' : '') +
      '" data-group-room="' + esc(room.id) + '" title="' + esc(room.title) + '">' +
        '<span class="group-room-dot"></span><span>' + esc(room.title) + '</span>' +
        (room.archived ? '<small>Arsip</small>' : '') +
      '</button>' +
      (room.archived
        ? '<button type="button" class="group-room-action restore" data-room-action="restore" data-room-id="' + esc(room.id) + '" title="Pulihkan ruang">↥</button>'
        : '<button type="button" class="group-room-action archive" data-room-action="archive" data-room-id="' + esc(room.id) + '" title="Arsipkan ruang">▣</button>') +
      '<button type="button" class="group-room-action delete" data-room-action="delete" data-room-id="' + esc(room.id) + '" title="Hapus ruang">×</button>' +
    '</div>'
  ).join('') || '<span class="group-rooms-empty">' +
    (showArchivedRooms ? 'Belum ada ruang yang diarsipkan.' : 'Belum ada ruang aktif.') + '</span>';
  host.querySelectorAll('[data-group-room]').forEach(button => {
    button.onclick = () => switchGroupRoom(button.dataset.groupRoom);
  });
  host.querySelectorAll('[data-room-action]').forEach(button => {
    button.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      const id = button.dataset.roomId;
      if (button.dataset.roomAction === 'archive') archiveGroupRoom(id);
      else if (button.dataset.roomAction === 'restore') restoreGroupRoom(id);
      else if (button.dataset.roomAction === 'delete') deleteGroupRoom(id);
    };
  });
  const archivedCount = rooms.filter(room => room.archived).length;
  const archivedToggle = $('toggleArchivedRooms');
  if (archivedToggle) {
    archivedToggle.textContent = showArchivedRooms
      ? '← Ruang aktif'
      : 'Arsip (' + archivedCount + ')';
    archivedToggle.classList.toggle('active', showArchivedRooms);
  }
  const newButton = $('newGroupChat');
  const anyProvisionRunning = [...roomProvisionStatus.values()].some(item => item.running);
  if (newButton) newButton.disabled = groupBusy || anyProvisionRunning;
}
function renderGroupMembers() {
  const host = $('groupMembers');
  if (!host) return;
  const liveMembers = getGroupRoomMembers();
  const members = state.accounts.map((account, index) => {
    const live = liveMembers.get(account.id);
    const name = live?.displayName || groupDisplayName(account, live?.email || '');
    const status = live?.status || 'idle';
    const statusText = {
      idle: 'akun',
      checking: 'memeriksa',
      ready: 'siap',
      sending: 'mengirim',
      thinking: 'menjawab',
      done: 'menjawab',
      skipped: 'tidak login / tidak siap',
      failed: 'gagal'
    }[status] || status;
    return '<span class="group-member-chip ' + esc(status) + '" title="' + esc(live?.reason || statusText) +
      '"><i class="group-member-dot"></i>' + esc(name) + '</span>';
  });
  host.innerHTML = members.join('');
  const active = [...liveMembers.values()].filter(item => ['ready','sending','thinking','done'].includes(item.status)).length;
  const label = $('groupStatus');
  if (label && !groupBusy) label.textContent = active ? active + ' akun siap' : state.accounts.length + ' akun terdaftar';
}
function saveGroupMessages(roomId = activeGroupChatId, messages = groupMessages) {
  try { localStorage.setItem(groupMessagesKey(roomId), JSON.stringify(messages.slice(-250))); } catch {}
}
function readGroupRoomMessages(roomId) {
  try {
    const stored = JSON.parse(localStorage.getItem(groupMessagesKey(roomId)) || '[]');
    if (Array.isArray(stored)) return stored.slice(-250);
  } catch {}
  if (roomId === 'group-main') {
    try {
      const legacy = JSON.parse(localStorage.getItem('azwa-group-chat-messages') || '[]');
      if (Array.isArray(legacy)) {
        const migrated = legacy.slice(-250);
        localStorage.setItem(groupMessagesKey(roomId), JSON.stringify(migrated));
        return migrated;
      }
    } catch {}
  }
  return [];
}
function loadGroupRoomMessages(roomId = activeGroupChatId) {
  groupMessages = readGroupRoomMessages(roomId);
  renderGroupMessages();
}
function renderGroupMessages() {
  const host = $('groupMessages');
  if (!host) return;
  if (!groupMessages.length) {
    host.innerHTML = '<div class="group-empty"><div class="group-empty-icon">✦</div><h2>Mulai diskusi dengan tim</h2><p>Ketik pertanyaan di bawah. Semua akun Muse yang sudah terhubung ke ruang ini akan menjawab di sini. Riwayat asli tetap tersimpan pada setiap akun Muse.</p></div>';
    return;
  }
  host.innerHTML = groupMessages.slice(-250).map(message => {
    const kind = message.kind || 'agent';
    const cls = 'group-message ' + esc(kind) + (message.status === 'pending' ? ' pending' : '') +
      (message.status === 'failed' ? ' failed' : '');
    const who = kind === 'user' ? 'Kamu' : kind === 'system' ? 'AZWA CANVAS' : (message.displayName || 'Akun Muse');
    const time = new Date(message.time || Date.now()).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const status = message.status === 'pending' ? ' · sedang menjawab' : message.status === 'failed' ? ' · gagal' : '';
    return '<article class="' + cls + '">' +
      '<div class="group-message-head"><b>' + esc(who) + '</b><time>' + esc(time) + esc(status) + '</time></div>' +
      '<div class="group-message-bubble">' + esc(message.text || '') + '</div></article>';
  }).join('');
  host.scrollTop = host.scrollHeight;
}
function appendGroupMessageToRoom(roomId, message) {
  const messages = readGroupRoomMessages(roomId);
  const entry = {
    id: message.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
    time: Date.now(),
    ...message
  };
  messages.push(entry);
  const limited = messages.slice(-250);
  saveGroupMessages(roomId, limited);
  if (roomId === activeGroupChatId) {
    groupMessages = limited;
    renderGroupMessages();
  }
  return entry.id;
}
function updateGroupMessageInRoom(roomId, id, patch) {
  const messages = readGroupRoomMessages(roomId);
  const index = messages.findIndex(item => item.id === id);
  if (index < 0) return;
  messages[index] = { ...messages[index], ...patch };
  saveGroupMessages(roomId, messages);
  if (roomId === activeGroupChatId) {
    groupMessages = messages;
    renderGroupMessages();
  }
}
function addGroupMessage(message) {
  return appendGroupMessageToRoom(activeGroupChatId, message);
}
function updateGroupMessage(id, patch) {
  updateGroupMessageInRoom(activeGroupChatId, id, patch);
}
function renderGroupChat() {
  renderGroupTitle();
  renderGroupTabs();
  renderGroupMembers();
  renderGroupMessages();
}
function setGroupBusy(value) {
  groupBusy = !!value;
  if ($('groupSend')) $('groupSend').disabled = groupBusy;
  if ($('groupInput')) $('groupInput').disabled = groupBusy;
  renderGroupTabs();
  if ($('groupStatus') && groupBusy) $('groupStatus').textContent = 'Mengirim ke akun yang login…';
}
async function sendGroupPrompt() {
  if (groupBusy) {
    $('groupStatus').textContent = 'Tunggu jawaban sebelumnya selesai.';
    return;
  }
  const input = $('groupInput');
  const prompt = input.value.trim();
  if (!prompt) return;
  const roomId = activeGroupChatId;
  input.value = '';
  input.style.height = 'auto';
  appendGroupMessageToRoom(roomId, { kind: 'user', text: prompt });
  groupMembersByRoom.set(roomId, new Map(state.accounts.map(account => [
    account.id,
    { displayName: groupDisplayName(account), status: 'checking' }
  ])));
  renderGroupMembers();
  groupAwaitingJob = true;
  groupJobId = null;
  groupJobRoomId = roomId;
  setGroupBusy(true);
  $('groupStatus').textContent = 'Memeriksa percakapan Muse di ruang ini…';
  try {
    const result = await window.azwa.sendGroupMessage(prompt, roomId);
    groupJobId = result.jobId;
    groupJobRoomId = result.groupChatId || roomId;
  } catch (error) {
    groupAwaitingJob = false;
    setGroupBusy(false);
    appendGroupMessageToRoom(roomId, { kind: 'system', status: 'failed', text: 'Pertanyaan belum terkirim: ' + error.message });
    $('groupStatus').textContent = 'Gagal mengirim';
  }
}
function handleGroupChatEvent(event) {
  if (!groupJobId && groupAwaitingJob) groupJobId = event.jobId;
  if (event.jobId !== groupJobId) return;
  const roomId = event.groupChatId || groupJobRoomId || activeGroupChatId;
  const members = getGroupRoomMembers(roomId);
  if (event.kind === 'job-started') {
    appendGroupMessageToRoom(roomId, { kind: 'system', text: 'AZWA sedang memeriksa ' + event.total + ' sesi akun Muse.' });
  } else if (event.kind === 'account-status') {
    members.set(event.accountId, {
      displayName: event.displayName,
      email: event.email || '',
      status: event.status,
      reason: event.reason || ''
    });
    if (roomId === activeGroupChatId) renderGroupMembers();
    if (event.status === 'ready') {
      const id = appendGroupMessageToRoom(roomId, {
        kind: 'agent',
        displayName: event.displayName,
        accountId: event.accountId,
        status: 'pending',
        text: 'Muse menerima pertanyaan. Menunggu jawaban…'
      });
      groupPendingMessages.set(roomId + ':' + event.accountId, id);
    } else if (event.status === 'failed') {
      const pendingId = groupPendingMessages.get(roomId + ':' + event.accountId);
      if (pendingId) updateGroupMessageInRoom(roomId, pendingId, {
        status: 'failed',
        text: 'Tidak dapat menjawab: ' + (event.reason || 'Terjadi kesalahan.')
      });
      else appendGroupMessageToRoom(roomId, { kind: 'system', text: (event.displayName || 'Akun') + ' tidak dapat ikut: ' + (event.reason || 'terjadi kesalahan.') });
    } else if (event.status === 'skipped') {
      appendGroupMessageToRoom(roomId, { kind: 'system', text: (event.displayName || 'Akun') + ' tidak ikut: ' + (event.reason || 'akun belum siap.') });
    }
  } else if (event.kind === 'reply') {
    const pendingId = groupPendingMessages.get(roomId + ':' + event.accountId);
    const text = event.response || '(Muse mengembalikan jawaban kosong.)';
    if (pendingId) updateGroupMessageInRoom(roomId, pendingId, { status: 'done', displayName: event.displayName, text });
    else appendGroupMessageToRoom(roomId, { kind: 'agent', displayName: event.displayName, text });
  } else if (event.kind === 'job-completed') {
    const done = [...members.values()].filter(item => item.status === 'done').length;
    const skipped = [...members.values()].filter(item => item.status === 'skipped' || item.status === 'failed').length;
    appendGroupMessageToRoom(roomId, { kind: 'system', text: 'Diskusi selesai. ' + done + ' akun menjawab, ' + skipped + ' akun tidak ikut atau gagal.' });
    groupAwaitingJob = false;
    setGroupBusy(false);
    groupPendingMessages.clear();
    if (roomId === activeGroupChatId) $('groupStatus').textContent = done + ' jawaban diterima';
  } else if (event.kind === 'job-failed') {
    appendGroupMessageToRoom(roomId, { kind: 'system', status: 'failed', text: 'Diskusi gagal: ' + event.message });
    groupAwaitingJob = false;
    setGroupBusy(false);
    groupPendingMessages.clear();
    if (roomId === activeGroupChatId) $('groupStatus').textContent = 'Diskusi gagal';
  }
}
async function switchGroupRoom(roomId) {
  if (roomId === activeGroupChatId) return;
  if (groupBusy) {
    alert('Tunggu semua akun selesai menjawab sebelum berpindah ruang.');
    return;
  }
  const room = state.groupChats?.find(item => item.id === roomId);
  if (!room) return;
  $('groupStatus').textContent = 'Membuka percakapan Muse untuk ruang ini…';
  try {
    await window.azwa.activateGroupChat(roomId);
    activeGroupChatId = roomId;
    state.activeGroupChatId = roomId;
    loadGroupRoomMessages(roomId);
    renderGroupChat();
    await saveState();
    $('crumb').textContent = pageLabel('ai-team');
    $('groupStatus').textContent = 'Ruang aktif';
  } catch (error) {
    $('groupStatus').textContent = 'Gagal membuka ruang';
    alert('Tidak dapat membuka ruang: ' + error.message);
  }
}
async function createNewGroupRoom() {
  if (groupBusy) {
    alert('Tunggu semua akun selesai menjawab sebelum membuat Chat baru.');
    return;
  }
  const button = $('newGroupChat');
  if (button) button.disabled = true;
  try {
    const result = await window.azwa.createGroupChat();
    const room = result.room;
    state.groupChats = [room, ...(state.groupChats || []).filter(item => item.id !== room.id)];
    state.activeGroupChatId = room.id;
    activeGroupChatId = room.id;
    groupMembersByRoom.set(room.id, new Map());
    groupMessages = [];
    groupPendingMessages.clear();
    renderGroupChat();
    $('crumb').textContent = pageLabel('ai-team');
    $('groupStatus').textContent = 'Menyiapkan percakapan baru di akun Muse…';
    appendGroupMessageToRoom(room.id, {
      kind: 'system',
      text: 'Ruang baru dibuat. AZWA sedang menyiapkan percakapan Muse terpisah untuk tiap akun. Chat lama tetap tersimpan.'
    });
    await saveState();
  } catch (error) {
    alert('Tidak dapat membuat Chat baru: ' + error.message);
    if (button) button.disabled = false;
  }
}
async function archiveGroupRoom(roomId) {
  if (groupBusy) return alert('Tunggu pekerjaan Chat grup selesai.');
  const room = state.groupChats?.find(item => item.id === roomId);
  if (!room || room.archived) return;
  const accepted = confirm(
    'Arsipkan ruang "' + room.title + '"? Ruang akan disembunyikan dari daftar utama. Riwayat AZWA dan chat asli Muse tetap tersimpan.'
  );
  if (!accepted) return;
  try {
    const nextState = await window.azwa.archiveGroupChat(roomId, true);
    const previousActive = activeGroupChatId;
    state = nextState;
    if (previousActive === roomId) {
      activeGroupChatId = state.activeGroupChatId;
      loadGroupRoomMessages(activeGroupChatId);
      showArchivedRooms = false;
    }
    addLog('Mengarsipkan ruang Chat grup: ' + room.title + '.');
    renderGroupChat();
    $('crumb').textContent = pageLabel('ai-team');
  } catch (error) {
    alert('Gagal mengarsipkan ruang: ' + error.message);
  }
}
async function restoreGroupRoom(roomId) {
  if (groupBusy) return alert('Tunggu pekerjaan Chat grup selesai.');
  const room = state.groupChats?.find(item => item.id === roomId);
  if (!room || !room.archived) return;
  try {
    state = await window.azwa.archiveGroupChat(roomId, false);
    if (activeGroupChatId === roomId) showArchivedRooms = false;
    addLog('Memulihkan ruang Chat grup: ' + room.title + '.');
    renderGroupChat();
  } catch (error) {
    alert('Gagal memulihkan ruang: ' + error.message);
  }
}
async function deleteGroupRoom(roomId) {
  if (groupBusy) return alert('Tunggu pekerjaan Chat grup selesai.');
  const room = state.groupChats?.find(item => item.id === roomId);
  if (!room) return;
  const accepted = confirm(
    'Hapus ruang AZWA "' + room.title + '" secara permanen?\n\nYang dihapus hanya tab ruang dan salinan chat grup di AZWA. Chat asli di akun Muse tidak dihapus.'
  );
  if (!accepted) return;
  const wasActive = activeGroupChatId === roomId;
  try {
    const result = await window.azwa.deleteGroupChat(roomId);
    state = result.settings;
    localStorage.removeItem(groupMessagesKey(roomId));
    groupMembersByRoom.delete(roomId);
    roomProvisionStatus.delete(roomId);
    groupPendingMessages.delete(roomId);
    if (wasActive) {
      activeGroupChatId = state.activeGroupChatId;
      loadGroupRoomMessages(activeGroupChatId);
      showArchivedRooms = !!state.groupChats.find(item => item.id === activeGroupChatId)?.archived;
    }
    addLog('Menghapus ruang AZWA: ' + room.title + '. Chat Muse tidak dihapus.');
    renderGroupChat();
    $('crumb').textContent = pageLabel('ai-team');
  } catch (error) {
    alert('Gagal menghapus ruang: ' + error.message);
  }
}
function handleGroupRoomEvent(event) {
  const roomId = event.groupChatId;
  if (!roomId) return;
  if (event.kind === 'provision-started') {
    roomProvisionStatus.set(roomId, { running: true, total: event.total, done: 0 });
    if (roomId === activeGroupChatId) $('groupStatus').textContent = 'Menyiapkan ' + event.total + ' percakapan Muse…';
    renderGroupTabs();
  } else if (event.kind === 'provision-account') {
    const status = roomProvisionStatus.get(roomId) || { running: true, total: state.accounts.length, done: 0 };
    status.done++;
    roomProvisionStatus.set(roomId, status);
    if (roomId === activeGroupChatId) {
      if (event.status === 'ready') $('groupStatus').textContent = (event.displayName || 'Akun') + ' siap';
      else if (event.status === 'skipped') {
        $('groupStatus').textContent = (event.displayName || 'Akun') + ' belum siap';
        appendGroupMessageToRoom(roomId, {
          kind: 'system',
          text: (event.displayName || 'Akun Muse') + ' belum dibuatkan chat baru: ' + (event.reason || 'workspace belum siap.')
        });
      }
    } else if (event.status === 'skipped') {
      appendGroupMessageToRoom(roomId, {
        kind: 'system',
        text: (event.displayName || 'Akun Muse') + ' belum dibuatkan chat baru: ' + (event.reason || 'workspace belum siap.')
      });
    }
  } else if (event.kind === 'room-title-updated') {
    const room = state.groupChats?.find(item => item.id === roomId);
    if (room) {
      room.title = event.title || room.title;
      room.titleMode = event.titleMode || 'auto';
      if (roomId === activeGroupChatId) {
        $('groupChatTitle').textContent = room.title;
        $('crumb').textContent = pageLabel('ai-team');
      }
      renderGroupTabs();
    }
  } else if (event.kind === 'provision-completed') {
    roomProvisionStatus.set(roomId, { running: false, total: state.accounts.length, done: state.accounts.length });
    window.azwa.getSettings().then(settings => {
      state = settings;
      renderGroupChat();
    }).catch(() => renderGroupTabs());
    if (roomId === activeGroupChatId) $('groupStatus').textContent = 'Percakapan akun siap. Riwayat lama tetap tersimpan.';
  }
}
function pageLabel(next) {
  return next === 'account' ? (currentAccount()?.name || 'Workspace') :
    ({ dashboard: 'Dashboard', accounts: 'Accounts', monitor: 'Monitor',
       'ai-team': currentGroupRoom().title || state.groupName || 'Chat grup', activity: 'Activity Log', media: 'Media Downloader', skills: 'Skills',
       settings: 'Settings' }[next] || next);
}
function setPage(next) {
  page = next;
  document.body.classList.toggle('group-chat-page', next === 'ai-team');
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
  if (next === 'ai-team') renderGroupChat();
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
  const name = prompt('Nama tampilan akun (kosongkan agar AZWA memakai nama dari email Muse):');
  if (name === null) return;
  const normalized = name.trim().slice(0, 48);
  if (normalized && state.accounts.some(item => item.name.toLowerCase() === normalized.toLowerCase())) {
    alert('Nama akun tersebut sudah ada.');
    return;
  }
  const id = 'acct-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const fallback = 'Akun ' + String(state.accounts.length + 1).padStart(2, '0');
  state.accounts.push({
    id,
    name: normalized || fallback,
    nameMode: normalized ? 'manual' : 'auto',
    teamRole: TEAM_ROLE_DEFAULTS[state.accounts.length] || 'Anggota Tim'
  });
  await saveState();
  addLog('Menambahkan akun ' + (normalized || fallback) + '.');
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
    const value = input.value.trim().slice(0, 48);
    if (item && value && value !== item.name) {
      item.name = value;
      item.nameMode = 'manual';
    }
  });
  document.querySelectorAll('[data-role]').forEach(input => {
    const item = state.accounts.find(account => account.id === input.dataset.role);
    if (item) item.teamRole = input.value.trim().slice(0, 40) || item.teamRole;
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
  addLog('Menyimpan nama dan jabatan akun.');
};
$('saveSingle').onclick = async () => {
  const item = currentAccount();
  if (!item) return;
  const value = $('singleName').value.trim().slice(0, 48);
  if (value) {
    item.name = value;
    item.nameMode = 'manual';
  }
  await saveState();
  $('accountTitle').textContent = item.name;
  $('workTitle').textContent = item.name + ' · Muse Workspace';
  addLog('Mengubah nama akun ' + item.name + '.');
};
$('openMuse').onclick = () => openAccount(accountId);
$('openMuse2').onclick = () => openAccount(accountId);
$('fullToggle').onclick = () => setFullWorkspace(!fullWorkspace);
$('editGroupName').onclick = async () => {
  const room = currentGroupRoom();
  const value = prompt('Nama ruang diskusi:', room.title || 'Chat grup');
  if (value === null) return;
  room.title = value.trim().slice(0, 60) || 'Chat grup';
  room.titleMode = 'manual';
  state.groupName = room.title;
  await saveState();
  renderGroupChat();
  $('crumb').textContent = pageLabel('ai-team');
};
$('newGroupChat').onclick = createNewGroupRoom;
$('toggleArchivedRooms').onclick = () => {
  showArchivedRooms = !showArchivedRooms;
  renderGroupTabs();
};
window.azwa.onGroupRoomEvent(handleGroupRoomEvent);
$('groupSend').onclick = sendGroupPrompt;
$('groupInput').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendGroupPrompt();
  }
});
$('groupInput').addEventListener('input', event => {
  const element = event.target;
  element.style.height = 'auto';
  element.style.height = Math.min(element.scrollHeight, 180) + 'px';
});
window.azwa.onGroupChatEvent(handleGroupChatEvent);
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
  try {
    activeGroupChatId = state.activeGroupChatId || state.groupChats?.[0]?.id || 'group-main';
    showArchivedRooms = !!state.groupChats?.find(room => room.id === activeGroupChatId)?.archived;
    const storedMessages = readGroupRoomMessages(activeGroupChatId);
    groupMessages = storedMessages.slice(-250);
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
