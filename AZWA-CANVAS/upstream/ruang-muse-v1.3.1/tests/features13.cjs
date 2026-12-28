// Tests for Ruang Muse 1.3 dashboard features + audit fixes:
// version 1.3, strict backup validation (bidi/Cf, email, rules reset), export stats & 10-char password,
// preview details (Skill/email/settings/rules), merge orphan avatar cleanup, empty-email dedupe,
// merge watched idMap (no silent auto-watch), replace flow, and update checker UI + JS timeout.
// Runs offline with intercepted local assets and a mocked Android bridge.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const assets = path.resolve(__dirname, "../app/src/main/assets");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
      viewport: { width: 360, height: 740 },
    });
    const unhandled = [];
    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (
        u.origin === "https://appassets.androidplatform.net" &&
        /^\/avatar-[0-9a-f-]{36}\.webp$/.test(u.pathname)
      ) {
        return route.fulfill({ path: path.join(assets, "assets/1.webp") });
      }
      if (
        u.origin === "https://appassets.androidplatform.net" &&
        /^\/(assets\/)?[\w-]+\.(html|js|css|svg|webp|woff2)$/.test(u.pathname)
      ) {
        return route.fulfill({ path: path.join(assets, u.pathname) });
      }
      unhandled.push(u.href);
      return route.abort();
    });

    const p = await context.newPage();
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));

    await p.addInitScript(() => {
      if (location.hostname !== "appassets.androidplatform.net") return;
      window.cmds = [];
      window.autoGrant = false;
      window.Ruang = {
        supported: () => true,
        screenshotsAllowed: () => false,
        setScreenshotsAllowed: () => true,
        notificationsAllowed: () => false,
        completionAllowed: () => false,
        autoSession: () => window.autoGrant,
        setAutoSession: (v) => {
          window.autoGrant = !!v;
        },
        read: () => localStorage.getItem("config") || "null",
        save: (s) => {
          localStorage.setItem("config", s);
          return true;
        },
        saveRemoving: (s) => {
          localStorage.setItem("config", s);
          return true;
        },
        readActivity: () => localStorage.getItem("work") || "null",
        writeActivity: (s) => {
          localStorage.setItem("work", s);
          return true;
        },
        history: () => "[]",
        command: (s) => window.cmds.push(JSON.parse(s)),
      };
    });

    await p.goto("https://appassets.androidplatform.net/index.html");

    // 1. Version fallback must be 1.3.1 and UI states effective 5 MB cap + login-session warning
    assert.equal(await p.evaluate(() => appVersion), "1.3.1");
    await p.evaluate(() => go("settings"));
    const settingsText = await p.locator("#content").innerText();
    assert.match(settingsText, /Ruang Muse 1\.3\.1/);
    assert.match(settingsText, /Sesi login dan cookie tidak ikut ter-backup/i);
    assert.match(settingsText, /5 MB/);

    // 2. Strict backup schema validation in JS (#14 rules reset, #21 bidi/Cf & email format)
    const validationResults = await p.evaluate(() => {
      const goodAvatar = "avatar-12345678-1234-1234-1234-123456789abc.webp";
      const base = () => ({
        settings: {
          name: "Yons",
          dark: true,
          view: "grid",
          panels: 4,
          notifyDone: true,
          snippets: false,
          autoApprove: true,
          rules: { weather: true, time: true, math: true },
        },
        accounts: [
          {
            id: 1,
            name: "Personal",
            email: "yons@example.com",
            pic: 2,
            photo: goodAvatar,
          },
          { id: 2, name: "Studio", email: "", pic: 3, photo: "" },
        ],
        watched: [1, 2],
        skills: [
          {
            name: "Riset",
            text: "Instruksi riset",
            from: 1,
            links: [2],
            revision: 2,
          },
        ],
      });

      const valid = validateBackupPayloadJS(base());
      const tooMany = base();
      tooMany.accounts = Array.from({ length: 51 }, (_, i) => ({
        id: i + 1,
        name: "A" + i,
        email: "",
        pic: 1,
        photo: "",
      }));
      const badAvatarTraversal = base();
      badAvatarTraversal.accounts[0].photo = "../secret.webp";
      const badAvatarExt = base();
      badAvatarExt.accounts[0].photo =
        "avatar-12345678-1234-1234-1234-123456789abc.png";
      const badRule = base();
      badRule.settings.rules = { payment: true };
      const dupEmail = base();
      dupEmail.accounts[1].email = "YONS@example.com";
      const longName = base();
      longName.accounts[0].name = "X".repeat(33);
      const nulSkill = base();
      nulSkill.skills[0].text = "hello\0world";
      const badWatched = base();
      badWatched.watched = [99];

      // #21: bidi/Cf in names & invalid email
      const bidiDisplay = base();
      bidiDisplay.settings.name = "Yons\u202e";
      const bidiAccount = base();
      bidiAccount.accounts[0].name = "Pers\u2066onal";
      const zwSkill = base();
      zwSkill.skills[0].name = "Ri\u200bset";
      const badEmail = base();
      badEmail.accounts[0].email = "bukan-email";
      const badEmailShortTld = base();
      badEmailShortTld.accounts[0].email = "a@b.c";

      return {
        validOk: valid.ok,
        validAutoApprove: valid.value?.settings.autoApprove,
        validRules: valid.value?.settings.rules,
        tooManyOk: validateBackupPayloadJS(tooMany).ok,
        traversalOk: validateBackupPayloadJS(badAvatarTraversal).ok,
        badExtOk: validateBackupPayloadJS(badAvatarExt).ok,
        badRuleOk: validateBackupPayloadJS(badRule).ok,
        dupEmailOk: validateBackupPayloadJS(dupEmail).ok,
        longNameOk: validateBackupPayloadJS(longName).ok,
        nulSkillOk: validateBackupPayloadJS(nulSkill).ok,
        badWatchedOk: validateBackupPayloadJS(badWatched).ok,
        bidiDisplayOk: validateBackupPayloadJS(bidiDisplay).ok,
        bidiAccountOk: validateBackupPayloadJS(bidiAccount).ok,
        zwSkillOk: validateBackupPayloadJS(zwSkill).ok,
        badEmailOk: validateBackupPayloadJS(badEmail).ok,
        badEmailShortTldOk: validateBackupPayloadJS(badEmailShortTld).ok,
      };
    });
    assert.deepEqual(validationResults, {
      validOk: true,
      validAutoApprove: false,
      validRules: { time: false, weather: false, math: false },
      tooManyOk: false,
      traversalOk: false,
      badExtOk: false,
      badRuleOk: false,
      dupEmailOk: false,
      longNameOk: false,
      nulSkillOk: false,
      badWatchedOk: false,
      bidiDisplayOk: false,
      bidiAccountOk: false,
      zwSkillOk: false,
      badEmailOk: false,
      badEmailShortTldOk: false,
    });

    // 3. Export truncation stats (#18)
    const truncStats = await p.evaluate(() => {
      const fakeState = {
        name: "X".repeat(40),
        dark: false,
        view: "grid",
        panels: 2,
        notifyDone: false,
        snippets: false,
        rules: {},
        accounts: Array.from({ length: 53 }, (_, i) => ({
          id: i + 1,
          name: i === 0 ? "N".repeat(40) : "Akun " + (i + 1),
          email: "",
          pic: 1,
          photo: "",
        })),
        watched: [1, 2, 3, 4, 5],
        skills: Array.from({ length: 102 }, (_, i) => ({
          name: "Skill " + i,
          text: "Isi " + i,
          from: 0,
          links: [],
          revision: 1,
        })),
      };
      const res = buildExportPayloadWithStats(fakeState);
      return {
        accLen: res.payload.accounts.length,
        skillLen: res.payload.skills.length,
        stats: res.stats,
      };
    });
    assert.equal(truncStats.accLen, 50);
    assert.equal(truncStats.skillLen, 100);
    assert.deepEqual(truncStats.stats, {
      droppedAccounts: 3,
      droppedSkills: 2,
      droppedWatched: 1,
      truncatedFields: 2,
    });

    // 4. Export dialog flow (#15 min 10 chars, reject all spaces, #18 meta sent)
    await p.evaluate(() => {
      state.name = "Tester";
      state.accounts.push({
        id: 1,
        key: crypto.randomUUID(),
        name: "Akun Awal",
        email: "awal@example.com",
        pic: 1,
        photo: "",
        active: false,
        time: Date.now(),
      });
      state.next = 2;
      state.watched = [1];
      state.rules = { weather: true };
      save();
      go("settings");
    });

    await p.locator('[data-act="backupExport"]').click();
    assert.match(
      await p.locator("dialog").innerText(),
      /Sesi login dan cookie tidak ikut diekspor/i,
    );
    assert.match(await p.locator("dialog").innerText(), /5 MB/);
    // Submitting empty password without confirmation checkbox must fail
    await p.locator("#backupExportForm button.primary").click();
    assert.match(
      await p.locator("#backupExportForm .error").innerText(),
      /kata sandi|konfirmasi/i,
    );
    // 9-character password rejected (minimum is now 10)
    await p.fill('#backupExportForm [name="password"]', "123456789");
    await p.fill('#backupExportForm [name="confirm"]', "123456789");
    await p.locator("#backupExportForm button.primary").click();
    assert.match(
      await p.locator("#backupExportForm .error").innerText(),
      /minimal 10/i,
    );
    // 10 spaces rejected
    await p.fill('#backupExportForm [name="password"]', "          ");
    await p.fill('#backupExportForm [name="confirm"]', "          ");
    await p.locator("#backupExportForm button.primary").click();
    assert.match(
      await p.locator("#backupExportForm .error").innerText(),
      /spasi/i,
    );
    // Mismatched password rejected
    await p.fill('#backupExportForm [name="password"]', "rahasia12345");
    await p.fill('#backupExportForm [name="confirm"]', "berbeda12345");
    await p.locator("#backupExportForm button.primary").click();
    assert.match(
      await p.locator("#backupExportForm .error").innerText(),
      /tidak cocok/i,
    );
    // Matching >=10-char password succeeds and sends exportBackup command + meta
    await p.fill('#backupExportForm [name="confirm"]', "rahasia12345");
    await p.locator("#backupExportForm button.primary").click();
    const expCmd = await p.evaluate(() =>
      cmds.findLast((c) => c.mode === "exportBackup"),
    );
    assert.equal(expCmd.password, "rahasia12345");
    assert.equal(expCmd.payload.settings.autoApprove, false);
    assert.equal(expCmd.payload.accounts.length, 1);
    assert.deepEqual(expCmd.meta, {
      droppedAccounts: 0,
      droppedSkills: 0,
      droppedWatched: 0,
      truncatedFields: 0,
    });

    // Plaintext export allowed after explicit warning checkbox
    await p.locator('[data-act="backupExport"]').click();
    await p.check('#backupExportForm [name="allowPlain"]');
    await p.locator("#backupExportForm button.primary").click();
    const plainCmd = await p.evaluate(() =>
      cmds.findLast((c) => c.mode === "exportBackup"),
    );
    assert.equal(plainCmd.password, "");

    // 5. Encrypted import flow + preview content (#14: Skill, email, settings, rules shown)
    await p.locator('[data-act="backupImport"]').click();
    assert.equal(
      await p.evaluate(() => cmds.at(-1).mode),
      "importBackup",
    );
    await p.evaluate(() =>
      hubEvent({ kind: "backupNeedPassword", importId: "imp-1" }),
    );
    await p.fill('#backupDecryptForm [name="password"]', "salah");
    await p.locator("#backupDecryptForm button.primary").click();
    assert.deepEqual(
      await p.evaluate(() => cmds.at(-1)),
      { mode: "decryptBackup", importId: "imp-1", password: "salah" },
    );
    await p.evaluate(() =>
      hubEvent({
        kind: "backupPasswordError",
        importId: "imp-1",
        message: "Kata sandi salah atau berkas backup rusak.",
      }),
    );
    assert.match(
      await p.locator("#backupDecryptForm .error").innerText(),
      /Kata sandi salah/i,
    );

    // Decrypt succeeds -> preview dialog MUST display account email, Skill name, settings, and rules reset
    await p.evaluate(() =>
      hubEvent({
        kind: "backupPreview",
        importId: "imp-1",
        encrypted: true,
        exportedAt: "2026-12-27T14:00:00Z",
        accountsCount: 2,
        skillsCount: 1,
        avatarsCount: 1,
        accountNames: ["Duplikat Email", "Akun Baru"],
        accounts: [
          { name: "Duplikat Email", email: "awal@example.com" },
          { name: "Akun Baru", email: "baru@example.com" },
        ],
        skillNames: ["Skill Riset Audit"],
        settings: {
          name: "BackupOwner",
          dark: true,
          view: "list",
          panels: 4,
          notifyDone: true,
          snippets: false,
        },
        fileActiveRules: ["time", "weather"],
      }),
    );
    const previewText = await p.locator("dialog").innerText();
    assert.match(previewText, /awal@example\.com/);
    assert.match(previewText, /baru@example\.com/);
    assert.match(previewText, /Skill Riset Audit/);
    assert.match(previewText, /Tema: Gelap/);
    assert.match(previewText, /Tampilan: Daftar/);
    assert.match(previewText, /direset nonaktif/i);
    assert.match(previewText, /Cek waktu saat ini/);
    assert.match(previewText, /Cek cuaca/);
    await p.locator('[data-act="backupCancel"]').click();
    assert.equal(
      await p.evaluate(() => cmds.at(-1).mode),
      "cancelBackup",
    );

    // 6. Merge import (#14 rules reset, #16 orphan avatar cleanup + empty-email dedupe, #17 watched via idMap)
    const skippedAvatarOrig = "avatar-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp";
    const skippedAvatarMapped = "avatar-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.webp";
    const keptAvatarOrig = "avatar-cccccccc-cccc-cccc-cccc-cccccccccccc.webp";
    const keptAvatarMapped = "avatar-dddddddd-dddd-dddd-dddd-dddddddddddd.webp";
    const keptAvatarReimportMapped =
      "avatar-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee.webp";

    const existingKey = await p.evaluate(() => {
      state.autoApprove = true;
      state.rules = { weather: true, time: true, math: false };
      Ruang.setAutoSession(true);
      cmds.length = 0;
      return state.accounts[0].key;
    });
    await p.evaluate(
      ([sOrig, sMap, kOrig, kMap]) =>
        hubEvent({
          kind: "backupReadyApply",
          mode: "merge",
          avatarMap: { [sOrig]: sMap, [kOrig]: kMap },
          data: {
            settings: {
              name: "BackupName",
              dark: true,
              view: "list",
              panels: 4,
              notifyDone: true,
              snippets: true,
              autoApprove: true,
              rules: { time: true, weather: true, math: true },
            },
            accounts: [
              {
                id: 10,
                name: "Duplikat Email",
                email: "AWAL@example.com",
                pic: 4,
                photo: sOrig,
              },
              {
                id: 11,
                name: "Akun Baru",
                email: "baru@example.com",
                pic: 5,
                photo: "",
              },
              {
                id: 12,
                name: "Tanpa Email",
                email: "",
                pic: 2,
                photo: kOrig,
              },
            ],
            // Only id 11 is watched; id 12 MUST NOT be silently auto-watched (#17)!
            watched: [11],
            skills: [
              {
                name: "Skill Backup",
                text: "Instruksi backup",
                from: 11,
                links: [12],
                revision: 1,
              },
            ],
          },
        }),
      [skippedAvatarOrig, skippedAvatarMapped, keptAvatarOrig, keptAvatarMapped],
    );
    const afterMerge = await p.evaluate(() => ({
      count: state.accounts.length,
      firstKey: state.accounts[0].key,
      names: state.accounts.map((a) => a.name),
      watched: state.watched,
      autoApprove: state.autoApprove,
      rules: state.rules,
      autoGrant: window.autoGrant,
      lastCategories: cmds.findLast((c) => c.mode === "categories")?.enabled,
      droppedAvatars: cmds
        .filter((c) => c.mode === "dropAvatar")
        .map((c) => c.name),
      hasSkill: state.skills.some((s) => s.name === "Skill Backup"),
    }));
    assert.equal(afterMerge.count, 3);
    assert.equal(afterMerge.firstKey, existingKey);
    assert.deepEqual(afterMerge.names, ["Akun Awal", "Akun Baru", "Tanpa Email"]);
    // Existing watched [1] + mapped watched [2] (Akun Baru), NOT [3] (Tanpa Email)!
    assert.deepEqual(afterMerge.watched, [1, 2]);
    assert.equal(afterMerge.autoApprove, false);
    assert.deepEqual(afterMerge.rules, { time: false, weather: false, math: false });
    assert.equal(afterMerge.autoGrant, false);
    assert.deepEqual(afterMerge.lastCategories, []);
    // Skipped account's mapped avatar MUST be dropped as orphan (#16), kept avatar MUST NOT be dropped
    assert.deepEqual(afterMerge.droppedAvatars, [skippedAvatarMapped]);
    assert.equal(afterMerge.hasSkill, true);

    // Re-importing the exact same backup in merge mode MUST dedupe empty-email account (name+photo) (#16)
    // and drop its newly re-encoded orphan avatar without duplicating the account or modifying watched!
    await p.evaluate(() => {
      cmds.length = 0;
    });
    await p.evaluate(
      ([kOrig, kMap2]) =>
        hubEvent({
          kind: "backupReadyApply",
          mode: "merge",
          avatarMap: { [kOrig]: kMap2 },
          data: {
            settings: {
              name: "BackupName",
              dark: false,
              view: "grid",
              panels: 2,
              notifyDone: false,
              snippets: false,
              autoApprove: false,
              rules: {},
            },
            accounts: [
              {
                id: 12,
                name: "Tanpa Email",
                email: "",
                pic: 2,
                photo: kOrig,
              },
            ],
            watched: [],
            skills: [],
          },
        }),
      [keptAvatarOrig, keptAvatarReimportMapped],
    );
    const afterReimport = await p.evaluate(() => ({
      count: state.accounts.length,
      watched: state.watched,
      droppedAvatars: cmds
        .filter((c) => c.mode === "dropAvatar")
        .map((c) => c.name),
    }));
    assert.equal(afterReimport.count, 3, "empty-email account must not duplicate on re-import");
    assert.deepEqual(afterReimport.watched, [1, 2], "empty payload.watched must not auto-watch");
    assert.deepEqual(afterReimport.droppedAvatars, [keptAvatarReimportMapped], "orphan avatar cleaned on re-import dedupe");

    // 7. Replace import: requires second confirmation dialog, resets ALL rules to false (#14),
    // schedules old profiles for removal, maps avatar, and disables Auto Approve.
    const prevKeys = await p.evaluate(() => {
      state.autoApprove = true;
      state.rules = { time: true, weather: true, math: true };
      Ruang.setAutoSession(true);
      cmds.length = 0;
      return state.accounts.map((a) => a.key);
    });
    await p.evaluate(() =>
      hubEvent({
        kind: "backupPreview",
        importId: "imp-replace",
        encrypted: true,
        accountsCount: 1,
        skillsCount: 1,
        avatarsCount: 1,
        accountNames: ["Profil Ganti"],
        accounts: [{ name: "Profil Ganti", email: "ganti@example.com" }],
        skillNames: ["Skill Ganti"],
        settings: { name: "Pengguna Baru", dark: false, view: "grid", panels: 2, notifyDone: false, snippets: false },
        fileActiveRules: ["math"],
      }),
    );
    await p.check('#backupPreviewForm input[value="replace"]');
    await p.locator("#backupPreviewForm button.primary").click();
    assert.match(
      await p.locator("dialog h2").innerText(),
      /Ganti semua data lokal/i,
    );
    assert.equal(
      await p.evaluate(() => cmds.some((c) => c.mode === "cancelBackup")),
      false,
    );
    await p.locator("#backupReplaceConfirmForm button.red").click();
    assert.deepEqual(
      await p.evaluate(() => cmds.at(-1)),
      { mode: "commitBackup", importId: "imp-replace", strategy: "replace" },
    );
    const oldPhoto = "avatar-11111111-1111-1111-1111-111111111111.webp";
    const newPhoto = "avatar-22222222-2222-2222-2222-222222222222.webp";
    await p.evaluate(
      ([op, np]) =>
        hubEvent({
          kind: "backupReadyApply",
          mode: "replace",
          avatarMap: { [op]: np },
          data: {
            settings: {
              name: "Pengguna Baru",
              dark: false,
              view: "grid",
              panels: 2,
              notifyDone: false,
              snippets: false,
              autoApprove: true,
              rules: { math: true, weather: true, time: true },
            },
            accounts: [
              {
                id: 5,
                name: "Profil Ganti",
                email: "ganti@example.com",
                pic: 2,
                photo: op,
              },
            ],
            watched: [5],
            skills: [
              {
                name: "Skill Ganti",
                text: "Isi baru",
                from: 5,
                links: [],
                revision: 3,
              },
            ],
          },
        }),
      [oldPhoto, newPhoto],
    );
    const afterReplace = await p.evaluate(() => ({
      name: state.name,
      accounts: state.accounts,
      autoApprove: state.autoApprove,
      rules: state.rules,
      autoGrant: window.autoGrant,
      replaceCmd: cmds.findLast((c) => c.mode === "replaceProfiles"),
    }));
    assert.equal(afterReplace.name, "Pengguna Baru");
    assert.equal(afterReplace.accounts.length, 1);
    assert.equal(afterReplace.accounts[0].name, "Profil Ganti");
    assert.equal(afterReplace.accounts[0].photo, newPhoto);
    assert(!prevKeys.includes(afterReplace.accounts[0].key));
    assert.equal(afterReplace.autoApprove, false);
    assert.deepEqual(afterReplace.rules, { time: false, weather: false, math: false });
    assert.equal(afterReplace.autoGrant, false);
    assert.deepEqual(afterReplace.replaceCmd.keys, prevKeys);

    // 8. Update checker UI + JS timeout guard (#10)
    await p.evaluate(() => go("settings"));
    // Test JS timeout resets stuck checking state (using fast simulated setTimeout callback capture)
    const jsTimeoutReset = await p.evaluate(() => {
      let scheduledFn = null;
      let scheduledMs = 0;
      const origSet = window.setTimeout;
      window.setTimeout = (fn, ms) => {
        if (ms === UPDATE_JS_TIMEOUT_MS) {
          scheduledFn = fn;
          scheduledMs = ms;
          return 999999;
        }
        return origSet(fn, ms);
      };
      try {
        backupAndUpdateAction("checkUpdate");
        const whileChecking = {
          checking: updateInfo.checking,
          status: updateInfo.status,
          ms: scheduledMs,
        };
        scheduledFn();
        return {
          whileChecking,
          afterTimeout: {
            checking: updateInfo.checking,
            status: updateInfo.status,
            message: updateInfo.message,
          },
        };
      } finally {
        window.setTimeout = origSet;
      }
    });
    assert.equal(jsTimeoutReset.whileChecking.checking, true);
    assert.equal(jsTimeoutReset.whileChecking.status, "checking");
    assert.equal(jsTimeoutReset.whileChecking.ms, 30000);
    assert.equal(jsTimeoutReset.afterTimeout.checking, false);
    assert.equal(jsTimeoutReset.afterTimeout.status, "error");
    assert.match(jsTimeoutReset.afterTimeout.message, /batas waktu/i);

    await p.locator('[data-act="checkUpdate"]').click();
    assert.equal(
      await p.evaluate(() => cmds.at(-1).mode),
      "checkUpdate",
    );
    await p.evaluate(() =>
      hubEvent({
        kind: "updateResult",
        status: "upToDate",
        current: "1.3",
        latest: "1.3",
        url: "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.3",
      }),
    );
    assert.match(await p.locator("#content").innerText(), /sudah versi terbaru/i);
    assert.equal(await p.locator('[data-act="openRelease"]').count(), 0);

    await p.locator('[data-act="checkUpdate"]').click();
    await p.evaluate(() =>
      hubEvent({
        kind: "updateResult",
        status: "error",
        current: "1.3",
        message: "Tidak dapat terhubung ke GitHub. Periksa koneksi internet.",
      }),
    );
    assert.match(
      await p.locator("#content").innerText(),
      /Tidak dapat terhubung ke GitHub/i,
    );

    await p.locator('[data-act="checkUpdate"]').click();
    await p.evaluate(() =>
      hubEvent({
        kind: "updateResult",
        status: "available",
        current: "1.3",
        latest: "1.4.0",
        url: "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.4.0",
      }),
    );
    assert.match(await p.locator("dialog").innerText(), /1\.4\.0/);
    await p.locator('dialog [data-act="openRelease"]').click();
    assert.deepEqual(
      await p.evaluate(() => cmds.at(-1)),
      {
        mode: "openReleaseUrl",
        url: "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.4.0",
      },
    );

    // Verify zero overflow on narrow 320px viewport with update button visible
    await p.setViewportSize({ width: 320, height: 720 });
    assert(
      await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      "settings overflow at 320px",
    );

    assert.deepEqual(errors, []);
    assert.deepEqual(unhandled, []);
    console.log(
      "PASS Ruang Muse 1.3.1 + Audit Fixes: version 1.3.1, backup schema (bidi/email/rules reset), export stats & 10-char password, rich preview, orphan avatar cleanup, empty-email dedupe, merge watched idMap, replace flow, update checker UI & 30s timeout, offline isolation",
    );
  } finally {
    await browser.close();
  }
})();
