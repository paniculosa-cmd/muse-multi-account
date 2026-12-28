// Backup & restore (SAF + optional AES-GCM/PBKDF2 via native) and native update checker UI.
const BACKUP_LIMITS = {
  maxAccounts: MAX_ACCOUNTS,
  maxSkills: 100,
  maxWatched: 4,
  maxDisplayName: 32,
  maxAccountName: 32,
  maxAccountEmail: 90,
  maxSkillName: 50,
  maxSkillText: 35000,
  maxRevision: 100000,
  minPassword: 10,
  maxPassword: 128,
  allowedRules: ["time", "weather", "math"],
};

const UPDATE_JS_TIMEOUT_MS = 30000;

const SAFE_AVATAR_RE =
  /^avatar-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

const EMAIL_LOCAL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const EMAIL_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const EMAIL_TLD_RE = /^[A-Za-z]{2,63}$/;

const isSafeAvatarName = (name) =>
  typeof name === "string" && SAFE_AVATAR_RE.test(name);

const hasControlChars = (s) => /[\u0000-\u001f\u007f]/.test(s);

const hasForbiddenNameChars = (s) =>
  typeof s === "string" &&
  /[\u0000-\u001f\u007f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|\p{Cf}/u.test(
    s,
  );

function isValidEmailJS(email) {
  if (
    typeof email !== "string" ||
    !email ||
    email.length > BACKUP_LIMITS.maxAccountEmail ||
    hasForbiddenNameChars(email)
  ) {
    return false;
  }
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@") || at >= email.length - 3) {
    return false;
  }
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!EMAIL_LABEL_RE.test(label)) return false;
  }
  return EMAIL_TLD_RE.test(labels[labels.length - 1]);
}

function emptyResetRules() {
  const out = {};
  for (const key of BACKUP_LIMITS.allowedRules) out[key] = false;
  return out;
}

function buildExportPayloadWithStats(st) {
  const stats = {
    droppedAccounts: 0,
    droppedSkills: 0,
    droppedWatched: 0,
    truncatedFields: 0,
  };
  const clip = (val, max) => {
    const trimmed = asString(val).trim();
    if (trimmed.length > max) {
      stats.truncatedFields++;
      return trimmed.slice(0, max);
    }
    return trimmed;
  };
  const rules = {};
  for (const key of BACKUP_LIMITS.allowedRules) {
    if (typeof st.rules?.[key] === "boolean") rules[key] = st.rules[key];
  }
  const rawAccounts = Array.isArray(st.accounts) ? st.accounts : [];
  if (rawAccounts.length > BACKUP_LIMITS.maxAccounts) {
    stats.droppedAccounts = rawAccounts.length - BACKUP_LIMITS.maxAccounts;
  }
  const accounts = rawAccounts.slice(0, BACKUP_LIMITS.maxAccounts).map((a) => ({
    id: a.id,
    name: clip(a.name, BACKUP_LIMITS.maxAccountName),
    email: clip(a.email, BACKUP_LIMITS.maxAccountEmail),
    pic: Number.isInteger(a.pic) && a.pic >= 1 && a.pic <= 6 ? a.pic : 1,
    photo: isSafeAvatarName(a.photo) ? a.photo : "",
  }));
  const validIds = new Set(accounts.map((a) => a.id));
  const rawWatched = (Array.isArray(st.watched) ? st.watched : []).filter(
    (id) => validIds.has(id),
  );
  if (rawWatched.length > BACKUP_LIMITS.maxWatched) {
    stats.droppedWatched = rawWatched.length - BACKUP_LIMITS.maxWatched;
  }
  const watched = rawWatched.slice(0, BACKUP_LIMITS.maxWatched);

  const rawSkills = Array.isArray(st.skills) ? st.skills : [];
  if (rawSkills.length > BACKUP_LIMITS.maxSkills) {
    stats.droppedSkills = rawSkills.length - BACKUP_LIMITS.maxSkills;
  }
  const skills = rawSkills.slice(0, BACKUP_LIMITS.maxSkills).map((s) => {
    const from = validIds.has(s.from) ? s.from : 0;
    const links = Array.isArray(s.links)
      ? [...new Set(s.links.filter((id) => validIds.has(id) && id !== from))]
      : [];
    return {
      name: clip(s.name, BACKUP_LIMITS.maxSkillName),
      text: clip(s.text, BACKUP_LIMITS.maxSkillText),
      from,
      links,
      revision:
        Number.isInteger(s.revision) &&
        s.revision >= 1 &&
        s.revision <= BACKUP_LIMITS.maxRevision
          ? s.revision
          : 1,
    };
  });
  return {
    payload: {
      settings: {
        name: clip(st.name, BACKUP_LIMITS.maxDisplayName),
        dark: st.dark === true,
        view: st.view === "list" ? "list" : "grid",
        panels: st.panels === 4 ? 4 : 2,
        notifyDone: st.notifyDone === true,
        snippets: st.snippets === true,
        autoApprove: false,
        rules,
      },
      accounts,
      watched,
      skills,
    },
    stats,
  };
}

function buildExportPayload(st) {
  return buildExportPayloadWithStats(st).payload;
}

