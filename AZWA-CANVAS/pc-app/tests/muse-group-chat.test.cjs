'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const bridgeSource = fs.readFileSync(
  path.join(__dirname, '../renderer/muse-bridge.js'),
  'utf8',
);

let browser;

before(async () => {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
});

after(async () => {
  if (browser) await browser.close();
});

function newBridge() {
  return {
    slot: '__azwa_test_' + crypto.randomBytes(12).toString('hex'),
    probe: crypto.randomBytes(16).toString('hex'),
    proof: crypto.randomBytes(16).toString('hex'),
    nonce: crypto.randomBytes(32).toString('hex'),
  };
}

function installCode(b) {
  return '(() => {' +
    '"use strict";' +
    'if (!["https://muse.ai","https://www.muse.ai"].includes(location.origin) || top !== self) return "origin";' +
    'const d = Object.getOwnPropertyDescriptor(window,' + JSON.stringify(b.slot) + ');' +
    'if (d) {' +
      'if (typeof d.value === "function" && !d.writable && !d.configurable) {' +
        'try { if (d.value(' + JSON.stringify(b.probe) + ') === ' + JSON.stringify(b.proof) + ') return "ok"; } catch {}' +
      '}' +
      'return "conflict";' +
    '}' +
    'const init = (' + bridgeSource + ');' +
    'return init(' + JSON.stringify(b.slot) + ',' + JSON.stringify(b.probe) + ',' + JSON.stringify(b.proof) + ',' + JSON.stringify(b.nonce) + ') ? "ok" : "conflict";' +
  '})()';
}

function callCode(b, args) {
  const value = JSON.stringify({ ...args, nonce: b.nonce })
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return '(() => {' +
    '"use strict";' +
    'if (!["https://muse.ai","https://www.muse.ai"].includes(location.origin) || top !== self) return "blocked";' +
    'const d = Object.getOwnPropertyDescriptor(window,' + JSON.stringify(b.slot) + ');' +
    'if (!d) return "missing";' +
    'if (typeof d.value !== "function" || d.writable || d.configurable) return "blocked";' +
    'try {' +
      'if (d.value(' + JSON.stringify(b.probe) + ') !== ' + JSON.stringify(b.proof) + ') return "blocked";' +
      'return d.value(' + value + ');' +
    '} catch { return "invalid"; }' +
  '})()';
}

function fixtureHtml(options = {}) {
  const sendButton = options.sendButton !== false;
  const disabled = options.disabled === true;
  const send = sendButton
    ? '<button id="muse-send" type="button" aria-label="Send" ' + (disabled ? 'disabled' : '') + '>➤</button>'
    : '';
  return '<!doctype html><html><head><meta charset="utf-8"><title>Muse Chat fixture</title></head><body>' +
    '<main id="muse-main"><h1>Chat</h1><section id="chat-log" data-conversation-id="fixture-thread"></section></main>' +
    '<section id="composer-portal"><div class="editor-wrap"><textarea aria-label="Message" placeholder="Message"></textarea></div></section>' +
    '<div id="global-actions">' + send + '</div>' +
    '<script>' +
    'window.sentPrompts = []; window.answerCount = 0;' +
    'const editor = document.querySelector(\'textarea[aria-label="Message"]\');' +
    'const log = document.querySelector("#chat-log");' +
    'const sendButton = document.querySelector("#muse-send");' +
    'if (sendButton) sendButton.addEventListener("click", () => {' +
      'if (!editor.value.trim() || sendButton.disabled) return;' +
      'const prompt = editor.value; editor.value = ""; window.sentPrompts.push(prompt);' +
      'const user = document.createElement("div"); user.dataset.messageItem = ""; user.dataset.messageRole = "user";' +
      'const userBody = document.createElement("div"); userBody.className = "prose"; userBody.textContent = prompt; user.append(userBody); log.append(user);' +
      'const thisAnswer = ++window.answerCount;' +
      'setTimeout(() => {' +
        '[["first","Jawaban " + thisAnswer + " bagian pertama."],["middle","Jawaban " + thisAnswer + " bagian kedua."],["last","Jawaban " + thisAnswer + " penutup."]].forEach(([position,text]) => {' +
          'const message = document.createElement("div"); message.dataset.messageItem = ""; message.dataset.messageRole = "assistant"; message.dataset.messageGroupPosition = position;' +
          'const prose = document.createElement("div"); prose.className = "prose"; prose.textContent = text; message.append(prose); log.append(message);' +
        '});' +
      '}, 120);' +
    '});' +
    '</script></body></html>';
}

