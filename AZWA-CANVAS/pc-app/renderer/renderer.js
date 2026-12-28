'use strict';
const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const TEAM_ROLE_DEFAULTS = ['Bos', 'Wakil Bos', 'Manager', 'SPV', 'Team Leader', 'Copywriter', 'Desainer Grafis', 'Video Editor 1', 'Video Editor 2', 'Video Editor 3'];
const TEAM_ROLE_INFO = {
  'Bos': { rank: 80, work: 'Quality control final. Periksa hasil Wakil Bos, temukan kekurangan, dan tetapkan revisi akhir.' },
  'Wakil Bos': { rank: 70, work: 'Quality control. Audit hasil kerja, cek kelengkapan dan akurasi, lalu berikan daftar revisi.' },
  'Manager': { rank: 50, work: 'Rapikan hasil kerja, satukan masukan anggota, dan siapkan ringkasan yang mudah dieksekusi.' },
  'SPV': { rank: 60, work: 'Awasi pelaksanaan, cek kesesuaian brief, dan siapkan hasil final untuk diserahkan.' },
  'Team Leader': { rank: 10, work: 'Ubah brief menjadi arahan, pembagian langkah, standar kualitas, dan panduan untuk anggota berikutnya.' },
  'Copywriter': { rank: 20, work: 'Riset materi, periksa fakta dan sumber, susun struktur, lalu tulis naskah/copy yang siap ditinjau.' },
  'Desainer Grafis': { rank: 30, work: 'Tinjau brief dan naskah, lalu buat visual/gambar melalui fitur Muse jika tersedia. Jika tidak, siapkan konsep visual, layout, hierarki informasi, dan prompt desain yang siap digunakan.' },
  'Video Editor 1': { rank: 40, work: 'Buat/generate video variasi pertama melalui fitur video Muse jika tersedia. Gunakan naskah dan arahan visual dari anggota sebelumnya. Jika fitur tidak tersedia, siapkan prompt video, storyboard, scene, durasi, dan kebutuhan aset; jangan mengaku video telah dibuat.' },
  'Video Editor 2': { rank: 41, work: 'Buat/generate alternatif video kedua melalui fitur video Muse jika tersedia. Berikan gaya atau susunan scene berbeda dari video pertama. Jika fitur tidak tersedia, siapkan prompt dan storyboard alternatif; jangan mengaku video telah dibuat.' },
  'Video Editor 3': { rank: 42, work: 'Buat/generate variasi video ketiga atau lakukan QC final pada hasil video sebelumnya melalui fitur Muse jika tersedia. Jika fitur tidak tersedia, siapkan arahan revisi final; jangan mengaku video telah dibuat.' }
};
const defaultState = { owner: 'Admin', theme: 'dark', autoTokenRefresh: true, accounts: [{ id: 'account-01', name: 'Panic', teamRole: 'Bos' }, { id: 'account-02', name: 'Kero', teamRole: 'Wakil Bos' }] };
let state = clone(defaultState);
let page = 'dashboard';
let accountId = null;
let tab = 'workspace';
let sessionStats = { activeId: null, accounts: [] };
let logs = [];
let fullWorkspace = false;
let tokenRefreshInProgress = false;
let teamPlan = null;
let teamPreview = null;
let teamJobId = null;
let teamTimeline = [];
let teamSelected = new Set();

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
      '</select><small>' + (statsFor(item.id).opened ? 'Workspace dibuka · ' + durationText(statsFor(item.id).openedAt) : 'Belum dibuka') +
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
  renderTeamRoleOverview();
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
function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function roleRank(role) {
  return TEAM_ROLE_INFO[role]?.rank ?? 55;
}
function roleTask(role) {
  return TEAM_ROLE_INFO[role]?.work || 'Kerjakan bagian yang ditugaskan, laporkan hasil, asumsi, dan hal yang masih perlu keputusan bos.';
}
function explicitAccountOrdinals(text) {
  const mentions = [];
  const pattern = /\bakun\s*(?:ke\s*[- ]?\s*)?(10|[1-9])\b/gi;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    mentions.push({ ordinal: Number(match[1]), start: match.index, end: match.index + match[0].length });
    let cursor = pattern.lastIndex;
    for (;;) {
      const tail = text.slice(cursor);
      const next = /^\s*(?:,|dan|&)\s*(?:akun\s*(?:ke\s*[- ]?\s*)?)?(10|[1-9])\b/i.exec(tail);
      if (!next) break;
      const start = cursor + next.index;
      mentions.push({ ordinal: Number(next[1]), start, end: start + next[0].length });
      cursor = start + next[0].length;
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}
function findTeamMentions(brief) {
  const text = normalizeText(brief);
  const explicit = explicitAccountOrdinals(text);
  const mentions = [];
  state.accounts.forEach((account, index) => {
    const ordinal = index + 1;
    const role = account.teamRole || TEAM_ROLE_DEFAULTS[index] || 'Anggota Tim';
    const positions = explicit.filter(item => item.ordinal === ordinal).map(item => ({ start: item.start, end: item.end }));
    const roleName = normalizeText(role);
    const explicitBossRole = /\b(?:sebagai|role|jabatan)\s+bos\b/i.test(text);
    if (roleName.length >= 3 && (roleName !== 'bos' || explicitBossRole)) {
      const escaped = roleName.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      const pattern = new RegExp('\\b' + escaped + '\\b', 'gi');
      let match;
      while ((match = pattern.exec(text)) !== null) positions.push({ start: match.index, end: match.index + match[0].length });
    }
    const accountName = normalizeText(account.name);
    if (accountName.length >= 3) {
      const escaped = accountName.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      const pattern = new RegExp('\\b' + escaped + '\\b', 'gi');
      let match;
      while ((match = pattern.exec(text)) !== null) positions.push({ start: match.index, end: match.index + match[0].length });
    }
    if (positions.length) {
      positions.sort((a, b) => a.start - b.start);
      const first = positions[0];
      mentions.push({
        accountId: account.id, accountName: account.name, teamRole: role,
        ordinal, start: first.start, end: first.end
      });
    }
  });
  mentions.sort((a, b) => a.start - b.start);
  return mentions;
}
function buildTeamPlanData(brief) {
  const mentions = findTeamMentions(brief);
  const normalizedBrief = normalizeText(brief);
  const requestedOrdinals = explicitAccountOrdinals(normalizedBrief).map(item => item.ordinal);
  const requestedRoles = TEAM_ROLE_DEFAULTS
    .map((role, index) => ({ role, index }))
    .filter(item => item.role === 'Bos'
      ? /\\b(?:sebagai|role|jabatan)\\s+bos\\b/i.test(normalizedBrief)
      : normalizedBrief.includes(normalizeText(item.role)))
    .map(item => item.index + 1);
  const missingOrdinals = [...new Set([...requestedOrdinals, ...requestedRoles])]
    .filter(ordinal => ordinal > state.accounts.length && ordinal <= 10)
    .sort((a, b) => a - b);
  if (missingOrdinals.length) {
    return {
      agents: [],
      message: 'Akun ' + missingOrdinals.join(', ') + ' belum ditambahkan. Buka Accounts → Tambah akun. Jabatan default akan mengikuti urutan: ' +
        missingOrdinals.map(ordinal => String(ordinal).padStart(2, '0') + ' ' + TEAM_ROLE_DEFAULTS[ordinal - 1]).join(', ') + '.'
    };
  }
  if (!mentions.length) {
    return { agents: [], message: 'Belum ada akun atau jabatan yang disebut. Sebut nomor akun, misalnya “akun ke-6”, atau jabatan seperti “Copywriter”.' };
  }
  const agents = mentions.map((mention, index) => {
    const nextStart = mentions[index + 1]?.start ?? brief.length;
    let task = brief.slice(mention.end, nextStart).replace(/^[\s,;:—-]+|[\s,;:—-]+$/g, '').trim();
    if (!task || task.length < 3) task = roleTask(mention.teamRole);
    return {
      accountId: mention.accountId, accountName: mention.accountName, teamRole: mention.teamRole,
      ordinal: mention.ordinal, task, selected: true, rank: roleRank(mention.teamRole)
    };
  }).sort((a, b) => a.rank - b.rank || a.ordinal - b.ordinal);
  return { agents, message: '' };
}
function renderTeamRoleOverview() {
  const host = $('teamRoleOverview');
  if (!host) return;
  host.innerHTML = state.accounts.map((account, index) =>
    '<div class="team-role-tile"><span class="team-role-number">' + String(index + 1).padStart(2, '0') +
    '</span><div><b>' + esc(account.name) + '</b><small>' +
    esc(account.teamRole || TEAM_ROLE_DEFAULTS[index] || 'Anggota Tim') + '</small></div></div>'
  ).join('') || '<p class="muted-small">Tambahkan akun dan tetapkan jabatannya di Accounts.</p>';
}
function renderTeamPlan() {
  if (!$('teamPlan') || !teamPlan) return;
  const selected = teamPlan.agents.filter(agent => teamSelected.has(agent.accountId));
  $('teamSelectedCount').textContent = selected.length + ' anggota dipilih';
  $('teamParticipants').innerHTML = teamPlan.agents.map(agent =>
    '<label class="team-participant ' + (teamSelected.has(agent.accountId) ? 'selected' : '') + '">' +
    '<input type="checkbox" data-team-select="' + esc(agent.accountId) + '"' +
    (teamSelected.has(agent.accountId) ? ' checked' : '') + '>' +
    '<span class="team-role-number">' + String(agent.ordinal).padStart(2, '0') + '</span>' +
    '<span><b>' + esc(agent.accountName) + '</b><small>' + esc(agent.teamRole) + '</small></span></label>'
  ).join('');
  $('teamTaskList').innerHTML = selected.map((agent, index) =>
    '<article class="team-task-card"><div class="team-task-order">' + String(index + 1).padStart(2, '0') +
    '</div><div class="team-task-main"><div class="team-task-title"><b>' + esc(agent.teamRole) +
    '</b><span>' + esc(agent.accountName) + '</span></div><p>' + esc(agent.task) +
    '</p><small>Instruksi peran: ' + esc(roleTask(agent.teamRole)) + '</small></div></article>'
  ).join('') || '<div class="empty-state"><h2>Tidak ada anggota dipilih</h2><p>Pilih setidaknya satu anggota tim.</p></div>';
  const ready = teamPreview?.ready === true && selected.length > 0;
  $('teamStart').disabled = !ready;
  $('teamPlanStatus').textContent = ready
    ? 'Semua tujuan akun berhasil diverifikasi. Periksa rencana lalu setujui pengiriman.'
    : teamPreview
      ? 'Ada akun yang belum siap. Perbaiki tujuan atau sesi sebelum mengirim.'
      : 'Periksa akun dan tujuan sebelum pengiriman.';
  if (teamPreview) {
    $('teamDestinations').innerHTML = teamPreview.agents.map(item =>
      '<div class="team-destination ' + (item.ok ? 'ready' : 'blocked') + '"><b>' +
      esc(item.teamRole || 'Anggota Tim') + ' · ' + esc(item.accountName || item.accountId) +
      '</b><small>' + (item.ok ? 'Tujuan: ' + esc(item.destination || 'Percakapan aktif') :
      'Belum siap: ' + esc(item.reason || 'Periksa akun')) + '</small></div>'
    ).join('');
  }
  document.querySelectorAll('[data-team-select]').forEach(input => {
    input.onchange = () => {
      if (input.checked) teamSelected.add(input.dataset.teamSelect);
      else teamSelected.delete(input.dataset.teamSelect);
      teamPreview = null;
      $('teamDestinations').innerHTML = '<p class="muted-small">Daftar berubah. Periksa tujuan lagi sebelum memulai.</p>';
      renderTeamPlan();
    };
  });
}
function addTeamTimeline(kind, data = {}) {
  const host = $('teamTimeline');
  if (!host) return;
  if (kind === 'agent-progress') {
    $('teamRunStatus').textContent = data.teamRole + ' sedang menunggu jawaban Muse…';
    return;
  }
  const labels = {
    'job-started': 'Pekerjaan dimulai',
    'agent-working': 'Sedang mengerjakan tugas',
    'agent-sent': 'Instruksi berhasil dikirim ke Muse',
    'agent-progress': 'Muse sedang memproses',
    'agent-completed': 'Hasil diterima',
    'job-completed': 'Seluruh anggota terpilih selesai',
    'job-failed': 'Pekerjaan berhenti',
    'job-stopped': 'Pekerjaan dihentikan',
    'stop-requested': 'Permintaan berhenti diterima'
  };
  if (kind === 'job-started') {
    teamTimeline = [];
    $('teamRunStatus').textContent = data.total + ' anggota terpilih sedang bekerja berurutan.';
  }
  if (kind === 'agent-working') $('teamRunStatus').textContent = (data.index + 1) + ' / ' + data.total + ' · ' + data.teamRole + ' sedang bekerja.';
  if (kind === 'agent-completed') $('teamRunStatus').textContent = data.teamRole + ' selesai. Hasil diteruskan ke anggota berikutnya bila ada.';
  if (kind === 'job-completed') {
    $('teamRunStatus').textContent = 'Selesai. ' + data.completed + ' anggota berhasil mengirim dan mengembalikan hasil.';
    $('teamStop').disabled = true;
  }
  if (kind === 'job-failed') {
    $('teamRunStatus').textContent = 'Berhenti: ' + data.message;
    $('teamStop').disabled = true;
  }
  if (kind === 'job-stopped') {
    $('teamRunStatus').textContent = 'Dihentikan. ' + data.completed + ' anggota telah menyelesaikan tugas.';
    $('teamStop').disabled = true;
  }
  const card = document.createElement('article');
  card.className = 'team-message ' + (kind === 'agent-completed' ? 'completed' : kind === 'job-failed' ? 'failed' : '');
  const title = data.teamRole
    ? data.teamRole + (data.accountName ? ' · ' + data.accountName : '')
    : (labels[kind] || kind);
  const body = data.response || data.task || data.message || labels[kind] || '';
  card.innerHTML = '<div class="team-message-meta"><b>' + esc(title) + '</b><small>' +
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
    ' · ' + esc(labels[kind] || kind) + '</small></div><div class="team-message-body">' +
    esc(body) + '</div>';
  host.append(card);
}
function buildTeamPlan() {
  const brief = $('teamBrief').value.trim();
  if (!brief) return alert('Tulis dulu perintah untuk tim.');
  const plan = buildTeamPlanData(brief);
  if (!plan.agents.length) return alert(plan.message);
  teamPlan = { brief, agents: plan.agents };
  teamSelected = new Set(plan.agents.map(agent => agent.accountId));
  teamPreview = null;
  teamJobId = null;
  teamTimeline = [];
  $('teamRun').classList.add('hidden');
  $('teamPlan').classList.remove('hidden');
  $('teamDestinations').innerHTML = '<p class="muted-small">Klik “Periksa akun & tujuan” untuk memastikan setiap akun siap dan percakapan benar.</p>';
  renderTeamPlan();
}
function pageLabel(next) {
  return next === 'account' ? (currentAccount()?.name || 'Workspace') :
    ({ dashboard: 'Dashboard', accounts: 'Accounts', monitor: 'Monitor',
       'ai-team': 'Ruang Komando', activity: 'Activity Log', media: 'Media Downloader', skills: 'Skills',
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
  if (next === 'ai-team') renderTeamRoleOverview();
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
  state.accounts.push({ id, name: normalized, teamRole: TEAM_ROLE_DEFAULTS[state.accounts.length] || 'Anggota Tim' });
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
  renderTeamRoleOverview();
  if (teamPlan) {
    teamPreview = null;
    $('teamStart').disabled = true;
    $('teamPlanStatus').textContent = 'Nama atau jabatan berubah. Susun ulang rencana dan periksa tujuan.';
  }
  addLog('Mengubah nama dan jabatan akun.');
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
$('teamBrief').addEventListener('input', () => {
  $('teamBriefCount').textContent = $('teamBrief').value.length + ' / 12000';
  if (teamPlan && $('teamBrief').value.trim() !== teamPlan.brief) {
    teamPreview = null;
    $('teamStart').disabled = true;
    $('teamPlanStatus').textContent = 'Brief berubah. Susun ulang rencana dan periksa tujuan sebelum mengirim.';
  }
});
$('teamBuildPlan').onclick = buildTeamPlan;
$('teamCheckTargets').onclick = async () => {
  if (!teamPlan) return;
  const selected = teamPlan.agents.filter(agent => teamSelected.has(agent.accountId));
  if (!selected.length) return alert('Pilih minimal satu anggota.');
  const button = $('teamCheckTargets');
  button.disabled = true;
  button.textContent = 'Memeriksa tujuan…';
  teamPreview = null;
  renderTeamPlan();
  try {
    teamPreview = await window.azwa.previewTeam({ agents: selected.map(agent => ({ accountId: agent.accountId })) });
    renderTeamPlan();
    if (!teamPreview.ready) $('teamPlanStatus').textContent = 'Ada akun yang belum siap. Buka akun tersebut, login, lalu coba periksa lagi.';
  } catch (error) {
    $('teamDestinations').innerHTML = '<p class="team-blocked">' + esc(error.message) + '</p>';
  } finally {
    button.disabled = false;
    button.textContent = 'Periksa akun & tujuan';
  }
};
$('teamStart').onclick = async () => {
  if (!teamPlan || !teamPreview?.ready) return;
  const selected = teamPlan.agents.filter(agent => teamSelected.has(agent.accountId));
  if (!selected.length) return;
  if (!confirm('Kirim tugas sesuai urutan kepada ' + selected.length + ' akun yang dipilih? Akun lain tidak akan menerima pesan.')) return;
  $('teamStart').disabled = true;
  $('teamStop').disabled = false;
  $('teamRun').classList.remove('hidden');
  $('teamTimeline').innerHTML = '';
  try {
    const result = await window.azwa.startTeamJob({
      brief: teamPlan.brief,
      agents: selected.map(agent => {
        const target = teamPreview.agents.find(item => item.accountId === agent.accountId);
        return {
          accountId: agent.accountId,
          task: agent.task + '\\n\\nTanggung jawab jabatan: ' + roleTask(agent.teamRole),
          expectedThread: target?.destination || '',
          expectedAccountLabel: target?.accountLabel || ''
        };
      })
    });
    teamJobId = result.jobId;
    $('teamRunStatus').textContent = 'Job ' + result.jobId.slice(0, 8) + ' dimulai.';
  } catch (error) {
    $('teamStart').disabled = false;
    $('teamStop').disabled = true;
    alert('Pekerjaan tidak dapat dimulai: ' + error.message);
  }
};
$('teamStop').onclick = async () => {
  if (!teamJobId) return;
  await window.azwa.stopTeamJob(teamJobId);
  $('teamStop').disabled = true;
};
window.azwa.onTeamEvent(event => {
  if (!teamJobId && event.kind === 'job-started') teamJobId = event.jobId;
  if (event.jobId !== teamJobId) return;
  addTeamTimeline(event.kind, event);
  if (['job-completed','job-failed','job-stopped'].includes(event.kind)) {
    // Do not rerun the same plan automatically: some earlier agents may already have sent work.
    $('teamStart').disabled = true;
    $('teamStop').disabled = true;
    $('teamPlanStatus').textContent = 'Job selesai atau berhenti. Buat rencana baru setelah memeriksa hasil sebelumnya.';
  }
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