function validateBackupPayloadJS(raw) {
  if (!isRecord(raw)) return { ok: false, error: "Isi backup tidak valid." };
  if (!isRecord(raw.settings))
    return { ok: false, error: "Bagian pengaturan backup tidak ditemukan." };
  if (!Array.isArray(raw.accounts))
    return { ok: false, error: "Daftar akun backup tidak valid." };
  if (raw.accounts.length > BACKUP_LIMITS.maxAccounts) {
    return {
      ok: false,
      error:
        "Jumlah akun melebihi batas maksimal (" +
        BACKUP_LIMITS.maxAccounts +
        ").",
    };
  }

  const accounts = [];
  const accountIds = new Set();
  const emails = new Set();
  for (let i = 0; i < raw.accounts.length; i++) {
    const a = raw.accounts[i];
    if (!isRecord(a))
      return { ok: false, error: "Entri akun ke-" + (i + 1) + " tidak valid." };
    if (!Number.isSafeInteger(a.id) || a.id <= 0 || a.id > 1000000) {
      return { ok: false, error: "ID akun ke-" + (i + 1) + " tidak valid." };
    }
    if (accountIds.has(a.id))
      return { ok: false, error: "Ditemukan ID akun duplikat dalam backup." };
    accountIds.add(a.id);

    if (typeof a.name !== "string" || hasForbiddenNameChars(a.name)) {
      return { ok: false, error: "Nama akun ke-" + (i + 1) + " tidak valid." };
    }
    const name = a.name.trim();
    if (!name || name.length > BACKUP_LIMITS.maxAccountName) {
      return {
        ok: false,
        error:
          "Panjang nama akun harus 1-" +
          BACKUP_LIMITS.maxAccountName +
          " karakter.",
      };
    }

    const rawEmail = a.email == null ? "" : a.email;
    if (typeof rawEmail !== "string" || hasForbiddenNameChars(rawEmail)) {
      return { ok: false, error: "Email akun ke-" + (i + 1) + " tidak valid." };
    }
    const email = rawEmail.trim();
    if (email && !isValidEmailJS(email)) {
      return {
        ok: false,
        error: "Format email akun ke-" + (i + 1) + " tidak valid.",
      };
    }
    if (email) {
      const lower = email.toLowerCase();
      if (emails.has(lower)) {
        return {
          ok: false,
          error: "Ditemukan email akun duplikat dalam backup.",
        };
      }
      emails.add(lower);
    }

    if (!Number.isSafeInteger(a.pic) || a.pic < 1 || a.pic > 6) {
      return {
        ok: false,
        error: "Avatar bawaan akun ke-" + (i + 1) + " tidak valid.",
      };
    }
    const rawPhoto = a.photo == null ? "" : a.photo;
    if (typeof rawPhoto !== "string") {
      return {
        ok: false,
        error: "Nama berkas avatar akun ke-" + (i + 1) + " tidak valid.",
      };
    }
    if (rawPhoto !== "" && !isSafeAvatarName(rawPhoto)) {
      return { ok: false, error: "Nama berkas avatar tidak aman ditolak." };
    }
    accounts.push({ id: a.id, name, email, pic: a.pic, photo: rawPhoto });
  }

  const watched = [];
  if (raw.watched !== undefined && raw.watched !== null) {
    if (!Array.isArray(raw.watched))
      return { ok: false, error: "Daftar pantau backup tidak valid." };
    if (raw.watched.length > BACKUP_LIMITS.maxWatched) {
      return {
        ok: false,
        error:
          "Daftar pantau melebihi batas maksimal (" +
          BACKUP_LIMITS.maxWatched +
          ").",
      };
    }
    const seen = new Set();
    for (const id of raw.watched) {
      if (!Number.isSafeInteger(id) || !accountIds.has(id)) {
        return {
          ok: false,
          error: "Daftar pantau merujuk akun yang tidak ada.",
        };
      }
      if (!seen.has(id)) {
        seen.add(id);
        watched.push(id);
      }
    }
  }

  const skills = [];
  if (raw.skills !== undefined && raw.skills !== null) {
    if (!Array.isArray(raw.skills))
      return { ok: false, error: "Daftar Skill backup tidak valid." };
    if (raw.skills.length > BACKUP_LIMITS.maxSkills) {
      return {
        ok: false,
        error:
          "Jumlah Skill melebihi batas maksimal (" +
          BACKUP_LIMITS.maxSkills +
          ").",
      };
    }
    for (let i = 0; i < raw.skills.length; i++) {
      const s = raw.skills[i];
      if (!isRecord(s))
        return {
          ok: false,
          error: "Entri Skill ke-" + (i + 1) + " tidak valid.",
        };
      if (typeof s.name !== "string" || hasForbiddenNameChars(s.name)) {
        return {
          ok: false,
          error: "Nama Skill ke-" + (i + 1) + " tidak valid.",
        };
      }
      const name = s.name.trim();
      if (!name || name.length > BACKUP_LIMITS.maxSkillName) {
        return {
          ok: false,
          error:
            "Panjang nama Skill harus 1-" +
            BACKUP_LIMITS.maxSkillName +
            " karakter.",
        };
      }
      if (typeof s.text !== "string" || s.text.includes("\0")) {
        return {
          ok: false,
          error: "Isi Skill ke-" + (i + 1) + " tidak valid.",
        };
      }
      const text = s.text.trim();
      if (!text || text.length > BACKUP_LIMITS.maxSkillText) {
        return {
          ok: false,
          error:
            "Panjang isi Skill harus 1-" +
            BACKUP_LIMITS.maxSkillText +
            " karakter.",
        };
      }
      const from = s.from == null ? 0 : s.from;
      if (!Number.isSafeInteger(from) || (from !== 0 && !accountIds.has(from))) {
        return {
          ok: false,
          error: "Sumber Skill ke-" + (i + 1) + " merujuk akun yang tidak ada.",
        };
      }
      const revision = s.revision == null ? 1 : s.revision;
      if (
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        revision > BACKUP_LIMITS.maxRevision
      ) {
        return {
          ok: false,
          error: "Nomor revisi Skill ke-" + (i + 1) + " tidak valid.",
        };
      }
      const links = [];
      if (s.links !== undefined && s.links !== null) {
        if (!Array.isArray(s.links))
          return { ok: false, error: "Tautan Skill tidak valid." };
        if (s.links.length > BACKUP_LIMITS.maxAccounts) {
          return { ok: false, error: "Tautan Skill melebihi batas akun." };
        }
        const seenLinks = new Set();
        for (const lid of s.links) {
          if (!Number.isSafeInteger(lid) || !accountIds.has(lid)) {
            return {
              ok: false,
              error: "Tautan Skill merujuk akun yang tidak ada.",
            };
          }
          if (lid !== from && !seenLinks.has(lid)) {
            seenLinks.add(lid);
            links.push(lid);
          }
        }
      }
      skills.push({ name, text, from, links, revision });
    }
  }

  const st = raw.settings;
  const rawName = st.name == null ? "" : st.name;
  if (typeof rawName !== "string" || hasForbiddenNameChars(rawName)) {
    return {
      ok: false,
      error: "Nama tampilan pada pengaturan backup tidak valid.",
    };
  }
  const displayName = rawName.trim();
  if (displayName.length > BACKUP_LIMITS.maxDisplayName) {
    return {
      ok: false,
      error: "Nama tampilan melebihi batas panjang yang diizinkan.",
    };
  }
  if (st.view !== "grid" && st.view !== "list") {
    return { ok: false, error: "Mode tampilan backup tidak valid." };
  }
  if (st.panels !== 2 && st.panels !== 4) {
    return { ok: false, error: "Jumlah panel pantau harus 2 atau 4." };
  }
  for (const bKey of ["dark", "notifyDone", "snippets"]) {
    if (st[bKey] !== undefined && typeof st[bKey] !== "boolean") {
      return { ok: false, error: "Pengaturan '" + bKey + "' harus boolean." };
    }
  }
  if (st.rules !== undefined && st.rules !== null) {
    if (!isRecord(st.rules))
      return { ok: false, error: "Aturan Auto Approve backup tidak valid." };
    const entries = Object.entries(st.rules);
    if (entries.length > BACKUP_LIMITS.allowedRules.length) {
      return {
        ok: false,
        error: "Jumlah aturan Auto Approve melebihi batas.",
      };
    }
    for (const [k, v] of entries) {
      if (!BACKUP_LIMITS.allowedRules.includes(k) || typeof v !== "boolean") {
        return {
          ok: false,
          error: "Aturan Auto Approve tidak dikenali dalam backup.",
        };
      }
    }
  }

  return {
    ok: true,
    value: {
      settings: {
        name: displayName,
        dark: st.dark === true,
        view: st.view,
        panels: st.panels,
        notifyDone: st.notifyDone === true,
        snippets: st.snippets === true,
        autoApprove: false, // Always forced off on import
        rules: emptyResetRules(), // All imported rules reset to false (never pre-armed)
      },
      accounts,
      watched,
      skills,
    },
  };
}

