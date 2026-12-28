// Validate the two stores independently. A damaged log must never hide profiles.
const appVersion = Ruang.appVersion?.() || "1.3.1";
const MAX_ACCOUNTS = 50;
const isRecord = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const records = (v) => (Array.isArray(v) ? v.filter(isRecord) : []);
const asString = (v) => (typeof v === "string" ? v : "");
const getJSON = (read) => {
  try {
    return JSON.parse(read() || "null");
  } catch {
    return undefined;
  }
};
const problems = new Map();
function problem(id, message) {
  if (message) problems.set(id, message);
  else problems.delete(id);
  const host = document.getElementById("problems");
  host.textContent = [...problems.values()].join(" ");
  host.hidden = !problems.size;
}
function validConfig(v) {
  return (
    isRecord(v) &&
    Array.isArray(v.accounts) &&
    v.accounts.every(
      (a) =>
        isRecord(a) &&
        Number.isSafeInteger(a.id) &&
        a.id > 0 &&
        typeof a.name === "string" &&
        /^[a-zA-Z0-9-]{1,80}$/.test(a.key) &&
        typeof a.key === "string",
    ) &&
    ["key", "id"].every(
      (k) => new Set(v.accounts.map((a) => a[k])).size === v.accounts.length,
    )
  );
}
let recovery = false;
function readConfig(defaults) {
  let raw = getJSON(() => Ruang.read());
  if (
    raw === null &&
    getJSON(() => Ruang.readBackup?.()) === null &&
    !records(getJSON(() => Ruang.existingProfiles?.())).length
  )
    return defaults;
  if (!validConfig(raw)) {
    const backup = getJSON(() => Ruang.readBackup?.());
    if (validConfig(backup)) {
      raw = backup;
      problem(
        "restore",
        "Konfigurasi dipulihkan dari salinan terakhir. Periksa daftar akun.",
      );
    } else {
      recovery = true;
      problem(
        "restore",
        "Konfigurasi rusak. Profil di perangkat tetap dipertahankan. Buka Pengaturan untuk memulihkan daftar.",
      );
      raw = isRecord(raw) ? raw : {};
    }
  }
  const accounts = [],
    ids = new Set(),
    keys = new Set();
  for (const a of records(raw.accounts)) {
    if (!validConfig({ accounts: [a] }) || ids.has(a.id) || keys.has(a.key))
      continue;
    ids.add(a.id);
    keys.add(a.key);
    accounts.push({
      id: a.id,
      key: a.key,
      name: a.name,
      email: asString(a.email),
      pic: Number(a.pic) || 1,
      photo: asString(a.photo),
      time: Number(a.time) || Date.now(),
      active: false,
    });
  }
  if (accounts.length > MAX_ACCOUNTS) {
    problem(
      "accountLimit",
      "Jumlah akun (" +
        accounts.length +
        ") melebihi batas maksimal " +
        MAX_ACCOUNTS +
        ". Hapus sebagian akun sebelum menambah akun baru.",
    );
  }
  const items = records(raw.skills).filter(
    (x) => typeof x.name === "string" && typeof x.text === "string",
  );
  if (items.length !== (raw.skills?.length ?? 0) || !Array.isArray(raw.skills))
    problem("skills", "Sebagian data Skill tidak terbaca. Periksa Skill Tim.");
  const skills = items.map((x) => ({
    name: x.name,
    text: x.text,
    revision: Number(x.revision) || 1,
    from: ids.has(x.from) ? x.from : 0,
    links: Array.isArray(x.links) ? x.links.filter((n) => ids.has(n)) : [],
  }));
  const next = accounts.reduce(
    (n, a) => Math.max(n, a.id + 1),
    Number.isSafeInteger(raw.next) ? raw.next : 1,
  );
  let enabled = false;
  try {
    enabled = Ruang.autoSession?.() === true;
  } catch {}
  return {
    ...defaults,
    name: asString(raw.name),
    dark: raw.dark === true,
    panels: raw.panels === 4 ? 4 : 2,
    view: raw.view === "list" ? "list" : "grid",
    accounts,
    watched: Array.isArray(raw.watched)
      ? [...new Set(raw.watched)].filter((id) => ids.has(id)).slice(0, 4)
      : [],
    skills,
    next,
    autoApprove: !recovery && enabled,
    rules: isRecord(raw.rules) ? raw.rules : {},
    notifyDone: raw.notifyDone === true,
    snippets: raw.snippets === true,
  };
}
let migrateActivity = false;
function readWork() {
  const raw = getJSON(() => Ruang.readActivity?.());
  const out = { events: [], sessions: {}, last: {}, batches: [] };
  if (raw === null) return out;
  migrateActivity = raw?.schema !== 2;
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.events) ||
    records(raw.batches).some((b) => !isRecord(b.states))
  ) {
    problem(
      "recoverLog",
      "Riwayat rusak. Aktivitas baru hanya tersedia sementara. Untuk menyimpan lagi, hapus riwayat aktivitas di Pengaturan.",
    );
  }
  if (!isRecord(raw)) return out;
  const keys = new Set(state.accounts.map((a) => a.key));
  function entry(x, key) {
    if (
      !isRecord(x) ||
      typeof x.status !== "string" ||
      !Object.hasOwn(labels, x.status) ||
      !keys.has(key) ||
      !Number.isFinite(x.time)
    )
      return;
    const batch = asString(x.batch);
    const status = batch && x.status === "sent" ? "review" : x.status;
    // Legacy delivery entries could contain an entire command in detail.
    const text = state.snippets && !batch ? summaryText(asString(x.text)) : "";
    return {
      key,
      time: x.time,
      status,
      text,
      batch,
      run: asString(x.run).slice(0, 64),
    };
  }
  for (const x of records(raw.events).slice(0, 3000)) {
    const item = entry(x, x.key);
    if (item) out.events.push(item);
  }
  for (const key of keys) {
    const item = entry(raw.last?.[key], key);
    if (item) out.last[key] = item;
    const days = raw.sessions?.[key];
    if (isRecord(days))
      out.sessions[key] = Object.fromEntries(
        Object.entries(days)
          .filter(
            ([k, v]) =>
              /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isSafeInteger(v) && v > 0,
          )
          .sort()
          .slice(-90),
      );
  }
  for (const b of records(raw.batches).slice(0, 30)) {
    if (
      !isRecord(b.states) ||
      !Number.isFinite(b.time) ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(asString(b.id))
    )
      continue;
    const states = Object.fromEntries(
      Object.entries(b.states)
        .filter(
          ([k, v]) =>
            /^[1-9]\d*$/.test(k) &&
            account(k) &&
            typeof v === "string" &&
            Object.hasOwn(outcomes, v),
        )
        .map(([k, v]) => [
          k,
          v === "sending" || v === "submitted" ? "uncertain" : v,
        ]),
    );
    if (Object.keys(states).length)
      out.batches.push({
        id: b.id,
        states,
        time: b.time,
        skill: false,
        attachments: Number(b.attachments) || 0,
        summary: "Broadcast",
      });
  }
  return out;
}
function writeWork(reset = false) {
  if (recovery || (!reset && problems.has("recoverLog"))) return false;
  const clean = (x) => ({
    key: x.key,
    status: x.status,
    time: x.time,
    run: x.run,
    batch: x.batch,
    text: state.snippets && !x.batch ? summaryText(x.text || "") : "",
  });
  const payload = {
    schema: 2,
    events: work.events.map(clean),
    sessions: work.sessions,
    last: Object.fromEntries(
      Object.entries(work.last).map(([k, v]) => [k, clean(v)]),
    ),
    batches: batches
      .filter((b) => !b.skill)
      .map(({ id, time, states, attachments }) => ({
        id,
        time,
        states,
        attachments,
      })),
  };
  try {
    const value = JSON.stringify(payload);
    if (value.length <= 2500000 && Ruang.writeActivity(value) !== false) {
      problem("work", "");
      if (reset) problem("recoverLog", "");
      return true;
    }
  } catch {}
  problem(
    "work",
    "Penyimpanan aktivitas gagal. Perubahan riwayat belum tersimpan. Periksa ruang perangkat.",
  );
  return false;
}
