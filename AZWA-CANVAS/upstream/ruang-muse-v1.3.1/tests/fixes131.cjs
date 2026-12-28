// Regression tests for Ruang Muse 1.3.1 bug fixes (offline, local bridge only):
// 1. No false "submitted" status when click fails and composer clears without a new user message.
// 2. Job TTL (idle + absolute), safe clear recovery (including wrong-id / force / idle inspect),
//    and composer leftover cleanup honoring the user draft contract.
// 3. Avatar dialog close/cancel/save never drops saved avatars; drops only unused staging avatars.
// 4. No retroactive snippets: never collect while off; turning off scrubs in-memory & stored copies.
// 5. Explicit 50-account limit across add, local recovery restore, and backup merge/replace.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const assets = path.resolve(__dirname, "../app/src/main/assets");
const adapter = fs.readFileSync(path.join(assets, "muse.js"), "utf8");

const newBridge = () => ({
  slot: "__rm_" + crypto.randomBytes(16).toString("hex"),
  probe: crypto.randomBytes(16).toString("hex"),
  proof: crypto.randomBytes(16).toString("hex"),
  nonce: crypto.randomBytes(32).toString("hex"),
});

const installCode = (b) =>
  `(()=>{"use strict";` +
  `const init=(\n${adapter}\n);` +
  `return init(${JSON.stringify(b.slot)},${JSON.stringify(b.probe)},${JSON.stringify(b.proof)},${JSON.stringify(b.nonce)})?'ok':'conflict';})()`;

