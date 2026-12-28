const $ = (s) => document.querySelector(s);
const escapeText = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const btn = (act, ico, label, cls = "", id = "", size = 18) =>
  `<button class="${cls}" data-act="${act}" data-id="${id}">${ico ? icon(ico, size) : ""}${label}</button>`;
const tool = (act, ico, title, id = "", cls = "", size = 18) =>
  `<button class="tool ${cls}" title="${title}" aria-label="${title}" data-act="${act}" data-id="${id}">${icon(ico, size)}</button>`;
const navItems = {
  home: ["LayoutDashboard", "Ringkasan"],
  monitor: ["Monitor", "Mode Pantau"],
  chat: ["MessagesSquare", "Ruang Obrolan"],
  broadcast: ["Send", "Broadcast"],
  approval: ["ShieldCheck", "Persetujuan"],
  log: ["History", "Log Harian"],
  stats: ["Activity", "Statistik"],
  diagnostics: ["MonitorCheck", "Diagnostik"],
  skills: ["Blocks", "Skill Tim"],
  settings: ["Settings", "Pengaturan"],
};
const state = readConfig({
  name: "",
  dark: false,
  view: "grid",
  panels: 2,
  next: 1,
  accounts: [],
  watched: [],
  skills: [
    {
      name: "Penulis Konten",
      text: "Bantu saya menulis konten. Tanyakan audiens, tujuan, dan kanal publikasi terlebih dahulu. Kemudian siapkan tiga judul dan satu draf dengan ajakan bertindak.",
    },
    {
      name: "Asisten Riset",
      text: "Bantu saya meneliti topik yang saya berikan. Rangkum temuan utama dengan sumber dan tanggal publikasi. Pisahkan fakta dari asumsi dan tandai informasi yang belum terverifikasi.",
    },
  ],
});
let page = "home",
  filter = "all",
  timer;
const supported = Ruang.supported();
const command = (mode, accounts = [], text = "") =>
  Ruang.command(
    JSON.stringify({
      mode,
      accounts: accounts.map(({ key, name }) => ({ key, name })),
      text,
    }),
  );
state.accounts.forEach((a) => (a.active = false));
window.refreshSessions = (keys) => {
  let changed = false;
  for (const a of state.accounts) {
    const active = keys.includes(a.key);
    if (active !== a.active) {
      if (!active) {
        liveTasks.delete(a.key);
        diagnoses.delete(a.key);
        if (pending.delete(a.key)) updatePending();
      }
      a.active = active;
      a.time = Date.now();
      changed = true;
    }
  }
  if (changed) {
    if (page === "diagnostics") checkRooms();
  }
  if (!dialog.open && changed && page !== "settings") render();
};
window.goBack = () => {
  if (dialog.open) dialog.close();
  else if (document.body.classList.contains("expanded"))
    document.body.classList.remove("expanded");
  else if (page !== "home") go("home");
  else return false;
  return true;
};
const dialog = $("dialog"),
  content = $("#content");
const account = (id) => state.accounts.find((a) => a.id === Number(id));
const portrait = (a, size = 46) =>
  `<img alt="" class="avatar" width="${size}" height="${size}" src="${photoValid(a.photo) ? a.photo : "assets/" + Number(a.pic) + ".webp"}">`;
