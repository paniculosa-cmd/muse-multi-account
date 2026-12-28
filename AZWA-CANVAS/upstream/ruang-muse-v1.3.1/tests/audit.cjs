// Pemeriksaan fungsional lokal Ruang Muse 1.2. Semua halaman dicegat.
// Tidak ada data akun nyata, jaringan, login, atau pengiriman ke layanan.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const dir = path.join(root, "app/src/main/assets");
const adapter = fs.readFileSync(path.join(dir, "muse.js"), "utf8");
const results = [];
const check = (id, expected, observed, desc) => {
  const ok = JSON.stringify(expected) === JSON.stringify(observed);
  results.push({ id, desc, expected, observed, ok });
  console.log(
    id,
    ok ? "LULUS" : "TIDAK SESUAI",
    desc,
    JSON.stringify(observed),
  );
};
const template = `<!doctype html><meta charset="utf-8">
<main data-account-id="local" data-conversation="A"><section id="messages"><p data-message-role="user" data-message-id="41">Pesan lama A</p></section>
<form><input type="file" multiple><div id="preview"></div><textarea placeholder="Kirim pesan"></textarea><button type="button" aria-label="Kirim pesan">Kirim</button></form></main>`;
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
      viewport: { width: 390, height: 800 },
    });
    const errors = [],
      unhandled = [];
    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (
        u.origin === "https://appassets.androidplatform.net" &&
        /^\/(assets\/)?[\w-]+\.(html|js|css|svg|webp|woff2)$/.test(u.pathname)
      )
        return route.fulfill({ path: path.join(dir, u.pathname) });
      if (u.origin === "https://muse.ai" && u.pathname === "/chat/a")
        return route.fulfill({ contentType: "text/html", body: template });
      unhandled.push(u.pathname);
      return route.abort();
    });
    const chat = await context.newPage(),
      dashboard = await context.newPage();
    for (const p of [chat, dashboard]) {
      p.setDefaultTimeout(5000);
      p.on("pageerror", (e) => errors.push(e.message));
    }
    let bridge;
    async function reset() {
      bridge = {
        slot: "__rm_" + crypto.randomBytes(16).toString("hex"),
        probe: crypto.randomBytes(16).toString("hex"),
        proof: crypto.randomBytes(16).toString("hex"),
        nonce: crypto.randomBytes(32).toString("hex"),
      };
      await chat.goto("https://muse.ai/chat/a");
      await chat.evaluate(() => {
        const input = document.querySelector("input");
        input.addEventListener("change", () => {
          document.querySelector("#preview").textContent = Array.from(
            input.files,
            (f) => f.name,
          ).join(", ");
        });
        window.taps = [];
        document.querySelector("button").addEventListener("click", (event) => {
          event.preventDefault();
          taps.push({
            conversation: document.querySelector("main").dataset.conversation,
            files: Array.from(input.files, (f) => f.name),
            sizes: Array.from(input.files, (f) => f.size),
          });
        });
      });
      const installed = await chat.evaluate(
        `((init)=>init(${JSON.stringify(bridge.slot)},${JSON.stringify(bridge.probe)},${JSON.stringify(bridge.proof)},${JSON.stringify(bridge.nonce)}))(\n${adapter}\n)`,
      );
      assert.equal(installed, true);
    }
    const op = (op, params = {}) =>
      chat.evaluate(
        ([slot, req]) => window[slot](req),
        [bridge.slot, { id: "job", op, nonce: bridge.nonce, ...params }],
      );
    const msg = "Susun jadwal";
    async function start(file = false) {
      await reset();
      assert.equal(
        await op("prepare", { ticket: (await op("inspect")).ticket }),
        "ok",
      );
      if (file)
        assert.equal(
          await op("chunk", {
            bytes: "YWJj",
            mime: "text/plain",
            name: "A.txt",
          }),
          "ok",
        );
      assert.equal(await op("fill", { text: msg }), "ok");
    }
    const taps = () => chat.evaluate(() => taps);
    // Masing-masing kasus memakai dokumen baru agar tidak ada sesi yang tertukar.
    for (const mode of ["tetap", "tambah", "ganti", "hapus"]) {
      await start(true);
      assert.equal(await op("send"), "wait");
      if (mode !== "tetap")
        await chat.evaluate((mode) => {
          const input = document.querySelector("input"),
            d = new DataTransfer();
          if (mode === "tambah") {
            d.items.add(input.files[0]);
            d.items.add(new File(["kedua"], "B.txt", { type: "text/plain" }));
          } else if (mode === "ganti")
            d.items.add(
              new File(["pengganti"], "A.txt", { type: "text/plain" }),
            );
          input.files = d.files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }, mode);
      await chat.waitForTimeout(1700);
      const res = await op("send"),
        clicks = await taps();
      if (mode === "tetap")
        check(
          "K1",
          [{ conversation: "A", files: ["A.txt"], sizes: [3] }],
          clicks,
          "Lampiran disetujui tetap sama",
        );
      else
        check(
          "01-" + mode,
          [],
          clicks,
          "Tidak boleh klik jika daftar berubah (" + mode + "), hasil " + res,
        );
    }
    const changeChat = async (changeUrl) =>
      chat.evaluate((changeUrl) => {
        document.querySelector("main").dataset.conversation = "B";
        document.querySelector("#messages").innerHTML =
          '<p data-message-role="user" data-message-id="66">Pesan lain di B</p>';
        if (changeUrl) history.pushState({}, "", "/chat/b");
      }, changeUrl);
    for (const changed of [true, false]) {
      await start();
      await changeChat(changed);
      const res = await op("send");
      check(
        changed ? "K2" : "02a",
        [],
        await taps(),
        "Pindah percakapan sebelum klik, URL " +
          (changed ? "berubah" : "tetap") +
          ", hasil " +
          res,
      );
    }
    // Simulasi penyimpanan lokal Android, tanpa menjalankan perintah pada WebView asli.
    await dashboard.addInitScript(() => {
      if (location.hostname !== "appassets.androidplatform.net") return;
      window.commands = [];
      window.writes = [];
      window.Ruang = {
        supported: () => true,
        notificationsAllowed: () => false,
        completionAllowed: () => false,
        screenshotsAllowed: () => false,
        read: () => localStorage.config || "null",
        readActivity: () => localStorage.work || "null",
        history: () => "[]",
        save: (s) => {
          writes.push(s.length);
          if (s.length > 2000000) return false;
          localStorage.config = s;
          return true;
        },
        writeActivity: (s) => {
          if (s.length <= 2500000) localStorage.work = s;
        },
        command: (s) => {
          const cmd = JSON.parse(s);
          commands.push(cmd);
          if (cmd.mode === "inspect")
            for (const entry of cmd.accounts)
              hubEvent({
                kind: "inspection",
                key: entry.key,
                review: cmd.review,
                data: {
                  ticket: crypto.randomUUID(),
                  account: "account",
                  thread: "thread",
                },
              });
        },
      };
    });
    await dashboard.goto("https://appassets.androidplatform.net/index.html");
    // Masukkan dua nama yang sama dengan email lokal berbeda lewat formulir asli.
    const rows = await dashboard.evaluate(() => {
      for (let i = 1; i <= 2; i++) {
        edit();
        const form = document.querySelector("#edit");
        form.elements.name.value = "Studio";
        form.elements.email.value = "studio" + i + "@example.invalid";
        form.requestSubmit();
      }
      return state.accounts.map(({ id, key, email }) => ({ id, key, email }));
    });
    assert.equal(rows.length, 2);
    await dashboard.evaluate(() =>
      refreshSessions(state.accounts.map((a) => a.key)),
    );
    const previews = await dashboard.evaluate(() => {
      go("broadcast");
      const titles = [];
      for (const id of [1, 2]) {
        const form = document.querySelector("#broadcast");
        const area = form.querySelector("textarea");
        area.value = "Contoh saja";
        area.dispatchEvent(new Event("input", { bubbles: true }));
        const input = form.querySelector('[name=dest][value="' + id + '"]');
        input.click();
        form.requestSubmit();
        titles.push(dialog.querySelector("p").innerText);
        dialog.querySelector("[data-act=cancelSend]").click();
        input.click();
      }
      return titles;
    });
    check(
      "02b",
      true,
      previews[0] !== previews[1],
      "Dua penerima lokal berbeda dapat dibedakan saat tinjauan " +
        previews.join(" / "),
    );
    const saved = async (s) =>
      dashboard.evaluate((s) => {
        hubEvent({ kind: "snapshot", key: state.accounts[0].key, data: s });
        const work = JSON.parse(Ruang.readActivity());
        return [
          work.events.some((x) => x.text === s.task && x.status === "sent"),
          work.last[state.accounts[0].key]?.detail === s.task,
        ];
      }, s);
    for (const [key, txt, id] of [
      ["Enter", "Draf pertama", "03a"],
      ["click", "Draf validasi", "03b"],
      ["Shift+Enter", "Draf kontrol", "K4"],
    ]) {
      await reset();
      await chat.fill("textarea", txt);
      if (key === "click") await chat.click("button");
      else await chat.press("textarea", key);
      const snapshot = await op("snapshot", { enabled: [] });
      const unchanged = await chat.inputValue("textarea");
      const n = await chat.locator('[data-message-role="user"]').count();
      assert.equal(n, 1);
      assert(unchanged.startsWith(txt));
      const [log, detail] = await saved(snapshot);
      check(
        id,
        { log: false, detail: false },
        { log, detail },
        key +
          " tanpa pesan baru, status " +
          (snapshot.state || "kosong") +
          ", klik " +
          (await taps()).length,
      );
    }
    // Status dikembalikan oleh tiruan Android. Tidak ada pemanggilan pengiriman ke luar.
    const count = 3156;
    const commandText = "Laporan percobaan " + "x".repeat(count - 18);
    assert.equal(commandText.length, 3156);
    const historyAfter = await dashboard.evaluate((text) => {
      go("broadcast");
      const area = document.querySelector("#broadcastText");
      area.value = text;
      area.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("[data-all]").click();
      document.querySelector("#broadcast").requestSubmit();
      document.querySelector("[data-act=dispatch]").click();
      const batch = commands.findLast((c) => c.mode === "deliver");
      if (!batch || batch.accounts.length !== 2 || batch.text !== text)
        throw new Error("Pembuatan data Broadcast gagal");
      for (const [i, a] of batch.accounts.entries())
        hubEvent({
          kind: "delivery",
          batch: batch.batch,
          key: a.key,
          status: i === 0 ? "blocked" : "confirmed",
        });
      document.querySelector("[data-act=deleteHistory]").click();
      document.querySelector("[data-act=confirmHistory]").click();
      return JSON.parse(Ruang.readActivity()).batches.length;
    }, commandText);
    assert.equal(historyAfter, 0);
    await dashboard.reload();
    const history = await dashboard.evaluate((text) => {
      const copy = JSON.parse(Ruang.readActivity());
      return state.accounts.map((a) => {
        showTask(a);
        const visible = dialog.querySelector(".task-detail p").textContent;
        dialog.close();
        return {
          batches: copy.batches.length,
          fullText: visible === text,
          detailLength: visible.length,
          logLength: copy.events.find((e) => e.key === a.key).text.length,
        };
      });
    }, commandText);
    for (const [i, row] of history.entries())
      check(
        "04-" + (i ? "confirmed" : "blocked"),
        false,
        row.fullText,
        "Teks lengkap masih ada pada kartu setelah hapus dan muat ulang? " +
          JSON.stringify(row),
      );
    for (const mode of ["sesuai", "sebagian", "pindah", "lama", "berbeda"]) {
      await reset();
      if (mode === "lama")
        await chat.evaluate(
          (t) => (document.querySelector("#messages p").textContent = t),
          msg,
        );
      assert.equal(
        await op("prepare", { ticket: (await op("inspect")).ticket }),
        "ok",
      );
      assert.equal(await op("fill", { text: msg }), "ok");
      assert.equal(await op("send"), "clicked");
      if (mode === "pindah") await changeChat(true);
      await chat.evaluate(
        ([mode, t]) => {
          const messages = document.querySelector("#messages");
          if (mode === "lama") {
            messages.firstChild.replaceWith(
              messages.firstChild.cloneNode(true),
            );
            return;
          }
          const el = document.createElement("p");
          el.dataset.messageRole = "user";
          el.dataset.messageId = "84";
          el.textContent =
            mode === "sebagian"
              ? "Jangan " + t + " hari ini"
              : mode === "berbeda"
                ? "Tugas lain"
                : t;
          messages.append(el);
        },
        [mode, msg],
      );
      const status = await op("verify");
      check(
        mode === "sesuai" ? "K3" : mode === "berbeda" ? "K5" : "05-" + mode,
        mode === "sesuai",
        status === "confirmed",
        "Status konfirmasi untuk " + mode + " = " + status,
      );
    }
    await dashboard.evaluate(() => {
      state.skills = Array.from({ length: 57 }, (_, i) => ({
        name: "S" + i,
        text: "a".repeat(35000),
        from: 0,
        links: [],
        revision: 1,
      }));
      state.autoApprove = true;
      state.rules = { weather: true };
      if (!save()) throw new Error("Konfigurasi awal terlalu besar");
    });
    await dashboard.reload();
    const skill = await dashboard.evaluate(() => {
      const before = Ruang.read().length;
      const last = () =>
        commands.findLast((c) => c.mode === "categories").enabled;
      if (last().length) throw new Error("Izin aktif saat aplikasi dimulai");
      go("approval");
      document.querySelector("[data-act=auto]").click();
      const initial = last();
      writes.length = 0;
      editSkill(-1);
      const form = document.querySelector("#skill");
      form.elements.name.value = "Skill tambahan";
      form.elements.text.value = "b".repeat(35000);
      form.requestSubmit();
      const inMemory = state.skills.length,
        disk = JSON.parse(Ruang.read()).skills.length;
      const warning = document.querySelector("#notice").textContent;
      go("approval");
      Ruang.save = () => false;
      document.querySelector("[data-act=auto]").click();
      return {
        before,
        initial,
        inMemory,
        disk,
        warning,
        after: writes[0],
        effective: last(),
        disableWarning: document.querySelector("#notice").textContent,
      };
    });
    assert.deepEqual(skill.initial, ["weather"]);
    assert.deepEqual(skill.effective, []);
    assert(skill.before <= 2000000 && skill.after > 2000000);
    check(
      "06a",
      skill.disk,
      skill.inMemory,
      "Jumlah Skill dalam memori seharusnya sama dengan yang disimpan",
    );
    await dashboard.reload();
    const after = await dashboard.evaluate(
      () => commands.findLast((c) => c.mode === "categories").enabled,
    );
    check(
      "06b",
      [],
      after,
      "Kategori aktif setelah dinonaktifkan saat gagal simpan lalu dimuat ulang",
    );
    // The failed edit must now roll back, so 06b already left the switch off.
    // Explicitly establish an enabled starting state for the disable control.
    await dashboard.evaluate(() => {
      go("approval");
      if (!state.autoApprove) document.querySelector("[data-act=auto]").click();
      if (!state.autoApprove) throw new Error("K6 tidak dapat diaktifkan");
      document.querySelector("[data-act=auto]").click();
    });
    await dashboard.reload();
    check(
      "K6",
      [],
      await dashboard.evaluate(
        () => commands.findLast((c) => c.mode === "categories").enabled,
      ),
      "Matikan Auto Approve saat ukuran data valid, lalu muat ulang",
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(unhandled, []);
    const output = {
      chromium: browser.version(),
      node: process.version,
      playwright: require("playwright/package.json").version,
      offline: true,
      unexpectedRequests: unhandled,
      scriptErrors: errors,
      skill,
      history,
      results,
    };
    console.log(JSON.stringify(skill));
    if (process.env.AUDIT_OUTPUT)
      fs.writeFileSync(
        process.env.AUDIT_OUTPUT,
        JSON.stringify(output, null, 2) + "\n",
      );
    const failed = results.filter((r) => !r.ok);
    console.log(
      results.length,
      "pemeriksaan,",
      failed.length,
      "tidak sesuai kriteria",
    );
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
