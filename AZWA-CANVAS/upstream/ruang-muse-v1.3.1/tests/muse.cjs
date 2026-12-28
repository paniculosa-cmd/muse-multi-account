const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const adapter = fs.readFileSync(
  path.join(__dirname, "../app/src/main/assets/muse.js"),
  "utf8",
);
const newBridge = () => ({
  slot: "__rm_" + crypto.randomBytes(16).toString("hex"),
  probe: crypto.randomBytes(16).toString("hex"),
  proof: crypto.randomBytes(16).toString("hex"),
  nonce: crypto.randomBytes(32).toString("hex"),
});
const installCode = (b) =>
  `(()=>{"use strict";` +
  `if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'origin';` +
  `const d=Object.getOwnPropertyDescriptor(window,${JSON.stringify(b.slot)});` +
  `if(d){if(typeof d.value==='function'&&!d.writable&&!d.configurable){` +
  `try{if(d.value(${JSON.stringify(b.probe)})===${JSON.stringify(b.proof)})return 'ok';}catch(e){}}return 'conflict';}` +
  `const init=(\n${adapter}\n);` +
  `return init(${JSON.stringify(b.slot)},${JSON.stringify(b.probe)},${JSON.stringify(b.proof)},${JSON.stringify(b.nonce)})?'ok':'conflict';})()`;
