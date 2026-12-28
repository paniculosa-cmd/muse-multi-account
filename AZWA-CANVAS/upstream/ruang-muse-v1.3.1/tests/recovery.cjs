// Exercise the v1.1 to v1.2 migration and confirmation UI with a local-only bridge.
const { chromium } = require("playwright"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const assets = path.resolve(__dirname, "../app/src/main/assets");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 360, height: 720 },
      offline: true,
      serviceWorkers: "block",
    });
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "appassets.androidplatform.net")
        return route.abort();
      return route.fulfill({ path: path.join(assets, url.pathname) });
    });
    await p.addInitScript(() => {
      const accounts = Array.from({ length: 4 }, (_, i) => ({
        id: i + 1,
        key: crypto.randomUUID(),
        name: "Ruang " + (i + 1),
        pic: i + 1,
        time: Date.now(),
        email: "",
      }));
      const config = {
        name: "Uji",
        view: "list",
        skills: [],
        watched: [1, 2, 3, 4],
        panels: 4,
        next: 5,
        accounts,
        autoApprove: true,
        rules: { weather: true },
      };
      const key = accounts[0].key;
      const activity = {
        events: [
          { key, status: "sent", time: Date.now(), text: "teks privat" },
        ],
        sessions: {},
        last: {
          [key]: {
            key,
            time: Date.now(),
            status: "sent",
            text: "teks privat",
            detail: "teks privat",
          },
        },
        pending: { [key]: ["old"] },
        batches: [
          {
            id: "cl",
            time: Date.now(),
            states: { 1: "sending" },
            message: "teks privat",
            summary: "teks privat",
          },
        ],
      };
      window.cmds = [];
      window.disk = JSON.stringify(config);
      window.grant = false;
      window.log = JSON.stringify(activity);
      const t = location.search;
      if (["?badconfig", "?backup"].includes(t)) disk = "{";
      if (t === "?shape") disk = "{}";
      if (t === "?badlog") log = "{";
      if (t === "?batch") log = JSON.stringify({ events: [], batches: [{}] });
      window.Ruang = {
        read: () => disk,
        readBackup: () => (t === "?backup" ? JSON.stringify(config) : ""),
        existingProfiles: () =>
          JSON.stringify(accounts.map(({ key }) => ({ key }))),
        readActivity: () => {
          if (t === "?throw") throw new Error("unavailable");
          return log;
        },
        writeActivity: (value) => {
          log = value;
          return true;
        },
        save: (value) => {
          disk = value;
          return true;
        },
        autoSession: () => grant,
        setAutoSession: (value) => {
          grant = value;
        },
        screenshotsAllowed: () => false,
        supported: () => true,
        history: () => "[]",
        command: (request) => cmds.push(JSON.parse(request)),
      };
    });
    const load = (t) =>
      p.goto("https://appassets.androidplatform.net/index.html?" + t);
    for (const issue of [
      "badconfig",
      "shape",
      "badlog",
      "batch",
      "throw",
      "backup",
      "normal",
    ]) {
      await load(issue);
      const damaged = ["badconfig", "shape"].includes(issue);
      assert.equal(await p.locator(".card").count(), damaged ? 0 : 4, issue);
      assert.equal(
        await p.locator("#problems").isVisible(),
        issue !== "normal",
        issue,
      );
      assert.equal(await p.evaluate(() => pendingCount()), 0);
      assert.equal(await p.evaluate(() => !!state.autoApprove), false);
      if (damaged) {
        assert(await p.evaluate(() => recovery && !save() && disk.length <= 2));
        await p.evaluate(() => {
          go("settings");
          document.querySelector("[data-act=restore]").click();
          document.querySelector("[data-act=restoreNow]").click();
        });
        assert.equal(await p.locator(".card").count(), 4);
        assert(
          await p.evaluate(() =>
            JSON.parse(disk).accounts.every(
              (a, i) => a.key === JSON.parse(Ruang.existingProfiles())[i].key,
            ),
          ),
        );
      }
      if (issue === "badlog") {
        assert(await p.evaluate(() => !stored() && log === "{"));
        await p.evaluate(() => {
          go("settings");
          document.querySelector("[data-act=wipe]").click();
          document.querySelector("[data-act=confirmWipe]").click();
        });
        assert(
          await p.evaluate(
            () =>
              !problems.has("recoverLog") &&
              JSON.parse(log).events.length === 0,
          ),
        );
      }
      assert.deepEqual(errors, []);
    }
    assert(
      await p.evaluate(
        () =>
          !log.includes("teks privat") &&
          JSON.parse(log).batches[0].states[1] === "uncertain",
      ),
    );
    const selection = await p.evaluate(() => {
      go("broadcast");
      const el = document.querySelector("#broadcastText");
      el.value = "Tinjau laporan";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.focus();
      el.setSelectionRange(3, 5);
      hubEvent({ kind: "files", names: ["a.txt"], token: "old" });
      const result = [
        document.activeElement === el,
        el.selectionStart,
        el.selectionEnd,
      ];
      hubEvent({ kind: "reading" });
      hubEvent({ kind: "fileError", message: "Berkas gagal" });
      document.querySelector("#broadcast [name=dest]").click();
      document.querySelector("#broadcast").requestSubmit();
      return [...result, dialog.open, draft.token, draft.files.length];
    });
    assert.deepEqual(selection, [true, 3, 5, false, "", 0]);
    await p.evaluate(() => {
      document.querySelector("[data-act=unattach]").click();
      document.querySelector("#broadcast").requestSubmit();
    });
    const locked = () => p.locator("dialog [data-act=dispatch]").isDisabled();
    assert(await locked());
    await p.evaluate(() => {
      const request = cmds.findLast((c) => c.mode === "inspect");
      window.answer = (review, data) =>
        hubEvent({
          kind: "inspection",
          review,
          key: request.accounts[0].key,
          data,
        });
      answer("late", { ticket: crypto.randomUUID() });
      answer(request.review, { status: "manual" });
    });
    assert(await locked());
    if (process.env.CAPTURE)
      await p.screenshot({ path: "scratch/v12/manual.png" });
    await p.locator("[data-act=manualRoom]").click();
    await p.locator("[data-act=copyOpen]").click();
    assert(
      await p.evaluate(
        () =>
          cmds.some((c) => c.mode === "copy" && c.text === "Tinjau laporan") &&
          !cmds.some((c) => c.mode === "deliver"),
      ),
    );
    await p.evaluate(() => {
      document.querySelector("#broadcast").requestSubmit();
      answer(confirmation.review, {
        ticket: crypto.randomUUID(),
        account: "aa",
        thread: "bb",
      });
    });
    assert(!(await locked()));
    await p.evaluate(() => hubEvent({ kind: "suspended" }));
    assert(
      await p.evaluate(
        () =>
          !dialog.open &&
          !confirmation &&
          !cmds.some((c) => c.mode === "deliver"),
      ),
    );
    await p.evaluate(() => {
      for (let n = 0; n < 3010; n++) logEvent(account(1), "sent", "Tugas");
      go("log");
    });
    assert.equal(await p.locator(".event").count(), 100);
    await p.locator("[data-act=moreEvents]").click();
    assert.equal(await p.locator(".event").count(), 200);
    assert(
      await p.evaluate(() => {
        go("home");
        Ruang.save = () => false;
        document.querySelector("[data-act=theme]").click();
        const a = account(1);
        options(a);
        dialog.querySelector("[data-act=remove]").click();
        dialog.querySelector("[data-act=delete]").click();
        return (
          !state.dark &&
          state.accounts.map((a) => a.id).join() === "1,2,3,4" &&
          state.watched.join() === "1,2,3,4" &&
          !cmds.some((c) => c.mode === "remove")
        );
      }),
    );
    assert(
      await p.evaluate(() => {
        Ruang.save = (value) => {
          disk = value;
          return true;
        };
        go("approval");
        document.querySelector("[data-act=auto]").click();
        if (!grant || JSON.parse(disk).autoApprove !== false) return false;
        Ruang.save = () => false;
        document.querySelector("[data-act=auto]").click();
        return (
          !grant &&
          cmds.findLast((c) => c.mode === "categories").enabled.length === 0
        );
      }),
    );
    assert(
      await p.evaluate(() => {
        Ruang.writeActivity = () => false;
        return !stored() && problems.has("work");
      }),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS recovery, migration, stale approvals, attachment replacement, cursor, manual flow, suspension, pagination, rollback, consent and persistence errors",
    );
  } finally {
    await browser.close();
  }
})();