function noEmailDedupeKey(name, photo) {
  return asString(name).trim().toLowerCase() + "\0" + (photo ? "photo" : "none");
}

function collectOrphanAvatars(safeMap, accounts) {
  const used = new Set(
    accounts.map((a) => a.photo).filter(isSafeAvatarName),
  );
  const orphans = [];
  const seen = new Set();
  for (const mapped of Object.values(safeMap)) {
    if (isSafeAvatarName(mapped) && !used.has(mapped) && !seen.has(mapped)) {
      seen.add(mapped);
      orphans.push(mapped);
    }
  }
  return orphans;
}

function applyBackupPlan(
  currentState,
  rawPayload,
  strategy,
  avatarMap = {},
  uuidFn = () => crypto.randomUUID(),
) {
  if (strategy !== "merge" && strategy !== "replace") {
    return { ok: false, error: "Mode pemulihan tidak valid." };
  }
  const checked = validateBackupPayloadJS(rawPayload);
  if (!checked.ok) return checked;
  const payload = checked.value;
  const safeMap = isRecord(avatarMap) ? avatarMap : {};
  const resolvePhoto = (photo) =>
    photo && isSafeAvatarName(safeMap[photo]) ? safeMap[photo] : "";
  const now = Date.now();

  if (strategy === "replace") {
    const idMap = new Map();
    const accounts = [];
    let nextId = 1;
    for (const a of payload.accounts) {
      const newId = nextId++;
      idMap.set(a.id, newId);
      accounts.push({
        id: newId,
        key: uuidFn(),
        name: a.name,
        email: a.email,
        pic: a.pic,
        photo: resolvePhoto(a.photo),
        time: now,
        active: false,
      });
    }
    const watched = payload.watched
      .map((id) => idMap.get(id))
      .filter(Boolean)
      .slice(0, BACKUP_LIMITS.maxWatched);
    const skills = payload.skills.map((s) => ({
      name: s.name,
      text: s.text,
      from: s.from ? idMap.get(s.from) || 0 : 0,
      links: s.links.map((id) => idMap.get(id)).filter(Boolean),
      revision: s.revision,
    }));
    const removedKeys = (currentState.accounts || []).map((a) => a.key);
    const removedAvatars = (currentState.accounts || [])
      .map((a) => a.photo)
      .filter(isSafeAvatarName);
    const orphanAvatars = collectOrphanAvatars(safeMap, accounts);
    return {
      ok: true,
      nextState: {
        ...currentState,
        name: payload.settings.name,
        dark: payload.settings.dark,
        view: payload.settings.view,
        panels: payload.settings.panels,
        notifyDone: payload.settings.notifyDone,
        snippets: payload.settings.snippets,
        autoApprove: false,
        rules: emptyResetRules(),
        accounts,
        watched,
        skills,
        next: nextId,
      },
      removedKeys,
      removedAvatars,
      orphanAvatars,
      addedAccounts: accounts.length,
      skippedAccounts: 0,
      addedSkills: skills.length,
    };
  }

  // Merge mode: preserve existing accounts/sessions, dedupe by email or (name+photo) for empty-email accounts.
  const existingAccounts = (currentState.accounts || []).map((a) => ({ ...a }));
  const existingByEmail = new Map();
  const existingNoEmail = new Map();
  for (const a of existingAccounts) {
    const emailLower = asString(a.email).trim().toLowerCase();
    if (emailLower) {
      if (!existingByEmail.has(emailLower)) existingByEmail.set(emailLower, a);
    } else {
      const k = noEmailDedupeKey(a.name, isSafeAvatarName(a.photo) ? a.photo : "");
      if (!existingNoEmail.has(k)) existingNoEmail.set(k, a);
    }
  }
  let nextId = existingAccounts.reduce(
    (m, a) => Math.max(m, a.id + 1),
    Number.isSafeInteger(currentState.next) ? currentState.next : 1,
  );
  const idMap = new Map();
  let addedAccounts = 0;
  let skippedAccounts = 0;
  const accounts = existingAccounts.slice();

  for (const a of payload.accounts) {
    const emailLower = a.email.toLowerCase();
    if (emailLower) {
      const match = existingByEmail.get(emailLower);
      if (match) {
        idMap.set(a.id, match.id);
        skippedAccounts++;
        continue;
      }
    } else {
      const k = noEmailDedupeKey(a.name, a.photo);
      const match = existingNoEmail.get(k);
      if (match) {
        idMap.set(a.id, match.id);
        skippedAccounts++;
        continue;
      }
    }
    if (accounts.length >= BACKUP_LIMITS.maxAccounts) {
      return {
        ok: false,
        error:
          "Total akun setelah gabung melebihi batas maksimal (" +
          BACKUP_LIMITS.maxAccounts +
          "). Hapus sebagian akun atau gunakan mode Ganti.",
      };
    }
    const newId = nextId++;
    const resolvedPhoto = resolvePhoto(a.photo);
    const created = {
      id: newId,
      key: uuidFn(),
      name: a.name,
      email: a.email,
      pic: a.pic,
      photo: resolvedPhoto,
      time: now,
      active: false,
    };
    idMap.set(a.id, newId);
    if (emailLower) existingByEmail.set(emailLower, created);
    else existingNoEmail.set(noEmailDedupeKey(a.name, resolvedPhoto || a.photo), created);
    accounts.push(created);
    addedAccounts++;
  }

  const existingSkills = (currentState.skills || []).map((s) => ({
    ...s,
    links: Array.isArray(s.links) ? s.links.slice() : [],
  }));
  const skillKeys = new Set(existingSkills.map((s) => s.name + "\0" + s.text));
  const skills = existingSkills.slice();
  let addedSkills = 0;
  for (const s of payload.skills) {
    const sig = s.name + "\0" + s.text;
    if (skillKeys.has(sig)) continue;
    if (skills.length >= BACKUP_LIMITS.maxSkills) {
      return {
        ok: false,
        error:
          "Total Skill setelah gabung melebihi batas maksimal (" +
          BACKUP_LIMITS.maxSkills +
          ").",
      };
    }
    skillKeys.add(sig);
    skills.push({
      name: s.name,
      text: s.text,
      from: s.from ? idMap.get(s.from) || 0 : 0,
      links: s.links.map((id) => idMap.get(id)).filter(Boolean),
      revision: s.revision,
    });
    addedSkills++;
  }

  // Map payload.watched via idMap (never silently auto-watch non-watched accounts).
  const watched = (currentState.watched || []).slice();
  for (const oldId of payload.watched) {
    if (watched.length >= BACKUP_LIMITS.maxWatched) break;
    const mappedId = idMap.get(oldId);
    if (mappedId && !watched.includes(mappedId)) watched.push(mappedId);
  }

  const orphanAvatars = collectOrphanAvatars(safeMap, accounts);

  return {
    ok: true,
    nextState: {
      ...currentState,
      name: currentState.name || payload.settings.name,
      autoApprove: false, // Always disabled after backup import
      rules: emptyResetRules(), // All rules reset to false (never pre-armed)
      accounts,
      watched,
      skills,
      next: nextId,
    },
    removedKeys: [],
    removedAvatars: [],
    orphanAvatars,
    addedAccounts,
    skippedAccounts,
    addedSkills,
  };
}