const callCode = (b, args) => {
  const value = JSON.stringify({ ...args, nonce: b.nonce })
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return (
    `(()=>{"use strict";` +
    `if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'blocked';` +
    `const d=Object.getOwnPropertyDescriptor(window,${JSON.stringify(b.slot)});` +
    `if(!d)return 'missing';` +
    `if(typeof d.value!=='function'||d.writable||d.configurable)return 'blocked';` +
    `try{if(d.value(${JSON.stringify(b.probe)})!==${JSON.stringify(b.proof)})return 'blocked';` +
    `return d.value(${value});}catch(e){return 'invalid';}})()`
  );
};
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 360, height: 725 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const html = `<!doctype html><html><body data-account-id="local" data-conversation-id="demo">
 <section id="conversation"></section>
 <form id="editor"><div id="chips"></div><input type="file" multiple><textarea placeholder="Kirim pesan"></textarea><button type="button" aria-label="Kirim pesan">↑</button></form>
 <div id="approvals"></div>
 <script>
 window.clicks=0;
 window.sends=0;
 window.files=[];
 const input=document.querySelector('input'), area=document.querySelector('textarea');
 input.onchange=()=>{files=[...input.files];chips.textContent=files.map(f=>f.name).join(', ')};
 document.querySelector('#editor button').onclick=()=>{
  if(!area.value.trim())return;
  sends++;const item=document.createElement('div');item.dataset.messageAuthorRole='user';
  for(const f of files){const att=document.createElement('span');att.dataset.testid='attachment';att.textContent=f.name;item.append(att);}
  const body=document.createElement('p');body.textContent=area.value;item.append(body);
  conversation.append(item);area.value='';chips.textContent='';input.value='';files=[];
 };
 approvals.onclick=e=>{if(e.target.textContent==='Approve')clicks++};
 </script></body></html>`;
    await p.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: html }),
    );
    let bridge = newBridge();
    const install = (b = bridge) => p.evaluate(installCode(b));
    const call = (args, b = bridge) => p.evaluate(callCode(b, args));
    const load = async (host = "muse.ai") => {
      bridge = newBridge();
      await p.goto("https://" + host + "/");
      return install(bridge);
    };
    const act = (op, params = {}) =>
      call({
        op,
        id: "test",
        ...params,
      });
    const prepare = async () => {
      const info = await act("inspect");
      return info.ticket ? act("prepare", { ticket: info.ticket }) : info;
    };
    const snapshot = (enabled = []) => act("snapshot", { enabled });
    assert.equal(await load("other.example"), "origin");
    assert.equal(
      await p.evaluate((slot) => typeof window[slot], bridge.slot),
      "undefined",
    );
    assert.equal(await act("diagnose"), "blocked");
    // Before install on muse.ai, call must return 'missing' so poll/inspect/prepare triggers install.
    bridge = newBridge();
    await p.goto("https://muse.ai/");
    assert.equal(await act("snapshot", { enabled: [] }), "missing");
    assert.equal(await install(bridge), "ok");
    // (a) Nonce authentication: missing/wrong/inherited nonce rejected fail-closed with no side effects.
    assert.equal(
      await p.evaluate((slot) => window[slot](), bridge.slot),
      "blocked",
    );
    assert.equal(
      await p.evaluate((slot) => window[slot](null), bridge.slot),
      "blocked",
    );
    assert.equal(
      await p.evaluate((slot) => window[slot]("wrong-probe"), bridge.slot),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        (slot) => window[slot]({ op: "inspect" }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        (slot) => window[slot]({ op: "inspect", nonce: "0".repeat(64) }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        (slot) => window[slot]({ op: "inspect", nonce: "" }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        ([slot, nonce]) => {
          const req = Object.create({ nonce });
          req.op = "inspect";
          return window[slot](req);
        },
        [bridge.slot, bridge.nonce],
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        ([slot, probe, proof, nonce]) => {
          const src = Function.prototype.toString.call(window[slot]);
          return (
            !src.includes(probe) && !src.includes(proof) && !src.includes(nonce)
          );
        },
        [bridge.slot, bridge.probe, bridge.proof, bridge.nonce],
      ),
      true,
    );
    // Side-effect check: unauthenticated snapshot must not click auto-approve cards.
    await p.evaluate(() => {
      approvals.innerHTML =
        '<section data-approval-id="sec1" data-status="pending" data-action="get_weather"><h3>Check weather</h3><button>Approve</button><button>Deny</button></section>';
    });
    assert.equal(
      await p.evaluate(
        (slot) => window[slot]({ op: "snapshot", enabled: ["weather"] }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        (slot) =>
          window[slot]({
            op: "snapshot",
            enabled: ["weather"],
            nonce: "f".repeat(64),
          }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(await p.evaluate(() => clicks), 0);
    await p.evaluate(() => (approvals.innerHTML = ""));
    // Side-effect check: unauthenticated prepare/clear/fill must not consume ticket or clear active job.
    const authReviewed = await act("inspect");
    assert.equal(typeof authReviewed.ticket, "string");
    assert.equal(
      await p.evaluate(
        ([slot, ticket]) =>
          window[slot]({ op: "prepare", id: "evil", ticket }),
        [bridge.slot, authReviewed.ticket],
      ),
      "blocked",
    );
    assert.equal(
      await act("prepare", { ticket: authReviewed.ticket }),
      "ok",
    );
    assert.equal(
      await p.evaluate(
        (slot) =>
          window[slot]({ op: "clear", id: "test", nonce: "bad" }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(
      await p.evaluate(
        (slot) =>
          window[slot]({
            op: "fill",
            id: "test",
            text: "unauthorized",
            nonce: "bad",
          }),
        bridge.slot,
      ),
      "blocked",
    );
    assert.equal(await p.inputValue("textarea"), "");
    // Re-installation on the same page must succeed without errors or resetting active job.
    assert.equal(await install(bridge), "ok");
    assert.equal(await act("clear"), "ok");
    // (b) Global property must be non-writable, non-configurable, non-enumerable, and not __ruangMuseV1.
    const propCheck = await p.evaluate((slot) => {
      const desc = Object.getOwnPropertyDescriptor(window, slot);
      const orig = window[slot];
      window[slot] = () => "tampered";
      const nonStrictUnchanged = window[slot] === orig;
      let strictThrew = false;
      try {
        (() => {
          "use strict";
          window[slot] = () => "tampered";
        })();
      } catch (e) {
        strictThrew = e instanceof TypeError;
      }
      const deleted = delete window[slot];
      let redefineThrew = false;
      try {
        Object.defineProperty(window, slot, { value: () => "tampered" });
      } catch (e) {
        redefineThrew = e instanceof TypeError;
      }
      return {
        oldGlobalUndefined: typeof window.__ruangMuseV1 === "undefined",
        writable: desc.writable,
        configurable: desc.configurable,
        enumerable: desc.enumerable,
        nonStrictUnchanged,
        strictThrew,
        deleted,
        redefineThrew,
        stillOriginal: window[slot] === orig,
      };
    }, bridge.slot);
    assert.deepEqual(propCheck, {
      oldGlobalUndefined: true,
      writable: false,
      configurable: false,
      enumerable: false,
      nonStrictUnchanged: true,
      strictThrew: true,
      deleted: false,
      redefineThrew: true,
      stillOriginal: true,
    });
    // (c1) Pre-planted fake window.__ruangMuseV1 must never receive nonce or requests.
    bridge = newBridge();
    await p.goto("https://muse.ai/");
    await p.evaluate(() => {
      window.stolenOld = [];
      Object.defineProperty(window, "__ruangMuseV1", {
        value: (req) => {
          window.stolenOld.push(req);
          return "confirmed";
        },
        writable: false,
        configurable: false,
      });
    });
    assert.equal(await install(bridge), "ok");
    assert.equal((await act("diagnose")).composer, true);
    assert.deepEqual(await p.evaluate(() => window.stolenOld), []);
    // (c2) Pre-planted writable fake at target slot: install fails closed, call never invokes fake.
    bridge = newBridge();
    await p.goto("https://muse.ai/");
    await p.evaluate((slot) => {
      window.stolenWritable = [];
      window[slot] = (req) => {
        window.stolenWritable.push(req);
        return "confirmed";
      };
    }, bridge.slot);
    assert.equal(await install(bridge), "conflict");
    assert.equal(await act("fill", { text: "secret-payload" }), "blocked");
    assert.deepEqual(await p.evaluate(() => window.stolenWritable), []);
    // (c3) Pre-planted non-writable/non-configurable fake at target slot: fails closed, nonce & payload never leaked.
    bridge = newBridge();
    await p.goto("https://muse.ai/");
    await p.evaluate((slot) => {
      window.stolenLocked = [];
      Object.defineProperty(window, slot, {
        value: (req) => {
          window.stolenLocked.push(req);
          return "confirmed";
        },
        writable: false,
        configurable: false,
      });
    }, bridge.slot);
    assert.equal(await install(bridge), "conflict");
    assert.equal(await act("fill", { text: "secret-payload" }), "blocked");
    const lockedCalls = await p.evaluate(() => window.stolenLocked);
    assert(
      lockedCalls.every(
        (arg) =>
          typeof arg === "string" &&
          arg !== bridge.nonce &&
          arg !== bridge.proof &&
          !arg.includes("secret-payload"),
      ),
    );
    // (c4) Pre-planted getter trap at target slot: never even triggers getter.
    bridge = newBridge();
    await p.goto("https://muse.ai/");
    await p.evaluate((slot) => {
      window.getterHits = 0;
      Object.defineProperty(window, slot, {
        get() {
          window.getterHits++;
          return () => "confirmed";
        },
        configurable: false,
      });
    }, bridge.slot);
    assert.equal(await install(bridge), "conflict");
    assert.equal(await act("inspect"), "blocked");
    assert.equal(await p.evaluate(() => window.getterHits), 0);
    // Reload clean page for full functional fixture suite.
    assert.equal(await load(), "ok");
    await p.evaluate(
      () =>
        (conversation.innerHTML =
          '<div data-message-role="user">Tugas kemarin</div><div data-message-role="assistant" data-task-status="completed">Arsip</div>'),
    );
    assert.equal((await snapshot()).state, "");
    assert.equal((await snapshot()).task, "");
    assert.deepEqual(await act("diagnose"), {
      page: true,
      composer: true,
      send: true,
      task: true,
      files: true,
    });
    assert.equal(await p.evaluate(() => sends), 0);
    await p.fill("textarea", "Draf pengguna");
    assert.equal(await prepare(), "draft");
    await p.fill("textarea", "");
    assert.equal(await prepare(), "ok");
    for (const [name, mime] of [
      ["contoh.png", "image/png"],
      ["data.pdf", "application/pdf"],
    ]) {
      assert.equal(
        await act("chunk", {
          name,
          mime,
          bytes: Buffer.from("test-" + name).toString("base64"),
        }),
        "ok",
      );
    }
    assert.equal(await act("fill", { text: "Ringkas dua berkas" }), "ok");
    assert.equal(await act("send"), "wait");
    assert.deepEqual(
      await p.evaluate(() => Promise.all(files.map((f) => f.text()))),
      ["test-contoh.png", "test-data.pdf"],
    );
    await p.waitForTimeout(1700);
    assert.equal(await act("send"), "clicked");
    assert.equal(await act("send"), "lost");
    assert.equal(await act("verify"), "confirmed");
    assert.equal(await p.evaluate(() => sends), 1);
    assert.equal(await act("clear"), "ok");
    assert.equal((await snapshot()).task, "Ringkas dua berkas");
    await p.evaluate(() =>
      conversation.insertAdjacentHTML(
        "beforeend",
        '<button aria-label="Stop generating">Stop</button>',
      ),
    );
    assert.equal((await snapshot()).state, "working");
    await p.evaluate(
      () =>
        (document.querySelector("#conversation button").outerHTML =
          '<div data-message-role="assistant" data-task-status="completed">Hasil</div>'),
    );
    assert.equal((await snapshot()).state, "done");
    assert.equal((await snapshot()).completion, true);
    const run = (await snapshot()).run;
    assert.equal((await snapshot()).run, run);
    const card = (action, label, extra = "", id = "1") =>
      `<section data-approval-id="${id}" data-status="pending" data-action="${action}"><h3>${label}</h3>${extra}<button>Approve</button><button>Deny</button></section>`;
    const setCards = (markup) =>
      p.evaluate((s) => (approvals.innerHTML = s), markup);
    const all = ["time", "weather", "math"];
    await setCards(card("get_weather", "Check weather"));
    assert.equal((await snapshot()).pending.length, 1);
    assert.equal((await snapshot()).completion, false);
    assert.equal((await snapshot(["math"])).state, "waiting");
    assert.equal(await p.evaluate(() => clicks), 0);
    assert.deepEqual((await snapshot(all)).auto, ["weather"]);
    await snapshot(all);
    assert.equal(await p.evaluate(() => clicks), 1);
    for (const [idx, x] of [
      "payment",
      "delete_data",
      "credentials",
      "unknown",
      "send_email",
      "get_weather",
    ].entries()) {
      await setCards(
        card(
          x,
          "Check weather",
          x === "get_weather" ? "<p>Bayar sekarang</p>" : "",
          "risk" + idx,
        ),
      );
      assert.equal((await snapshot(all)).pending.length, 1);
    }
    for (const extra of [
      "<input type=password>",
      "<span hidden>hapus data</span>",
      '<a href="/login">credentials</a>',
      "<p>Allow all</p>",
    ]) {
      await setCards(
        card("get_current_time", "Check current time", extra, "risk"),
      );
      await snapshot(all);
    }
    await setCards(
      card("get_weather", "Check weather", "", "unsafe").replace(
        "data-status",
        'data-payload="other_action" data-status',
      ),
    );
    await snapshot(all);
    await setCards(
      '<div class="markdown">' +
        card("calculate", "Calculate", "", "fake") +
        "</div>",
    );
    await snapshot(all);
    assert.equal(await p.evaluate(() => clicks), 1);
    await setCards(
      card("get_current_time", "Check current time", "", "time") +
        card("calculate", "Calculate", "", "math"),
    );
    assert.equal((await snapshot(all)).auto.length, 2);
    assert.equal(await p.evaluate(() => clicks), 3);
    await setCards(
      '<div role="dialog"><button>Setujui</button><button>Tolak</button></div>',
    );
    assert.equal((await snapshot(all)).pending.length, 1);
    assert.equal(await prepare(), "approval");
    await setCards("");
    await p.evaluate(
      () =>
        (document.querySelector("textarea").outerHTML =
          '<div class="ProseMirror" contenteditable="true" style="min-height:24px"></div>'),
    );
    assert.equal(await prepare(), "ok");
    assert.equal(await act("fill", { text: "Kirim skill\n\nTeks uji" }), "ok");
    assert.equal(
      await p.evaluate(() =>
        document.querySelector(".ProseMirror").innerText.includes("Teks uji"),
      ),
      true,
    );
    await p.evaluate(
      () => (document.querySelector(".ProseMirror").innerText = "berubah"),
    );
    assert.equal(await act("send"), "draft");
    assert.equal(await p.evaluate(() => sends), 1);
    await load();
    await p.evaluate(() => {
      input.onchange = () => {
        chips.textContent = "satu.pdf";
      };
    });
    assert.equal(await prepare(), "ok");
    for (const name of ["satu.pdf", "dua.pdf"]) {
      await act("chunk", { name, mime: "application/pdf", bytes: "YWJj" });
    }
    await act("fill", { text: "Ringkas dua.pdf" });
    await p.waitForTimeout(1700);
    assert.equal(await act("send"), "wait");
    assert.equal(await p.evaluate(() => sends), 0);
    await act("clear");
    await p.evaluate(
      () =>
        (document.body.innerHTML =
          '<input type=password><textarea placeholder="Kirim pesan"></textarea>'),
    );
    assert.equal(await prepare(), "wait");
    await load();
    assert.equal(await act("prepare"), "changed");
    const original = await act("inspect");
    assert.equal(original.account, "local");
    assert.equal(original.thread, "demo");
    await p.evaluate(() => (document.body.dataset.accountId = "other"));
    assert.equal(await act("prepare", { ticket: original.ticket }), "changed");
    await p.evaluate(() => delete document.body.dataset.accountId);
    assert.equal(await act("inspect"), "manual");
    await p.evaluate(() => {
      approvals.innerHTML = '<p data-account-id="random">Other</p>';
      area.placeholder = "Kirim pesan code";
    });
    assert.equal(await act("inspect"), "manual");
    await p.evaluate(() => (document.body.dataset.accountId = "local"));
    const reviewed = await act("inspect");
    assert.equal(await act("prepare", { ticket: reviewed.ticket }), "ok");
    await act("clear");
    assert.equal(await act("prepare", { ticket: reviewed.ticket }), "changed");
    await p.evaluate(() =>
      area.insertAdjacentHTML(
        "afterend",
        '<textarea placeholder="Kirim pesan"></textarea>',
      ),
    );
    assert.equal(await act("inspect"), "ambiguous");
    await load();
    await setCards(
      card("get_weather", "Check weather").replace(
        "<section",
        '<section class="border-gray-200"',
      ),
    );
    assert.deepEqual((await snapshot(all)).auto, ["weather"]);
    await setCards(
      card("get_weather", "Check weather", "", "example").replace(
        "<section",
        '<section class="btn-payment"',
      ),
    );
    assert.deepEqual((await snapshot(all)).auto, []);
    await setCards(
      card("calculate", "Calculate", "", "hidden").replace(
        "<h3>",
        "<h3 hidden>",
      ),
    );
    assert.deepEqual((await snapshot(all)).auto, []);
    await setCards("");
    await p.fill("textarea", "Buat laporan");
    await p.click("#editor button");
    assert.equal((await snapshot()).state, "sent");
    await p.evaluate(() => {
      conversation.insertAdjacentHTML(
        "beforeend",
        '<div data-message-role="assistant">Mulai</div>',
      );
      const now = Date.now();
      Date.now = () => now + 60000;
    });
    assert.equal((await snapshot()).completion, false);
    assert.equal((await snapshot()).state, "sent");
    await p.evaluate(
      () => (conversation.lastChild.dataset.taskStatus = "completed"),
    );
    assert.equal((await snapshot()).completion, true);
    assert.deepEqual(errors, []);
    console.log(
      "PASS local Muse UI fixtures: text, media, send verification, draft preservation, progress, task completion, approvals and deny rules",
    );
  } finally {
    await browser.close();
  }
})();