const callCode = (b, args) =>
  `(()=>{"use strict";return window[${JSON.stringify(b.slot)}](${JSON.stringify({ ...args, nonce: b.nonce })});})()`;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
      viewport: { width: 390, height: 760 },
    });
    const unhandled = [];
    const museHtml = `<!doctype html><html><body data-account-id="acc1" data-conversation-id="thread1">
      <section id="conversation"><div data-message-author-role="user" data-message-id="m0">Pesan awal</div></section>
      <form id="editor">
        <div id="chips"></div>
        <div id="uploadStatus"></div>
        <input type="file" multiple>
        <textarea placeholder="Kirim pesan"></textarea>
        <button type="button" aria-label="Kirim pesan">Kirim</button>
      </form>
      <div id="approvals"></div>
      <script>
        window.sendMode = "normal";
        window.clicks = 0;
        const input = document.querySelector("input");
        const area = document.querySelector("textarea");
        const chips = document.querySelector("#chips");
        input.addEventListener("change", () => {
          chips.textContent = [...input.files].map((f) => f.name).join(", ");
        });
        document.querySelector("#editor button").addEventListener("click", () => {
          window.clicks++;
          if (window.sendMode === "fail_clear") {
            // Simulates failed submit where UI clears the composer without appending any user message.
            const el = document.querySelector("textarea, .ProseMirror");
            if (el.tagName === "TEXTAREA") el.value = "";
            else el.textContent = "";
            return;
          }
          if (window.sendMode === "fail_keep") {
            // Simulates failed submit where composer keeps text and no new user message appears.
            return;
          }
          if (window.sendMode === "delayed_clear") {
            const txt = area.value;
            area.value = "";
            setTimeout(() => {
              const item = document.createElement("div");
              item.dataset.messageAuthorRole = "user";
              item.dataset.messageId = "m-" + window.clicks;
              item.textContent = txt;
              conversation.append(item);
            }, 120);
            return;
          }
          const el = document.querySelector("textarea, .ProseMirror");
          const txt = el.tagName === "TEXTAREA" ? el.value : el.innerText;
          if (!txt.trim()) return;
          const item = document.createElement("div");
          item.dataset.messageAuthorRole = "user";
          item.dataset.messageId = "m-" + window.clicks;
          item.textContent = txt;
          conversation.append(item);
          if (el.tagName === "TEXTAREA") el.value = "";
          else el.textContent = "";
          chips.textContent = "";
          input.value = "";
        });
      </script>
    </body></html>`;

    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin === "https://muse.ai") {
        return route.fulfill({ contentType: "text/html", body: museHtml });
      }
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

    const musePage = await context.newPage();
    const dashPage = await context.newPage();
    await musePage.bringToFront();
    const errors = [];
    for (const pg of [musePage, dashPage]) {
      pg.setDefaultTimeout(5000);
      pg.on("pageerror", (e) => errors.push(e.message));
    }

    let bridge;
    const loadMuse = async () => {
      bridge = newBridge();
      await musePage.goto("https://muse.ai/chat/thread1");
      assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    };
    const act = (op, params = {}) =>
      musePage.evaluate(callCode(bridge, { op, id: "job-1", ...params }));
    const prepareFresh = async (id = "job-1") => {
      const info = await act("inspect", { id });
      assert.equal(typeof info.ticket, "string", "inspect must return ticket: " + JSON.stringify(info));
      return act("prepare", { id, ticket: info.ticket });
    };

    // =========================================================================
    // BUG 1: No false "submitted" status on empty composer without new message
    // =========================================================================
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    assert.equal(await prepareFresh(), "ok");
    // verify before click must fail closed ("invalid"), never "submitted"
    assert.equal(await act("verify"), "invalid");
    assert.equal(await act("fill", { text: "Pesan gagal terkirim" }), "ok");
    assert.equal(await act("send"), "clicked");
    assert.equal(await musePage.inputValue("textarea"), "");
    // Composer is now empty, but NO new user message exists -> MUST NOT return "submitted"!
    for (let i = 0; i < 4; i++) {
      const v = await act("verify");
      assert.equal(v, "wait", "empty composer without new message must never report submitted");
      assert.notEqual(v, "submitted");
      assert.notEqual(v, "confirmed");
    }
    const snapAfterFail = await act("snapshot", { enabled: [] });
    assert.equal(snapAfterFail.state, "", "snapshot must not claim sent without new user message");
    // A1: unconfirmed clicked job is held (not released by clear) until TTL or newMessage
    assert.equal(await act("clear"), "busy");

    // Same regression check on contenteditable (.ProseMirror)
    await loadMuse();
    await musePage.evaluate(() => {
      window.sendMode = "fail_clear";
      document.querySelector("textarea").outerHTML =
        '<div class="ProseMirror" contenteditable="true" style="min-height:24px"></div>';
    });
    assert.equal(await prepareFresh(), "ok");
    assert.equal(await act("fill", { text: "Pesan prose gagal" }), "ok");
    assert.equal(await act("send"), "clicked");
    assert.equal(await musePage.evaluate(() => document.querySelector(".ProseMirror").textContent), "");
    assert.equal(await act("verify"), "wait");
    assert.equal(await act("clear"), "busy");

    // Delayed legitimate delivery: composer clears first (verify -> "wait"), then message arrives -> "confirmed"
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "delayed_clear"));
    assert.equal(await prepareFresh(), "ok");
    assert.equal(await act("fill", { text: "Pesan tertunda nyata" }), "ok");
    assert.equal(await act("send"), "clicked");
    assert.equal(await musePage.inputValue("textarea"), "");
    assert.equal(await act("verify"), "wait");
    await musePage.waitForTimeout(200);
    assert.equal(await act("verify"), "confirmed");
    assert.equal(await act("clear"), "ok");

    // =========================================================================
    // AUDIT A1 + A5: Clicked job held across idle/force/same-id clear & pruneJob
    // =========================================================================
    // A1a: Clicked unconfirmed job refuses idle inspect, force clear, same-id clear, prepare -> "busy"
    //      until idle TTL (45s from last touch) expires.
    await loadMuse();
    await musePage.evaluate(() => {
      window.__now = Date.now();
      Date.now = () => window.__now;
      window.sendMode = "fail_clear";
    });
    assert.equal(await prepareFresh("job-a1-ttl"), "ok");
    assert.equal(await act("fill", { id: "job-a1-ttl", text: "Pesan klik tertahan" }), "ok");
    assert.equal(await act("send", { id: "job-a1-ttl" }), "clicked");
    assert.equal(await act("verify", { id: "job-a1-ttl" }), "wait");
    assert.equal(await act("clear", { id: "job-a1-ttl" }), "busy");
    assert.equal(await act("clear", { id: "other-id", force: true }), "busy");
    assert.equal(await act("inspect", { idle: true }), "busy");
    assert.equal(await act("prepare", { id: "job-a1-next", ticket: "00000000-0000-0000-0000-000000000000" }), "busy");
    // Advance 44s (< 45s idle TTL) -> STILL held!
    await musePage.evaluate(() => (window.__now += 44000));
    assert.equal(await act("inspect", { idle: true }), "busy");
    assert.equal(await act("clear", { id: "job-a1-ttl", force: true }), "busy");
    // Advance +2s (total 46s > 45s idle TTL) -> NOW released!
    await musePage.evaluate(() => (window.__now += 2000));
    const afterClickedTtl = await act("inspect", { idle: true });
    assert.equal(typeof afterClickedTtl.ticket, "string", "clicked job must release after 45s idle TTL");

    // A1b: Clicked job releases immediately once delayed newMessage is proven
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    assert.equal(await prepareFresh("job-a1-late"), "ok");
    assert.equal(await act("fill", { id: "job-a1-late", text: "Pesan datang lambat" }), "ok");
    assert.equal(await act("send", { id: "job-a1-late" }), "clicked");
    assert.equal(await act("verify", { id: "job-a1-late" }), "wait");
    assert.equal(await act("inspect", { idle: true }), "busy");
    // Delayed user message arrives in DOM
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-late-1";
      item.textContent = "Pesan datang lambat";
      conversation.append(item);
    });
    const afterLateArrival = await act("inspect", { idle: true });
    assert.equal(typeof afterLateArrival.ticket, "string", "clicked job must release once newMessage is proven");

    // A5: pruneJob during snapshot MUST NOT kill non-expired clicked job on disconnected/swapped editor
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    assert.equal(await prepareFresh("job-a5"), "ok");
    assert.equal(await act("fill", { id: "job-a5", text: "Pesan re-render" }), "ok");
    assert.equal(await act("send", { id: "job-a5" }), "clicked");
    // Simulate temporary composer detachment & replacement inside same conversation root
    await musePage.evaluate(() => {
      const oldArea = document.querySelector("textarea");
      const freshArea = document.createElement("textarea");
      freshArea.placeholder = "Kirim pesan";
      oldArea.replaceWith(freshArea);
    });
    // Poll snapshot while job.editor is disconnected -> MUST NOT kill clicked job!
    await act("snapshot", { enabled: [] });
    assert.equal(await act("inspect", { idle: true }), "busy");
    // Message arrives in the same conversation -> verify STILL returns "confirmed" (no false uncertain!)
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-a5";
      item.textContent = "Pesan re-render";
      conversation.append(item);
    });
    assert.equal(await act("verify", { id: "job-a5" }), "confirmed");
    assert.equal(await act("clear", { id: "job-a5" }), "ok");

    // A5b: snapshot on clicked job with transient route change does NOT prune before TTL;
    // verify while still on wrong route returns "uncertain"
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    assert.equal(await prepareFresh("job-a5-ctx"), "ok");
    assert.equal(await act("fill", { id: "job-a5-ctx", text: "Pesan beda rute" }), "ok");
    assert.equal(await act("send", { id: "job-a5-ctx" }), "clicked");
    await musePage.evaluate(() => history.pushState({}, "", "/chat/thread2"));
    await act("snapshot", { enabled: [] });
    assert.equal(await act("verify", { id: "job-a5-ctx" }), "uncertain");
    assert.equal(await act("inspect", { idle: true }), "busy");

    // =========================================================================
    // AUDIT A2: No false confirmed via existing/hidden DOM nodes or missing attachment indicators
    // =========================================================================
    // A2a: Hidden user message (without id AND with id) already in DOM at anchor must NEVER confirm
    await loadMuse();
    await musePage.evaluate(() => {
      window.sendMode = "fail_clear";
      const hiddenNoId = document.createElement("div");
      hiddenNoId.dataset.messageAuthorRole = "user";
      hiddenNoId.hidden = true;
      hiddenNoId.textContent = "Pesan identik tersembunyi";
      hiddenNoId.id = "";
      conversation.prepend(hiddenNoId);
      const hiddenWithId = document.createElement("div");
      hiddenWithId.dataset.messageAuthorRole = "user";
      hiddenWithId.dataset.messageId = "m-hidden-id";
      hiddenWithId.style.display = "none";
      hiddenWithId.textContent = "Pesan identik tersembunyi";
      conversation.prepend(hiddenWithId);
    });
    assert.equal(await prepareFresh("job-a2-hidden"), "ok");
    assert.equal(await act("fill", { id: "job-a2-hidden", text: "Pesan identik tersembunyi" }), "ok");
    assert.equal(await act("send", { id: "job-a2-hidden" }), "clicked");
    // Unhide the existing no-id node and move it to the end -> MUST NOT confirm!
    await musePage.evaluate(() => {
      const nodes = [...conversation.querySelectorAll('[data-message-author-role="user"]')];
      const target = nodes.find((n) => n.hidden);
      target.hidden = false;
      conversation.append(target);
    });
    assert.equal(await act("verify", { id: "job-a2-hidden" }), "wait");
    // Clone the hidden-with-id node and append -> same id was anchored -> MUST NOT confirm!
    await musePage.evaluate(() => {
      const clone = document.createElement("div");
      clone.dataset.messageAuthorRole = "user";
      clone.dataset.messageId = "m-hidden-id";
      clone.textContent = "Pesan identik tersembunyi";
      conversation.append(clone);
    });
    assert.equal(await act("verify", { id: "job-a2-hidden" }), "wait");
    // Now append a truly new message with fresh id -> confirms!
    await musePage.evaluate(() => {
      const real = document.createElement("div");
      real.dataset.messageAuthorRole = "user";
      real.dataset.messageId = "m-fresh-real";
      real.textContent = "Pesan identik tersembunyi";
      conversation.append(real);
    });
    assert.equal(await act("verify", { id: "job-a2-hidden" }), "confirmed");
    assert.equal(await act("clear", { id: "job-a2-hidden" }), "ok");

    // A2b: File job MUST NOT confirm when new user message has no visible attachment indicator
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    assert.equal(await prepareFresh("job-a2-file"), "ok");
    assert.equal(
      await act("chunk", { id: "job-a2-file", name: "laporan.pdf", mime: "application/pdf", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-a2-file", text: "Ringkas laporan.pdf" }), "ok");
    await musePage.waitForTimeout(1700);
    assert.equal(await act("send", { id: "job-a2-file" }), "clicked");
    // New message with exact text (even mentioning filename!) but NO attachment element -> MUST stay "wait"
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-text-only";
      item.textContent = "Ringkas laporan.pdf";
      conversation.append(item);
    });
    assert.equal(await act("verify", { id: "job-a2-file" }), "wait");
    // Hidden attachment element must NOT count either
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-hidden-att";
      item.innerHTML = '<span data-testid="attachment" hidden>laporan.pdf</span><p>Ringkas laporan.pdf</p>';
      conversation.append(item);
    });
    assert.equal(await act("verify", { id: "job-a2-file" }), "wait");
    // Visible attachment indicator + matching body text -> confirms!
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-with-att";
      item.innerHTML = '<span data-testid="attachment">laporan.pdf</span><p>Ringkas laporan.pdf</p>';
      conversation.append(item);
    });
    assert.equal(await act("verify", { id: "job-a2-file" }), "confirmed");
    assert.equal((await act("snapshot", { enabled: [] })).task, "Ringkas laporan.pdf");
    assert.equal(await act("clear", { id: "job-a2-file" }), "ok");

    // A6 (muse.js side): delayed message within 30s emits snapshot with batch id for reconciliation
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_clear"));
    const a6Info = await act("inspect");
    assert.equal(await act("prepare", { id: "job-a6", ticket: a6Info.ticket, batch: "batch-reconcile-1" }), "ok");
    assert.equal(await act("fill", { id: "job-a6", text: "Pesan rekonsiliasi" }), "ok");
    assert.equal(await act("send", { id: "job-a6" }), "clicked");
    assert.equal(await act("verify", { id: "job-a6" }), "wait");
    await musePage.evaluate(() => {
      const item = document.createElement("div");
      item.dataset.messageAuthorRole = "user";
      item.dataset.messageId = "m-a6-late";
      item.textContent = "Pesan rekonsiliasi";
      conversation.append(item);
    });
    const a6Snap = await act("snapshot", { enabled: [] });
    assert.equal(a6Snap.batch, "batch-reconcile-1");
    assert.equal(a6Snap.state, "sent");
    assert.equal(await act("clear", { id: "job-a6" }), "ok");

    // =========================================================================
    // BUG 2: Job TTL, safe clear recovery, and composer leftover cleanup
    //        preserving genuine user drafts
    // =========================================================================
    // 2a. Idle TTL recovery cleans stuck job AND untouched composer leftover
    await loadMuse();
    await musePage.evaluate(() => {
      document.querySelector("#editor button").disabled = true;
    });
    assert.equal(await prepareFresh("job-ttl"), "ok");
    assert.equal(await act("fill", { id: "job-ttl", text: "Sisa teks bot" }), "ok");
    assert.equal(await act("send", { id: "job-ttl" }), "wait");
    // While job is fresh & active, wrong-id clear without force does NOT clobber it
    assert.equal(await act("clear", { id: "wrong-id" }), "lost");
    assert.equal(await musePage.inputValue("textarea"), "Sisa teks bot");
    // Simulate time passing beyond idle TTL (>45s)
    await musePage.evaluate(() => {
      const base = Date.now();
      Date.now = () => base + 46000;
      document.querySelector("#editor button").disabled = false;
    });
    // Next inspect automatically prunes expired job AND cleans untouched leftover text!
    const afterTtlInspect = await act("inspect");
    assert.equal(typeof afterTtlInspect.ticket, "string", "inspect must recover after job idle TTL");
    assert.equal(await musePage.inputValue("textarea"), "", "untouched bot text must be cleaned after TTL");
    assert.equal(await act("prepare", { id: "job-after-ttl", ticket: afterTtlInspect.ticket }), "ok");
    assert.equal(await act("clear", { id: "job-after-ttl" }), "ok");

    // 2b. Absolute TTL recovery (even if touched repeatedly, >120s expires job)
    await loadMuse();
    await musePage.evaluate(() => {
      window.__now = Date.now();
      Date.now = () => window.__now;
      document.querySelector("#editor button").disabled = true;
    });
    assert.equal(await prepareFresh("job-abs"), "ok");
    assert.equal(await act("fill", { id: "job-abs", text: "Sisa abs" }), "ok");
    for (let step = 0; step < 3; step++) {
      await musePage.evaluate(() => (window.__now += 35000));
      assert.equal(await act("send", { id: "job-abs" }), "wait");
    }
    // Now at +105s; advance +20s -> +125s (> 120s absolute TTL, even though idle is only 20s!)
    await musePage.evaluate(() => (window.__now += 20000));
    assert.equal(await act("send", { id: "job-abs" }), "lost");
    assert.equal(await musePage.inputValue("textarea"), "");
    // Wrong-id clear when job already expired/gone returns "ok"
    assert.equal(await act("clear", { id: "any-id" }), "ok");

    // 2c. Safe force clear recovery (wrong id + force: true) & idle inspect recovery
    await loadMuse();
    assert.equal(await prepareFresh("job-stuck"), "ok");
    assert.equal(
      await act("chunk", { id: "job-stuck", name: "doc.txt", mime: "text/plain", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-stuck", text: "Sisa force clear" }), "ok");
    assert.equal(await musePage.inputValue("textarea"), "Sisa force clear");
    assert.equal(await musePage.evaluate(() => document.querySelector("input[type=file]").files.length), 1);
    // Unauthenticated force clear still blocked by nonce guard
    assert.equal(
      await musePage.evaluate(
        (slot) => window[slot]({ op: "clear", id: "wrong", force: true, nonce: "bad" }),
        bridge.slot,
      ),
      "blocked",
    );
    // Authenticated force clear with wrong id recovers job AND cleans untouched text + files
    assert.equal(await act("clear", { id: "other-id", force: true }), "ok");
    assert.equal(await musePage.inputValue("textarea"), "");
    assert.equal(await musePage.evaluate(() => document.querySelector("input[type=file]").files.length), 0);
    assert.equal(await prepareFresh("job-next"), "ok");
    assert.equal(await act("fill", { id: "job-next", text: "Orphaned job" }), "ok");
    // Coordinator idle inspect recovers orphaned job immediately
    const idleInspect = await act("inspect", { idle: true });
    assert.equal(typeof idleInspect.ticket, "string");
    assert.equal(await musePage.inputValue("textarea"), "");

    // 2d. Terminal failures ("approval", "attachment") release job & clean untouched leftovers
    await loadMuse();
    assert.equal(await prepareFresh("job-appr"), "ok");
    assert.equal(await act("fill", { id: "job-appr", text: "Tertahan izin" }), "ok");
    await musePage.evaluate(() => {
      approvals.innerHTML =
        '<div role="dialog"><button>Approve</button><button>Deny</button></div>';
    });
    assert.equal(await act("send", { id: "job-appr" }), "approval");
    assert.equal(await musePage.inputValue("textarea"), "", "untouched text cleared after approval abort");
    await musePage.evaluate(() => (approvals.innerHTML = ""));
    assert.equal(await prepareFresh("job-after-appr"), "ok");
    assert.equal(await act("clear", { id: "job-after-appr" }), "ok");

    // Attachment upload failure cleans untouched text & file input
    await loadMuse();
    assert.equal(await prepareFresh("job-att"), "ok");
    assert.equal(
      await act("chunk", { id: "job-att", name: "fail.pdf", mime: "application/pdf", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-att", text: "Lampiran gagal" }), "ok");
    await musePage.evaluate(() => (uploadStatus.textContent = "Upload failed"));
    assert.equal(await act("send", { id: "job-att" }), "attachment");
    assert.equal(await musePage.inputValue("textarea"), "");
    assert.equal(await musePage.evaluate(() => document.querySelector("input[type=file]").files.length), 0);
    await musePage.evaluate(() => (uploadStatus.textContent = ""));
    assert.equal(await prepareFresh("job-after-att"), "ok");
    assert.equal(await act("clear", { id: "job-after-att" }), "ok");

    // Contenteditable leftover cleanup
    await loadMuse();
    await musePage.evaluate(() => {
      document.querySelector("textarea").outerHTML =
        '<div class="ProseMirror" contenteditable="true" style="min-height:24px"></div>';
    });
    assert.equal(await prepareFresh("job-ce"), "ok");
    assert.equal(await act("fill", { id: "job-ce", text: "Teks prose sementara" }), "ok");
    assert.equal(await act("clear", { id: "job-ce" }), "ok");
    assert.equal(await musePage.evaluate(() => document.querySelector(".ProseMirror").innerText.trim()), "");

    // 2e. USER DRAFT CONTRACT: NEVER erase genuine user drafts or user-edited text/files!
    // Case A: Pre-existing user draft
    await loadMuse();
    await musePage.fill("textarea", "Draf asli pengguna");
    assert.equal(await act("inspect"), "draft");
    assert.equal(await act("clear", { force: true }), "ok");
    assert.equal(await musePage.inputValue("textarea"), "Draf asli pengguna");

    // Case B: User edits composer after fill (both DOM edit and trusted typing)
    await loadMuse();
    assert.equal(await prepareFresh("job-edit"), "ok");
    assert.equal(await act("fill", { id: "job-edit", text: "Teks awal" }), "ok");
    await musePage.click("textarea");
    await musePage.keyboard.type(" + edit user");
    assert.equal(await act("send", { id: "job-edit" }), "draft");
    assert.equal(await musePage.inputValue("textarea"), "Teks awal + edit user");
    assert.equal(await act("clear", { id: "job-edit", force: true }), "ok");
    assert.equal(await musePage.inputValue("textarea"), "Teks awal + edit user");

    // Case C: User edits composer and TTL expires before send -> draft STILL preserved!
    await loadMuse();
    assert.equal(await prepareFresh("job-edit-ttl"), "ok");
    assert.equal(await act("fill", { id: "job-edit-ttl", text: "Teks bot" }), "ok");
    await musePage.fill("textarea", "Draf diganti user");
    await musePage.evaluate(() => {
      const base = Date.now();
      Date.now = () => base + 60000;
    });
    assert.equal(await act("inspect"), "draft");
    assert.equal(await musePage.inputValue("textarea"), "Draf diganti user");

    // Case D (A3 partial safe cleanup): file replaced without trusted edit -> bot text IS cleaned,
    // non-matching file is preserved, and leftover is reported honestly!
    await loadMuse();
    assert.equal(await prepareFresh("job-file-edit"), "ok");
    assert.equal(
      await act("chunk", { id: "job-file-edit", name: "bot.txt", mime: "text/plain", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-file-edit", text: "Dengan file" }), "ok");
    await musePage.evaluate(() => {
      const input = document.querySelector("input[type=file]");
      const dt = new DataTransfer();
      dt.items.add(new File(["user-owned"], "user.txt", { type: "text/plain" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(await act("clear", { id: "job-file-edit" }), "leftover");
    assert.equal(
      await musePage.evaluate(() => document.querySelector("input[type=file]").files[0]?.name),
      "user.txt",
    );
    assert.equal(await musePage.inputValue("textarea"), "");
    assert.equal(await act("inspect"), "draft");

    // A3b: Persistent preview chip & writing indicator do NOT block cleaning untouched bot text;
    // residual chip is reported honestly as "leftover" and blocks next inspect as "draft".
    await loadMuse();
    assert.equal(await prepareFresh("job-a3-chip"), "ok");
    assert.equal(
      await act("chunk", { id: "job-a3-chip", name: "fail.pdf", mime: "application/pdf", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-a3-chip", text: "Teks bot harus bersih" }), "ok");
    await musePage.evaluate(() => {
      const chip = document.createElement("div");
      chip.dataset.testid = "attachment";
      chip.textContent = "fail.pdf";
      // Persistent chip not removed by input.onchange
      document.querySelector("#editor").prepend(chip);
      uploadStatus.textContent = "Upload failed";
    });
    assert.equal(await act("send", { id: "job-a3-chip" }), "leftover");
    assert.equal(await musePage.inputValue("textarea"), "", "A3: untouched bot text cleared despite chip");
    assert.equal(
      await musePage.evaluate(() => document.querySelector("input[type=file]").files.length),
      0,
      "A3: matching bot file cleared",
    );
    assert.equal(await act("inspect"), "draft", "A4: retry inspect blocked safely as draft when chip remains");

    // A3c: Text-only job with writing indicator present -> partial cleanup STILL clears bot text & reports leftover
    await loadMuse();
    assert.equal(await prepareFresh("job-a3-writing"), "ok");
    assert.equal(await act("fill", { id: "job-a3-writing", text: "Teks dengan writing" }), "ok");
    await musePage.evaluate(() => {
      uploadStatus.innerHTML = '<div role="progressbar">Uploading...</div>';
    });
    assert.equal(await act("clear", { id: "job-a3-writing" }), "leftover");
    assert.equal(await musePage.inputValue("textarea"), "");

    // A7a: Trusted click on attachment/library control in scope marks job.edited = true -> preserves BOTH text & files
    await loadMuse();
    await musePage.evaluate(() => {
      const libBtn = document.createElement("button");
      libBtn.type = "button";
      libBtn.id = "libAttach";
      libBtn.setAttribute("aria-label", "Lampirkan dari pustaka");
      libBtn.textContent = "Pustaka";
      document.querySelector("#editor").prepend(libBtn);
    });
    assert.equal(await prepareFresh("job-a7-click"), "ok");
    assert.equal(
      await act("chunk", { id: "job-a7-click", name: "bot.pdf", mime: "application/pdf", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-a7-click", text: "Jangan hapus saat pilih pustaka" }), "ok");
    await musePage.locator("#libAttach").click();
    assert.equal(await act("send", { id: "job-a7-click" }), "draft");
    assert.equal(await musePage.inputValue("textarea"), "Jangan hapus saat pilih pustaka");
    assert.equal(
      await musePage.evaluate(() => document.querySelector("input[type=file]").files[0]?.name),
      "bot.pdf",
    );

    // A7b: Foreign preview not belonging to job prevents dispatching empty change on input[type=file]
    await loadMuse();
    assert.equal(await prepareFresh("job-a7-foreign"), "ok");
    assert.equal(
      await act("chunk", { id: "job-a7-foreign", name: "bot.pdf", mime: "application/pdf", bytes: "YWJj" }),
      "ok",
    );
    assert.equal(await act("fill", { id: "job-a7-foreign", text: "Teks bot a7" }), "ok");
    await musePage.evaluate(() => {
      window.__emptyChanges = 0;
      const inp = document.querySelector("input[type=file]");
      inp.addEventListener("change", () => {
        if (inp.files.length === 0) window.__emptyChanges++;
      });
      const foreign = document.createElement("div");
      foreign.dataset.testid = "attachment";
      foreign.textContent = "library-owned.png";
      document.querySelector("#editor").prepend(foreign);
    });
    assert.equal(await act("clear", { id: "job-a7-foreign" }), "leftover");
    assert.equal(await musePage.inputValue("textarea"), "", "bot text still cleaned safely");
    assert.equal(await musePage.evaluate(() => window.__emptyChanges), 0, "must not dispatch empty change with foreign preview");
    assert.equal(
      await musePage.evaluate(() => document.querySelector("input[type=file]").files[0]?.name),
      "bot.pdf",
    );

    // Case E (A1): After clicked (even if click failed and text stayed), clear returns "busy" and NEVER erases composer
    await loadMuse();
    await musePage.evaluate(() => (window.sendMode = "fail_keep"));
    assert.equal(await prepareFresh("job-clicked"), "ok");
    assert.equal(await act("fill", { id: "job-clicked", text: "Sudah diklik" }), "ok");
    assert.equal(await act("send", { id: "job-clicked" }), "clicked");
    assert.equal(await act("verify", { id: "job-clicked" }), "wait");
    assert.equal(await act("clear", { id: "job-clicked", force: true }), "busy");
    assert.equal(await musePage.inputValue("textarea"), "Sudah diklik");

    // =========================================================================
    // DASHBOARD TESTS: Bug 1 (consumer), Bug 3 (avatar), Bug 4 (snippets), Bug 5 (50 cap)
    // =========================================================================
    await dashPage.addInitScript(() => {
      if (location.hostname !== "appassets.androidplatform.net") return;
      window.cmds = [];
      window.autoGrant = false;
      window.saveShouldFail = false;
      window.mockProfiles = [];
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
        existingProfiles: () => JSON.stringify(window.mockProfiles),
        read: () => localStorage.getItem("config") || "null",
        readBackup: () => localStorage.getItem("configBackup") || "",
        save: (s) => {
          if (window.saveShouldFail) return false;
          localStorage.setItem("config", s);
          localStorage.setItem("configBackup", s);
          return true;
        },
        saveRemoving: (s) => {
          if (window.saveShouldFail) return false;
          localStorage.setItem("config", s);
          localStorage.setItem("configBackup", s);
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

    await dashPage.goto("https://appassets.androidplatform.net/index.html");
    assert.equal(await dashPage.evaluate(() => appVersion), "1.3.1");
    assert.equal(await dashPage.evaluate(() => MAX_ACCOUNTS), 50);

    // Seed one account with saved custom avatar A
    const avatarA = "avatar-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp";
    const avatarB = "avatar-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.webp";
    const avatarC = "avatar-cccccccc-cccc-cccc-cccc-cccccccccccc.webp";
    const avatarD = "avatar-dddddddd-dddd-dddd-dddd-dddddddddddd.webp";
    const avatarE = "avatar-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee.webp";

    await dashPage.evaluate((avA) => {
      state.accounts.push({
        id: 1,
        key: crypto.randomUUID(),
        name: "Akun Utama",
        email: "utama@example.com",
        pic: 1,
        photo: avA,
        active: true,
        time: Date.now(),
      });
      state.next = 2;
      state.watched = [1];
      save();
      render();
    }, avatarA);

    // -------------------------------------------------------------------------
    // BUG 1 (Dashboard caller): "submitted" normalized to "uncertain" / "review"
    // -------------------------------------------------------------------------
    const deliveryCheck = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      batches.unshift({
        id: "b-sub",
        skill: false,
        summary: "Uji",
        message: "Uji",
        attachments: 0,
        time: Date.now(),
        states: { [a.id]: "sending" },
      });
      hubEvent({ kind: "delivery", key: a.key, batch: "b-sub", status: "submitted" });
      return {
        batchState: batches[0].states[a.id],
        eventStatus: work.events[0].status,
        retryableIds: failedIds(batches[0]),
      };
    });
    assert.deepEqual(deliveryCheck, {
      batchState: "uncertain",
      eventStatus: "review",
      retryableIds: [],
    });

    // Legacy stored batch with "submitted" upgrades to "uncertain" on readWork(),
    // AND B4: legacy stored events/last with batch && status "sent" normalize to "review"
    // while non-batch "sent" stays "sent"!
    const legacyUpgrade = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      localStorage.setItem(
        "work",
        JSON.stringify({
          schema: 2,
          events: [
            { key: a.key, status: "sent", time: Date.now(), text: "Broadcast · Diajukan", batch: "legacy-1" },
            { key: a.key, status: "sent", time: Date.now() - 1000, text: "Tugas biasa", batch: "" },
          ],
          sessions: {},
          last: {
            [a.key]: { key: a.key, status: "sent", time: Date.now(), text: "Broadcast · Diajukan", batch: "legacy-1" },
          },
          batches: [{ id: "legacy-1", time: Date.now(), states: { 1: "submitted" }, attachments: 0 }],
        }),
      );
      const w = readWork();
      localStorage.setItem(
        "work",
        JSON.stringify({
          schema: 2,
          events: [],
          sessions: {},
          last: {
            [a.key]: { key: a.key, status: "sent", time: Date.now(), text: "Non-batch", batch: "" },
          },
          batches: [],
        }),
      );
      const wNonBatch = readWork();
      return {
        batchState: w.batches[0].states[1],
        batchEventStatus: w.events[0].status,
        nonBatchEventStatus: w.events[1].status,
        batchLastStatus: w.last[a.key].status,
        nonBatchLastStatus: wNonBatch.last[a.key].status,
      };
    });
    assert.deepEqual(legacyUpgrade, {
      batchState: "uncertain",
      batchEventStatus: "review",
      nonBatchEventStatus: "sent",
      batchLastStatus: "review",
      nonBatchLastStatus: "sent",
    });

    // A4 (Dashboard retryable): approval & attachment are retryable; leftover & uncertain are NOT
    const retryableCheck = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      const checkStatus = (st) =>
        failedIds({ id: "b-" + st, skill: false, states: { [a.id]: st } }).length === 1;
      return {
        approval: checkStatus("approval"),
        attachment: checkStatus("attachment"),
        busy: checkStatus("busy"),
        leftover: checkStatus("leftover"),
        uncertain: checkStatus("uncertain"),
      };
    });
    assert.deepEqual(retryableCheck, {
      approval: true,
      attachment: true,
      busy: true,
      leftover: false,
      uncertain: false,
    });

    // A6 (Dashboard reconciliation): snapshot with matching batch upgrades uncertain -> confirmed,
    // without touching failed/leftover or non-batch snapshots.
    const reconcileCheck = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      a.active = true;
      batches.unshift(
        {
          id: "b-rec-ok",
          skill: false,
          summary: "Uji Rec",
          message: "Uji Rec",
          attachments: 0,
          time: Date.now(),
          states: { [a.id]: "uncertain" },
        },
        {
          id: "b-rec-fail",
          skill: false,
          summary: "Uji Fail",
          message: "Uji Fail",
          attachments: 0,
          time: Date.now(),
          states: { [a.id]: "leftover" },
        },
      );
      // Non-batch snapshot does NOT change uncertain batch
      hubEvent({
        kind: "snapshot",
        key: a.key,
        data: { state: "sent", task: "Biasa", batch: "", run: "r-nonbatch", serial: 10 },
      });
      const afterNonBatch = batches.find((b) => b.id === "b-rec-ok").states[a.id];
      // Matching batch snapshot reconciles uncertain -> confirmed
      hubEvent({
        kind: "snapshot",
        key: a.key,
        data: { state: "sent", task: "Uji Rec", batch: "b-rec-ok", run: "r-rec-1", serial: 11 },
      });
      // Snapshot matching leftover batch does NOT override leftover
      hubEvent({
        kind: "snapshot",
        key: a.key,
        data: { state: "sent", task: "Uji Fail", batch: "b-rec-fail", run: "r-rec-2", serial: 12 },
      });
      const persisted = JSON.parse(localStorage.getItem("work") || "{}");
      return {
        afterNonBatch,
        reconciledState: batches.find((b) => b.id === "b-rec-ok").states[a.id],
        leftoverUnchanged: batches.find((b) => b.id === "b-rec-fail").states[a.id],
        persistedState: persisted.batches?.find((b) => b.id === "b-rec-ok")?.states?.[a.id],
      };
    });
    assert.deepEqual(reconcileCheck, {
      afterNonBatch: "uncertain",
      reconciledState: "confirmed",
      leftoverUnchanged: "leftover",
      persistedState: "confirmed",
    });

    // -------------------------------------------------------------------------
    // BUG 3 (+ Audit B1): Avatar dialog close/cancel/save never deletes saved avatar
    // Must await async dialog "close" event via waitForFunction before asserting!
    // -------------------------------------------------------------------------
    const dropped = () =>
      dashPage.evaluate(() => cmds.filter((c) => c.mode === "dropAvatar").map((c) => c.name));
    const clearCmds = () => dashPage.evaluate(() => (cmds.length = 0));
    const waitDialogClosed = () =>
      dashPage.waitForFunction(() => !dialog.open && avatarForm === null && stagedAvatar === "");

    // 3a. Open Edit -> click Pick Photo -> cancel picker (no avatar event) -> close dialog
    await clearCmds();
    await dashPage.evaluate(() => edit(account(1)));
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate(() => dialog.close());
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [], "cancelling picker & closing dialog must never drop saved avatar A");
    assert.equal(await dashPage.evaluate(() => account(1).photo), avatarA);

    // 3b. Open Edit -> pick staging B -> close/cancel dialog -> drop ONLY B, never A
    await clearCmds();
    await dashPage.evaluate(() => edit(account(1)));
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avB) => hubEvent({ kind: "avatar", name: avB }), avatarB);
    await dashPage.evaluate(() => dialog.close());
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [avatarB], "cancel after picking B must drop ONLY staging B");
    assert.equal(await dashPage.evaluate(() => account(1).photo), avatarA);

    // 3c. Open Edit -> pick B -> pick C -> close/cancel dialog -> drops B then C, never A
    await clearCmds();
    await dashPage.evaluate(() => edit(account(1)));
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avB) => hubEvent({ kind: "avatar", name: avB }), avatarB);
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avC) => hubEvent({ kind: "avatar", name: avC }), avatarC);
    await dashPage.evaluate(() => dialog.close());
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [avatarB, avatarC], "picking B then C then cancel must drop B and C, never A");
    assert.equal(await dashPage.evaluate(() => account(1).photo), avatarA);

    // 3d. Open Edit -> pick B -> save fails -> close dialog -> drops ONLY B, never A
    await clearCmds();
    await dashPage.evaluate(() => {
      window.saveShouldFail = true;
      edit(account(1));
    });
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avB) => hubEvent({ kind: "avatar", name: avB }), avatarB);
    await dashPage.locator("#edit button.primary").click();
    await dashPage.evaluate(() => {
      dialog.close();
      window.saveShouldFail = false;
    });
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [avatarB], "failed save + close drops only staging B");
    assert.equal(await dashPage.evaluate(() => account(1).photo), avatarA);

    // 3e. Open Edit -> pick B -> click Save (succeeds) -> drops ONLY old A, NEVER new B!
    await clearCmds();
    await dashPage.evaluate(() => edit(account(1)));
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avB) => hubEvent({ kind: "avatar", name: avB }), avatarB);
    await dashPage.locator("#edit button.primary").click();
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [avatarA], "saving new avatar B must drop old A and NEVER drop B");
    assert.equal(await dashPage.evaluate(() => account(1).photo), avatarB);

    // 3f. Open Edit (saved B) -> pick C -> switch radio to preset pic 2 -> Save -> drops old B AND unused staging C
    await clearCmds();
    await dashPage.evaluate(() => edit(account(1)));
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avC) => hubEvent({ kind: "avatar", name: avC }), avatarC);
    await dashPage.check('#edit input[name="pic"][value="2"]');
    await dashPage.locator("#edit button.primary").click();
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [avatarB, avatarC], "switching to preset must drop old B and unused staging C");
    assert.equal(await dashPage.evaluate(() => account(1).photo), "");

    // 3g. Add new account with picked avatar D -> Save -> NEVER drops D
    await clearCmds();
    await dashPage.evaluate(() => edit());
    await dashPage.fill('#edit [name="name"]', "Akun Foto Baru");
    await dashPage.locator("[data-photo]").click();
    await dashPage.evaluate((avD) => hubEvent({ kind: "avatar", name: avD }), avatarD);
    await dashPage.locator("#edit button.primary").click();
    await waitDialogClosed();
    assert.deepEqual(await dropped(), [], "saving new account with avatar D must never drop D");
    assert.equal(await dashPage.evaluate(() => account(2).photo), avatarD);

    // 3h. Late avatar event after dialog closed -> dropped immediately
    await clearCmds();
    await dashPage.evaluate((avE) => hubEvent({ kind: "avatar", name: avE }), avatarE);
    assert.deepEqual(await dropped(), [avatarE], "late avatar event after dialog closed must be dropped");

    // -------------------------------------------------------------------------
    // BUG 4: No retroactive snippets; turning off scrubs memory & disk
    // -------------------------------------------------------------------------
    const snippetAudit = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      a.active = true;
      state.snippets = false;
      work.events = [];
      work.last = {};
      save();
      stored(true);

      // 1) Receive snapshot while snippets OFF -> must NOT collect in memory or disk
      hubEvent({
        kind: "snapshot",
        key: a.key,
        data: { state: "done", task: "Rahasia strategi kuartal empat", run: "r-off-1", serial: 1 },
      });
      const whileOffMemText = work.last[a.key]?.text ?? null;
      const whileOffMemDetail = work.last[a.key]?.detail ?? null;
      const whileOffEventText = work.events[0]?.text ?? null;
      const whileOffDisk = localStorage.getItem("work") || "";

      // 2) Turn snippets ON -> persist -> old task from OFF period must NOT be saved retroactively!
      go("settings");
      document.querySelector('[data-act="snippets"]').click();
      stored();
      const afterOnDisk = localStorage.getItem("work") || "";

      // 3) Receive snapshot while snippets ON -> MUST collect
      hubEvent({
        kind: "snapshot",
        key: a.key,
        data: { state: "done", task: "Cuplikan saat aktif saja", run: "r-on-1", serial: 2 },
      });
      const whileOnMemText = work.last[a.key]?.text ?? null;
      const whileOnMemDetail = work.last[a.key]?.detail ?? null;
      const whileOnDisk = localStorage.getItem("work") || "";

      // 4) Turn snippets OFF -> MUST scrub memory AND disk immediately!
      go("settings");
      document.querySelector('[data-act="snippets"]').click();
      const afterOffMemText = work.last[a.key]?.text ?? null;
      const afterOffMemDetail = work.last[a.key]?.detail ?? null;
      const afterOffEventsWithText = work.events.filter((e) => e.text && e.text.includes("Cuplikan")).length;
      const afterOffDisk = localStorage.getItem("work") || "";

      // 5) Turn snippets ON again -> old scrubbed snippet MUST NOT reappear on disk!
      document.querySelector('[data-act="snippets"]').click();
      stored();
      const afterReenableDisk = localStorage.getItem("work") || "";
      // Leave snippets off
      document.querySelector('[data-act="snippets"]').click();

      return {
        whileOffMemText,
        whileOffMemDetail,
        whileOffEventText,
        offLeakedToDisk: whileOffDisk.includes("Rahasia"),
        retroactiveLeakedOnEnable: afterOnDisk.includes("Rahasia"),
        whileOnMemText,
        whileOnMemDetail,
        whileOnSavedToDisk: whileOnDisk.includes("Cuplikan saat aktif saja"),
        afterOffMemText,
        afterOffMemDetail,
        afterOffEventsWithText,
        afterOffDiskHasOld: afterOffDisk.includes("Cuplikan"),
        afterReenableHasOld: afterReenableDisk.includes("Cuplikan"),
      };
    });
    assert.deepEqual(snippetAudit, {
      whileOffMemText: "",
      whileOffMemDetail: "",
      whileOffEventText: "",
      offLeakedToDisk: false,
      retroactiveLeakedOnEnable: false,
      whileOnMemText: "Cuplikan saat aktif saja",
      whileOnMemDetail: "Cuplikan saat aktif saja",
      whileOnSavedToDisk: true,
      afterOffMemText: "",
      afterOffMemDetail: "",
      afterOffEventsWithText: 0,
      afterOffDiskHasOld: false,
      afterReenableHasOld: false,
    });

    // B2: clearSnippetMemory clears text for ALL !batch rows in events & last regardless of status,
    // while keeping batch rows intact.
    // B3: When stored() fails on turning snippets OFF, shows honest notice that disk copy was not deleted.
    const b2b3Check = await dashPage.evaluate(() => {
      const a = state.accounts[0];
      state.snippets = true;
      save();
      work.events = [
        { key: a.key, status: "review", text: "Cuplikan review non-batch", time: Date.now(), batch: "" },
        { key: a.key, status: "session", text: "Ruang diaktifkan", time: Date.now(), batch: "" },
        { key: a.key, status: "auto", text: "Cek cuaca", time: Date.now(), batch: "" },
        { key: a.key, status: "transfer", text: "Skill v1", time: Date.now(), batch: "" },
        { key: a.key, status: "confirmed", text: "Broadcast · Pesan terlihat", time: Date.now(), batch: "b-keep" },
      ];
      work.last[a.key] = {
        key: a.key,
        status: "review",
        text: "Permintaan tidak lagi terlihat",
        detail: "detail lama",
        time: Date.now(),
        batch: "",
      };
      const origWrite = Ruang.writeActivity;
      Ruang.writeActivity = () => false;
      try {
        go("settings");
        document.querySelector('[data-act="snippets"]').click();
        return {
          snippetsNow: state.snippets,
          nonBatchEventTexts: work.events.filter((e) => !e.batch).map((e) => e.text),
          batchEventText: work.events.find((e) => e.batch === "b-keep").text,
          lastText: work.last[a.key].text,
          lastDetail: work.last[a.key].detail,
          noticeText: document.querySelector("#notice").textContent,
          workProblem: problems.has("work"),
        };
      } finally {
        Ruang.writeActivity = origWrite;
        stored();
      }
    });
    assert.deepEqual(b2b3Check.nonBatchEventTexts, ["", "", "", ""]);
    assert.equal(b2b3Check.batchEventText, "Broadcast · Pesan terlihat");
    assert.equal(b2b3Check.lastText, "");
    assert.equal(b2b3Check.lastDetail, "");
    assert.equal(b2b3Check.snippetsNow, false);
    assert.match(b2b3Check.noticeText, /penyimpanan belum terhapus/i);
    assert.equal(b2b3Check.workProblem, true);

    // -------------------------------------------------------------------------
    // BUG 5: Explicit 50-account cap on add, restoreNow, and backup merge/replace
    // -------------------------------------------------------------------------
    const capAddCheck = await dashPage.evaluate(() => {
      // Fill up to 49 accounts, add 50th via form -> succeeds; 51st -> blocked!
      state.accounts = Array.from({ length: 49 }, (_, i) => ({
        id: i + 1,
        key: crypto.randomUUID(),
        name: "Akun " + (i + 1),
        email: "u" + (i + 1) + "@example.com",
        pic: (i % 6) + 1,
        photo: "",
        active: false,
        time: Date.now(),
      }));
      state.next = 50;
      state.watched = [1];
      save();
      go("home");

      // Add 50th account
      edit();
      const form50 = document.querySelector("#edit");
      form50.elements.name.value = "Akun 50";
      form50.requestSubmit();
      const countAt50 = state.accounts.length;

      // Attempt to add 51st via UI button
      document.querySelector('.hero [data-act="add"]').click();
      const dialogOpenedAt50 = dialog.open;
      const noticeAt50 = document.querySelector("#notice").textContent;

      // Direct edit(account(1)) for existing account STILL works at 50!
      edit(account(1));
      const editExistingOpened = dialog.open;
      document.querySelector("#edit").elements.name.value = "Akun Satu Edit";
      document.querySelector("#edit").requestSubmit();
      const editedName = account(1).name;

      // Backup merge with 1 duplicate email succeeds at 50 accounts
      const mergeDup = applyBackupPlan(
        state,
        {
          settings: { name: "X", dark: false, view: "grid", panels: 2, notifyDone: false, snippets: false, rules: {} },
          accounts: [{ id: 1, name: "Dup", email: "u2@example.com", pic: 1, photo: "" }],
          watched: [],
          skills: [],
        },
        "merge",
      );

      // Backup merge with 1 NEW account at 50 accounts fails with clear message
      const mergeOver = applyBackupPlan(
        state,
        {
          settings: { name: "X", dark: false, view: "grid", panels: 2, notifyDone: false, snippets: false, rules: {} },
          accounts: [{ id: 1, name: "Extra", email: "extra51@example.com", pic: 1, photo: "" }],
          watched: [],
          skills: [],
        },
        "merge",
      );

      // applyCommittedBackup on over-limit merge drops staged avatar and preserves 50 accounts
      cmds.length = 0;
      const stagedAv = "avatar-99999999-9999-9999-9999-999999999999.webp";
      hubEvent({
        kind: "backupReadyApply",
        mode: "merge",
        avatarMap: { [stagedAv]: stagedAv },
        data: {
          settings: { name: "X", dark: false, view: "grid", panels: 2, notifyDone: false, snippets: false, rules: {} },
          accounts: [{ id: 1, name: "Extra", email: "extra51@example.com", pic: 1, photo: stagedAv }],
          watched: [],
          skills: [],
        },
      });
      const droppedOnMergeFail = cmds.filter((c) => c.mode === "dropAvatar").map((c) => c.name);
      const noticeOnMergeFail = document.querySelector("#notice").textContent;

      return {
        countAt50,
        dialogOpenedAt50,
        noticeAt50,
        editExistingOpened,
        editedName,
        mergeDupOk: mergeDup.ok,
        mergeDupSkipped: mergeDup.skippedAccounts,
        mergeOverOk: mergeOver.ok,
        mergeOverError: mergeOver.error,
        droppedOnMergeFail,
        noticeOnMergeFail,
        finalCount: state.accounts.length,
      };
    });
    assert.equal(capAddCheck.countAt50, 50);
    assert.equal(capAddCheck.dialogOpenedAt50, false);
    assert.match(capAddCheck.noticeAt50, /50/);
    assert.equal(capAddCheck.editExistingOpened, true);
    assert.equal(capAddCheck.editedName, "Akun Satu Edit");
    assert.equal(capAddCheck.mergeDupOk, true);
    assert.equal(capAddCheck.mergeDupSkipped, 1);
    assert.equal(capAddCheck.mergeOverOk, false);
    assert.match(capAddCheck.mergeOverError, /50/);
    assert.deepEqual(capAddCheck.droppedOnMergeFail, [
      "avatar-99999999-9999-9999-9999-999999999999.webp",
    ]);
    assert.match(capAddCheck.noticeOnMergeFail, /50/);
    assert.equal(capAddCheck.finalCount, 50);

    // 5b. Local profile recovery (restoreNow) caps at 50 and reports skipped profiles clearly
    const restoreCap = await dashPage.evaluate(() => {
      window.mockProfiles = Array.from({ length: 55 }, () => ({ key: crypto.randomUUID() }));
      state.accounts = [];
      state.watched = [];
      state.next = 1;
      recovery = true;
      go("settings");
      document.querySelector('[data-act="restore"]').click();
      document.querySelector('[data-act="restoreNow"]').click();
      return {
        restoredCount: state.accounts.length,
        recoveryAfter: recovery,
        noticeText: document.querySelector("#notice").textContent,
      };
    });
    assert.equal(restoreCap.restoredCount, 50);
    assert.equal(restoreCap.recoveryAfter, false);
    assert.match(restoreCap.noticeText, /50/);
    assert.match(restoreCap.noticeText, /5/);

    // 5c. Pre-existing legacy config with >50 accounts shows warning without deleting accounts;
    // deleting back to <=50 clears warning.
    await dashPage.evaluate(() => {
      const legacy52 = {
        name: "Legacy",
        dark: false,
        view: "grid",
        panels: 2,
        next: 53,
        watched: [1],
        skills: [],
        accounts: Array.from({ length: 52 }, (_, i) => ({
          id: i + 1,
          key: crypto.randomUUID(),
          name: "L" + (i + 1),
          email: "",
          pic: 1,
          photo: "",
          time: Date.now(),
        })),
      };
      localStorage.setItem("config", JSON.stringify(legacy52));
      localStorage.setItem("configBackup", JSON.stringify(legacy52));
    });
    await dashPage.reload();
    const legacyLoad = await dashPage.evaluate(() => ({
      count: state.accounts.length,
      hasWarning: problems.has("accountLimit"),
      bannerText: document.querySelector("#problems").textContent,
      autoApprove: state.autoApprove,
    }));
    assert.equal(legacyLoad.count, 52);
    assert.equal(legacyLoad.hasWarning, true);
    assert.match(legacyLoad.bannerText, /50/);
    assert.equal(legacyLoad.autoApprove, false);

    // C1 (JS side): Legacy >50 accounts never silently rejected or stuck in "sending"
    const c1Check = await dashPage.evaluate(() => {
      cmds.length = 0;
      batches = [];
      // 1) Broadcast submit with all 52 recipients -> inline error, no inspect, no batch
      go("broadcast");
      const area = document.querySelector("#broadcastText");
      area.value = "Uji batas 50";
      area.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("[data-all]").click();
      document.querySelector("#broadcast").requestSubmit();
      const broadcastErr = document.querySelector("#broadcast .error").textContent;
      const inspectAfterBroadcast = cmds.filter((c) => c.mode === "inspect").length;

      // 2) Transfer skill submit with 51 recipients -> inline error, no inspect
      state.skills = [{ name: "Sk", text: "Isi", from: 0, links: [], revision: 1 }];
      go("skills");
      transfer(0);
      document.querySelector("#transfer [data-all]").click();
      const trForm = document.querySelector("#transfer");
      const sendBtn = trForm.querySelector('button[value="send"]');
      trForm.requestSubmit(sendBtn);
      const transferErr = trForm.querySelector(".error").textContent;
      const inspectAfterTransfer = cmds.filter((c) => c.mode === "inspect").length;
      dialog.close();

      // 3) Direct dispatch() guard with 51 ids -> notice, no batch recorded, no deliver command
      const ids51 = state.accounts.slice(0, 51).map((a) => a.id);
      confirmation = {
        ids: ids51,
        text: "Uji",
        summary: "Uji",
        token: "",
        expires: Date.now() + 60000,
        checks: Object.fromEntries(ids51.map((id) => [id, { ticket: crypto.randomUUID() }])),
      };
      dispatch();
      const dispatchNotice = document.querySelector("#notice").textContent;
      const batchesAfterDispatch = batches.length;
      const deliverAfterDispatch = cmds.filter((c) => c.mode === "deliver").length;

      // 4) wakeAll with 52 asleep accounts -> capped to 50 + honest notice
      go("home");
      document.querySelector('[data-act="wakeAll"]').click();
      const wakeCmd = cmds.findLast((c) => c.mode === "wakeAll");
      const wakeNotice = document.querySelector("#notice").textContent;

      // 5) confirmSleep with 52 active accounts -> chunked into <=50 commands (50 + 2)
      state.accounts.forEach((a) => (a.active = true));
      cmds.length = 0;
      updateAction("confirmSleep");
      const sleepChunkSizes = cmds
        .filter((c) => c.mode === "sleepAll")
        .map((c) => c.accounts.length);

      return {
        broadcastErr,
        inspectAfterBroadcast,
        transferErr,
        inspectAfterTransfer,
        dispatchNotice,
        batchesAfterDispatch,
        deliverAfterDispatch,
        wakeCount: wakeCmd?.accounts?.length || 0,
        wakeNotice,
        sleepChunkSizes,
      };
    });
    await dashPage.waitForFunction(() => !dialog.open);
    assert.match(c1Check.broadcastErr, /50/);
    assert.equal(c1Check.inspectAfterBroadcast, 0);
    assert.match(c1Check.transferErr, /50/);
    assert.equal(c1Check.inspectAfterTransfer, 0);
    assert.match(c1Check.dispatchNotice, /50/);
    assert.equal(c1Check.batchesAfterDispatch, 0);
    assert.equal(c1Check.deliverAfterDispatch, 0);
    assert.equal(c1Check.wakeCount, 50);
    assert.match(c1Check.wakeNotice, /50/);
    assert.match(c1Check.wakeNotice, /2/);
    assert.deepEqual(c1Check.sleepChunkSizes, [50, 2]);

    assert.deepEqual(errors, []);
    assert.deepEqual(unhandled, []);
    console.log(
      "PASS Ruang Muse 1.3.1 regression + audit fixes (A1-A7, B1-B4, C1-JS): clicked lock, strict anchor+attachment verify, partial safe cleanup & leftover reporting, retryable approval/attachment, snapshot reconciliation, async dialog close waits, snippet scrub+disk failure notice, legacy sent->review normalization, explicit 50-account cap",
    );
  } finally {
    await browser.close();
  }
})();
