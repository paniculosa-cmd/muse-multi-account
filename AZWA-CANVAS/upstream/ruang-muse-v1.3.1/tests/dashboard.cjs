const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 360, height: 720 },
      deviceScaleFactor: process.env.CAPTURE ? 2 : 1,
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) =>
      r.fulfill({
        path: path.join(
          __dirname,
          "../app/src/main/assets",
          new URL(r.request().url()).pathname.replace(
            /^\/avatar-.*webp$/,
            "/assets/5.webp",
          ),
        ),
      }),
    );
    await p.addInitScript(() => {
      window.active = new Set();
      window.sent = [];
      window.Ruang = {
        supported: () => true,
        screenshotsAllowed: () =>
          localStorage.getItem("allowScreenshots") === "true",
        setScreenshotsAllowed: (allow) => {
          localStorage.setItem("allowScreenshots", String(allow));
          return true;
        },
        read: () => localStorage.getItem("config") || "null",
        save: (value) => {
          localStorage.setItem("config", value);
          return true;
        },
        history: () => "[]",
        readActivity: () => localStorage.getItem("work") || "null",
        writeActivity: (value) => localStorage.setItem("work", value),
        notificationsAllowed: () => false,
        command: (value) => {
          const cmd = JSON.parse(value),
            key = cmd.accounts?.[0]?.key;
          sent.push(cmd);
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
          if (cmd.mode === "wakeAll")
            cmd.accounts.forEach((a) => active.add(a.key));
          if (cmd.mode === "sleepAll")
            cmd.accounts.forEach((a) => active.delete(a.key));
          if (["wake", "open"].includes(cmd.mode)) active.add(key);
          if (["sleep", "remove"].includes(cmd.mode)) active.delete(key);
          setTimeout(() => refreshSessions([...active]), 0);
        },
      };
    });
    await p.goto("https://appassets.androidplatform.net/index.html");
    await p.evaluate(() => document.fonts.ready);
    if (process.env.CAPTURE) await p.screenshot({ path: "scratch/first.png" });
    const click = async (selector) =>
      p.locator(selector).filter({ visible: true }).first().click();
    const action = (name, id) =>
      click('[data-act="' + name + '"]' + (id ? '[data-id="' + id + '"]' : ""));
    const count = async (sel, n) => {
      await p.waitForFunction(
        ([s, num]) => document.querySelectorAll(s).length === num,
        [sel, n],
      );
    };
    const menu = async (name) => {
      await click("header .mobile");
      await click('aside [data-act="go"][data-id="' + name + '"]');
    };
    for (let j = 0; j < 4; j++) {
      await click(".hero .primary");
      await p.fill(
        "#edit [name=name]",
        ["Personal", "Studio Kreatif", "Tim Konten", "Riset"][j],
      );
      await click("#edit button.primary");
      await count(".card .active", j + 1);
    }
    assert.equal(await p.evaluate(() => active.size), 4);
    const capture = async (name) => {
      if (process.env.CAPTURE)
        await p.screenshot({
          path: "scratch/v1-" + name + ".png",
          fullPage: true,
        });
    };
    await p.evaluate(() => {
      const [a, b, c, d] = state.accounts;
      for (const item of state.accounts)
        hubEvent({ kind: "session", key: item.key });
      const sample = (key, status, task, pending = []) =>
        hubEvent({
          kind: "snapshot",
          key,
          data: { state: status, task, pending, serial: 1 },
        });
      sample(a.key, "working", "Ringkas laporan penjualan");
      sample(a.key, "done", "Ringkas laporan penjualan");
      sample(a.key, "done", "Ringkas laporan penjualan");
      sample(b.key, "waiting", "Konsep visual", ["one", "two"]);
      sample(c.key, "working", "Susun kalender konten");
      sample(d.key, "waiting", "Riset konsumen", ["three"]);
    });
    assert.equal(await p.locator("header .badge").innerText(), "3");
    assert.match(await p.locator('[data-task="1"]').innerText(), /Selesai/);
    await capture("home");
    await action("view", "list");
    await action("sleepAll");
    await action("confirmSleep");
    await count(".card .asleep", 4);
    assert.equal(await p.evaluate(() => pendingCount()), 0);
    assert.match(await p.locator('[data-task="3"]').innerText(), /Terakhir/);
    for (const [hour, period] of [
      [4, "malam"],
      [5, "pagi"],
      [11, "siang"],
      [12, "siang"],
      [15, "sore"],
      [17, "sore"],
      [18, "malam"],
      [21, "malam"],
    ]) {
      await p.evaluate((h) => paintSky(new Date(2026, 11, 24, h, 0)), hour);
      assert.equal(
        await p.locator(".hero").getAttribute("data-period"),
        period,
      );
      if (process.env.CAPTURE)
        await p
          .locator(".hero")
          .screenshot({ path: "scratch/sky-" + hour + ".png" });
    }
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/list-night.png" });
    await action("wakeAll");
    await count(".card .active", 4);
    await action("view", "grid");
    await menu("diagnostics");
    assert.equal(await p.evaluate(() => sent.at(-1).mode), "diagnose");
    await p.evaluate(() => {
      const [a, b] = state.accounts;
      hubEvent({
        kind: "diagnostic",
        key: a.key,
        data: {
          page: true,
          composer: true,
          task: true,
          files: true,
          send: false,
        },
      });
      hubEvent({ kind: "diagnostic", key: b.key, data: { reason: "blocked" } });
    });
    await count(".diagnostic .done", 4);
    assert.match(
      await p.locator(".diagnostic").nth(1).innerText(),
      /Buka kembali/,
    );
    await capture("diagnostics");
    await p.evaluate(() => {
      assertFresh();
      function assertFresh() {
        if (pendingCount() !== 0) throw Error("badge basi");
        for (const [i, ids] of [
          [1, ["one", "two"]],
          [3, ["three"]],
        ])
          hubEvent({
            kind: "snapshot",
            key: state.accounts[i].key,
            data: { state: "waiting", task: "Uji", pending: ids },
          });
      }
    });
    await menu("approval");
    await capture("approval");
    await count(".workbox .room-link", 2);
    assert.equal(
      await p
        .getByRole("switch", { name: "Auto Approve" })
        .getAttribute("aria-checked"),
      "false",
    );
    await action("auto");
    await click('[data-rule="weather"]');
    assert.deepEqual(await p.evaluate(() => sent.at(-1).enabled), ["weather"]);
    await action("auto");
    assert.deepEqual(await p.evaluate(() => sent.at(-1).enabled), []);
    await p.evaluate(() =>
      hubEvent({
        kind: "snapshot",
        key: state.accounts[3].key,
        data: { state: "done", task: "Riset konsumen", pending: [] },
      }),
    );
    assert.equal(await p.locator("header .badge").innerText(), "2");
    await menu("log");
    await capture("log");
    await p.selectOption("[data-log=owner]", "1");
    await p.selectOption("[data-log=status]", "done");
    await count(".event", 1);
    await p.fill("[data-log=day]", "2000-01-01");
    await count(".event", 0);
    await action("today");
    await count(".event", 1);
    await menu("stats");
    await count(".chart", 4);
    await count(".bars svg", 28);
    assert.equal(await p.locator(".totals strong").innerText(), "4");
    await capture("stats");
    await p.selectOption("#statsOwner", "1");
    await count(".bars svg", 7);
    await menu("broadcast");
    await p.fill("#broadcastText", "Tinjau lampiran");
    await click("[data-all]");
    await p.evaluate(() =>
      hubEvent({
        kind: "files",
        names: ["data.pdf", "foto.png"],
        token: "selected",
      }),
    );
    await capture("broadcast");
    await click("#broadcast button.primary");
    await action("cancelSend");
    assert.equal(
      await p.evaluate(() => sent.filter((c) => c.mode === "deliver").length),
      0,
    );
    await click("#broadcast button.primary");
    await action("dispatch");
    const batch = await p.evaluate(() =>
      sent.find((c) => c.mode === "deliver"),
    );
    assert.equal(batch.accounts.length, 4);
    assert.equal(batch.token, "selected");
    assert(batch.accounts.every((x) => x.ticket));
    await p.evaluate(
      (b) =>
        hubEvent({
          kind: "delivery",
          key: b.accounts[0].key,
          batch: b.batch,
          status: "confirmed",
        }),
      batch,
    );
    assert.match(
      await p.locator("#resultsBatch").innerText(),
      /Pesan terlihat/,
    );
    await p.evaluate(
      (b) =>
        ["blocked", "uncertain", "submitted"].forEach((status, i) =>
          hubEvent({
            kind: "delivery",
            key: b.accounts[i + 1].key,
            batch: b.batch,
            status,
          }),
        ),
      batch,
    );
    await action("retry");
    assert.deepEqual(await p.evaluate(() => draft.recipients), [2]);
    await count("#broadcast [name=dest]", 1);
    assert.equal(
      await p.locator("#broadcastText").inputValue(),
      "Tinjau lampiran",
    );
    await click("#broadcast button.primary");
    await count("#broadcast .error:not(:empty)", 1);
    await action("cancelRetry");
    await menu("skills");
    await action("transfer", "1");
    await p.selectOption("[name=origin]", "1");
    await count("#transfer [name=dest]", 3);
    await click('#transfer input[value="2"]');
    await click("#transfer [value=link]");
    assert.deepEqual(await p.evaluate(() => state.skills[1].links), [2]);
    await action("transfer", "1");
    await click("#transfer [value=send]");
    await action("dispatch");
    const relay = await p.evaluate(() =>
      sent.filter((c) => c.mode === "deliver").at(-1),
    );
    assert.equal(relay.accounts.length, 1);
    assert.equal(relay.accounts[0].name, "Studio Kreatif");
    assert.match(relay.text, /Asisten Riset/);
    await count("#resultsBatch .room-link", 1);
    await p.selectOption("#skillOwner", "2");
    await count("article.skill", 1);
    await action("editSkill", "1");
    await p.fill("#skill textarea", "Instruksi yang diperbarui");
    await click("#skill button");
    await p.selectOption("#skillOwner", "1");
    assert.match(
      await p.locator("article.skill").innerText(),
      /Instruksi yang diperbarui/,
    );
    await p.selectOption("#skillOwner", "3");
    await count("article.skill", 0);
    await menu("home");
    await menu("settings");
    await action("notifyDone");
    assert.equal(await p.evaluate(() => sent.at(-1).mode), "alerts");
    await p.evaluate(() => {
      hubEvent({ kind: "permission", completion: true, enabled: true });
      const key = state.accounts[0].key;
      const data = {
        run: "new-1",
        completion: true,
        state: "done",
        task: "Anda: " + "isi ".repeat(70),
      };
      for (let i = 0; i < 2; i++) hubEvent({ kind: "snapshot", key, data });
    });
    assert.equal(
      await p.evaluate(() => sent.filter((x) => x.mode === "completed").length),
      1,
    );
    await action("notifyDone");
    await p.evaluate(() =>
      hubEvent({
        kind: "snapshot",
        key: state.accounts[0].key,
        data: {
          state: "done",
          task: "Anda: " + "isi ".repeat(70),
          run: "new-2",
          completion: true,
        },
      }),
    );
    assert.equal(
      await p.evaluate(() => sent.filter((x) => x.mode === "completed").length),
      1,
    );
    await menu("home");
    await action("task", 1);
    assert.equal((await p.locator(".task-detail p").innerText()).length, 0);
    await action("close");
    await menu("settings");
    await action("snippets");
    await p.evaluate(() =>
      hubEvent({
        kind: "snapshot",
        key: state.accounts[0].key,
        data: {
          run: "new-snippet-1",
          completion: false,
          state: "done",
          task: "Anda: " + "isi ".repeat(70),
        },
      }),
    );
    await menu("home");
    await action("task", 1);
    assert.equal((await p.locator(".task-detail p").innerText()).length, 279);
    await action("close");
    await menu("settings");
    await action("snippets");
    await menu("home");
    await action("task", 1);
    assert.equal((await p.locator(".task-detail p").innerText()).length, 0);
    await action("close");
    await action("more", 1);
    await action("edit", 1);
    await click("[data-photo]");
    assert.equal(await p.evaluate(() => sent.at(-1).mode), "pickAvatar");
    await p.evaluate(() =>
      hubEvent({
        kind: "avatar",
        name: "avatar-12345678-1234-1234-1234-123456789abc.webp",
      }),
    );
    await click("#edit button.primary");
    assert.match(
      await p.locator(".face img").first().getAttribute("src"),
      /^avatar-/,
    );
    const profileData = await p.evaluate(() => localStorage.getItem("config"));
    await menu("settings");
    const toggle = p.getByRole("switch", { name: "Izinkan Screenshot" });
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/settings-on.png", fullPage: true });
    await action("theme");
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    await action("theme");
    assert.equal(
      await p.evaluate(() => localStorage.getItem("config")),
      profileData,
    );
    await menu("home");
    await action("toggle", "1");
    await count(".card .active", 3);
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/dashboard.png", fullPage: true });
    await action("toggle", "1");
    await count(".card .active", 4);
    await click(".hero .white");
    await action("panels", "4");
    await action("start");
    assert.equal(await p.evaluate(() => sent.at(-1).accounts.length), 4);
    await menu("skills");
    await action("skill");
    await p.fill("#skill [name=name]", "Skill baru");
    await p.fill("#skill textarea", "Teks uji");
    await click("#skill button");
    await action("copySkill", 2);
    assert.equal(await p.evaluate(() => sent.at(-1).text), "Teks uji");
    await menu("home");
    await action("more", "3");
    await action("remove", "3");
    await action("delete", "3");
    await count(".card", 3);
    await p.reload();
    await count(".card", 3);
    await count(".active", 0);
    assert.match(
      await p.locator(".face img").first().getAttribute("src"),
      /^avatar-/,
    );
    await menu("broadcast");
    await count("#resultsBatch article", 1);
    await count('[data-act="retry"]', 1);
    await action("deleteHistory");
    await action("confirmHistory");
    await count("#resultsBatch article", 0);
    await menu("settings");
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await p.reload();
    await menu("settings");
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await p.evaluate(() => {
      Ruang.setScreenshotsAllowed = () => false;
    });
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    assert.match(await p.locator("#notice").textContent(), /Gagal menyimpan/);
    await menu("home");
    await click(".search");
    await p.fill("#query", "Personal");
    await click("#results button");
    await count(".active", 1);
    for (let width of [320, 360, 390, 414, 800]) {
      await p.setViewportSize({ width, height: 720 });
      for (const view of ["list", "grid"]) {
        await menu("home");
        await action("view", view);
        assert(
          await p.evaluate(() =>
            [...document.querySelectorAll(".card")].every((c) => {
              const p = c.querySelector(".presence").getBoundingClientRect(),
                frame = c.getBoundingClientRect(),
                face = c.querySelector(".face").getBoundingClientRect();
              return (
                p.left > frame.left &&
                p.right < frame.right &&
                p.top > frame.top &&
                p.bottom < frame.bottom &&
                Math.abs(p.right - face.right) < 5 &&
                Math.abs(p.bottom - face.bottom) < 5
              );
            }),
          ),
          view + " indicator at " + width,
        );
      }
      for (let name of [
        "home",
        "monitor",
        "chat",
        "approval",
        "skills",
        "settings",
        "log",
        "broadcast",
        "stats",
        "diagnostics",
      ]) {
        await menu(name);
        assert(
          await p.evaluate(() => document.body.scrollWidth <= innerWidth),
          name + " overflow at " + width,
        );
      }
    }
    await p.setViewportSize({ width: 390, height: 740 });
    await menu("home");
    await p.evaluate(() => {
      state.name = "YONS";
      state.view = "list";
      render();
    });
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/list-390.png" });
    await p.setViewportSize({ width: 1200, height: 800 });
    await p.evaluate(() => {
      state.dark = true;
      render();
    });
    await p.waitForTimeout(90);
    await p.evaluate(() => paintSky(new Date(2026, 11, 24, 21, 0)));
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/desktop11.png" });
    await p.setViewportSize({ width: 390, height: 740 });
    await menu("approval");
    await p.evaluate(() => {
      Ruang.save = () => false;
    });
    await action("auto");
    assert.deepEqual(await p.evaluate(() => sent.at(-1).enabled), []);
    assert.equal(
      await p.locator("[data-act=auto]").getAttribute("aria-checked"),
      "false",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS sky, grid/list badges, sleep/wake all, photo, diagnostics, notification deduplication, retry, history, screenshot switch, persistence, failed save, dashboard, 4 profiles, sleep, wake, monitor, skills, delete, reload, search, layout",
    );
  } finally {
    await browser.close();
  }
})();