async function openMuseFixture(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route('**/*', route =>
    route.fulfill({ status: 200, contentType: 'text/html', body: fixtureHtml(options) })
  );
  await page.goto('https://muse.ai/chat/fixture');
  const bridge = newBridge();
  assert.equal(await page.evaluate(installCode(bridge)), 'ok');
  const call = args => page.evaluate(callCode(bridge, { id: 'fixture-job', ...args }));
  return { page, bridge, call };
}

async function prepareAndFill(call, prompt) {
  const inspection = await call({ op: 'inspect' });
  assert.ok(inspection && inspection.ticket, 'Muse composer should pass preflight');
  assert.equal(await call({ op: 'prepare', ticket: inspection.ticket, batch: 'fixture-batch' }), 'ok');
  assert.equal(await call({ op: 'fill', text: prompt }), 'ok');
}

test('Muse current textarea and global aria-label=Send button are discovered and clicked', async () => {
  const { page, call } = await openMuseFixture();
  try {
    const diagnosis = await call({ op: 'diagnose' });
    assert.equal(diagnosis.composer, true);
    assert.equal(diagnosis.send, true);
    assert.ok(diagnosis.sendCandidates.some(item => item.label === 'Send'));

    const prompt = 'Tes Muse: tombol Send global';
    await prepareAndFill(call, prompt);
    assert.equal(await call({ op: 'send' }), 'clicked');
    assert.equal(await call({ op: 'verify' }), 'confirmed');
    assert.deepEqual(await page.evaluate(() => window.sentPrompts), [prompt]);
    await page.waitForTimeout(250);

    const result = await call({ op: 'teamResult' });
    assert.equal(result.state, 'candidate');
    assert.match(result.response, /Jawaban 1 bagian pertama/);
    assert.match(result.response, /Jawaban 1 bagian kedua/);
    assert.match(result.response, /Jawaban 1 penutup/);
  } finally {
    await page.close();
  }
});

test('Muse disabled Send button waits until enabled, then sends once', async () => {
  const { page, call } = await openMuseFixture({ disabled: true });
  try {
    await prepareAndFill(call, 'Tes tombol nonaktif');
    assert.equal(await call({ op: 'send' }), 'wait');
    await page.locator('#muse-send').evaluate(button => { button.disabled = false; });
    assert.equal(await call({ op: 'send' }), 'clicked');
    assert.equal(await call({ op: 'verify' }), 'confirmed');
    assert.equal(await page.evaluate(() => window.sentPrompts.length), 1);
  } finally {
    await page.close();
  }
});

test('Muse missing Send button returns a diagnostic status without sending', async () => {
  const { page, call } = await openMuseFixture({ sendButton: false });
  try {
    const diagnosis = await call({ op: 'diagnose' });
    assert.equal(diagnosis.composer, true);
    assert.equal(diagnosis.send, false);
    assert.deepEqual(diagnosis.sendCandidates, []);

    await prepareAndFill(call, 'Pesan tidak boleh terkirim tanpa tombol');
    assert.equal(await call({ op: 'send' }), 'send-missing');
    assert.deepEqual(await page.evaluate(() => window.sentPrompts), []);
  } finally {
    await page.close();
  }
});

test('repeating the same prompt matches the new user message, not the old one', async () => {
  const { page, call } = await openMuseFixture();
  try {
    const prompt = 'Pertanyaan yang sama';
    for (let round = 1; round <= 2; round++) {
      await prepareAndFill(call, prompt);
      assert.equal(await call({ op: 'send' }), 'clicked');
      assert.equal(await call({ op: 'verify' }), 'confirmed');
      await page.waitForTimeout(250);
      const result = await call({ op: 'teamResult' });
      assert.equal(result.state, 'candidate');
      assert.match(result.response, new RegExp('Jawaban ' + round + ' bagian pertama'));
      assert.match(result.response, new RegExp('Jawaban ' + round + ' penutup'));
      assert.equal(await call({ op: 'clear' }), 'ok');
    }
    assert.deepEqual(await page.evaluate(() => window.sentPrompts), [prompt, prompt]);
  } finally {
    await page.close();
  }
});
