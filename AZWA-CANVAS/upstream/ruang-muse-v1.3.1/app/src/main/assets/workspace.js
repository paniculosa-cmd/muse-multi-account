// Local activity, per-account connections, and commands sent by the dashboard.
const labels = {
  session: "Sesi dibuka",
  sent: "Diajukan",
  working: "Sedang bekerja",
  waiting: "Menunggu persetujuan",
  done: "Selesai",
  failed: "Gagal",
  auto: "Izin otomatis",
  review: "Perlu diperiksa",
  transfer: "Skill ditautkan",
  confirmed: "Pesan terdeteksi",
};
const categories = {
  time: "Cek waktu saat ini",
  weather: "Cek cuaca",
  math: "Perhitungan dasar",
};
const outcomes = {
  sending: "Menyiapkan…",
  manual: "Identitas akun atau obrolan belum dapat dipastikan. Periksa ruang.",
  ambiguous: "Ada beberapa kolom pesan. Buka obrolan yang dituju.",
  changed: "Percakapan berubah. Tinjau lagi sebelum mengirim.",
  inspect: "Memeriksa akun dan percakapan…",
  limit: "Memori perangkat hampir habis. Tidurkan ruang lain dulu.",
  leftover: "Pengiriman dihentikan. Periksa draf dan lampiran di ruang ini.",

  confirmed: "Pesan terlihat di obrolan",
  submitted: "Hasil belum pasti · cek obrolan sebelum mengulang",
  busy: "Pengiriman sebelumnya masih aktif",
  lost: "Ruang berubah atau ditutup",
  blocked: "Buka muse.ai terlebih dahulu",
  draft: "Periksa draf atau lampiran yang ada",
  attachment: "Lampiran belum dapat diverifikasi. Periksa draf di ruang ini.",
  approval: "Ada izin yang perlu ditinjau",
  invalid: "Kontrol obrolan tidak dikenali",
  timeout: "Waktu habis · periksa login, draf dan unggahan",
  uncertain: "Hasil belum pasti · cek obrolan sebelum mengulang",
};
const summaryText = (text) =>
  /\b(password|passphrase|kata sandi|kata kunci rahasia|pin|otp|secret|api[-_ ]?key|token|kredensial|cvv|bearer|sk-[a-z0-9-]+)\b|(?:\d[ -]?){6,}|^\s*\d{4,}\s*$|[a-z0-9_-]{30,}\.[a-z0-9_-]{10,}/i.test(
    text,
  )
    ? "Teks disembunyikan"
    : text.slice(0, 110);
const work = readWork();
const pending = new Map();
let rowLimit = 100;
let permit = Ruang.notificationsAllowed?.() || false;
let draft = { text: "", recipients: [], token: "", files: [] },
  reading = false,
  confirmation = null,
  batches = work.batches || [];
let logFilter = { day: dayKey(new Date()), owner: 0, status: "" };
let statsOwner = 0,
  skillOwner = 0;
const native = (payload) => Ruang.command(JSON.stringify(payload));
const stored = writeWork;
const findByKey = (key) => state.accounts.find((a) => a.key === key);
const pendingCount = () =>
  [...pending.values()].reduce((n, ids) => n + ids.length, 0);
const badge = () =>
  `<span class="badge" ${pendingCount() ? "" : "hidden"}>${pendingCount()}</span>`;
function dayKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function accountOptions(id, all = "Semua akun") {
  return (
    `<option value="0">${all}</option>` +
    state.accounts
      .map(
        (a) =>
          `<option value="${a.id}" ${a.id === id ? "selected" : ""}>${escapeText(a.name)}</option>`,
      )
      .join("")
  );
}
function logEvent(a, status, text, at = Date.now()) {
  const item = {
    key: a.key,
    status,
    text: String(text || "").slice(0, 110),
    time: at,
  };
  work.events.unshift(item);
  work.events.length = Math.min(work.events.length, 3000);
  if (status === "session") {
    const days = (work.sessions[a.key] ??= {});
    const day = dayKey(new Date(at));
    days[day] = (days[day] || 0) + 1;
    for (const d of Object.keys(days).sort().slice(0, -90)) delete days[d];
  }
  return item;
}
function updatePending(notify = true) {
  const ids = [...pending]
    .flatMap(([key, entries]) => entries.map((id) => key + ":" + id))
    .sort();
  if (notify)
    native({ mode: "pending", count: ids.length, ids: ids.join("|") });
  document.querySelectorAll(".badge").forEach((b) => {
    b.hidden = !ids.length;
    b.textContent = ids.length;
  });
}
function sendRules() {
  const enabled = state.autoApprove
    ? Object.keys(categories).filter((k) => state.rules?.[k] === true)
    : [];
  native({ mode: "categories", enabled });
}
function changeRules() {
  // A failed save must not allow an older grant to be restored.
  if (!state.autoApprove) native({ mode: "categories", enabled: [] });
  const ok = save();
  if (!ok) {
    state.autoApprove = false;
    notice("Gagal menyimpan. Auto Approve dinonaktifkan.");
  }
  if (Ruang.setAutoSession) Ruang.setAutoSession(!!state.autoApprove);
  sendRules();
  render();
}
function forgetWork(a) {
  if (skillOwner === a.id) skillOwner = 0;
  if (statsOwner === a.id) statsOwner = 0;
  if (logFilter.owner === a.id) logFilter.owner = 0;
  liveTasks.delete(a.key);
  diagnoses.delete(a.key);
  notified.delete(a.key);
  for (const batch of batches) delete batch.states[a.id];
  batches = batches.filter((b) => Object.keys(b.states).length);
  pending.delete(a.key);
  delete work.sessions[a.key];
  delete work.last[a.key];
  work.events = work.events.filter((row) => row.key !== a.key);
  for (const skill of state.skills) {
    if (skill.from === a.id) skill.from = 0;
    skill.links = (skill.links || []).filter((id) => id !== a.id);
  }
  draft.recipients = draft.recipients.filter((id) => id !== a.id);
  updatePending();
  stored();
  save();
}
function clearSnippetMemory() {
  for (const row of work.events) {
    if (!row.batch) row.text = "";
  }
  for (const item of Object.values(work.last)) {
    if (!item) continue;
    if (!item.batch) item.text = "";
    if ("detail" in item) item.detail = "";
  }
}
function observe(a, data) {
  const ids = Array.isArray(data.pending)
    ? data.pending.filter((x) => typeof x === "string").slice(0, 100)
    : [];
  const before = pending.get(a.key) || [];
  if (ids.join() !== before.join()) {
    if (ids.length) pending.set(a.key, ids);
    else pending.delete(a.key);
    updatePending();
  }
  const prior = work.last[a.key];
  const status = ids.length ? "waiting" : data.state;
  const collect = state.snippets === true;
  const detail = collect ? cleanTask(data.task) : "";
  const batch = asString(data.batch);
  const text = batch
    ? "Broadcast atau Skill"
    : collect
      ? summaryText(detail)
      : "";
  const run = String(data.run || data.serial || "").slice(0, 64);
  if (status) liveTasks.set(a.key, run);
  else liveTasks.delete(a.key);
  if (["waiting", "sent", "done", "working", "failed"].includes(status)) {
    if (batch) {
      const match = batches.find((b) => b.id === batch);
      if (match && match.states[a.id] === "uncertain") {
        match.states[a.id] = "confirmed";
        refreshResults();
      }
    }
    const same = prior?.text === text && prior?.status === status;
    if (!same || prior.run !== run) {
      const item = logEvent(a, status, text);
      item.batch = batch;
      work.last[a.key] = {
        ...item,
        run,
        detail:
          !collect || batch || text === "Teks disembunyikan"
            ? ""
            : detail.slice(0, 2000),
      };
    }
    if (
      status === "done" &&
      data.completion === true &&
      run &&
      notified.get(a.key) !== run
    ) {
      notified.set(a.key, run);
      if (state.notifyDone && canNotify && a.active)
        native({ mode: "completed", key: a.key });
    }
  } else if (prior?.status === "waiting" && !ids.length) {
    work.last[a.key] = logEvent(a, "review", "Permintaan tidak lagi terlihat");
  }
  for (const k of Array.isArray(data.auto) ? data.auto : [])
    if (Object.hasOwn(categories, k)) logEvent(a, "auto", categories[k]);
  const line = $('[data-task="' + a.id + '"]');
  if (line) line.outerHTML = taskLine(a);
}
function refreshResults() {
  const output = $("#resultsBatch");
  if (output) output.innerHTML = deliveries();
}
window.hubEvent = (event) => {
  if (handleFeature13Event(event)) return;
  const a = findByKey(event.key);
  switch (event.kind) {
    case "inspection":
      return inspection(event);
    case "wakeResult":
      if (event.failed.length)
        showDialog(
          "Hasil aktivasi",
          `<p>${event.total - event.failed.length} ruang aktif. Gagal membuka ${event.failed.length} ruang.</p><p>${event.failed.map((k) => escapeText(findByKey(k)?.name || "Profil")).join(", ")}</p><p>Periksa dukungan WebView atau tidurkan ruang lain.</p>`,
        );
      else notice(event.total + " ruang diaktifkan.");
      return;
    case "suspended":
      if (confirmation) {
        finishReview();
        if (dialog.open && $("#reviewTargets")) dialog.close();
      }
      pending.clear();
      liveTasks.clear();
      updatePending();
      if (page === "approval" || page === "home") render();
      return;
    case "paused": {
      if (a && confirmation?.checks[a.id]?.ticket) {
        confirmation.checks[a.id] = { status: "changed" };
        drawChecks();
      }
      if (pending.delete(event.key)) updatePending();
      liveTasks.delete(event.key);
      const row = a && $('[data-task="' + a.id + '"]');
      if (row) row.outerHTML = taskLine(a);
      return;
    }
    case "avatar":
      previewPhoto(event.name);
      return;
    case "openLog":
      if (dialog.open) dialog.close();
      logFilter = { day: "", owner: 0, status: "done" };
      go("log");
      return;
    case "diagnostic":
      if (a?.active) {
        diagnoses.set(a.key, event.data);
        if (page === "diagnostics") render();
      }
      return;
    case "permission":
      canNotify = !!event.completion;
      if (
        page === "settings" &&
        !dialog.open &&
        document.activeElement?.id !== "profile" &&
        !document.activeElement?.closest("#profile")
      )
        render();
      permit = event.enabled;
      if (page === "approval" && !dialog.open) render();
      return;
    case "openApproval":
      if (dialog.open) dialog.close();
      go("approval");
      return;
    case "session":
      if (a) liveTasks.delete(a.key);
      if (a) logEvent(a, "session", "Ruang diaktifkan");
      break;
    case "snapshot":
      if (a?.active) observe(a, event.data);
      break;
    case "reading":
      reading = true;
      notice("Membaca berkas…");
      break;
    case "files":
      reading = false;
      if (draft.reselect && !draft.failedOnly) draft.required = 0;
      draft.reselect = false;
      draft.token = event.token;
      draft.files = event.names;
      notice("Lampiran siap");
      break;
    case "fileError":
      if (event.skill !== true) {
        draft.token = "";
        draft.files = [];
        native({ mode: "clearFiles" });
        draft.required = draft.required || 1;
        draft.reselect = true;
      }
      reading = false;
      notice(event.message);
      break;
    case "skillFile":
      reading = false;
      editSkill(-1, { text: event.text, name: "" });
      return;
    case "delivery": {
      const batch = batches.find((b) => b.id === event.batch);
      if (!batch || !a) return;
      const rawOutcome = Object.hasOwn(outcomes, event.status)
        ? event.status
        : "invalid";
      const outcome = rawOutcome === "submitted" ? "uncertain" : rawOutcome;
      batch.states[a.id] = outcome;
      const status =
        outcome === "confirmed"
          ? "confirmed"
          : outcome === "uncertain"
            ? "review"
            : "failed";
      const t = logEvent(
        a,
        status,
        (batch.skill ? "Transfer Skill" : "Broadcast") +
          " · " +
          outcomes[outcome],
      );
      t.batch = batch.id;
      if (!work.last[a.key] || work.last[a.key].time < batch.time) {
        liveTasks.set(a.key, batch.id);
        work.last[a.key] = { ...t };
      }
      const line = $('[data-task="' + a.id + '"]');
      if (line) line.outerHTML = taskLine(a);
      refreshResults();
      if (!Object.values(batch.states).includes("sending"))
        notice("Pengiriman selesai diproses. Periksa hasil per akun.");
      break;
    }
  }
  if (["snapshot", "session", "delivery"].includes(event.kind)) stored();
  if (
    page === "broadcast" &&
    ["files", "reading", "fileError"].includes(event.kind)
  ) {
    const panel = $("#attachments");
    if (panel) panel.innerHTML = attachmentPanel();
    return;
  }
  if (
    !dialog.open &&
    (["log", "stats", "approval"].includes(page) ||
      (page === "broadcast" &&
        ["files", "reading", "fileError"].includes(event.kind)))
  )
    render();
};
function approval() {
  const total = pendingCount();
  return (
    title(
      "Persetujuan",
      "Izin yang terdeteksi di ruang aktif. Buka akun untuk meninjaunya langsung di Muse.",
    ) +
    `<article class="workbox"><div class="between"><h3>Menunggu <span class="count purple">${total}</span></h3>${btn("alerts", "Bell", permit ? "Atur notifikasi" : "Aktifkan", "soft", "", 16)}</div>
 <p>${permit ? "Notifikasi Android aktif." : "Izinkan notifikasi Android agar kamu tahu saat Muse meminta izin."}</p>
 ${[...pending]
   .map(([key, ids]) => {
     const a = findByKey(key);
     return a
       ? btn(
           "room",
           "",
           identity(a, 34) + `<span class="count purple">${ids.length}</span>`,
           "room-link",
           a.id,
         )
       : "";
   })
   .join("")}
 <small>Jumlah hanya mencakup izin yang terlihat saat ruang dipantau. Pemantauan berhenti saat aplikasi di latar belakang.</small></article>
 <article class="workbox privacy"><button type="button" role="switch" aria-checked="${!!state.autoApprove}" data-act="auto">Auto Approve<span aria-hidden="true"></span></button>
 <p>Berlaku untuk sesi aplikasi ini saja dan ruang yang sedang ditampilkan. Hanya tindakan dan label yang cocok persis. Pembayaran, penghapusan, kredensial, dan tindakan tidak dikenal selalu manual.</p>
 ${Object.entries(categories)
   .map(
     ([k, v]) =>
       `<label class="between rule"><span>${v}</span><input type="checkbox" data-rule="${k}" ${state.rules?.[k] ? "checked" : ""} ${state.autoApprove ? "" : "disabled"}></label>`,
   )
   .join("")}
 <small>${state.autoApprove ? "Centang kategori yang diizinkan. Jika Muse tidak menyediakan penanda yang jelas, aplikasi tidak akan menekan tombol persetujuan." : "Nonaktif. Semua permintaan perlu ditinjau sendiri."}</small></article>
 <details class="history"><summary>Riwayat tautan eksternal</summary>${linksHistory()}</details>`
  );
}
function dailyLog() {
  const rows = work.events.filter(
    (r) =>
      (!logFilter.day || dayKey(new Date(r.time)) === logFilter.day) &&
      (!logFilter.owner || account(logFilter.owner)?.key === r.key) &&
      (!logFilter.status || r.status === logFilter.status),
  );
  return (
    title(
      "Log Harian",
      "Waktu lokal saat aktivitas terdeteksi di perangkat ini.",
    ) +
    `<article class="workbox filters"><label>Tanggal<input type="date" data-log="day" value="${logFilter.day}"></label>
 <label>Akun<select data-log="owner">${accountOptions(logFilter.owner)}</select></label>
 <label>Status<select data-log="status"><option value="">Semua status</option>${Object.entries(
   labels,
 )
   .map(
     ([k, v]) =>
       `<option ${logFilter.status === k ? "selected" : ""} value="${k}">${v}</option>`,
   )
   .join(
     "",
   )}</select></label>${btn("clearLogFilters", "Filter", "Semua tanggal", "soft")}</article>
 <div class="between subhead"><strong>${rows.length} aktivitas</strong>${btn("today", "CalendarDays", "Hari ini", "border")}</div>` +
    (rows.length
      ? `<article class="timeline">${rows
          .slice(0, rowLimit)
          .map((r) => {
            const a = findByKey(r.key),
              dt = new Date(r.time);
            if (!a) return "";
            return `<div class="event">${portrait(a, 32)}<div><div class="between"><b>${escapeText(a.name)}</b><small>${logFilter.day ? "" : dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" }) + " · "}${dt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</small></div><strong class="${r.status}">${labels[r.status]}</strong><p>${escapeText(r.text)}</p></div></div>`;
          })
          .join(
            "",
          )}</article>${rows.length > rowLimit ? btn("moreEvents", "ChevronDown", "Muat lagi", "border full") : ""}`
      : empty("Belum ada aktivitas dengan filter ini."))
  );
}
function statistics() {
  const now = new Date(),
    dates = Array.from(
      { length: 7 },
      (_, i) =>
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i),
    );
  const start = 6 - ((now.getDay() + 6) % 7);
  const accounts = state.accounts.filter(
    (a) => !statsOwner || a.id === statsOwner,
  );
  const series = accounts.map((a) =>
    dates.map((d) => work.sessions[a.key]?.[dayKey(d)] || 0),
  );
  const weekly = (values) => values.slice(start).reduce((a, b) => a + b, 0);
  const maximum = Math.max(1, ...series.flat());
  return (
    title(
      "Statistik",
      "Satu sesi dihitung saat ruang dibuat atau dibangunkan. Berpindah tampilan tidak menambah sesi.",
    ) +
    `<article class="workbox totals"><div><small>Sesi minggu ini · sejak Senin</small><strong>${series.reduce((n, x) => n + weekly(x), 0)}</strong></div><select id="statsOwner" aria-label="Filter akun">${accountOptions(statsOwner)}</select></article>
 <h3 class="subhead">Sesi 7 hari terakhir</h3>` +
    (accounts.length
      ? `<div class="panels">${accounts
          .map(
            (
              a,
              i,
            ) => `<article class="workbox chart"><div class="between">${identity(a, 36)}<small>${weekly(series[i])} minggu ini</small></div>
 <div class="bars">${series[i].map((n, j) => `<div class="${j === 6 ? "now" : ""}"><b>${n}</b><svg width="24" height="80" viewBox="0 0 24 80" aria-hidden="true"><rect width="24" height="80" rx="6" fill="var(--soft)"/><rect x="0" y="${80 - (78 * n) / maximum}" width="24" height="${(78 * n) / maximum}" rx="5" fill="currentColor"/></svg><small>${dates[j].toLocaleDateString("id-ID", { weekday: "short" })}</small><small>${dates[j].getDate()}</small></div>`).join("")}</div></article>`,
          )
          .join("")}</div>`
      : empty("Tambahkan akun untuk mulai mencatat sesi."))
  );
}
function recipients(selected = [], skip = 0, allowed = null) {
  const choices = state.accounts.filter(
    (a) => a.id !== Number(skip) && (!allowed || allowed.includes(a.id)),
  );
  if (!choices.length) return "<p>Tambahkan akun tujuan dulu.</p>";
  return `<label class="between pick-all">${allowed ? "Semua tujuan yang gagal" : "Pilih semua akun"}<input type="checkbox" data-all ${choices.every((a) => selected.includes(a.id)) ? "checked" : ""}></label>
 <div class="choices">${choices.map((a) => `<label>${identity(a, 34)}<input type="checkbox" name="dest" value="${a.id}" ${selected.includes(a.id) ? "checked" : ""}></label>`).join("")}</div>`;
}
function deliveries() {
  const history = batches.filter((b) => b.skill === (page === "skills"));
  if (!history.length) return "";
  return (
    (page === "skills"
      ? ""
      : `<div class="between history-head"><h3>Riwayat Broadcast</h3>${tool("deleteHistory", "Trash2", "Hapus riwayat")}</div>`) +
    history
      .map(
        (batch) =>
          `<article class="workbox"><small class="batch-date">${new Date(batch.time).toLocaleString("id-ID")}${batch.attachments ? " · " + batch.attachments + " lampiran" : ""}</small><h3>${escapeText(batch.summary)}</h3>${Object.entries(
            batch.states,
          )
            .map(([id, status]) =>
              account(id)
                ? btn(
                    "room",
                    "",
                    portrait(account(id), 29) +
                      `<span><b>${escapeText(account(id).name)}</b><small>${outcomes[status]}</small></span>` +
                      icon("ChevronRight", 16),
                    "room-link batch",
                    id,
                  )
                : "",
            )
            .join(
              "",
            )}${!batch.skill && failedIds(batch).length && !Object.values(batch.states).includes("sending") ? btn("retry", "RotateCcw", "Ulangi yang gagal (" + failedIds(batch).length + ")", "soft full", batch.id) : ""}</article>`,
      )
      .join("")
  );
}
function attachmentPanel() {
  return `<div class="between">${btn("attach", "FolderOpen", reading ? "Membaca…" : "Lampirkan", "border")}${draft.files.length || draft.reselect ? btn("unattach", "X", "Lepas", "soft") : ""}</div>
 <p class="file-list">${draft.reselect ? "Lampiran gagal diganti. Pilih lagi atau ketuk Lepas sebelum lanjut." : draft.files.length ? draft.files.map(escapeText).join(" · ") : "Gambar dan dokumen · hingga 10 berkas, total 24 MB"}</p>`;
}
function broadcast() {
  return (
    title(
      "Broadcast",
      "Kirim satu perintah ke obrolan yang terbuka di setiap akun tujuan.",
    ) +
    (state.accounts.length
      ? `<form id="broadcast" class="workbox"><label>Perintah<textarea id="broadcastText" required maxlength="12000" placeholder="Tulis pesan untuk akun tujuan…">${escapeText(draft.text)}</textarea></label>
 <div id="attachments">${attachmentPanel()}</div>
 ${draft.failedOnly ? `<p>${draft.required ? "Pilih ulang " + draft.required + " lampiran untuk pengiriman ini." : "Hanya tujuan yang gagal yang ditampilkan."}</p>${btn("cancelRetry", "X", "Batalkan pengulangan", "border")}` : ""}
 <h3>Akun tujuan</h3>${recipients(draft.recipients, 0, draft.failedOnly)}
 <small>Riwayat menyimpan hasil 30 pengiriman. Teks untuk mencoba lagi hanya tersedia selama sesi ini.</small><small class="error" role="alert"></small><button class="primary full">${icon("Send")} Tinjau Broadcast</button></form>`
      : empty(
          "Tambahkan akun terlebih dahulu.",
          btn("add", "Plus", "Tambah Akun", "primary"),
        )) +
    `<div id="resultsBatch">${deliveries()}</div>`
  );
}
function skillLinks(i) {
  const skill = state.skills[i],
    owner = account(skill.from);
  const linked = (skill.links || []).map(account).filter(Boolean);
  return `<small class="linked">Sumber · ${owner ? escapeText(owner.name) : "Skill Tim"} · v${skill.revision || 1}</small>
 ${linked.length ? `<small class="linked">Tersinkron lokal · ${linked.map((a) => escapeText(a.name)).join(", ")}</small>` : ""}
 ${btn("transfer", "Users", "Transfer Skill", "border full", i)}`;
}
function transfer(i) {
  const item = state.skills[i];
  showDialog(
    "Transfer Skill",
    `<form id="transfer" data-index="${i}"><h3>${escapeText(item.name)}</h3>
 <p>Pilih sumber dari koleksi lokal. Akun tertaut menggunakan teks yang sama saat skill diedit.</p>
 <label>Sumber<select name="origin">${accountOptions(item.from || 0, "Skill Tim")}</select></label>
 <strong>Akun tujuan</strong><div id="destinations">${recipients(item.links, item.from)}</div>
 <p>Pengiriman meminta Muse menyimpan skill lewat obrolan. Pemasangan di Muse perlu dicek di tiap akun.</p>
 <small class="error" role="alert"></small>
 <button class="primary" name="operation" value="send">Tinjau dan Kirim ke Muse</button>
 <button class="border full" name="operation" value="link">Simpan tautan lokal saja</button></form>`,
  );
}
function linkSkill(i, from, ids) {
  const item = state.skills[i];
  const copy = { ...item, from, links: ids };
  state.skills[i] = copy;
  if (!save()) {
    state.skills[i] = item;
    return false;
  }
  for (const id of ids)
    logEvent(
      account(id),
      "transfer",
      item.name + " · v" + (item.revision || 1),
    );
  stored();
  return true;
}
function review(job) {
  if (job.ids.length > MAX_ACCOUNTS) {
    notice(
      "Pilih maksimal " + MAX_ACCOUNTS + " akun tujuan per pengiriman.",
    );
    return;
  }
  job.review = crypto.randomUUID();
  job.checks = {};
  confirmation = job;
  const targets = job.ids.map(account);
  job.expires = Date.now() + 120000;
  showDialog(
    "Tinjau pengiriman",
    `<p>${targets.length} akun · ${targets.map((a) => escapeText(a.name) + " (profil " + a.id + (a.email ? " · " + escapeText(a.email) : "") + ")").join(", ")}</p>
    <div class="review">${escapeText(job.text)}</div>
    <p>${job.token ? "Lampiran · " + draft.files.map(escapeText).join(", ") : "Tanpa lampiran"}</p>
    <small>Nama dan email adalah label lokal. Periksa akun yang masuk dan percakapan tujuan. Ruang tidur akan dibangunkan.</small>
    <div id="reviewTargets"></div>
    <div class="row confirm">${btn("cancelSend", "", "Batal", "border")}<button data-act="dispatch" class="primary" disabled>${icon("Send")}Kirim</button></div>`,
  );
  drawChecks();
  native({
    mode: "inspect",
    review: job.review,
    accounts: targets.map(({ key, name }) => ({ key, name })),
  });
  job.timeout = setTimeout(() => {
    if (confirmation !== job || !dialog.open) return;
    for (const a of targets)
      if (!job.checks[a.id]) job.checks[a.id] = { status: "manual" };
    drawChecks();
  }, 25000);
  job.expiryTimer = setTimeout(() => {
    if (confirmation !== job || !dialog.open) return;
    for (const a of targets) job.checks[a.id] = { status: "changed" };
    drawChecks();
  }, 120000);
}
function finishReview() {
  if (!confirmation) return;
  clearTimeout(confirmation.timeout);
  clearTimeout(confirmation.expiryTimer);
  confirmation = null;
}
function cancelReview() {
  if (confirmation)
    native({ mode: "cancelInspect", review: confirmation.review });
  finishReview();
}
dialog.addEventListener("close", () => {
  if (!dialog.open) cancelReview();
});
function drawChecks() {
  const job = confirmation,
    host = $("#reviewTargets");
  if (!job || !host || !dialog.open) return;
  let ready = true;
  host.innerHTML = job.ids
    .map((id) => {
      const check = job.checks[id],
        a = account(id);
      const verified = !!check?.ticket;
      if (!verified) ready = false;
      return `<div class="review-target"><strong>Profil ${id} · ${escapeText(a.name)}</strong>
     <small>${verified ? "Akun " + escapeText(check.account) + " · Obrolan " + escapeText(check.thread) : escapeText(outcomes[check?.status] || outcomes.inspect)}</small>
     ${check && !verified ? btn("manualRoom", "MessageSquare", "Buka untuk kirim manual", "soft", id) : ""}</div>`;
    })
    .join("");
  if (!ready)
    host.innerHTML +=
      "<small>Jika tujuan belum jelas, buka ruang dan periksa sendiri, atau batalkan dan pilih ulang akun.</small>";
  dialog.querySelector("[data-act=dispatch]").disabled = !ready;
}
function inspection(event) {
  const job = confirmation,
    a = findByKey(event.key);
  if (
    !job ||
    Date.now() >= job.expires ||
    event.review !== job.review ||
    !a ||
    !job.ids.includes(a.id)
  )
    return;
  job.checks[a.id] = event.data;
  drawChecks();
}
function dispatch() {
  const job = confirmation;
  finishReview();
  if (!job) return;
  if (
    Date.now() >= job.expires ||
    job.ids.some((id) => !job.checks[id]?.ticket)
  )
    return notice("Periksa kembali ruang tujuan.");
  if (job.ids.length > MAX_ACCOUNTS)
    return notice(
      "Pilih maksimal " + MAX_ACCOUNTS + " akun tujuan per pengiriman.",
    );
  const targets = job.ids.map(account);
  if (targets.some((a) => !a) || (job.token && job.token !== draft.token))
    return notice("Tujuan atau lampiran berubah. Tinjau kembali.");
  if (
    job.skill == null &&
    draft.failedOnly &&
    job.ids.some((id) => !draft.failedOnly.includes(id))
  )
    return notice("Pilih hanya akun yang gagal.");
  if (job.skill != null && !linkSkill(job.skill, job.from, job.ids)) return;
  const id = crypto.randomUUID();
  batches.unshift({
    id,
    skill: job.skill != null,
    summary: job.summary,
    message:
      job.skill == null && summaryText(job.text) !== "Teks disembunyikan"
        ? job.text
        : "",
    attachments: job.token ? draft.files.length : 0,
    time: Date.now(),
    states: Object.fromEntries(targets.map((a) => [a.id, "sending"])),
  });
  let broadcasts = 0,
    skills = 0;
  batches = batches.filter(
    (b) =>
      (b.skill ? ++skills <= 4 : ++broadcasts <= 30) ||
      Object.values(b.states).includes("sending"),
  );
  stored();
  native({
    mode: "deliver",
    batch: id,
    accounts: targets.map(({ id, name, key }) => ({
      name,
      key,
      ticket: job.checks[id]?.ticket,
    })),
    text: job.text,
    token: job.token || "",
  });
  if (job.skill == null)
    draft = { text: "", files: [], token: "", recipients: [] };
  render();
  $("#resultsBatch")?.scrollIntoView({ block: "nearest" });
}
function workAction(act, id) {
  if (updateAction(act, id)) return true;
  switch (act) {
    case "moreEvents":
      rowLimit += 100;
      render();
      break;
    case "manualRoom": {
      const job = confirmation;
      cancelReview();
      if (job)
        showDialog(
          "Kirim manual",
          `<p>Periksa akun dan obrolan di Muse, lalu tempelkan pesan. Pilih lampiran lagi di ruang tujuan. Teks yang disalin dapat dibaca dari papan klip.</p><div class="review">${escapeText(job.text)}</div>${btn("copyOpen", "MessageSquare", "Salin teks dan buka ruang", "primary", id)}${btn("room", "ArrowUpRight", "Buka tanpa menyalin", "border full", id)}`,
        );
      break;
    }
    case "copyOpen":
      command("copy", [], dialog.querySelector(".review").textContent);
      command("open", [account(id)]);
      break;
    case "alerts":
      native({ mode: "alerts" });
      break;
    case "auto":
      state.autoApprove = !state.autoApprove;
      changeRules();
      break;
    case "clearLogFilters":
      logFilter = { day: "", status: "", owner: 0 };
      render();
      break;
    case "today":
      logFilter.day = dayKey(new Date());
      render();
      break;
    case "cancelRetry":
      native({ mode: "clearFiles" });
      draft = { text: "", files: [], recipients: [], token: "" };
      render();
      break;
    case "attach":
      if (!reading) native({ mode: "pickFiles" });
      break;
    case "unattach":
      draft.reselect = false;
      if (!draft.failedOnly) draft.required = 0;
      draft.token = "";
      draft.files = [];
      native({ mode: "clearFiles" });
      render();
      break;
    case "accountSkills":
      skillOwner = Number(id);
      go("skills");
      break;
    case "importSkill":
      native({ mode: "pickSkill" });
      break;
    case "transfer":
      transfer(Number(id));
      break;
    case "dispatch":
      dispatch();
      break;
    case "cancelSend":
      if (confirmation?.skill != null) transfer(confirmation.skill);
      cancelReview();
      break;
    default:
      return false;
  }
  return true;
}
function workChange(el) {
  if (el.dataset.rule) {
    state.rules ??= {};
    state.rules[el.dataset.rule] = el.checked;
    changeRules();
    return true;
  }
  if (el.dataset.log) {
    rowLimit = 100;
    logFilter[el.dataset.log] =
      el.dataset.log === "owner" ? Number(el.value) : el.value;
    render();
    return true;
  }
  if (el.id === "skillOwner") {
    skillOwner = Number(el.value);
    render();
    return true;
  }
  if (el.id === "statsOwner") {
    statsOwner = Number(el.value);
    render();
    return true;
  }
  if (el.name === "origin") {
    $("#destinations").innerHTML = recipients(
      state.skills[Number(el.form.dataset.index)].links,
      el.value,
    );
    return true;
  }
  if (el.hasAttribute("data-all") || el.name === "dest") {
    const form = el.form,
      boxes = [...form.querySelectorAll("[name=dest]")];
    if (el.name === "dest")
      form.querySelector("[data-all]").checked = boxes.every((b) => b.checked);
    else boxes.forEach((b) => (b.checked = el.checked));
    if (form.id === "broadcast")
      draft.recipients = boxes
        .filter((b) => b.checked)
        .map((b) => Number(b.value));
    return true;
  }
  return false;
}
function workSubmit(form, data) {
  if (backupAndUpdateSubmit(form, data)) return true;
  if (!["broadcast", "transfer"].includes(form.id)) return false;
  const ids = data.getAll("dest").map(Number);
  if (form.id === "transfer") {
    const skill = Number(form.dataset.index),
      from = Number(data.get("origin")),
      item = state.skills[skill];
    if (data.get("operation") === "link") {
      if (linkSkill(skill, from, ids)) {
        dialog.close();
        render();
        notice("Tautan lokal disimpan");
      }
      return true;
    }
    if (!ids.length) {
      form.querySelector(".error").textContent = "Pilih akun tujuan.";
      return true;
    }
    if (ids.length > MAX_ACCOUNTS) {
      form.querySelector(".error").textContent =
        "Pilih maksimal " + MAX_ACCOUNTS + " akun tujuan per pengiriman.";
      return true;
    }
    review({
      ids,
      from,
      skill,
      summary: "Skill · " + item.name,
      text:
        "Simpan instruksi berikut sebagai skill bernama " +
        item.name +
        ". Konfirmasikan setelah tersimpan.\n\n" +
        item.text,
    });
  } else {
    if (draft.reselect) {
      form.querySelector(".error").textContent =
        "Pilih ulang lampiran atau ketuk Lepas.";
      return true;
    }
    if (draft.required && draft.files.length !== draft.required) {
      form.querySelector(".error").textContent =
        "Pilih ulang " +
        draft.required +
        " lampiran atau batalkan pengulangan.";
      return true;
    }
    if (!ids.length || !draft.text.trim() || reading) {
      form.querySelector(".error").textContent = reading
        ? "Tunggu lampiran selesai dibaca."
        : "Isi pesan dan pilih akun tujuan.";
      return true;
    }
    if (ids.length > MAX_ACCOUNTS) {
      form.querySelector(".error").textContent =
        "Pilih maksimal " + MAX_ACCOUNTS + " akun tujuan per pengiriman.";
      return true;
    }
    review({
      ids,
      text: draft.text.trim(),
      summary: summaryText(draft.text.trim()).slice(0, 78),
      token: draft.token,
    });
  }
  return true;
}
// Migrate v1.1 activity without persisting old message copies or stale badges.
if (migrateActivity) stored();
sendRules();
updatePending(false);
render();