function identity(a, size = 46, withStatus = false) {
  return `<div class="identity">${withStatus ? `<span class="face">${portrait(a, size)}${status(a)}</span>` : portrait(a, size)}<div class="truncate"><b>${escapeText(a.name)}</b><small>${escapeText(a.email || "muse.ai")}</small></div></div>`;
}
function status(a) {
  const label = a.active ? "Aktif" : "Tidur";
  return `<span class="presence ${a.active ? "active" : "asleep"}" role="img" aria-label="${label}" title="${label}">${a.active ? "" : icon("Moon", 13)}</span>`;
}
function relative(time) {
  const n = Math.max(0, Math.floor((Date.now() - time) / 60000));
  return n < 1
    ? "Baru saja"
    : n < 60
      ? n + " menit lalu"
      : n < 1440
        ? Math.floor(n / 60) + " jam lalu"
        : Math.floor(n / 1440) + " hari lalu";
}
function save(removing = "") {
  if (recovery) {
    notice("Pulihkan dulu daftar profil lewat Pengaturan.");
    return false;
  }
  const config = JSON.stringify({ ...state, autoApprove: false });
  let success = false;
  try {
    success =
      removing && Ruang.saveRemoving
        ? Ruang.saveRemoving(config, removing)
        : Ruang.save(config);
  } catch {}
  if (!success) {
    const msg =
      config.length > 2000000
        ? "Batas penyimpanan konfigurasi terlampaui. Ringkas instruksi Skill."
        : "Data belum tersimpan. Periksa ruang penyimpanan.";
    problem("config", msg);
    const err = dialog.open && dialog.querySelector("form");
    if (err) {
      let label = err.querySelector(".error");
      if (!label) {
        label = document.createElement("p");
        label.className = "error";
        err.append(label);
      }
      label.textContent = msg;
    }
    notice(msg);
    return false;
  }
  problem("config", "");
  return true;
}
function notice(text) {
  clearTimeout(timer);
  $("#notice").textContent = text;
  $("#notice").classList.add("show");
  timer = setTimeout(() => $("#notice").classList.remove("show"), 2700);
}
function sidebar() {
  $("aside").innerHTML =
    `<div class="brand"><img alt="" src="assets/mark.svg">Ruang Muse${tool("nav", "X", "Tutup menu", "", "mobile")}</div>
 <div class="side-scroll"><h4>Menu utama</h4>
 <nav>${Object.entries(navItems)
   .filter(([k]) => k !== "settings")
   .map(([k, [ico, label]]) =>
     btn(
       "go",
       ico,
       label + (k === "approval" ? badge() : ""),
       page === k ? "selected" : "",
       k,
       19,
     ),
   )
   .join("")}</nav>
 <div class="side-rule"></div>
 <h4>Akun saya ${tool("add", "Plus", "Tambah akun", "", "", 17)}</h4>
 <div class="shortcuts">${state.accounts.map((a) => btn("room", "", portrait(a, 26) + `<span>${escapeText(a.name)}</span><i class="dot ${a.active ? "on" : ""}"></i>`, "", a.id)).join("")}</div></div>
 <div class="bottom">${btn("go", "Settings", "Pengaturan", page === "settings" ? "selected" : "", "settings", 20)}
 <button class="profile" data-act="go" data-id="settings"><span class="avatar profile-icon">${icon("UserRound", 20)}</span><div class="truncate"><b>${escapeText(state.name || "Profil Saya")}</b><small>Versi ${escapeText(appVersion)}</small></div>${icon("ChevronsUpDown", 16)}</button></div>`;
  $("header").innerHTML =
    `${tool("nav", "PanelLeft", "Buka atau tutup menu", "", "desktop", 20)}${tool("nav", "Menu", "Buka menu", "", "mobile", 21)}<span class="bar"></span><span class="crumb">Ruang Kerja ${icon("ChevronRight", 15)}</span><strong>${navItems[page][1]}</strong>
 <button class="search" aria-label="Cari akun" data-act="search">${icon("Search", 17)}<span>Cari akun...</span><kbd>Ctrl K</kbd></button>
 ${tool("theme", state.dark ? "Sun" : "Moon", "Ganti tema", "", "", 20)}
 <button class="tool shield" aria-label="Persetujuan" data-act="go" data-id="approval">${icon("ShieldCheck", 20)}${badge()}</button>`;
}
function card(a) {
  return `<article class="card">
 <div class="card-head">${identity(a, 46, true)}${tool("more", "Ellipsis", "Opsi " + escapeText(a.name), a.id, "more", 21)}</div>
 <div class="summary">${taskLine(a)}</div>
 <div class="actions">${a.active ? btn("room", "", "Buka Ruang " + icon("ArrowUpRight", 16), "soft", a.id) + tool("toggle", "Moon", "Tidurkan " + escapeText(a.name), a.id, "border") : btn("toggle", "Sun", "Bangunkan", "border", a.id, 17) + tool("room", "MessageSquare", "Buka ruang", a.id, "border")}</div>
 </article>`;
}
function home() {
  const all = state.accounts,
    on = all.filter((a) => a.active).length;
  const list = all.filter(
    (a) => filter === "all" || a.active === (filter === "on"),
  );
  const filters = { all: "Semua status", on: "Aktif", off: "Tidur" };
  return `<div class="hero">
 <canvas id="sky" aria-hidden="true"></canvas>
 <div class="date">${icon("CalendarDays", 16)}<time></time></div>
 <h1></h1>
 <p>${all.length ? on + " dari " + all.length + " ruang aktif · " + (all.length - on) + " tidur" : "Kelola akun Muse dalam sesi yang terpisah."}</p>
 <div class="row">${btn("add", "Plus", "Tambah Akun", "primary")}${btn("go", "Monitor", "Mode Pantau", "white", "monitor")}</div>
 </div>
 ${!supported ? '<article class="guide"><h3>Profil terpisah belum tersedia</h3><p>Perbarui Android System WebView dan Chrome di Play Store, lalu buka kembali aplikasi. Ruang tetap terkunci hingga perangkat mendukung pemisahan profil.</p></article>' : ""}
 <div class="section-head"><h2>Akun Saya <span class="count">${list.length}</span></h2>
 <div class="filter">${icon("SlidersHorizontal", 16)}<span>${filters[filter]}</span>${icon("ChevronDown", 15)}<select aria-label="Filter status" id="filter">${Object.entries(
   filters,
 )
   .map(
     ([k, l]) =>
       `<option value="${k}" ${filter === k ? "selected" : ""}>${l}</option>`,
   )
   .join("")}</select></div>
 <div class="switch">${tool("view", "LayoutGrid", "Tampilan kartu", "grid", state.view === "grid" ? "chosen" : "", 17)}${tool("view", "List", "Tampilan daftar", "list", state.view === "list" ? "chosen" : "", 18)}</div></div>
 ${all.length > 1 ? `<div class="bulk">${on < all.length ? btn("wakeAll", "Sun", "Bangunkan semua", "soft", "", 15) : ""}${on ? btn("sleepAll", "Moon", "Tidurkan semua", "border", "", 15) : ""}</div>` : ""}
 <div class="accounts ${state.view}">${list.map(card).join("")}
 ${!all.length ? `<article class="guide"><span class="profile-icon">${icon("Users", 23)}</span><h3>Mulai dengan akun pertama</h3><p>Beri nama ruang, lalu masuk langsung di muse.ai. Setiap akun memakai profil browser sendiri.</p>${btn("add", "Plus", "Tambah Akun", "soft")}</article>` : filter === "all" ? btn("add", "", `<span class="add-circle">${icon("Plus", 23)}</span>Tambah Akun`, "add-card") : list.length ? "" : empty("Tidak ada akun dengan status ini.", btn("clear", "", "Tampilkan semua", "soft"))}</div>`;
}
function empty(msg, action = "") {
  return `<div class="empty">${icon("CircleCheck", 28)}${msg}${action}</div>`;
}
function title(text, sub, action = "") {
  return `<div class="title"><div><h2>${text}</h2><p>${sub}</p></div>${action}</div>`;
}
function showDialog(title, html) {
  dialog.innerHTML = `<div class="dialog-head"><h2>${title}</h2>${tool("close", "X", "Tutup")}</div>${html}`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("input:not([type=radio]):not([type=checkbox])")?.focus();
}
function edit(a) {
  if (!a && state.accounts.length >= MAX_ACCOUNTS) {
    notice(
      "Batas maksimal " +
        MAX_ACCOUNTS +
        " akun telah tercapai. Hapus akun yang tidak digunakan dulu.",
    );
    return;
  }
  dropStagedAvatar();
  const custom = photoValid(a?.photo);
  showDialog(
    a ? "Edit Akun" : "Tambah Akun",
    `<form id="edit" data-id="${a?.id || ""}">
 <p>Nama dan email hanya untuk menandai ruang di perangkat ini. Login dilakukan langsung di muse.ai.</p>
 <label>Nama akun<input required name="name" maxlength="32" placeholder="Contoh: Tim Desain" value="${escapeText(a?.name || "")}"></label>
 <label>Email (opsional)<input type="email" name="email" maxlength="90" placeholder="nama@contoh.com" value="${escapeText(a?.email || "")}"></label>
 <strong>Avatar</strong><div class="avatars">${Array.from({ length: 6 }, (_, j) => `<label><input type="radio" name="pic" value="${j + 1}" aria-label="Avatar ${j + 1}" ${!custom && (a?.pic || (state.accounts.length % 6) + 1) === j + 1 ? "checked" : ""}>${portrait({ pic: j + 1 }, 40)}</label>`).join("")}</div>
 <div class="photoPick"><label class="photoOption" ${custom ? "" : "hidden"}><input type="radio" name="pic" aria-label="Foto pilihan" value="photo" ${custom ? "checked" : ""}><img class="avatar" alt="" width="40" height="40" ${custom ? 'src="' + a.photo + '"' : ""}></label>
 <button type="button" data-photo class="border">${icon("Image", 16)}Pilih dari galeri</button></div>
 <small class="error" role="alert"></small><button class="primary">${a ? "Simpan Perubahan" : "Simpan dan Buka Muse"}</button></form>`,
  );
}
function options(a) {
  showDialog(
    "Opsi Akun",
    `<div class="option-head">${identity(a, 46, true)}</div><div class="options">
 ${btn("room", "MessageSquare", "Ruang Obrolan", "", a.id)}
 ${btn("accountSkills", "Blocks", "Skill akun", "", a.id)}
 ${btn("checkAccount", "MonitorCheck", "Diagnostik akun", "", a.id)}
 ${btn("edit", "Pencil", "Edit akun", "", a.id)}
 ${btn("toggle", a.active ? "Moon" : "Sun", a.active ? "Tidurkan akun" : "Bangunkan akun", "", a.id)}
 ${btn("remove", "Trash2", "Hapus akun", "danger", a.id)}</div>`,
  );
}
function search(query = "") {
  const list = state.accounts.filter((a) =>
    (a.name + " " + a.email).toLowerCase().includes(query.trim().toLowerCase()),
  );
  $("#results").innerHTML =
    list
      .map((a) => btn("room", "", identity(a, 36, true), "", a.id))
      .join("") || "<p>Akun tidak ditemukan.</p>";
}
function monitor() {
  if (!state.accounts.length)
    return empty(
      "Tambahkan akun untuk memulai.",
      btn("add", "Plus", "Tambah Akun", "primary"),
    );
  const ids = state.watched.slice(0, state.panels);
  return (
    title(
      "Mode Pantau",
      "Pilih hingga empat akun. Saat memantau, ketuk 1 Kolom atau Grid untuk mengubah tampilan. Ketuk nama akun untuk memperbesar.",
    ) +
    `<div class="row monitor-head"><div class="switch">${[2, 4].map((n) => btn("panels", n === 2 ? "Columns2" : "LayoutGrid", n + " akun", state.panels === n ? "chosen" : "", n, 16)).join("")}</div>${btn("watch", "SlidersHorizontal", "Pilih Akun", "border")}</div>
 ${ids
   .map((id) => {
     const a = account(id);
     return `<article class="option-head">${identity(a, 38, true)}</article>`;
   })
   .join("")}
 ${ids.length ? btn("start", "Monitor", "Buka Mode Pantau", "primary full") : ""}`
  );
}
function chat() {
  return (
    title(
      "Ruang Obrolan",
      "Pilih akun untuk membuka Muse. Login dan percakapan berlangsung di situs Muse.",
    ) +
    `<div class="accounts grid">${state.accounts.map((a) => btn("room", "", identity(a, 38) + icon("ChevronRight"), "room-link", a.id)).join("")}
 ${btn("add", "Plus", "Tambah Akun", "border")}</div>`
  );
}
function linksHistory() {
  const events = records(getJSON(() => Ruang.history())).reverse();
  return (
    title(
      "Tautan eksternal",
      "Riwayat 50 keputusan terakhir untuk tautan yang mengarah ke luar muse.ai. Permintaan muncul saat membuka tautan.",
    ) +
    (events.length
      ? events
          .map((r) => {
            const a = state.accounts.find((t) => t.key === r.key);
            return `<article class="request"><div><b>${escapeText(a?.name || "Akun dihapus")}</b><p>${escapeText(r.host)}</p><small>${new Date(r.time).toLocaleString("id-ID")}</small></div><strong>${r.allowed ? "Diizinkan" : "Ditolak"}</strong></article>`;
          })
          .join("")
      : empty("Belum ada permintaan izin."))
  );
}
function pickAccounts() {
  showDialog(
    "Pilih Akun",
    `<form id="watch"><p>Pilih hingga ${state.panels} akun untuk dipantau.</p>
 <div class="choices">${state.accounts.map((a) => `<label>${identity(a, 34)}<input type="checkbox" name="accounts" value="${a.id}" ${state.watched.slice(0, state.panels).includes(a.id) ? "checked" : ""}></label>`).join("")}</div>
 <small class="error" role="alert"></small><button class="primary">Simpan</button></form>`,
  );
}
function skillPage() {
  const matches = state.skills
    .map((item, i) => ({ ...item, i }))
    .filter(
      (item) =>
        !skillOwner ||
        item.from === skillOwner ||
        item.links?.includes(skillOwner),
    );
  return (
    title(
      "Skill Tim",
      "Satu versi instruksi untuk semua akun terhubung. Kirim revisi ke Muse saat kamu siap.",
      btn("skill", "Plus", "Tambah Skill", "primary"),
    ) +
    btn(
      "importSkill",
      "FolderOpen",
      "Impor .md / .txt",
      "border import-skill",
    ) +
    `<label>Skill akun<select id="skillOwner">${accountOptions(skillOwner, "Semua skill")}</select></label>` +
    (matches.length
      ? `<div class="panels">${matches
          .map(
            ({
              name,
              text,
              i,
            }) => `<article class="skill"><div class="row">${icon("FileText", 22)}<h3>${escapeText(name)}</h3></div><p>${escapeText(text)}</p>
 ${skillLinks(i)}
 <div class="row">${tool("editSkill", "Pencil", "Edit skill", i)}${tool("deleteSkill", "Trash2", "Hapus skill", i, "danger")}${btn("copySkill", "FileText", "Salin", "soft", i)}</div></article>`,
          )
          .join("")}</div>`
      : empty("Belum ada skill tertaut. Tambahkan atau impor instruksi.")) +
    `<div id="resultsBatch">${deliveries()}</div>`
  );
}
function editSkill(i, imported) {
  const skill = state.skills[i] || imported;
  showDialog(
    i >= 0 ? "Edit Skill" : "Tambah Skill",
    `<form id="skill" data-index="${i}"><label>Nama<input name="name" maxlength="50" required value="${escapeText(skill?.name || "")}"></label><label>Instruksi<textarea name="text" maxlength="35000" required>${escapeText(skill?.text || "")}</textarea></label><label>Sumber<select name="owner">${accountOptions(i >= 0 ? skill?.from || 0 : skillOwner, "Skill Tim")}</select></label><button class="primary">Simpan</button></form>`,
  );
}
function settings() {
  return (
    title(
      "Pengaturan",
      "Ruang Muse " +
        escapeText(appVersion) +
        " · Aplikasi independen untuk Android.",
    ) +
    `<article class="prefs"><form id="profile"><label>Nama tampilan<input name="name" maxlength="32" placeholder="Nama kamu" value="${escapeText(state.name)}" required></label><button class="primary">Simpan</button></form>
 <div class="row">Tema dasbor${btn("theme", state.dark ? "Sun" : "Moon", state.dark ? "Pakai tema terang" : "Pakai tema gelap", "border")}</div>
 <div class="row privacy">
   <button type="button" role="switch" data-act="screenshots" aria-checked="${Ruang.screenshotsAllowed()}" aria-describedby="capture-hint">
     Izinkan Screenshot<span aria-hidden="true"></span>
   </button>
   <small id="capture-hint">Berlaku untuk semua akun dan Mode Pantau. Saat aktif, isi layar juga bisa terlihat dalam rekaman layar dan pratinjau aplikasi.</small>
 </div>
 ${completionSettings()}
 <div class="row privacy"><button type="button" role="switch" aria-checked="${!!state.snippets}" data-act="snippets">Simpan cuplikan tugas<span aria-hidden="true"></span></button>
 <small>Opsional, hingga 110 karakter per tugas di perangkat. Isi Broadcast dan draf tidak disimpan di riwayat baru. Hindari memasukkan rahasia.</small></div>
 <div class="row settings-link">${btn("wipe", "Trash2", "Hapus riwayat aktivitas", "border")}</div>
 ${recovery ? btn("restore", "RefreshCw", "Pulihkan profil lokal", "soft full") : ""}
 ${backupSettingsSection()}
 ${updateSettingsSection()}
 <div class="row settings-link">${btn("go", "ShieldCheck", "Notifikasi dan Auto Approve", "soft", "approval")}</div>
 <div class="row">Profil WebView terpisah <b>${supported ? "Didukung" : "Belum tersedia"}</b></div>
 <div class="row"><p>Status aktif berarti ruang browser terbuka. Tidur menutup ruang dan mempertahankan data sesi yang diizinkan situs. Untuk keluar dari akun, gunakan menu keluar di Muse.</p></div></article>`
  );
}
function render() {
  const focused = document.activeElement;
  const cursor =
    focused?.id === "broadcastText"
      ? [focused.selectionStart, focused.selectionEnd, focused.scrollTop]
      : null;
  const oldDetails = $(".history")?.open;
  document.documentElement.classList.toggle("dark", state.dark);
  document.title = navItems[page][1] + " · Ruang Muse";
  sidebar();
  content.innerHTML = {
    home,
    monitor,
    chat,
    approval,
    broadcast,
    log: dailyLog,
    stats: statistics,
    diagnostics,
    skills: skillPage,
    settings,
  }[page]();
  startSky();
  if (cursor && $("#broadcastText")) {
    const area = $("#broadcastText");
    area.focus({ preventScroll: true });
    area.setSelectionRange(cursor[0], cursor[1]);
    area.scrollTop = cursor[2];
  }
  if (oldDetails && $(".history")) $(".history").open = true;
  if (Ruang.setDarkBars) Ruang.setDarkBars(state.dark);
}
function go(to) {
  page = to;
  if (to === "diagnostics") checkRooms();
  filter = "all";
  document.body.classList.remove("expanded");
  window.scrollTo(0, 0);
  render();
}
function confirmAction(title, text, action, label, id = "") {
  showDialog(
    title,
    `<p>${text}</p><div class="row confirm">${btn("close", "", "Batal", "border")}${btn(action, "", label, "red", id)}</div>`,
  );
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-photo]")) {
    avatarForm = $("#edit");
    native({ mode: "pickAvatar" });
    return;
  }
  const el = e.target.closest("[data-act]");
  if (!el) {
    if (e.target === dialog) {
      const b = dialog.getBoundingClientRect();
      if (
        e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom
      )
        dialog.close();
    }
    return;
  }
  e.preventDefault();
  const { act, id } = el.dataset,
    a = account(id);
  if (dialog.open) dialog.close();
  if (act !== "nav") document.body.classList.remove("expanded");
  if (workAction(act, id, el)) return;
  const before = { ...state, skills: state.skills.slice() };
  switch (act) {
    case "close":
      return;
    case "nav":
      document.body.classList.toggle(
        matchMedia("(max-width: 850px)").matches ? "expanded" : "collapsed",
      );
      return;
    case "go":
      if (id === "skills") skillOwner = 0;
      if (id === "diagnostics") focusRoom = 0;
      return go(id);
    case "room":
      a.time = Date.now();
      save();
      return command("open", [a]);
    case "screenshots": {
      const allow = el.getAttribute("aria-checked") !== "true";
      const saved = Ruang.setScreenshotsAllowed(allow);
      el.setAttribute("aria-checked", String(Ruang.screenshotsAllowed()));
      if (!saved) notice("Gagal menyimpan pilihan. Screenshot tetap diblokir.");
      return;
    }
    case "theme":
      state.dark = !state.dark;
      break;
    case "view":
      state.view = id;
      break;
    case "clear":
      filter = "all";
      break;
    case "add":
      return edit();
    case "edit":
      return edit(a);
    case "more":
      return options(a);
    case "search":
      showDialog(
        "Cari Akun",
        '<input id="query" autocomplete="off" aria-label="Cari nama atau email" placeholder="Ketik nama atau email..."><div id="results" class="options"></div>',
      );
      return search();
    case "toggle":
      return command(a.active ? "sleep" : "wake", [a]);
    case "start":
      return command(
        "monitor",
        state.watched.slice(0, state.panels).map(account),
      );
    case "remove":
      return confirmAction(
        "Hapus akun?",
        `Profil lokal ${escapeText(a.name)} akan dihapus. Pembersihan data sesi dapat selesai setelah aplikasi dimulai ulang. Akun di Muse tetap ada.`,
        "delete",
        "Hapus",
        id,
      );
    case "delete":
      state.accounts = state.accounts.filter((t) => t !== a);
      state.watched = state.watched.filter((i) => i !== a.id);
      if (save(a.key)) {
        if (state.accounts.length <= MAX_ACCOUNTS) problem("accountLimit", "");
        if (a.photo) native({ mode: "dropAvatar", name: a.photo });
        forgetWork(a);
        command("remove", [a]);
        notice("Profil lokal dihapus");
      } else Object.assign(state, before);
      return render();
    case "watch":
      return pickAccounts();
    case "panels":
      state.panels = Number(id);
      break;
    case "skill":
      return editSkill(-1);
    case "editSkill":
      return editSkill(Number(id));
    case "deleteSkill":
      return confirmAction(
        "Hapus skill?",
        "Instruksi ini akan dihapus dari perangkat.",
        "dropSkill",
        "Hapus",
        id,
      );
    case "dropSkill":
      state.skills.splice(Number(id), 1);
      break;
    case "copySkill":
      return command("copy", [], state.skills[Number(id)].text);
  }
  if (!save()) Object.assign(state, before);
  render();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target,
    data = new FormData(form),
    id = Number(form.dataset.id),
    name = data.get("name")?.trim();
  const ids = data.getAll("accounts").map(Number);
  if (data.has("name") && !name) return form.elements.name.focus();
  if (e.submitter?.name) data.set(e.submitter.name, e.submitter.value);
  if (workSubmit(form, data)) return;
  const before = { ...state, skills: state.skills.slice() };
  switch (form.id) {
    case "edit": {
      const email = data.get("email").trim();
      if (
        email &&
        state.accounts.some(
          (a) => a.id !== id && a.email.toLowerCase() === email.toLowerCase(),
        )
      )
        return ($(".error").textContent = "Email sudah digunakan.");
      const custom = data.get("pic") === "photo";
      const photo = custom
        ? form.querySelector(".photoOption img").getAttribute("src")
        : "";
      if (custom && !photoValid(photo)) return;
      const attrs = {
        name,
        email,
        photo,
        pic: custom ? account(id)?.pic || 1 : Number(data.get("pic")),
      };
      if (id) {
        const item = account(id),
          before = { ...item };
        Object.assign(item, attrs);
        if (!save()) {
          Object.assign(item, before);
          return;
        }
        if (stagedAvatar === photo) stagedAvatar = "";
        if (before.photo && before.photo !== photo)
          native({ mode: "dropAvatar", name: before.photo });
        dialog.close();
        render();
        notice("Akun diperbarui");
        return;
      } else {
        if (state.accounts.length >= MAX_ACCOUNTS) {
          const msg =
            "Batas maksimal " +
            MAX_ACCOUNTS +
            " akun telah tercapai. Hapus akun yang tidak digunakan dulu.";
          $(".error").textContent = msg;
          notice(msg);
          return;
        }
        const newId = state.next++;
        const added = {
          ...attrs,
          id: newId,
          key: crypto.randomUUID(),
          active: false,
          time: Date.now(),
        };
        state.accounts.push(added);
        if (state.watched.length < 4) state.watched.push(newId);
        filter = "all";
        if (!save()) {
          state.accounts.pop();
          state.next = newId;
          state.watched = state.watched.filter((v) => v !== newId);
          return;
        }
        if (stagedAvatar === photo) stagedAvatar = "";
        dialog.close();
        render();
        command("open", [added]);
        return;
      }
    }
    case "profile":
      state.name = name;

      break;
    case "watch":
      if (!ids.length || ids.length > state.panels)
        return ($(".error").textContent =
          "Pilih 1 sampai " + state.panels + " akun.");
      state.watched = ids;
      break;
    case "skill": {
      const text = data.get("text").trim(),
        index = Number(form.dataset.index);
      if (!text) return form.elements.text.focus();
      const from = Number(data.get("owner")) || 0;
      if (index < 0)
        state.skills.push({ name, text, from, links: [], revision: 1 });
      else {
        const item = state.skills[index];
        state.skills[index] = Object.assign({}, item, {
          name,
          text,
          from,
          links: (item.links || []).filter((id) => id !== from),
          revision: (item.revision || 1) + 1,
        });
      }
      break;
    }
  }
  if (!save()) {
    Object.assign(state, before);
    return;
  }
  if (form.id === "profile") notice("Nama disimpan");
  dialog.close();
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "query") search(e.target.value);
  if (e.target.id === "broadcastText") draft.text = e.target.value;
});
document.addEventListener("change", (e) => {
  if (workChange(e.target)) return;
  if (e.target.id === "filter") {
    filter = e.target.value;
    render();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!dialog.open) $(".search").click();
  }
  if (e.key === "Enter" && e.target.id === "query")
    $("#results button")?.click();
  if (e.key === "Escape") document.body.classList.remove("expanded");
});
setInterval(
  () =>
    !document.hidden &&
    document
      .querySelectorAll("[data-time]")
      .forEach((el) => (el.textContent = relative(Number(el.dataset.time)))),
  30000,
);
