// Runs in a Muse document only. It has no Android bridge and never reads login fields.
((slot, probe, proof, nonce) => {
  "use strict";
  const origins = ["https://muse.ai", "https://www.muse.ai"];
  if (!origins.includes(location.origin) || top !== self) return false;
  if (
    typeof slot !== "string" ||
    !/^__rm_[0-9a-f]{32,}$/.test(slot) ||
    typeof probe !== "string" ||
    !/^[0-9a-f]{32,}$/.test(probe) ||
    typeof proof !== "string" ||
    !/^[0-9a-f]{32,}$/.test(proof) ||
    typeof nonce !== "string" ||
    !/^[0-9a-f]{32,}$/.test(nonce)
  )
    return false;
  const hasOwn = Object.prototype.hasOwnProperty;
  if (hasOwn.call(window, slot)) return false;
  const same = (a, b) => {
    if (
      typeof a !== "string" ||
      typeof b !== "string" ||
      a.length !== b.length
    )
      return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  };
  const all = (root, sel) => {
    const found = Array.from(root.querySelectorAll(sel));
    for (const host of Array.from(root.querySelectorAll('*'))) {
      if (host.shadowRoot) found.push(...all(host.shadowRoot, sel));
    }
    return [...new Set(found)];
  };
  const visible = (e) =>
    !!e &&
    !!e.getClientRects().length &&
    getComputedStyle(e).visibility !== "hidden" &&
    !e.closest("[hidden],[aria-hidden=true]");
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const title = (e) =>
    norm(e?.getAttribute("aria-label") || e?.title || e?.innerText);
  const live = (e) =>
    visible(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true";
  const buttons = (root) => all(root, "button,[role=button]").filter(visible);
  const last = (sel) => all(document, sel).filter(visible).at(-1);
  const userSelector =
    '[data-message-item="true"][data-message-role="user"],[data-message-item][data-message-role="user"],[data-message-id][data-message-role="user"],[data-message-author-role=user],[data-message-role=user],[data-role="user"],[data-testid="user-message"],[data-testid*="user-message" i],[data-author="user"],[data-testid="message-user"]';
  const assistantSelector =
    '[data-message-item="true"][data-message-role="assistant"],[data-message-item][data-message-role="assistant"],[data-message-id][data-message-role="assistant"],[data-message-author-role=assistant],[data-message-role=assistant],[data-role="assistant"],[data-testid="assistant-message"],[data-testid*="assistant-message" i],[data-author="assistant"]';
  const museMessageItemSelector =
    '[data-message-item="true"],[data-message-item],[data-message-id]';
  const genericMessageSelector =
    museMessageItemSelector + ',[data-testid*="message" i],[data-message-content],[role="article"],article,.message,.chat-message';
  const museStopSelector =
    '[data-testid="hatch-composer-stop-button"],[data-testid="hatch-chat-typing-indicator"],button[aria-label*="stop" i]';
  const museSendSelector =
    'button[aria-label="Send"],[role="button"][aria-label="Send"],button[data-testid="hatch-composer-send-button"],[role="button"][data-testid="hatch-composer-send-button"]';
  const content =
    userSelector +
    "," +
    assistantSelector +
    ",.markdown,pre,code,[data-message-content],[contenteditable=true]";
  const inputText = (e) =>
    e && /^(TEXTAREA|INPUT)$/.test(e.tagName) ? e.value : e?.innerText;
  const wordSend =
    /^(kirim|kirim pesan|send|send message|send prompt|submit message)(\s*\(enter\))?$/i;
  const approve =
    /^(allow|allow once|approve|confirm|izinkan|izinkan sekali|setujui|konfirmasi|approve once)$/i;
  const deny =
    /^(deny|decline|reject|tolak|jangan izinkan|batalkan|cancel|don't allow)$/i;
  const sentCards = new Set();
  const pageId = crypto.randomUUID();
  const clean = (s) => norm(s).replace(/^(anda|you)\s*:\s*/i, "");
  let intent = null,
    reviewed = null,
    ambiguous = false,
    current = null;
  const finishSelector =
    '[data-testid="task-completed"],[data-task-status="completed"]';
  const errorSelector =
    '[data-status="failed"],[data-testid="message-error"],[data-testid="task-error"]';
  const JOB_TTL_MS = 120000;
  const JOB_IDLE_TTL_MS = 45000;
  let task = "",
    serial = 0,
    job = null,
    observed = null,
    mutating = false;
  const messageKey = (e) => e?.dataset.messageId || e?.id || "";
  const conversationSelector =
    "[data-conversation-id],[data-thread-id],[data-chat-id],[data-conversation]";
  function context(editor) {
    const markedRoot = editor?.closest(conversationSelector);
    const owner = editor?.closest("[data-account-id],[data-current-user-id]");
    const root = markedRoot || editor?.closest("main,[role=main]") || editor?.parentElement?.parentElement || null;
    const account = owner?.dataset.accountId || owner?.dataset.currentUserId || location.origin;
    const markedThread =
      markedRoot?.dataset.conversationId ||
      markedRoot?.dataset.threadId ||
      markedRoot?.dataset.chatId ||
      markedRoot?.dataset.conversation ||
      "";
    const heading = root
      ? all(root, "h1,h2,[role=heading],[data-testid*=title i]").filter(visible)
          .map(node => norm(node.innerText || node.getAttribute("aria-label") || ""))
          .find(Boolean) || ""
      : "";
    const routeThread = location.pathname.match(
      /^\/(?:chat|conversation|thread|c)\/([^/]+)\/?$/i
    )?.[1] || "";
    const thread = markedThread || routeThread ||
      (location.pathname + "| " + (heading || "main-chat")).slice(0, 180);
    return { route: location.href, root, account, thread };
  }
  function sameContext(before, editor) {
    const now = context(editor);
    // Muse replaces the pre-hydration composer and can remount <main> while
    // loading history. DOM node identity is not chat identity: compare the
    // logical route, account and conversation/thread instead.
    return ["route", "account", "thread"].every(
      (k) => before[k] === now[k],
    );
  }
  let historyFingerprint = null;
  let historyStableSince = 0;
  const bridgeStartedAt = Date.now();
  function historyReady() {
    if (document.readyState === "loading") return false;
    const motion = all(document, '[role="log"][data-initial-history-motion]');
    const latestMotion = motion.at(-1)?.getAttribute("data-initial-history-motion") || "";
    if (latestMotion === "pending") {
      historyFingerprint = null;
      historyStableSince = 0;
      return false;
    }
    if (latestMotion === "complete") return true;
    const rows = all(document, '[data-message-item="true"],[data-message-id]')
      .filter(visible);
    const fingerprint = rows.map(node => [
      messageKey(node),
      node.getAttribute("data-message-role") || "",
      messageBodyText(node)
    ].join("|")).join("\n");
    if (fingerprint !== historyFingerprint) {
      historyFingerprint = fingerprint;
      historyStableSince = Date.now();
      return false;
    }
    // When Muse does not expose its explicit history-motion marker, wait for
    // both a quiet message list and the observed initial hydration window.
    return Date.now() - bridgeStartedAt >= 4000 &&
      Date.now() - historyStableSince >= 1200;
  }
  function messageRole(node) {
    if (!node) return "";
    const direct = node.getAttribute("data-message-role") ||
      node.getAttribute("data-message-author-role") ||
      node.getAttribute("data-role") || "";
    if (direct) return direct.toLowerCase();
    const nested = all(node, "[data-message-role],[data-message-author-role],[data-role]").find(child =>
      child !== node && (child.getAttribute("data-message-role") ||
        child.getAttribute("data-message-author-role") || child.getAttribute("data-role"))
    );
    return String(nested?.getAttribute("data-message-role") ||
      nested?.getAttribute("data-message-author-role") ||
      nested?.getAttribute("data-role") || "").toLowerCase();
  }
  function messageRows() {
    return all(document, museMessageItemSelector).filter(visible);
  }
  function messageRowFor(node) {
    if (!node) return null;
    if (node.matches?.(museMessageItemSelector)) return node;
    return node.closest?.(museMessageItemSelector) || node;
  }
  function anchor(editor) {
    const items = messageRows();
    const users = all(document, userSelector).filter(visible).map(messageRowFor);
    const user = users.at(-1) || null;
    return {
      ...context(editor),
      editor,
      user,
      oldKey: messageKey(user),
      oldText: messageBodyText(user),
      ids: new Set(items.map(messageKey).filter(Boolean)),
      nodes: new Set(items),
      messageItemCount: items.length,
      userCount: users.length,
      userTextCounts: (() => {
        const counts = new Map();
        for (const row of users) {
          const value = messageBodyText(row);
          if (value) counts.set(value, (counts.get(value) || 0) + 1);
        }
        return counts;
      })(),
      assistantSnapshot: items.filter(row => messageRole(row) === "assistant").map(row => ({
        node: row,
        key: messageKey(row),
        text: assistantMessageText(row)
      }))
    };
  }
  function unchanged(a, editor) {
    if (!editor?.isConnected || !sameContext(a, editor)) return false;
    const users = all(document, userSelector).filter(visible);
    if (users.length !== a.userCount) return false;
    const latest = users.at(-1) || null;
    if (!latest && !a.user) return true;
    if (!latest || !a.user) return false;
    const latestKey = messageKey(latest);
    if (a.oldKey && latestKey) return latestKey === a.oldKey;
    return messageBodyText(latest) === a.oldText;
  }
  const messageAttachmentSelector =
    'img[src^="blob:"],img[src^="data:"],video,audio,a[download],a[href^="blob:"],a[href^="data:"],[data-attachment-id],[data-testid="attachment"],[data-testid="attachment-preview"],[data-testid*="attachment" i],[data-file-name],[data-filename]';
  function messageBodyText(el) {
    if (!el) return "";
    // Muse wraps message text in .prose. The outer row can also contain
    // author labels, timestamps and action buttons; never compare those as
    // part of the submitted prompt.
    const prose = all(el, ".prose").filter(visible);
    const top = prose.filter(item =>
      !prose.some(other => other !== item && other.contains?.(item))
    );
    const text = top.map(item => norm(item.innerText || item.textContent))
      .filter(Boolean).join("\n\n");
    if (text) return norm(text);
    if (!el.querySelector(messageAttachmentSelector)) return norm(el.innerText);
    const clone = el.cloneNode(true);
    clone.querySelectorAll(messageAttachmentSelector).forEach(node => node.remove());
    return norm(clone.textContent);
  }
  function hasMessageAttachment(el, files) {
    if (!files || !files.length) return true;
    if (!el) return false;
    if (
      el.matches(
        '[data-has-attachments="true"],[data-attachment-count]:not([data-attachment-count="0"])',
      )
    )
      return true;
    if (all(el, messageAttachmentSelector).some(visible)) return true;
    const names = files.map((f) => norm(f.name).toLowerCase()).filter(Boolean);
    if (
      names.length &&
      all(el, "img").some(
        (img) =>
          visible(img) &&
          names.some((n) =>
            [img.alt, img.title].some(
              (v) => v && norm(v).toLowerCase().includes(n),
            ),
          ),
      )
    )
      return true;
    return false;
  }
  function matchingUserMessage(a, text) {
    const target = norm(text);
    const rows = messageRows();
    const appended = rows.slice(a.messageItemCount || 0);
    const exact = appended.filter(row =>
      messageRole(row) === "user" &&
      messageBodyText(row) === target &&
      row.getAttribute("aria-busy") !== "true"
    );
    if (exact.length) return exact.at(-1);

    // Some Muse builds remount or recycle the last user row after the send. Keep a
    // structural fallback, but require a changed ID/node or a new occurrence of the text.
    const users = all(document, userSelector).filter(visible).map(messageRowFor);
    const match = users.filter(row =>
      messageRole(row) === "user" &&
      messageBodyText(row) === target &&
      row.getAttribute("aria-busy") !== "true"
    );
    const latest = match.at(-1) || null;
    if (!latest) return null;
    const key = messageKey(latest);
    const newIdentity = !a.nodes?.has(latest) || (!!key && !a.ids?.has(key));
    const occurrenceCount = match.length;
    const baselineOccurrences = a.userTextCounts?.get(target) || 0;
    return newIdentity || occurrenceCount > baselineOccurrences ? latest : null;
  }
  function matchingAssistantReplies(user, prompt) {
    if (!user) return [];
    const rows = messageRows();
    const rowUser = messageRowFor(user);
    const userIndex = rows.indexOf(rowUser);
    if (userIndex < 0) return [];
    const replies = [];
    for (const row of rows.slice(userIndex + 1)) {
      const role = messageRole(row);
      if (role === "user") break;
      if (role === "assistant") replies.push(row);
    }
    if (replies.length) return replies;

    // Fallback: role attributes can be nested on a descendant in some Muse builds.
    const userRows = all(document, userSelector).filter(visible).map(messageRowFor);
    const nextUser = userRows.find(row => {
      const position = rowUser.compareDocumentPosition(row);
      return row !== rowUser && !!(position & Node.DOCUMENT_POSITION_FOLLOWING);
    }) || null;
    return all(document, assistantSelector).map(messageRowFor).filter(row => {
      if (!visible(row)) return false;
      const after = rowUser.compareDocumentPosition(row);
      if (!(after & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      if (nextUser && !(row.compareDocumentPosition(nextUser) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      return true;
    }).filter((row,index,array)=>array.indexOf(row)===index);
  }
  function assistantMessageText(node) {
    if (!node) return "";
    const prose = all(node, ".prose").filter(visible);
    const top = prose.filter(item => !prose.some(other => other !== item && other.contains?.(item)));
    const body = top.map(item => norm(item.innerText || item.textContent)).filter(Boolean).join("\n\n");
    return clean(body || messageBodyText(node));
  }
  function newAssistantReplies(a) {
    const baseline = Array.isArray(a?.assistantSnapshot) ? a.assistantSnapshot : [];
    const rows = messageRows().filter(row => messageRole(row) === "assistant");
    const changed = [];
    for (const row of rows) {
      const key = messageKey(row);
      const previous = baseline.find(item =>
        (key && item.key && item.key === key) || item.node === row
      );
      const text = assistantMessageText(row);
      if (!text) continue;
      if (!previous || previous.text !== text) changed.push(row);
    }
    return changed;
  }
  function newMessage(a, text, files = null) {
    const ctxEditor = a.editor?.isConnected ? a.editor : composer();
    if (!sameContext(a, ctxEditor)) return false;
    const latest = matchingUserMessage(a, text);
    if (latest) {
      const hasFiles = !!(files && files.length);
      if (hasFiles && !hasMessageAttachment(latest, files)) return false;
      return true;
    }
    // Some Muse builds render the visible user bubble before/without the message
    // role marker AZWA expects. A changed assistant bubble after this prompt's
    // baseline proves the turn was accepted in this same account/thread.
    return newAssistantReplies(a).length > 0;
  }
  function inspect(req) {
    pruneJob(true);
    if (!historyReady()) return "wait";
    if (req?.idle === true && job && !job.clicked) releaseJob(true);
    if (job) return "busy";
    reviewed = null;
    const e = composer();
    if (!e) return ambiguous ? "ambiguous" : "wait";
    const a = anchor(e);
    if (
      [a.account, a.thread].some(
        (x) => !x.trim() || x.length > 100 || /^(new|undefined|null)$/i.test(x),
      )
    )
      return "manual";
    if (hasDraft(e)) return "draft";
    if (approvals().length) return "approval";
    reviewed = { ...a, ticket: crypto.randomUUID(), at: Date.now() };
    return {
      ticket: reviewed.ticket,
      account: a.account.slice(0, 100),
      thread: a.thread.slice(0, 100),
    };
  }
  const digest = (s) => {
    let h = 0;
    for (let i = 0; i < s.length; i++)
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return h.toString(36);
  };
  function composer() {
    ambiguous = false;
    if (document.querySelector("input[type=password],input[autocomplete=one-time-code]")) return null;

    const selector = [
      "textarea",
      'input[type="text"]',
      'input:not([type])',
      '[contenteditable="true"]',
      '[contenteditable="plaintext-only"]',
      '[role="textbox"]'
    ].join(",");
    const candidates = all(document, selector).filter(element => {
      if (!live(element) || element.readOnly || element.disabled) return false;
      if (element.getAttribute("aria-disabled") === "true") return false;
      if (element.closest("dialog,[role=dialog]," + userSelector + ",.markdown,pre,nav,header,[role=navigation]")) return false;
      if (element.matches('input[type="password"],input[type="email"],input[type="search"],input[autocomplete="one-time-code"]')) return false;
      const hint = [
        element.placeholder,
        element.getAttribute("aria-label"),
        element.getAttribute("data-placeholder"),
        element.getAttribute("aria-placeholder"),
        element.getAttribute("name"),
        element.getAttribute("data-testid"),
        element.getAttribute("role"),
        element.className
      ].join(" ");
      if (/\b(login|email|otp|password|sandi|passcode|comment|feedback|verification code|security code|kode verifikasi|search|cari)\b/i.test(hint)) return false;
      return true;
    });

    const score = element => {
      const hint = [
        element.placeholder,
        element.getAttribute("aria-label"),
        element.getAttribute("data-placeholder"),
        element.getAttribute("aria-placeholder"),
        element.getAttribute("data-testid"),
        element.getAttribute("name"),
        element.className,
        element.closest("form")?.getAttribute("aria-label"),
        element.parentElement?.innerText
      ].join(" ");
      let value = 0;
      if (element.matches('textarea[placeholder="Message"]')) value += 60;
      if (element.matches('textarea[data-hatch-composer-prehydration-input="true"]')) value += 45;
      if (element.matches('textarea[aria-label="Message"]')) value += 35;
      if (/message|chat|ask|prompt|composer|type|write|tanya|pesan|kirim/i.test(hint)) value += 5;
      if (/composer|message-input|chat-input|prompt-input|textbox/i.test(hint)) value += 4;
      if (element.matches('[role="textbox"],[contenteditable="true"],[contenteditable="plaintext-only"],.ProseMirror,[data-lexical-editor="true"]')) value += 2;
      if (element.closest("form,[data-testid*=composer i],[data-composer]")) value += 3;
      if (element.closest("form") && buttons(element.closest("form")).length) value += 3;
      if (element.closest("main,[role=main]")) value += 1;
      if (/search|cari|comment|feedback/i.test(hint)) value -= 20;
      return value;
    };
    if (!candidates.length) return null;
    const ranked = candidates.map(element => ({ element, score: score(element) }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const ties = ranked.filter(item => item.score === best.score);
    if (ties.length === 1) return best.element;
    // A single editable field in the main chat is a safe fallback even when Muse
    // changes its placeholder or removes accessibility labels.
    if (candidates.length === 1 && candidates[0].closest("main,[role=main]")) return candidates[0];
    ambiguous = true;
    return null;
  }
  function scope(e) {
    const form = e.closest('form,[data-testid="composer"],[data-composer]');
    if (form) return form;
    for (let p = e.parentElement, i = 0; p && i < 6; i++, p = p.parentElement) {
      if (p === document.body || p.matches("main,[role=main]")) break;
      if (
        buttons(p).some((b) => wordSend.test(title(b))) ||
        p.querySelector("input[type=file]")
      )
        return p;
    }
    return e.parentElement?.parentElement || e.parentElement;
  }
  function sendControl(e) {
    const isSend = button => {
      const label = title(button).trim();
      const testid = String(button.dataset?.testid || "").toLowerCase();
      const aria = String(button.getAttribute?.("aria-label") || "").trim();
      return wordSend.test(label) ||
        /^send$/i.test(aria) ||
        /^(send-button|send-message|composer-send|composer-send-button|send-message-button|hatch-composer-send-button)$/.test(testid);
    };
    const localRoot = scope(e);
    const localCandidates = buttons(localRoot).filter(isSend);
    if (localCandidates.length === 1) return localCandidates[0];
    if (localCandidates.length > 1) {
      const exact = localCandidates.filter(button =>
        /^send$/i.test(String(button.getAttribute?.("aria-label") || "").trim()) ||
        /hatch-composer-send-button/i.test(String(button.dataset?.testid || ""))
      );
      if (exact.length === 1) return exact[0];
      return null;
    }

    // Muse's current web UI exposes the send action as
    // button[aria-label="Send"]. It is not always inside the textarea's
    // immediate form/parent, so perform a page-level lookup as well.
    const globalCandidates = buttons(document).filter(isSend);
    const composerRoot = e.closest(
      'form,[data-testid*="composer" i],[data-testid*="hatch-composer" i],[data-composer]'
    );
    const sameComposer = composerRoot
      ? globalCandidates.filter(button => button.closest(
          'form,[data-testid*="composer" i],[data-testid*="hatch-composer" i],[data-composer]'
        ) === composerRoot)
      : [];
    if (sameComposer.length === 1) return sameComposer[0];
    if (sameComposer.length > 1) return null;

    const editorMain = e.closest("main,[role=main]");
    const sameMain = editorMain
      ? globalCandidates.filter(button => button.closest("main,[role=main]") === editorMain)
      : [];
    if (sameMain.length === 1) return sameMain[0];
    if (sameMain.length > 1) {
      const exact = sameMain.filter(button =>
        /^send$/i.test(String(button.getAttribute?.("aria-label") || "").trim()) ||
        /hatch-composer-send-button/i.test(String(button.dataset?.testid || ""))
      );
      if (exact.length === 1) return exact[0];
      return null;
    }
    if (globalCandidates.length === 1) return globalCandidates[0];
    if (globalCandidates.length > 1) return null;

    // Last resort: a submit button associated with the editor's own form,
    // or the only visible submit button in the same main chat region.
    const submits = all(document, 'button[type="submit"],[role="button"][type="submit"]').filter(visible);
    const form = e.closest("form");
    const sameForm = form ? submits.filter(button => button.closest("form") === form) : [];
    if (sameForm.length === 1) return sameForm[0];
    if (sameForm.length > 1) return null;
    const sameMainSubmits = editorMain
      ? submits.filter(button => button.closest("main,[role=main]") === editorMain)
      : [];
    return sameMainSubmits.length === 1 ? sameMainSubmits[0] : null;
  }
  // A key or button is only an intention. Never export its draft.
  function remember(e, text, batch = "", files = []) {
    if (!norm(text)) return;
    const item = {
      ...anchor(e),
      text,
      at: Date.now(),
      batch,
      files: Array.isArray(files) ? files.slice() : [],
    };
    intent = item;
    setTimeout(() => {
      if (intent === item) intent = null;
    }, 30000);
  }
  function acceptIntent() {
    if (!intent) return;
    const ctxEditor = intent.editor?.isConnected ? intent.editor : composer();
    if (Date.now() - intent.at > 30000 || !sameContext(intent, ctxEditor)) {
      intent = null;
      return;
    }
    if (!newMessage(intent, intent.text, intent.files)) return;
    current = intent;
    intent = null;
    task = clean(current.text).slice(0, 2000);
    current.text = "";
    serial++;
  }
  function attachmentControl(target, root, editor) {
    if (!target || !root?.contains(target)) return false;
    if (target.matches?.("input[type=file]")) return true;
    const label = target.closest?.("label");
    if (label?.control?.matches?.("input[type=file]")) return true;
    const b = target.closest?.("button,[role=button]");
    if (!b || !root.contains(b) || b === sendControl(editor)) return false;
    const hint = [
      title(b),
      b.dataset?.testid,
      b.getAttribute("name"),
      b.getAttribute("data-action"),
    ].join(" ");
    return /attach|lampir|upload|unggah|file|berkas|image|gambar|photo|foto|media|library|pustaka|gallery|galeri|document|dokumen|paperclip|clip/i.test(
      hint,
    );
  }
  for (const event of ["input", "change", "drop", "paste"])
    document.addEventListener(
      event,
      (e) => {
        if (mutating || !e.isTrusted || !job || job.clicked) return;
        if (
          scope(job.editor)?.contains(e.target) ||
          e.target.matches?.("input[type=file]")
        )
          job.edited = true;
      },
      true,
    );
  document.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted) return;
      if (
        !mutating &&
        job &&
        !job.clicked &&
        attachmentControl(event.target, scope(job.editor), job.editor)
      ) {
        job.edited = true;
      }
      const b = event.target.closest?.("button,[role=button]");
      if (!b) return;
      const e = composer();
      if (e && sendControl(e) === b && live(b)) remember(e, inputText(e));
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        !event.isTrusted ||
        event.key !== "Enter" ||
        event.isComposing ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const e = composer();
      if (e?.contains(event.target) && live(sendControl(e)))
        remember(e, inputText(e));
    },
    true,
  );
  function approvals() {
    const found = new Map();
    for (const yes of buttons(document).filter(
      (b) => approve.test(title(b)) && live(b),
    )) {
      const box = yes.closest(
        '[data-approval-id],[data-testid*="approval" i],[role=alertdialog],[role=dialog],dialog',
      );
      let card = box;
      if (!card || !buttons(card).some((b) => deny.test(title(b)))) {
        card = yes.parentElement;
        for (let i = 0; i < 5 && card; i++, card = card.parentElement) {
          if (buttons(card).some((b) => deny.test(title(b)))) break;
        }
      }
      if (
        !card ||
        card === document.body ||
        card.closest(userSelector + ",.markdown,pre,code") ||
        !buttons(card).some((b) => deny.test(title(b)))
      )
        continue;
      const id = card.getAttribute("data-approval-id");
      found.set(card, { id, yes, card });
    }
    return [...found.values()];
  }
  // Auto approval needs an explicit, single read-only operation with an exact
  // label. A generic Approve button, prose or category alone never qualifies.
  const safeActions = {
    get_current_time: [
      "time",
      /^(get current time|check current time|lihat waktu saat ini|cek waktu saat ini)$/i,
    ],
    get_weather: [
      "weather",
      /^(get weather|check weather|lihat cuaca|cek cuaca)$/i,
    ],
    calculate: [
      "math",
      /^(calculate|basic calculation|hitung|perhitungan dasar)$/i,
    ],
  };
  function safeAction({ id, yes, card }, enabled) {
    if (
      !id ||
      sentCards.has(id) ||
      !card.isConnected ||
      card.closest(content) ||
      !card.matches("[data-approval-id][data-action]") ||
      card.dataset.status !== "pending" ||
      card.querySelector(
        "input,textarea,select,iframe,a,[contenteditable],[data-action],[data-approval-id],form",
      ) ||
      card.closest("form") ||
      buttons(card).length !== 2 ||
      !live(yes)
    )
      return;
    // Extra payload or controls make the operation ambiguous.
    const parentDialog = card.parentElement?.closest(
      "[role=dialog],[role=alertdialog],dialog,[data-approval-id],[data-action]",
    );
    if (
      parentDialog ||
      card.querySelectorAll("button,[role=button]").length !== 2
    )
      return;
    const allowedData = [
      "data-approval-id",
      "data-status",
      "data-action",
      "data-action-label",
      "data-testid",
    ];
    for (const el of [card, ...card.querySelectorAll("*")]) {
      if (
        el
          .getAttributeNames()
          .some(
            (name) => name.startsWith("data-") && !allowedData.includes(name),
          )
      )
        return;
    }
    if (
      !/^(allow once|izinkan sekali|setujui|approve|approve once)$/i.test(
        norm(yes.innerText),
      )
    )
      return;
    const action = card.getAttribute("data-action");
    if (!Object.hasOwn(safeActions, action)) return;
    const [category, label] = safeActions[action];
    const heading = card.querySelector(
      "[data-action-label],h2,h3,[role=heading]",
    );
    if (
      !visible(heading) ||
      !buttons(card).some((b) => live(b) && deny.test(title(b)))
    )
      return;
    if (!enabled.includes(category) || !label.test(norm(heading.innerText)))
      return;
    const clone = card.cloneNode(true);
    clone.querySelectorAll("button,[role=button]").forEach((b) => b.remove());
    if (!label.test(norm(clone.textContent))) return;
    // Reject high-risk class tokens while allowing purely decorative borders.
    if (
      [card, ...card.querySelectorAll("*")].some((el) =>
        /(?:^|[^a-z])(pay|payment|order|delete|remove|erase|password|credential|bayar|hapus|sandi|token|otp|pin)(?:$|[^a-z])/i.test(
          el.getAttribute("class") || "",
        ),
      )
    )
      return;
    const meta = [
      // Decorative classes like "border" are not instructions.
      card.textContent,
      ...[card, ...card.querySelectorAll("*")].flatMap((el) =>
        Array.from(el.attributes, (attr) =>
          attr.name === "class" || attr.name === "style" ? "" : attr.value,
        ),
      ),
      card.parentElement?.getAttribute("aria-label"),
    ].join(" ");
    if (
      /pay|checkout|beli|bayar|order|transfer|purchase|wallet|hapus|delete|remove|erase|destroy|kredensial|credential|sandi|password|passkey|login|sign.?in|token|secret|otp|auth|pin\b|payment|account|rekening|kartu|akses|permission|pembelian|transaksi|kunci|bank|email|verifikasi|saldo|api.key|reset/i.test(
        meta,
      )
    )
      return;
    if (
      !/^(allow once|izinkan sekali|setujui|approve|approve once)$/i.test(
        title(yes),
      )
    )
      return;
    sentCards.add(id);
    yes.click();
    return category;
  }
  function snapshot(req) {
    pruneJob(false);
    const pending = approvals();
    const auto = [];
    if (!document.hidden && req.enabled?.length)
      for (const item of pending) {
        const category = safeAction(item, req.enabled);
        if (category) auto.push(category);
      }
    const user = last(userSelector);
    const msg = clean(messageBodyText(user));
    const messageId = user?.dataset.messageId || user?.id || digest(msg);
    const busy =
      !!last(
        '[data-status=streaming],[data-status=working],[data-testid="stop-button"],[data-testid="stop-generating"]',
      ) ||
      buttons(document).some((b) =>
        /^(stop generating|stop response|stop working|hentikan respons|hentikan pembuatan|hentikan tugas|stop|hentikan)$/i.test(
          title(b),
        ),
      );
    acceptIntent();
    if (
      current &&
      !sameContext(
        current,
        current.editor?.isConnected ? current.editor : composer(),
      )
    ) {
      current = null;
      task = "";
    }
    if (msg && messageId !== observed) {
      if (task && task !== msg.slice(0, 2000)) {
        task = "";
        current = null;
      }
      if (busy && !task && !intent) {
        task = msg.slice(0, 2000);
        serial++;
        current = { ...context(composer()), batch: "", external: true };
      }
      observed = messageId;
    }
    // A stream can pause for minutes. Only a marker after this user turn
    // can establish completion, even if the page recycled the same element.
    function currentMarker(sel) {
      const marker = last(sel);
      return !!(
        task &&
        user &&
        marker &&
        msg.slice(0, 2000) === task &&
        user.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    }
    const error = currentMarker(errorSelector),
      finished = currentMarker(finishSelector);
    const state = pending.length
      ? "waiting"
      : error
        ? "failed"
        : busy
          ? "working"
          : finished
            ? "done"
            : task
              ? "sent"
              : "";
    return {
      state,
      task,
      serial,
      run: task ? pageId + "-" + serial : "",
      completion: state === "done" && !!current && !current.external,
      batch: current?.batch || "",
      auto,
      pending: pending
        .map(({ id, card }, i) => digest(id || norm(card.innerText) + i))
        .slice(0, 100),
    };
  }
  const previews = (root) =>
    all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-testid="attachment"],[data-testid="attachment-preview"],[data-attachment-id],[aria-label*="remove file" i],[aria-label*="hapus lampiran" i],[aria-label*="remove attachment" i]',
    ).filter(visible);
  function attached(root) {
    const f = job.input,
      files = job.files;
    if (
      !f ||
      !root.contains(f) ||
      f.files.length !== files.length ||
      files.some((file, i) => file !== f.files[i]) ||
      all(root, "input[type=file]").some((x) => x !== f && x.files.length)
    )
      return false;
    const thumbnails = all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-attachment-id] img',
    ).filter(visible);
    if (
      thumbnails.length >
      files.filter((file) => file.type.startsWith("image/")).length
    )
      return false;
    for (const selector of [
      "[data-attachment-id]",
      '[data-testid="attachment"]',
      '[data-testid="attachment-preview"]',
      '[aria-label*="remove attachment" i]',
      '[aria-label*="remove file" i]',
      '[aria-label*="hapus lampiran" i]',
    ]) {
      const count = all(root, selector).filter(visible).length;
      if (count && count !== files.length) return false;
    }
    // Only accept an exact list. A substring or a count of anonymous thumbnails
    // cannot establish that these are the same uploads the user picked.
    const copy = root.cloneNode(true);
    copy
      .querySelectorAll(
        "input,textarea,[contenteditable],button,[role=button],svg,script,style",
      )
      .forEach((node) => node.remove());
    const names = files.map((file) => norm(file.name));
    if (new Set(names).size !== names.length) return false;
    const list = norm(copy.textContent);
    return [", ", ",", " ", "", " · ", "; "].some(
      (sep) => names.join(sep) === list,
    );
  }
  const writing = (root) =>
    !!all(
      root,
      "[role=progressbar],progress,[aria-busy=true],[data-uploading=true]",
    ).find(visible) || /uploading|mengunggah/i.test(root.innerText);
  function hasDraft(editor) {
    const root = scope(editor);
    return !!(
      norm(inputText(editor)) ||
      previews(root).length ||
      writing(root) ||
      all(root, "input[type=file]").some((f) => f.files.length)
    );
  }
  function jobExpired(j) {
    if (!j) return false;
    const now = Date.now();
    if (j.clicked) {
      return (
        now - j.touched > JOB_IDLE_TTL_MS ||
        now - j.at > JOB_TTL_MS + JOB_IDLE_TTL_MS
      );
    }
    return now - j.at > JOB_TTL_MS || now - j.touched > JOB_IDLE_TTL_MS;
  }
  function isJobConfirmed(j) {
    if (!j || !j.clicked) return false;
    if (j.confirmed) return true;
    if (newMessage(j, j.text, j.files)) {
      j.confirmed = true;
      acceptIntent();
      return true;
    }
    return false;
  }
  function sameUploadedFiles(j, root) {
    const f = j.input;
    return !!(
      f &&
      root &&
      root.contains(f) &&
      f.files.length === j.files.length &&
      j.files.every((file, i) => file === f.files[i]) &&
      !all(root, "input[type=file]").some((x) => x !== f && x.files.length)
    );
  }
  function hasForeignPreview(j, root) {
    const items = previews(root);
    if (!items.length) return false;
    const files = j.files || [];
    if (!files.length) return true;
    const thumbnails = all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-attachment-id] img',
    ).filter(visible);
    if (
      thumbnails.length >
      files.filter((file) => file.type.startsWith("image/")).length
    )
      return true;
    for (const selector of [
      "[data-attachment-id]",
      '[data-testid="attachment"]',
      '[data-testid="attachment-preview"]',
      '[aria-label*="remove attachment" i]',
      '[aria-label*="remove file" i]',
      '[aria-label*="hapus lampiran" i]',
    ]) {
      const count = all(root, selector).filter(visible).length;
      if (count > files.length) return true;
    }
    const names = files
      .map((file) => norm(file.name).toLowerCase())
      .filter(Boolean);
    for (const item of items) {
      if (item.matches("button,[role=button]")) continue;
      const clone = item.cloneNode(true);
      clone
        .querySelectorAll("button,[role=button],svg,script,style")
        .forEach((n) => n.remove());
      const label = norm(
        clone.textContent ||
          item.getAttribute("alt") ||
          item.getAttribute("data-file-name") ||
          item.getAttribute("data-filename") ||
          "",
      ).toLowerCase();
      if (label && !names.some((n) => label === n || label.includes(n))) {
        return true;
      }
    }
    return false;
  }
  function clearEditorText(e) {
    if (e.tagName === "TEXTAREA") {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(e, "");
      e.dispatchEvent(
        new InputEvent("input", {
          data: "",
          inputType: "deleteContentBackward",
          bubbles: true,
        }),
      );
      return;
    }
    const prev = document.activeElement;
    e.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(e);
    sel?.removeAllRanges();
    sel?.addRange(range);
    let deleted = false;
    try {
      mutating = true;
      deleted = document.execCommand("delete", false);
    } finally {
      mutating = false;
    }
    if (!deleted && norm(inputText(e))) {
      e.textContent = "";
      e.dispatchEvent(
        new InputEvent("input", {
          data: "",
          inputType: "deleteContentBackward",
          bubbles: true,
        }),
      );
    }
    if (
      prev &&
      prev !== e &&
      prev.isConnected &&
      typeof prev.focus === "function"
    ) {
      prev.focus();
    } else if (prev !== e && document.activeElement === e) {
      e.blur();
    }
  }
  // Partial safe cleanup: clean untouched bot text independently of file/preview/writing state,
  // clean files only when File object identities match exactly and no foreign previews exist.
  // Never clear genuine user drafts, user-edited text, or user-changed/clicked composer content.
  function cleanupComposer(j) {
    const result = { cleanedText: false, cleanedFiles: false, leftover: false };
    if (!j) return result;
    const e = j.editor;
    const validEditor = !!(
      e &&
      e.isConnected &&
      sameContext(j, e) &&
      composer() === e
    );
    if (
      j.clicked ||
      j.edited ||
      (!j.filledText && !j.filledFiles) ||
      !validEditor
    ) {
      result.leftover = !!(validEditor && hasDraft(e));
      return result;
    }
    const root = scope(e);
    const currentText = norm(inputText(e));
    if (j.filledText && currentText && currentText === norm(j.text)) {
      clearEditorText(e);
      result.cleanedText = !norm(inputText(e));
    }
    if (
      j.filledFiles &&
      sameUploadedFiles(j, root) &&
      !hasForeignPreview(j, root)
    ) {
      j.input.files = new DataTransfer().files;
      j.input.dispatchEvent(new Event("input", { bubbles: true }));
      j.input.dispatchEvent(new Event("change", { bubbles: true }));
      result.cleanedFiles = !j.input.files.length;
    }
    result.leftover = hasDraft(e);
    return result;
  }
  function releaseJob(clean = true) {
    const prev = job;
    job = null;
    if (clean && prev) return cleanupComposer(prev);
    return { cleanedText: false, cleanedFiles: false, leftover: false };
  }
  function pruneJob(allowConfirmed = false) {
    if (!job) return;
    if (job.clicked) {
      if ((allowConfirmed && isJobConfirmed(job)) || jobExpired(job)) {
        releaseJob(false);
      }
      return;
    }
    if (
      jobExpired(job) ||
      !job.editor?.isConnected ||
      !sameContext(job, job.editor)
    ) {
      releaseJob(true);
    }
  }
  function prepare(req) {
    pruneJob(true);
    const editor = composer();
    if (!editor) return ambiguous ? "ambiguous" : "wait";
    if (job) return "busy";
    const approved = reviewed;
    reviewed = null;
    if (
      !req.ticket ||
      !approved ||
      approved.ticket !== req.ticket ||
      Date.now() - approved.at > 120000 ||
      !unchanged(approved, editor)
    )
      return "changed";
    if (hasDraft(editor)) return "draft";
    if (approvals().length) return "approval";
    const now = Date.now();
    job = {
      id: req.id,
      ...anchor(editor),
      batch: req.batch || "",
      files: [],
      chunks: [],
      clicked: false,
      confirmed: false,
      filledText: false,
      filledFiles: false,
      at: now,
      touched: now,
    };
    return "ok";
  }
  function newChatCandidates() {
    const selector = 'button,a,[role="button"]';
    const candidates = all(document, selector).filter(live).map(element => {
      const aria = norm(element.getAttribute("aria-label"));
      const label = norm(aria || element.title || element.innerText);
      const pel = norm(element.getAttribute("data-pel-click") || element.dataset?.pelClick || "");
      const haystack = (label + " " + pel).toLowerCase();
      const isNewChat = /new[ _-]?(chat|conversation|thread)|chat[ _-]?new|start[ _-]?new[ _-]?(chat|conversation)|create[ _-]?new[ _-]?(chat|conversation)|chat baru|percakapan baru|obrolan baru|mulai chat baru/.test(haystack);
      if (!isNewChat) return null;
      const rect = element.getBoundingClientRect();
      if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top) ||
          rect.width <= 0 || rect.height <= 0) return null;
      const score = (/new chat|chat baru/i.test(aria) ? 10 : 0) +
        (/chat_new|new_chat|new_conversation/i.test(pel) ? 8 : 0) +
        (/new chat|new conversation|chat baru/i.test(label) ? 5 : 0);
      return { element, label: label.slice(0, 100), pel: pel.slice(0, 80), score,
        x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }).filter(Boolean);
    return candidates.sort((a,b)=>b.score-a.score);
  }
  function mainChatReturnCandidates() {
    return all(document, 'button,a,[role="button"]').filter(live).map(element => {
      const label = title(element);
      const pel = norm(element.getAttribute("data-pel-click") || element.dataset?.pelClick || "");
      if (pel !== "chat_thread_back_click" && !/^back to main chat$/i.test(label)) return null;
      const rect = element.getBoundingClientRect();
      if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top) ||
          rect.width <= 0 || rect.height <= 0) return null;
      return { element, label: label.slice(0, 100), pel, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }).filter(Boolean);
  }
  function chatsNavigationCandidates() {
    return all(document, 'button,a,[role="button"]').filter(live).map(element => {
      const label = title(element);
      const pel = norm(element.getAttribute("data-pel-click") || element.dataset?.pelClick || "");
      if (pel !== "chat_threads_open_click" && !/^chats(?:\s|$)/i.test(label)) return null;
      const rect = element.getBoundingClientRect();
      if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top) ||
          rect.width <= 0 || rect.height <= 0) return null;
      return { label: label.slice(0, 100), pel, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }).filter(Boolean);
  }
  function prepareNewChat() {
    if (job || reviewed) return { state: "busy" };
    const candidates = newChatCandidates();
    if (!candidates.length) {
      const back = mainChatReturnCandidates();
      if (back.length === 1) return {
        state: "navigate-main", x: Math.round(back[0].x), y: Math.round(back[0].y),
        label: back[0].label, beforeUrl: location.href
      };
      if (back.length > 1) return { state: "ambiguous-navigation" };
      const chats = chatsNavigationCandidates();
      if (chats.length === 1) return {
        state: "navigate-chats", x: Math.round(chats[0].x), y: Math.round(chats[0].y),
        label: chats[0].label, beforeUrl: location.href
      };
      if (chats.length > 1) return { state: "ambiguous-navigation" };
    }
    const editor = composer();
    if (!editor) return { state: ambiguous ? "ambiguous" : "not-ready" };
    if (!historyReady()) return { state: "history-loading" };
    if (hasDraft(editor)) return { state: "draft" };
    if (approvals().length) return { state: "approval" };
    if (last(museStopSelector) || buttons(document).some(button =>
      /^(stop|stop task|stop generating|hentikan)$/i.test(title(button))
    )) return { state: "busy" };
    if (!candidates.length) {
      const visibleControls = buttons(document).slice(0, 60).map(element => ({
        label: norm(element.getAttribute("aria-label") || element.title || element.innerText).slice(0, 80),
        pel: norm(element.getAttribute("data-pel-click") || element.dataset?.pelClick || "").slice(0, 80),
        testid: norm(element.getAttribute("data-testid") || "").slice(0, 80)
      })).filter(item => item.label || item.pel || item.testid).slice(0, 20);
      return { state: "not-found", candidates: visibleControls };
    }
    const best = candidates[0];
    const tied = candidates.filter(item => item.score === best.score);
    if (tied.length !== 1) {
      return { state: "ambiguous", candidates: candidates.slice(0,5).map(item=>({label:item.label,pel:item.pel})) };
    }
    return {
      state: "ready",
      x: Math.round(best.x),
      y: Math.round(best.y),
      label: best.label,
      beforeUrl: location.href,
      beforeThread: context(editor).thread
    };
  }
  function inspectNewChatState(beforeUrl, beforeThread) {
    const editor = composer();
    if (!editor) return { state: "loading", url: location.href };
    const current = context(editor);
    const changed = current.route !== beforeUrl || current.thread !== beforeThread;
    return {
      state: changed && historyReady() ? "ready" : "loading",
      url: location.href,
      thread: current.thread,
      composer: true,
      historyReady: historyReady()
    };
  }
  function dispatch(req) {
    if (!origins.includes(location.origin) || top !== self) return "blocked";
    if (typeof req === "string" && same(req, probe)) return proof;
    if (
      !req ||
      typeof req !== "object" ||
      !hasOwn.call(req, "nonce") ||
      !same(req.nonce, nonce)
    )
      return "blocked";
    if (req.op === "inspect") return inspect(req);
    if (req.op === "newChatPrepare") return prepareNewChat();
    if (req.op === "newChatState") return inspectNewChatState(req.beforeUrl, req.beforeThread);
    if (req.op === "diagnose") {
      const editor = composer();
      const candidates = all(document, 'textarea,input[type="text"],input:not([type]),[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]')
        .filter(visible).slice(0, 12).map(element => ({
          tag: element.tagName,
          role: element.getAttribute("role") || "",
          placeholder: String(element.getAttribute("placeholder") || element.getAttribute("data-placeholder") || "").slice(0, 80),
          aria: String(element.getAttribute("aria-label") || "").slice(0, 80),
          testid: String(element.getAttribute("data-testid") || "").slice(0, 80),
          editable: !!element.isContentEditable,
          disabled: !!element.disabled
        }));
      return {
        page: document.readyState !== "loading",
        historyReady: historyReady(),
        historyMotion: all(document, '[role="log"][data-initial-history-motion]')
          .filter(visible).map(node => node.getAttribute("data-initial-history-motion")),
        composer: !!editor,
        send: !!(editor && sendControl(editor)),
        sendCandidates: buttons(document).filter(button => {
          const label = title(button).trim();
          const testid = String(button.dataset?.testid || "");
          return wordSend.test(label) || /^send$/i.test(button.getAttribute?.("aria-label") || "") ||
            /send|hatch-composer/i.test(testid);
        }).slice(0, 12).map(button => ({
          tag: button.tagName,
          label: String(button.getAttribute?.("aria-label") || button.title || button.innerText || "").slice(0, 80),
          testid: String(button.dataset?.testid || "").slice(0, 80),
          disabled: !!button.disabled || button.getAttribute?.("aria-disabled") === "true",
          type: String(button.getAttribute?.("type") || "")
        })),
        task: !!(last(userSelector) || last(assistantSelector) || last(genericMessageSelector)),
        files: !!(editor && scope(editor).querySelector("input[type=file]")),
        messageCount: all(document, '[data-message-item="true"],[data-message-id]').filter(visible).length,
        userMessageCount: all(document, userSelector).filter(visible).length,
        assistantMessageCount: all(document, assistantSelector).filter(visible).length,
        latestUserLength: messageBodyText(last(userSelector)).length,
        latestAssistantLength: assistantMessageText(last(assistantSelector)).length,
        messageRoles: all(document, museMessageItemSelector).slice(-20).map(node => ({
          role: node.getAttribute("data-message-role") || node.getAttribute("data-message-author-role") || "",
          id: messageKey(node),
          chars: messageBodyText(node).length
        })),
        candidateCount: candidates.length,
        candidates
      };
    }
    if (req.op === "teamResult") {
      if (!job || !job.clicked || req.id !== job.id) return { state: "waiting", response: "" };
      job.touched = Date.now();
      const ctxEditor = job.editor?.isConnected ? job.editor : composer();
      if (!sameContext(job, ctxEditor)) return { state: "interrupted", response: "" };
      if (!job.confirmed) return { state: "waiting", response: "" };
      const user = matchingUserMessage(job, job.text);
      const rows = messageRows();
      const roles = rows.map(row => messageRole(row));
      const userRows = rows.filter((row,index) => roles[index] === "user");
      const assistantRows = rows.filter((row,index) => roles[index] === "assistant");
      // Prefer messages that follow the exact user prompt. If Muse's user-row role
      // marker is absent/recycled, fall back to assistant bubbles whose identity or
      // content changed after this job's pre-send snapshot.
      const turnReplies = user ? matchingAssistantReplies(user, job.text) : [];
      const fallbackReplies = newAssistantReplies(job);
      const replies = turnReplies.length ? turnReplies : fallbackReplies;
      const response = replies.map(assistantMessageText).filter(Boolean).join("\n\n").slice(0, 16000);
      const latestReply = replies.at(-1) || null;
      const streamingSkeleton = !!(latestReply && all(latestReply, '[data-slot="skeleton"]').some(visible));
      const typingStatus = all(document, '[role="status"]').some(node =>
        visible(node) && /assistant is typing/i.test(norm(node.innerText || node.textContent))
      );
      const busy =
        streamingSkeleton ||
        typingStatus ||
        !!last(museStopSelector) ||
        !!last('[data-status=streaming],[data-status=working],[data-testid="stop-button"],[data-testid="stop-generating"]') ||
        buttons(document).some((b) =>
          /^(stop generating|stop response|stop working|hentikan respons|hentikan pembuatan|hentikan tugas|stop|hentikan)$/i.test(title(b))
        );
      return {
        state: busy ? "working" : response ? "candidate" : "waiting",
        response,
        length: response.length,
        diagnostics: {
          messageRows: rows.length,
          baselineRows: job.messageItemCount,
          userRows: userRows.length,
          assistantRows: assistantRows.length,
          matchedUserChars: user ? messageBodyText(user).length : 0,
          userMarkerMatched: !!user,
          fallbackReplyMode: !turnReplies.length && replies.length > 0,
          replyBubbles: replies.length,
          replyChars: replies.map(row => assistantMessageText(row).length),
          lastRoles: roles.slice(-12)
        }
      };
    }
    if (req.op === "snapshot") return snapshot(req);
    if (req.op === "prepare") return prepare(req);
    if (req.op === "clear") {
      pruneJob(true);
      if (!job) return "ok";
      if (job.clicked) return "busy";
      if (req.id === job.id || req.force === true) {
        const res = releaseJob(true);
        return res.leftover ? "leftover" : "ok";
      }
      return "lost";
    }
    if (job && jobExpired(job)) {
      const wasClicked = job.clicked;
      releaseJob(!wasClicked);
      return req.op === "verify" && wasClicked ? "uncertain" : "lost";
    }
    if (!job || req.id !== job.id) return "lost";
    job.touched = Date.now();
    const e = job.editor;
    if (req.op === "markSent") {
      // This acknowledgement follows a native Electron mouse event. Handle it
      // before unchanged(): a successful send intentionally clears the composer
      // and inserts a new user message, so the pre-send baseline has changed.
      if (!job.readyToClick) return "lost";
      if (Date.now() - job.readyToClick.at > 5000) return "uncertain";
      if (!sameContext(job, e?.isConnected ? e : composer())) return "uncertain";
      job.clicked = true;
      job.touched = Date.now();
      return "clicked";
    }
    if (req.op === "verify") {
      if (!job.clicked) return "invalid";
      const ctxEditor = e?.isConnected ? e : composer();
      if (!sameContext(job, ctxEditor)) return "uncertain";
      if (newMessage(job, job.text, job.files)) {
        job.confirmed = true;
        job.userMarkerVerified = !!matchingUserMessage(job, job.text);
        job.replyMarkerFallback = !job.userMarkerVerified;
        acceptIntent();
        return job.userMarkerVerified ? "confirmed" : "confirmed-reply-fallback";
      }
      return "wait";
    }
    if (job.clicked) return "lost";
    if (!e.isConnected || composer() !== e) {
      releaseJob(false);
      return "lost";
    }
    if (!unchanged(job, e)) {
      releaseJob(sameContext(job, e));
      return "changed";
    }
    if (job.edited) {
      releaseJob(false);
      return "draft";
    }
    if (req.op === "chunk") {
      job.chunks.push(Uint8Array.from(atob(req.bytes), (c) => c.charCodeAt(0)));
      if (req.name) {
        job.files.push(new File(job.chunks, req.name, { type: req.mime }));
        job.chunks = [];
      }
      return "ok";
    }
    const root = scope(e);
    if (req.op === "fill") {
      if (norm(inputText(e)) || previews(root).length || writing(root)) {
        releaseJob(false);
        return "draft";
      }
      if (all(root, "input[type=file]").some((f) => f.files.length)) {
        releaseJob(false);
        return "draft";
      }
      if (job.files.length) {
        const dt = new DataTransfer();
        job.files.forEach((file) => dt.items.add(file));
        const inputs = all(root, "input[type=file]").filter(
          (i) => !i.disabled && (job.files.length === 1 || i.multiple),
        );
        if (inputs.length !== 1) {
          releaseJob(false);
          return "attachment";
        }
        const f = (job.input = inputs[0]);
        job.filledFiles = true;
        f.files = dt.files;
        f.dispatchEvent(new Event("input", { bubbles: true }));
        f.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (!unchanged(job, e) || !e.isConnected || norm(inputText(e))) {
        releaseJob(true);
        return "draft";
      }
      job.text = req.text;
      job.filled = Date.now();
      job.filledText = true;
      if (e.tagName === "TEXTAREA" || e.tagName === "INPUT") {
        const prototype = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value").set.call(e, req.text);
        e.dispatchEvent(new InputEvent("input", {
          data: req.text,
          inputType: "insertText",
          bubbles: true,
        }));
        e.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        e.focus();
        let inserted = false;
        try {
          mutating = true;
          inserted = document.execCommand("insertText", false, req.text);
        } finally {
          mutating = false;
        }
        if (!inserted && !norm(inputText(e))) {
          e.dispatchEvent(
            new InputEvent("beforeinput", {
              data: req.text,
              inputType: "insertText",
              bubbles: true,
              cancelable: true,
            }),
          );
        }
      }
      return "ok";
    }
    if (req.op === "send") {
      if (norm(inputText(e)) !== norm(job.text)) {
        releaseJob(false);
        return "draft";
      }
      if (approvals().length) {
        const res = releaseJob(true);
        return res.leftover ? "leftover" : "approval";
      }
      if (
        !job.files.length &&
        (previews(root).length ||
          writing(root) ||
          all(root, "input[type=file]").some((f) => f.files.length))
      ) {
        releaseJob(false);
        return "draft";
      }
      if (job.files.length) {
        if (
          /failed to upload|upload failed|gagal mengunggah|unggahan gagal/i.test(
            root.innerText,
          )
        ) {
          const res = releaseJob(true);
          return res.leftover ? "leftover" : "attachment";
        }
        if (writing(root)) {
          job.filled = Date.now();
          return "wait";
        }
        if (Date.now() - job.filled < 1600) return "wait";
        if (!attached(root)) {
          if (Date.now() - job.filled > 6500) {
            const res = releaseJob(true);
            return res.leftover ? "leftover" : "attachment";
          }
          return "wait";
        }
      }
      const button = sendControl(e);
      if (!button) return "send-missing";
      if (!live(button)) return "wait";
      // Do not call HTMLElement.click() from page JavaScript: it creates an
      // untrusted click. Return a viewport point so Electron can synthesize a
      // native mouse event and Muse receives the same trusted interaction as
      // a real user click.
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (!Number.isFinite(x) || !Number.isFinite(y) ||
          x < 0 || y < 0 || x > innerWidth || y > innerHeight ||
          rect.width <= 0 || rect.height <= 0) return "wait";
      job.readyToClick = { button, x, y, at: Date.now() };
      remember(e, job.text, job.batch, job.files);
      return { state: "ready", x: Math.round(x), y: Math.round(y) };
    }
    return "invalid";
  }
  try {
    Object.defineProperty(window, slot, {
      value: dispatch,
      writable: false,
      configurable: false,
      enumerable: false,
    });
    return true;
  } catch (e) {
    return false;
  }
})
