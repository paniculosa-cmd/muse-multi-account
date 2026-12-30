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
const mainProcessSource = fs.readFileSync(
  path.join(__dirname, '../main.cjs'),
  'utf8',
);
const rendererSource = fs.readFileSync(
  path.join(__dirname, '../renderer/renderer.js'),
  'utf8',
);
const preloadSource = fs.readFileSync(
  path.join(__dirname, '../preload.cjs'),
  'utf8',
);
const htmlSource = fs.readFileSync(
  path.join(__dirname, '../renderer/index.html'),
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
    slot: '__rm_' + crypto.randomBytes(16).toString('hex'),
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
  const prehydrate = options.prehydrate === true;
  const reuseAssistant = options.reuseAssistant === true;
  const missingUserRole = options.missingUserRole === true;
  const historyMotion = prehydrate ? 'pending' : 'complete';
  const reusableRows = reuseAssistant
    ? ['one','two','three'].map((id,index) =>
      '<div data-message-item="true" data-message-role="assistant" data-message-id="reused-' + id + '" data-reusable="true"><div class="prose">Jawaban lama ' + (index + 1) + '</div></div>'
    ).join('')
    : '';
  const newChatCount = options.ambiguousNewChat === true ? 2 : (options.newChat === true || options.backToMain === true || options.openChats === true ? 1 : 0);
  const newChatButtons = Array.from({length:newChatCount},(_,index) =>
    '<button id="new-chat-' + index + '" type="button" aria-label="New chat" ' +
      (options.backToMain === true || options.openChats === true ? 'style="display:none"' : '') + '>New chat</button>'
  ).join('');
  const backToMainButton = options.backToMain === true
    ? '<button id="back-to-main" type="button" data-pel-click="chat_thread_back_click">Back to main chat</button>'
    : '';
  const chatsNavigationButton = options.openChats === true
    ? '<button id="open-chats" type="button" data-pel-click="chat_threads_open_click">Chats</button>'
    : '';
  const composerAttr = prehydrate ? 'data-hatch-composer-prehydration-input="true"' : '';
  const send = sendButton
    ? '<button id="muse-send" type="button" aria-label="Send" ' + (disabled ? 'disabled' : '') + '>➤</button>'
    : '';
  return '<!doctype html><html><head><meta charset="utf-8"><title>Muse Chat fixture</title></head><body>' +
    '<main id="muse-main"><h1>Chat</h1><div id="history" role="log" style="min-height:80px" data-initial-history-motion="' + historyMotion + '"></div>' +
    '<section id="chat-log" data-conversation-id="fixture-thread">' + reusableRows + '</section></main>' +
    '<div id="new-chat-actions">' + backToMainButton + chatsNavigationButton + newChatButtons + '</div>' +
    '<section id="composer-portal"><div class="editor-wrap"><textarea aria-label="Message" placeholder="Message" ' + composerAttr + '></textarea></div></section>' +
    '<div id="global-actions">' + send + '</div>' +
    '<script>' +
    'window.sentPrompts = []; window.answerCount = 0; window.lastClickTrusted = null;' +
    'const log = document.querySelector("#chat-log");' +
    'let editor = document.querySelector(\'textarea[placeholder="Message"]\');' +
    'const sendButton = document.querySelector("#muse-send");' +
    (prehydrate
      ? 'setTimeout(() => {' +
        'const old = document.querySelector("textarea");' +
        'const replacement = old.cloneNode(); replacement.removeAttribute("data-hatch-composer-prehydration-input"); old.replaceWith(replacement); editor = replacement;' +
        'const prior = document.createElement("div"); prior.dataset.messageItem = "true"; prior.dataset.messageRole = "user"; prior.dataset.messageId = "history-1";' +
        'const prose = document.createElement("div"); prose.className = "prose"; prose.textContent = "Pertanyaan lama"; prior.append(prose); log.append(prior);' +
        'document.querySelector("#history").setAttribute("data-initial-history-motion","complete");' +
      '}, 300);'
      : '') +
    'if (sendButton) sendButton.addEventListener("click", event => {' +
      'window.lastClickTrusted = event.isTrusted;' +
      'if (!editor.value.trim() || sendButton.disabled) return;' +
      'const prompt = editor.value; editor.value = ""; window.sentPrompts.push(prompt);' +
      'const user = document.createElement("div"); user.dataset.messageItem = "true"; ' + (missingUserRole ? '' : 'user.dataset.messageRole = "user";') + ' user.dataset.messageId = "optimistic-" + window.sentPrompts.length; user.setAttribute("aria-busy","true");' +
      'const author = document.createElement("span"); author.className = "author-label"; author.textContent = "You"; user.append(author);' +
      'const userBody = document.createElement("div"); userBody.className = "prose"; userBody.textContent = prompt; user.append(userBody); log.append(user);' +
      'setTimeout(() => { user.dataset.messageId = "final-" + window.sentPrompts.length; user.removeAttribute("aria-busy"); }, 900);' +
      'const thisAnswer = ++window.answerCount;' +
      'setTimeout(() => {' +
        'const answers = [["first","Jawaban " + thisAnswer + " bagian pertama."],["middle","Jawaban " + thisAnswer + " bagian kedua."],["last","Jawaban " + thisAnswer + " penutup."]];' +
        'const reusable = Array.from(log.querySelectorAll("[data-reusable=true]"));' +
        'if (reusable.length >= answers.length) {' +
          'answers.forEach(([position,text],index) => {' +
            'const message = reusable[index]; message.dataset.messageGroupPosition = position; message.querySelector(".prose").textContent = text; log.append(message);' +
          '});' +
        '} else {' +
          'answers.forEach(([position,text]) => {' +
            'const message = document.createElement("div"); message.dataset.messageItem = "true"; message.dataset.messageRole = "assistant"; message.dataset.messageId = "assistant-" + thisAnswer + "-" + position; message.dataset.messageGroupPosition = position;' +
            'const prose = document.createElement("div"); prose.className = "prose"; prose.textContent = text; message.append(prose); log.append(message);' +
          '});' +
        '}' +
      '}, 260);' +
    '});' +
    'document.querySelector("#open-chats")?.addEventListener("click", () => {' +
      'document.querySelector("#open-chats").remove(); document.querySelector("#new-chat-0").style.display = ""; history.pushState({}, "", "/chat/main-fixture");' +
    '});' +
    'document.querySelector("#back-to-main")?.addEventListener("click", () => {' +
      'document.querySelector("#back-to-main").remove(); document.querySelector("#new-chat-0").style.display = ""; history.pushState({}, "", "/chat/main-fixture");' +
    '});' +
    'document.querySelectorAll("#new-chat-actions button[aria-label=\\"New chat\\"]").forEach(button => button.addEventListener("click", () => {' +
      'window.newChatCount = (window.newChatCount || 0) + 1; history.pushState({}, "", "/chat/new-fixture-" + window.newChatCount);' +
    '}));' +
    '</script>' +
    '</body></html>';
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

async function nativeSend(page, call) {
  const target = await call({ op: 'send' });
  assert.equal(target?.state, 'ready', 'bridge must return a native click target');
  await page.mouse.click(target.x, target.y);
  return call({ op: 'markSent' });
}

test('new group rooms receive an automatic topic title from the first prompt', () => {
  assert.match(mainProcessSource, /function groupTopicTitle\\(prompt\\)/);
  assert.match(mainProcessSource, /return 'Keamanan Daging Sisa'/);
  assert.match(mainProcessSource, /kind: 'room-title-updated'/);
  assert.match(rendererSource, /event.kind === 'room-title-updated'/);
});

test('manual group room titles are not overwritten by automatic topic naming', () => {
  assert.match(rendererSource, /room.titleMode = 'manual'/);
  assert.match(mainProcessSource, /titleRoom.titleMode !== 'manual'/);
});

test('Muse replies are mirrored even when the user message role marker is absent', async () => {
  const { page, call } = await openMuseFixture({ missingUserRole: true });
  try {
    const prompt = 'Halo, tes fallback balasan assistant';
    await prepareAndFill(call, prompt);
    assert.equal(await nativeSend(page, call), 'clicked');
    await page.waitForTimeout(1050);
    assert.equal(await call({ op: 'verify' }), 'confirmed-reply-fallback');
    await page.waitForTimeout(350);
    const result = await call({ op: 'teamResult' });
    assert.equal(result.state, 'candidate');
    assert.match(result.response, /Jawaban 1 bagian pertama/);
    assert.match(result.response, /Jawaban 1 bagian kedua/);
    assert.match(result.response, /Jawaban 1 penutup/);
    assert.equal(result.diagnostics.userMarkerMatched, false);
    assert.equal(result.diagnostics.fallbackReplyMode, true);
  } finally {
    await page.close();
  }
});

test('Muse reused assistant message nodes are attributed by the current user-turn boundary', async () => {
  const { page, call } = await openMuseFixture({ reuseAssistant: true });
  try {
    const prompt = 'Halo, tes bubble yang dipakai ulang';
    await prepareAndFill(call, prompt);
    assert.equal(await nativeSend(page, call), 'clicked');
    await page.waitForTimeout(950);
    assert.equal(await call({ op: 'verify' }), 'confirmed');
    await page.waitForTimeout(350);
    const result = await call({ op: 'teamResult' });
    assert.equal(result.state, 'candidate');
    assert.match(result.response, /Jawaban 1 bagian pertama/);
    assert.match(result.response, /Jawaban 1 bagian kedua/);
    assert.match(result.response, /Jawaban 1 penutup/);
    assert.doesNotMatch(result.response, /Jawaban lama/);
    assert.equal(result.diagnostics.replyBubbles, 3);
  } finally {
    await page.close();
  }
});

test('Muse New Chat is accepted only when one unambiguous control creates a new thread', async () => {
  const { page, call } = await openMuseFixture({ newChat: true });
  try {
    const prepared = await call({ op: 'newChatPrepare' });
    assert.equal(prepared.state, 'ready');
    assert.match(prepared.label, /new chat/i);
    await page.mouse.click(prepared.x, prepared.y);
    const state = await call({
      op: 'newChatState',
      beforeUrl: prepared.beforeUrl,
      beforeThread: prepared.beforeThread
    });
    assert.equal(state.state, 'ready');
    assert.match(state.url, /new-fixture-1/);
  } finally {
    await page.close();
  }
});

test('Muse returns from side panels to main chat before provisioning a new thread', async () => {
  const { page, call } = await openMuseFixture({ backToMain: true });
  try {
    const navigation = await call({ op: 'newChatPrepare' });
    assert.equal(navigation.state, 'navigate-main');
    assert.equal(navigation.label, 'Back to main chat');
    await page.mouse.click(navigation.x, navigation.y);
    const prepared = await call({ op: 'newChatPrepare' });
    assert.equal(prepared.state, 'ready');
    assert.match(prepared.label, /new chat/i);
  } finally {
    await page.close();
  }
});

test('Muse opens the Chats navigation panel when New Chat is not on the current page', async () => {
  const { page, call } = await openMuseFixture({ openChats: true });
  try {
    const navigation = await call({ op: 'newChatPrepare' });
    assert.equal(navigation.state, 'navigate-chats');
    assert.equal(navigation.label, 'Chats');
    await page.mouse.click(navigation.x, navigation.y);
    const prepared = await call({ op: 'newChatPrepare' });
    assert.equal(prepared.state, 'ready');
    assert.match(prepared.label, /new chat/i);
  } finally {
    await page.close();
  }
});

test('Muse ambiguous New Chat controls are rejected without clicking either', async () => {
  const { page, call } = await openMuseFixture({ ambiguousNewChat: true });
  try {
    const prepared = await call({ op: 'newChatPrepare' });
    assert.equal(prepared.state, 'ambiguous');
    assert.deepEqual(await page.evaluate(() => window.newChatCount || 0), 0);
  } finally {
    await page.close();
  }
});

test('Muse current textarea and global aria-label=Send button use a trusted native click', async () => {
  const { page, call } = await openMuseFixture();
  try {
    const diagnosis = await call({ op: 'diagnose' });
    assert.equal(diagnosis.composer, true);
    assert.equal(diagnosis.send, true);
    assert.ok(diagnosis.sendCandidates.some(item => item.label === 'Send'));

    const prompt = 'Tes Muse: tombol Send global';
    await prepareAndFill(call, prompt);
    assert.equal(await nativeSend(page, call), 'clicked');
    assert.equal(await call({ op: 'verify' }), 'wait', 'optimistic user row should not be accepted while aria-busy');
    await page.waitForTimeout(950);
    assert.equal(await call({ op: 'verify' }), 'confirmed');
    assert.deepEqual(await page.evaluate(() => window.sentPrompts), [prompt]);
    assert.equal(await page.evaluate(() => window.lastClickTrusted), true, 'native click must be trusted');

    await page.waitForTimeout(300);
    const result = await call({ op: 'teamResult' });
    assert.equal(result.state, 'candidate');
    assert.match(result.response, /Jawaban 1 bagian pertama/);
    assert.match(result.response, /Jawaban 1 bagian kedua/);
    assert.match(result.response, /Jawaban 1 penutup/);
  } finally {
    await page.close();
  }
});

test('Muse history hydration finishes before inspection and composer remount does not invalidate the ticket', async () => {
  const { page, call } = await openMuseFixture({ prehydrate: true });
  try {
    const first = await call({ op: 'inspect' });
    assert.equal(first, 'wait', 'pre-hydration page must not mint a ticket');
    await page.waitForTimeout(380);
    const inspection = await call({ op: 'inspect' });
    assert.ok(inspection && inspection.ticket, 'complete history should enable inspection');

    // Muse may replace its pre-hydration textarea after the history appears.
    await page.locator('textarea').evaluate(element => {
      const replacement = element.cloneNode();
      replacement.removeAttribute('data-hatch-composer-prehydration-input');
      element.replaceWith(replacement);
    });
    assert.equal(await call({ op: 'prepare', ticket: inspection.ticket, batch: 'fixture-batch' }), 'ok');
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
    assert.equal(await nativeSend(page, call), 'clicked');
    await page.waitForTimeout(950);
    assert.equal(await call({ op: 'verify' }), 'confirmed');
    assert.equal(await page.evaluate(() => window.sentPrompts.length), 1);
    assert.equal(await page.evaluate(() => window.lastClickTrusted), true);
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

test('repeating the same prompt matches the new Muse user message, not the old one', async () => {
  const { page, call } = await openMuseFixture();
  try {
    const prompt = 'Pertanyaan yang sama';
    for (let round = 1; round <= 2; round++) {
      await prepareAndFill(call, prompt);
      assert.equal(await nativeSend(page, call), 'clicked');
      await page.waitForTimeout(950);
      assert.equal(await call({ op: 'verify' }), 'confirmed');
      await page.waitForTimeout(320);
      const result = await call({ op: 'teamResult' });
      assert.equal(result.state, 'candidate');
      assert.match(result.response, new RegExp('Jawaban ' + round + ' bagian pertama'));
      assert.match(result.response, new RegExp('Jawaban ' + round + ' penutup'));
      assert.equal(await call({ op: 'clear' }), 'ok');
    }
    assert.deepEqual(await page.evaluate(() => window.sentPrompts), [prompt, prompt]);
    assert.equal(await page.evaluate(() => window.lastClickTrusted), true);
  } finally {
    await page.close();
  }
});

test('main process shares one roomProvisionJobs queue across account and group IPC handlers', () => {
  const declarations = mainProcessSource.match(/const\s+roomProvisionJobs\s*=\s*new Map\(\);/g) || [];
  assert.equal(declarations.length, 1, 'one module-scoped room provisioning queue must exist');
  const declarationAt = mainProcessSource.indexOf(declarations[0]);
  for (const marker of [
    "ipcMain.handle('group-chat:create'",
    "ipcMain.handle('group-chat:activate'",
    "ipcMain.handle('group-chat:send'",
    "ipcMain.handle('muse:open-account'",
    "ipcMain.handle('muse:hide'"
  ]) {
    const handlerAt = mainProcessSource.indexOf(marker);
    assert.ok(handlerAt > declarationAt, marker + ' must share the declared queue');
    assert.ok(handlerAt >= 0, marker + ' must exist');
  }
});

test('group chats use independent Muse views and never navigate account columns', () => {
  assert.ok(mainProcessSource.includes('const groupViews = new Map()'));
  assert.ok(mainProcessSource.includes('function groupViewKey(groupChatId, accountId)'));
  assert.ok(mainProcessSource.includes('async function getGroupView(groupChatId, account)'));
  assert.ok(mainProcessSource.includes('new WebContentsView({ webPreferences:'));
  assert.ok(mainProcessSource.includes('const bridgeId = groupBridgeId(groupChatId, account.id)'));
  assert.ok(mainProcessSource.includes('activeGroupViewKey = groupViewKey(job.groupChatId, target.accountId)'));
  const activate = mainProcessSource.slice(mainProcessSource.indexOf('async function activateGroupChat'), mainProcessSource.indexOf('async function sendGroupMessageToAccount'));
  assert.doesNotMatch(activate, /navigateAccountToThread/);
  const openAccount = mainProcessSource.slice(mainProcessSource.indexOf("ipcMain.handle('muse:open-account'"), mainProcessSource.indexOf("ipcMain.handle('muse:hide'"));
  assert.doesNotMatch(openAccount, /navigateAccountToThread/);
  assert.ok(!mainProcessSource.includes('Promise.all(ready.map(async item =>'));
});

test('group-room archive, restore and delete actions are persisted without deleting Muse history', () => {
  assert.ok(mainProcessSource.includes('archived: item.archived === true'));
  assert.ok(mainProcessSource.includes("ipcMain.handle('group-chat:archive'"));
  assert.ok(mainProcessSource.includes("ipcMain.handle('group-chat:delete'"));
  assert.ok(mainProcessSource.includes('Deleting the AZWA room leaves every Muse account workspace and its history untouched.'));
  assert.ok(preloadSource.includes('archiveGroupChat:'));
  assert.ok(preloadSource.includes('deleteGroupChat:'));
  assert.ok(rendererSource.includes('async function archiveGroupRoom'));
  assert.ok(rendererSource.includes('async function restoreGroupRoom'));
  assert.ok(rendererSource.includes('async function deleteGroupRoom'));
  assert.ok(rendererSource.includes("$('toggleArchivedRooms').onclick"));
  assert.ok(htmlSource.includes('id="toggleArchivedRooms"'));
  assert.ok(rendererSource.includes('localStorage.removeItem(groupMessagesKey(roomId))'));
});