let backupSession = null;
let updateTimeoutId = null;
let updateInfo = {
  checking: false,
  status: "idle",
  current: appVersion,
  latest: "",
  url: "",
  message: "",
};

function backupSettingsSection() {
  return `<div class="settings-section">
    <h3>Backup &amp; Pulihkan</h3>
    <p>Ekspor daftar akun (nama, email label, avatar), Skill Tim, dan pengaturan ke berkas JSON berversi (batas berkas 5 MB: maks. 50 akun, 100 Skill, avatar lokal &le; 128 KB/akun).</p>
    <small class="backup-warn"><b>Sesi login dan cookie tidak ikut ter-backup</b> karena tidak portabel dan berbahaya diekspor. Setelah pulihkan, login ulang di tiap akun Muse.</small>
    <div class="row settings-actions">
      ${btn("backupExport", "Archive", "Ekspor Backup", "soft")}
      ${btn("backupImport", "FolderOpen", "Pulihkan Backup", "border")}
    </div>
  </div>`;
}

function updateSettingsSection() {
  let summary = "Periksa apakah ada rilis Ruang Muse yang lebih baru di GitHub.";
  if (updateInfo.status === "checking") {
    summary = "Memeriksa versi terbaru di GitHub…";
  } else if (updateInfo.status === "upToDate") {
    summary =
      "Aplikasi sudah versi terbaru (v" +
      escapeText(updateInfo.current || appVersion) +
      (updateInfo.latest
        ? " · rilis GitHub v" + escapeText(updateInfo.latest)
        : "") +
      ").";
  } else if (updateInfo.status === "available") {
    summary =
      "Tersedia versi baru: v" +
      escapeText(updateInfo.latest) +
      " (terpasang v" +
      escapeText(updateInfo.current || appVersion) +
      ").";
  } else if (updateInfo.status === "error") {
    summary = escapeText(updateInfo.message || "Gagal memeriksa update.");
  }
  return `<div class="settings-section">
    <div class="between"><h3>Pembaruan Aplikasi</h3><small>v${escapeText(appVersion)}</small></div>
    <p class="${updateInfo.status === "error" ? "danger" : updateInfo.status === "available" ? "done" : ""}">${summary}</p>
    <div class="row settings-actions">
      ${btn("checkUpdate", "RefreshCw", updateInfo.checking ? "Memeriksa…" : "Cek update", "soft")}
      ${updateInfo.status === "available" && updateInfo.url ? btn("openRelease", "SquareArrowOutUpRight", "Buka halaman rilis", "primary") : ""}
    </div>
    <small>Pengecekan berjalan di native Android (dasbor tetap tanpa jaringan). Pemasangan dilakukan manual dari halaman rilis.</small>
  </div>`;
}

function showExportDialog() {
  showDialog(
    "Ekspor Backup",
    `<form id="backupExportForm">
      <p>Berkas berisi daftar akun (nama, email label, avatar), Skill Tim, dan pengaturan. Batas total berkas <b>5 MB</b> (maks. 50 akun, 100 Skill, avatar lokal &le; 128 KB/akun). <b>Sesi login dan cookie tidak ikut diekspor</b>; setelah pulihkan, login ulang tiap akun.</p>
      <label>Kata sandi enkripsi (disarankan, AES-GCM + PBKDF2 600.000 iterasi)
        <input type="password" name="password" autocomplete="new-password" maxlength="128" placeholder="Minimal 10 karakter (kosongkan jika tanpa sandi)">
      </label>
      <label>Ulangi kata sandi
        <input type="password" name="confirm" autocomplete="new-password" maxlength="128" placeholder="Ulangi kata sandi">
      </label>
      <small class="backup-warn">Jika kata sandi dikosongkan, berkas JSON disimpan <b>tanpa enkripsi</b> dan isinya dapat dibaca siapa pun yang memiliki berkas tersebut.</small>
      <label class="backup-check"><input type="checkbox" name="allowPlain"><span>Saya paham risikonya jika menyimpan tanpa kata sandi</span></label>
      <small class="error" role="alert"></small>
      <div class="row confirm">${btn("close", "", "Batal", "border")}<button class="primary">Simpan Berkas</button></div>
    </form>`,
  );
}

function showDecryptDialog(importId, errMsg = "") {
  backupSession = { kind: "decrypt", importId };
  showDialog(
    "Backup Terenkripsi",
    `<form id="backupDecryptForm" data-import-id="${escapeText(importId)}">
      <p>Berkas backup ini dilindungi enkripsi AES-GCM. Masukkan kata sandi untuk membukanya.</p>
      <label>Kata sandi backup
        <input type="password" name="password" required autocomplete="off" maxlength="128" placeholder="Masukkan kata sandi">
      </label>
      <small class="error" role="alert">${escapeText(errMsg)}</small>
      <div class="row confirm">${btn("backupCancel", "", "Batal", "border")}<button class="primary">Buka Backup</button></div>
    </form>`,
  );
}

function ruleLabel(key) {
  return (typeof categories === "object" && categories[key]) || key;
}

function showPreviewDialog(ev) {
  backupSession = { kind: "preview", importId: ev.importId, preview: ev };

  const detailedAccounts = Array.isArray(ev.accounts) ? ev.accounts : null;
  const fallbackNames = Array.isArray(ev.accountNames) ? ev.accountNames : [];
  const shownAccounts = detailedAccounts
    ? detailedAccounts.map((a) =>
        a.email
          ? escapeText(a.name) + " (" + escapeText(a.email) + ")"
          : escapeText(a.name),
      )
    : fallbackNames.map(escapeText);
  const extraAccounts = Math.max(
    0,
    (Number(ev.accountsCount) || 0) - shownAccounts.length,
  );
  const accountLine = shownAccounts.length
    ? shownAccounts.join(", ") +
      (extraAccounts > 0 ? " dan " + extraAccounts + " lainnya" : "")
    : "Tidak ada akun";

  const skillList = Array.isArray(ev.skillNames) ? ev.skillNames : [];
  const extraSkills = Math.max(
    0,
    (Number(ev.skillsCount) || 0) - skillList.length,
  );
  const skillLine = skillList.length
    ? skillList.map(escapeText).join(", ") +
      (extraSkills > 0 ? " dan " + extraSkills + " lainnya" : "")
    : "Tidak ada Skill";

  const s = isRecord(ev.settings) ? ev.settings : null;
  const settingsLine = s
    ? [
        s.name ? "Nama: " + escapeText(s.name) : "Nama: (kosong)",
        "Tema: " + (s.dark ? "Gelap" : "Terang"),
        "Tampilan: " + (s.view === "list" ? "Daftar" : "Grid"),
        "Panel: " + (s.panels === 4 ? "4" : "2"),
        "Notifikasi selesai: " + (s.notifyDone ? "Ya" : "Tidak"),
        "Cuplikan: " + (s.snippets ? "Ya" : "Tidak"),
      ].join(" · ")
    : "Mengikuti berkas (mode Ganti)";

  const fileRules = Array.isArray(ev.fileActiveRules)
    ? ev.fileActiveRules.filter((k) => BACKUP_LIMITS.allowedRules.includes(k))
    : [];
  const localActiveRules = BACKUP_LIMITS.allowedRules.filter(
    (k) => state.rules?.[k] === true,
  );
  let rulesChangeLine =
    "Semua aturan Auto Approve akan direset ke nonaktif (aman).";
  if (fileRules.length || localActiveRules.length) {
    const parts = [];
    if (fileRules.length) {
      parts.push(
        "aktif di berkas: " + fileRules.map((k) => escapeText(ruleLabel(k))).join(", "),
      );
    }
    if (localActiveRules.length) {
      parts.push(
        "aktif di perangkat: " +
          localActiveRules.map((k) => escapeText(ruleLabel(k))).join(", "),
      );
    }
    rulesChangeLine =
      "Aturan berubah → semua direset nonaktif (" + parts.join("; ") + ").";
  }

  showDialog(
    "Pulihkan Backup",
    `<form id="backupPreviewForm" data-import-id="${escapeText(ev.importId)}">
      <div class="backup-summary">
        <div><b>${Number(ev.accountsCount) || 0}</b> akun · <b>${Number(ev.skillsCount) || 0}</b> Skill${ev.avatarsCount ? " · <b>" + Number(ev.avatarsCount) + "</b> avatar" : ""}</div>
        <small><b>Akun:</b> ${accountLine}</small>
        <small><b>Skill:</b> ${skillLine}</small>
        <small><b>Pengaturan berkas:</b> ${settingsLine}</small>
        <small><b>Aturan Auto Approve:</b> ${rulesChangeLine}</small>
        <small><b>Status berkas:</b> ${ev.encrypted ? "Terenkripsi (AES-GCM)" : "Tanpa enkripsi"}${ev.exportedAt ? " · " + escapeText(ev.exportedAt) : ""}</small>
      </div>
      <small class="backup-warn"><b>Sesi login dan cookie tidak ikut ter-backup.</b> Setelah dipulihkan, login ulang di tiap akun Muse. <b>Auto Approve dan semua aturannya hasil impor selalu mati.</b></small>
      <fieldset class="backup-modes">
        <legend>Cara memulihkan</legend>
        <label class="backup-mode"><input type="radio" name="strategy" value="merge" checked><span><b>Gabung dengan data saat ini</b><small>Akun dan sesi login yang sudah ada di perangkat tetap utuh. Akun baru dari backup ditambahkan (duplikat dilewati).</small></span></label>
        <label class="backup-mode"><input type="radio" name="strategy" value="replace"><span><b>Ganti semua data lokal</b><small>Menghapus daftar akun, pengaturan, dan Skill saat ini di perangkat, lalu menggantinya dengan isi backup. Memerlukan konfirmasi native.</small></span></label>
      </fieldset>
      <small class="error" role="alert"></small>
      <div class="row confirm">${btn("backupCancel", "", "Batal", "border")}<button class="primary">Lanjutkan</button></div>
    </form>`,
  );
}

function showReplaceConfirmDialog(importId) {
  backupSession = { kind: "confirmReplace", importId };
  showDialog(
    "Ganti semua data lokal?",
    `<form id="backupReplaceConfirmForm" data-import-id="${escapeText(importId)}">
      <p>Semua akun, pengaturan, dan Skill yang saat ini ada di perangkat akan diganti dengan isi berkas backup. Sesi aktif akan ditutup dan profil lokal lama akan dijadwalkan untuk dihapus setelah konfirmasi native.</p>
      <p>Setelah pulihkan, kamu tetap harus login ulang di tiap akun Muse, dan Auto Approve serta semua aturannya dipastikan mati.</p>
      <div class="row confirm">${btn("backupCancel", "", "Batal", "border")}<button class="red">Ya, Ganti Semua</button></div>
    </form>`,
  );
}

function applyCommittedBackup(ev) {
  const prevState = JSON.stringify(state);
  const prevRecovery = recovery;
  const plan = applyBackupPlan(state, ev.data, ev.mode, ev.avatarMap || {});
  if (!plan.ok) {
    for (const f of Object.values(ev.avatarMap || {})) {
      if (isSafeAvatarName(f)) native({ mode: "dropAvatar", name: f });
    }
    notice(plan.error);
    return;
  }

  Object.assign(state, plan.nextState);
  state.autoApprove = false;
  state.rules = emptyResetRules();
  recovery = false;
  if (!save()) {
    Object.assign(state, JSON.parse(prevState));
    recovery = prevRecovery;
    for (const f of Object.values(ev.avatarMap || {})) {
      if (isSafeAvatarName(f)) native({ mode: "dropAvatar", name: f });
    }
    notice("Gagal menyimpan hasil pemulihan backup.");
    return;
  }

  // Clean up orphan avatars (e.g. skipped accounts during merge).
  for (const orphan of plan.orphanAvatars || []) {
    if (isSafeAvatarName(orphan)) native({ mode: "dropAvatar", name: orphan });
  }

  problem("restore", "");
  if (state.accounts.length <= MAX_ACCOUNTS) problem("accountLimit", "");
  if (Ruang.setAutoSession) Ruang.setAutoSession(false);
  native({ mode: "categories", enabled: [] });

  if (ev.mode === "replace") {
    pending.clear();
    liveTasks.clear();
    diagnoses.clear();
    notified.clear();
    draft = { text: "", recipients: [], token: "", files: [] };
    native({ mode: "clearFiles" });
    updatePending();
    Object.assign(work, { events: [], last: {}, sessions: {}, batches: [] });
    batches = [];
    stored(true);
    native({
      mode: "replaceProfiles",
      keys: plan.removedKeys,
      avatars: plan.removedAvatars,
    });
  }

  render();
  const skipped =
    plan.skippedAccounts > 0
      ? " (" + plan.skippedAccounts + " dilewati karena sudah ada)"
      : "";
  notice(
    "Backup dipulihkan: " +
      plan.addedAccounts +
      " akun" +
      skipped +
      ", " +
      plan.addedSkills +
      " Skill. Login ulang tiap akun; Auto Approve & aturan direset mati.",
  );
}

function clearUpdateTimeout() {
  if (updateTimeoutId != null) {
    clearTimeout(updateTimeoutId);
    updateTimeoutId = null;
  }
}

function backupAndUpdateAction(act, id) {
  switch (act) {
    case "checkUpdate":
      if (updateInfo.checking) return true;
      updateInfo = {
        ...updateInfo,
        checking: true,
        status: "checking",
        message: "Memeriksa versi terbaru di GitHub…",
      };
      clearUpdateTimeout();
      updateTimeoutId = setTimeout(() => {
        updateTimeoutId = null;
        if (!updateInfo.checking) return;
        updateInfo = {
          ...updateInfo,
          checking: false,
          status: "error",
          message:
            "Pemeriksaan update melebihi batas waktu (30 detik). Periksa koneksi lalu coba lagi.",
        };
        if (page === "settings" && !dialog.open) render();
        notice(updateInfo.message);
      }, UPDATE_JS_TIMEOUT_MS);
      if (page === "settings") render();
      native({ mode: "checkUpdate" });
      return true;
    case "openRelease":
      if (updateInfo.url)
        native({ mode: "openReleaseUrl", url: updateInfo.url });
      return true;
    case "backupExport":
      showExportDialog();
      return true;
    case "backupImport":
      native({ mode: "importBackup" });
      return true;
    case "backupCancel":
      backupSession = null;
      native({ mode: "cancelBackup" });
      return true;
    default:
      return false;
  }
}

function backupAndUpdateSubmit(form, data) {
  if (form.id === "backupExportForm") {
    const password = String(data.get("password") || "");
    const confirm = String(data.get("confirm") || "");
    const allowPlain = data.get("allowPlain") === "on";
    const err = form.querySelector(".error");
    if (password || confirm) {
      if (password.length < BACKUP_LIMITS.minPassword) {
        err.textContent =
          "Kata sandi minimal " + BACKUP_LIMITS.minPassword + " karakter.";
        return true;
      }
      if (password.length > BACKUP_LIMITS.maxPassword) {
        err.textContent =
          "Kata sandi maksimal " + BACKUP_LIMITS.maxPassword + " karakter.";
        return true;
      }
      if (/^\s+$/.test(password)) {
        err.textContent = "Kata sandi tidak boleh hanya berisi spasi.";
        return true;
      }
      if (password !== confirm) {
        err.textContent = "Konfirmasi kata sandi tidak cocok.";
        return true;
      }
    } else if (!allowPlain) {
      err.textContent =
        "Masukkan kata sandi enkripsi atau centang konfirmasi penyimpanan tanpa kata sandi.";
      return true;
    }
    const { payload, stats } = buildExportPayloadWithStats(state);
    dialog.close();
    notice(
      password
        ? "Mengenkripsi dan menyiapkan berkas backup…"
        : "Menyiapkan berkas backup tanpa enkripsi…",
    );
    native({ mode: "exportBackup", payload, password, meta: stats });
    return true;
  }
  if (form.id === "backupDecryptForm") {
    const importId = form.dataset.importId || "";
    const password = String(data.get("password") || "");
    const err = form.querySelector(".error");
    if (!password) {
      err.textContent = "Masukkan kata sandi backup.";
      return true;
    }
    if (password.length > BACKUP_LIMITS.maxPassword) {
      err.textContent =
        "Kata sandi maksimal " + BACKUP_LIMITS.maxPassword + " karakter.";
      return true;
    }
    err.textContent = "Membuka enkripsi…";
    form.querySelector("button.primary").disabled = true;
    native({ mode: "decryptBackup", importId, password });
    return true;
  }
  if (form.id === "backupPreviewForm") {
    const importId = form.dataset.importId || "";
    const strategy = data.get("strategy") === "replace" ? "replace" : "merge";
    if (strategy === "replace") {
      showReplaceConfirmDialog(importId);
      return true;
    }
    backupSession = null;
    dialog.close();
    native({ mode: "commitBackup", importId, strategy: "merge" });
    notice("Memulihkan backup…");
    return true;
  }
  if (form.id === "backupReplaceConfirmForm") {
    const importId = form.dataset.importId || "";
    backupSession = null;
    dialog.close();
    native({ mode: "commitBackup", importId, strategy: "replace" });
    notice("Memulihkan backup…");
    return true;
  }
  return false;
}

function handleFeature13Event(event) {
  switch (event.kind) {
    case "updateResult":
      clearUpdateTimeout();
      updateInfo = {
        checking: false,
        status: event.status || "error",
        current: event.current || appVersion,
        latest: event.latest || "",
        url: event.url || "",
        name: event.name || "",
        publishedAt: event.publishedAt || "",
        message: event.message || "",
      };
      if (page === "settings" && !dialog.open) render();
      if (event.status === "available") {
        if (!dialog.open) {
          showDialog(
            "Pembaruan tersedia",
            `<p>Ruang Muse <b>v${escapeText(updateInfo.latest)}</b> tersedia di GitHub Releases (versi terpasang: v${escapeText(updateInfo.current)}).</p>
            <p>Unduh dan pasang pembaruan secara manual dari halaman rilis resmi.</p>
            <div class="row confirm">${btn("close", "", "Tutup", "border")}${btn("openRelease", "SquareArrowOutUpRight", "Buka halaman rilis", "primary")}</div>`,
          );
        } else {
          notice("Ada versi baru: v" + updateInfo.latest);
        }
      } else if (event.status === "upToDate") {
        notice("Aplikasi sudah versi terbaru (v" + updateInfo.current + ").");
      } else {
        notice(updateInfo.message || "Gagal memeriksa update.");
      }
      return true;
    case "backupExported":
      notice(
        event.message ||
          (event.ok ? "Backup berhasil disimpan." : "Ekspor backup gagal."),
      );
      return true;
    case "backupNeedPassword":
      showDecryptDialog(event.importId, "");
      return true;
    case "backupPasswordError":
      showDecryptDialog(
        event.importId,
        event.message || "Kata sandi salah atau berkas backup rusak.",
      );
      return true;
    case "backupPreview":
      showPreviewDialog(event);
      return true;
    case "backupReadyApply":
      backupSession = null;
      applyCommittedBackup(event);
      return true;
    case "backupError":
      backupSession = null;
      if (dialog.open && $("#backupDecryptForm, #backupPreviewForm"))
        dialog.close();
      notice(event.message || "Gagal memproses berkas backup.");
      return true;
    default:
      return false;
  }
}

dialog.addEventListener("close", () => {
  if (backupSession) {
    backupSession = null;
    native({ mode: "cancelBackup" });
  }
});
