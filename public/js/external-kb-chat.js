/* External Knowledge Base assistant — floating chat window (admin / superadmin).
 *
 * Loaded by js/sidebar.js for admin+ users. Shows nothing unless the server reports
 * the assistant as enabled (GET /api/external-kb/status). The conversation lives in
 * sessionStorage only: it survives page navigation within the tab and is gone when
 * the tab closes. Answers are rendered from a small, escaped Markdown subset — the
 * raw answer text is never inserted as HTML.
 */
(function () {
    'use strict';
    if (window.__extKbChatLoaded) return;
    window.__extKbChatLoaded = true;

    const STORE_KEY = 'extKbChat';
    const STATUS_KEY = 'extKbStatus';
    const STATUS_TTL_MS = 5 * 60 * 1000;

    // ── State (sessionStorage) ───────────────────────────────────────────────
    function newId() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        const b = crypto.getRandomValues(new Uint8Array(16));
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
    function loadState() {
        try {
            const s = JSON.parse(sessionStorage.getItem(STORE_KEY));
            if (s && typeof s.conversationId === 'string' && Array.isArray(s.messages)) return s;
        } catch (e) { /* ignore */ }
        return { conversationId: newId(), messages: [], open: false };
    }
    let state = loadState();
    function saveState() {
        try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* quota — ignore */ }
    }

    async function getStatus() {
        try {
            const cached = JSON.parse(sessionStorage.getItem(STATUS_KEY));
            if (cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status;
        } catch (e) { /* ignore */ }
        const res = await fetch('/api/external-kb/status');
        if (!res.ok) return { enabled: false };
        const status = await res.json();
        try { sessionStorage.setItem(STATUS_KEY, JSON.stringify({ at: Date.now(), status })); } catch (e) { /* ignore */ }
        return status;
    }

    // ── Safe Markdown subset ────────────────────────────────────────────────
    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function inline(text) {
        let s = esc(text);
        s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
        s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
        s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
            '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        return s;
    }
    // Lists nest by indentation: an item indented 2+ spaces deeper than the previous level opens
    // a sub-list inside the open <li>; a shallower item closes levels until its own. A blank line
    // between items keeps the list going; an indented plain line continues the open item.
    function renderMarkdown(md) {
        const lines = String(md).replace(/\r\n/g, '\n').replace(/\t/g, '    ').split('\n');
        const stack = [];            // open lists, outermost first: { type: 'ul' | 'ol', indent }
        let html = '', para = [], blankSeen = false;
        const flushPara = () => { if (para.length) { html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; } };
        const closeLevel = () => { html += `</li></${stack.pop().type}>`; };
        const closeLists = () => { while (stack.length) closeLevel(); };
        for (const raw of lines) {
            const line = raw.trimEnd();
            let m;
            if (!line.trim()) { flushPara(); blankSeen = true; continue; }
            const wasBlank = blankSeen;
            blankSeen = false;
            if ((m = line.match(/^(\s*)(?:([-*•])|\d+[.)])\s+(.*)$/))) {
                flushPara();
                const indent = m[1].length, type = m[2] ? 'ul' : 'ol';
                while (stack.length > 1 && indent < stack[stack.length - 1].indent - 1) closeLevel();
                const top = stack[stack.length - 1];
                if (!top || indent > top.indent + 1) {                 // first item, or one level deeper
                    html += `<${type}>`;
                    stack.push({ type, indent });
                } else if (top.type !== type) {                        // same level, other list type
                    closeLevel();
                    html += `<${type}>`;
                    stack.push({ type, indent });
                } else {
                    html += '</li>';                                   // sibling item
                }
                html += `<li>${inline(m[3])}`;
                continue;
            }
            if (stack.length && !wasBlank && /^\s+/.test(line)) {      // continuation of the open item
                html += `<br>${inline(line.trim())}`;
                continue;
            }
            closeLists();
            if ((m = line.match(/^#{1,6}\s+(.*)$/))) {
                flushPara(); html += `<p><strong>${inline(m[1])}</strong></p>`; continue;
            }
            para.push(line);
        }
        flushPara(); closeLists();
        return html;
    }

    // ── Styles ──────────────────────────────────────────────────────────────
    const CSS = `
/* Desktop: round button at the top right, just left of the floating help button
   (#globalHelpBtn: top 7px, right 20px, 45px) — same size and colour, 6px apart.
   The global button rule adds padding/margins, so both are reset here. */
#extKbFab { position: fixed; top: 7px; right: 71px; z-index: 2000; width: 45px; height: 45px;
  margin: 0; padding: 0; border-radius: 50%; border: none; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  background-color: var(--info); color: #fff; box-shadow: 0 4px 6px rgba(0,0,0,.3);
  transition: transform .2s, background-color .2s; }
#extKbFab:hover { background-color: #138496; transform: scale(1.1); }
#extKbFab.active { box-shadow: 0 0 0 3px var(--bg-card), 0 0 0 5px var(--info); }
body.extkb-no-help #extKbFab { right: 20px; }
/* Mobile: the help button lives in the top banner, so the chat button does too (hidden elsewhere) */
#extKbBannerBtn { display: none; }
#extKbPanel { position: fixed; right: 20px; top: 60px; z-index: 2500; width: 400px; max-width: calc(100vw - 40px);
  height: min(620px, calc(100vh - 80px)); display: none; flex-direction: column; overflow: hidden;
  background: var(--bg-card); color: var(--text-main); border: 1px solid var(--border-color);
  border-radius: 12px; box-shadow: 0 10px 30px var(--shadow); }
#extKbPanel.open { display: flex; }
.extkb-head { display: flex; align-items: center; gap: 6px; padding: 10px 12px; background: var(--info); color: #fff; }
.extkb-head .extkb-title { flex: 1; font-weight: 600; font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.extkb-iconbtn { background: transparent; border: none; color: #fff; cursor: pointer; width: 32px; height: 32px;
  padding: 0; margin: 0; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; }
.extkb-iconbtn:hover { background: rgba(255,255,255,.18); }
.extkb-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.extkb-intro { color: var(--text-muted); font-size: .9em; line-height: 1.45; }
.extkb-msg { max-width: 88%; padding: 8px 11px; border-radius: 10px; line-height: 1.45; font-size: .93em; overflow-wrap: anywhere; }
.extkb-msg p { margin: 0 0 6px; } .extkb-msg p:last-child { margin-bottom: 0; }
.extkb-msg ul, .extkb-msg ol { margin: 4px 0 6px; padding-left: 20px; }
.extkb-msg li ul, .extkb-msg li ol { margin: 2px 0; padding-left: 18px; }
.extkb-msg li ul { list-style-type: circle; }
.extkb-msg code { background: var(--bg-hover); padding: 0 3px; border-radius: 3px; }
.extkb-msg a { color: var(--primary); }
.extkb-user { align-self: flex-end; background: var(--primary); color: #fff; white-space: pre-wrap; }
.extkb-bot { align-self: flex-start; background: var(--bg-hover); border: 1px solid var(--border-color); }
.extkb-error { align-self: flex-start; border: 1px solid var(--danger); color: var(--danger); background: transparent; }
.extkb-sources { margin-top: 6px; font-size: .85em; color: var(--text-muted); }
.extkb-typing { align-self: flex-start; display: flex; gap: 4px; padding: 10px 12px; }
.extkb-typing span { width: 7px; height: 7px; border-radius: 50%; background: var(--text-muted); animation: extkbDot 1.2s infinite; }
.extkb-typing span:nth-child(2) { animation-delay: .2s; } .extkb-typing span:nth-child(3) { animation-delay: .4s; }
@keyframes extkbDot { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
.extkb-foot { border-top: 1px solid var(--border-color); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
.extkb-foot textarea { width: 100%; box-sizing: border-box; resize: none; min-height: 44px; max-height: 120px; padding: 8px;
  border: 1px solid var(--border-color); border-radius: 6px; background: var(--input-bg); color: var(--text-main); font: inherit; }
.extkb-foot-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.extkb-note { font-size: .75em; color: var(--text-muted); }
.extkb-foot-row button { margin: 0; }
@media (max-width: 768px) {
  body.has-mobile-banner #extKbFab { display: none !important; }
  #extKbBannerBtn { display: flex; align-items: center; justify-content: center; width: 48px; height: 48px;
    margin: 0; padding: 0; background: transparent; border: none; color: #fff; cursor: pointer;
    border-radius: 50%; flex-shrink: 0; transition: background .15s; }
  #extKbBannerBtn:hover, #extKbBannerBtn.active { background: rgba(255,255,255,.18); }
  #extKbPanel { left: 0; right: 0; bottom: 0; top: 56px; width: auto; max-width: none; height: auto;
    border-radius: 0; border-left: none; border-right: none; }
  body:not(.has-mobile-banner) #extKbPanel { top: 60px; }
}
@media print { #extKbFab, #extKbBannerBtn, #extKbPanel { display: none !important; } }`;

    // Stylised firefighter: helmet dome with front badge and wide brim, face below.
    const iconFirefighter = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 0 1 15 0"/><path d="M1.5 12h21"/><path d="M10 2.5h4v3.8l-2 1.7-2-1.7z"/><path d="M6.5 12v1.5a5.5 5.5 0 0 0 11 0V12"/><path d="M9.8 14.4h.01M14.2 14.4h.01"/><path d="M10 16.9q2 1.4 4 0"/></svg>`;
    const ICON_NEW = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
    const ICON_CLOSE = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

    // ── UI ──────────────────────────────────────────────────────────────────
    let els = null;
    let busy = false;
    let maxChars = 2000;
    let kbName = 'Knowledge Base Assistant';

    function build() {
        const style = document.createElement('style');
        style.id = 'extKbChatStyle';
        style.textContent = CSS;
        document.head.appendChild(style);

        const makeButton = (id, iconSize) => {
            const b = document.createElement('button');
            b.id = id;
            b.type = 'button';
            b.title = `Ask the ${kbName}`;
            b.setAttribute('aria-label', b.title);
            b.setAttribute('aria-expanded', 'false');
            b.innerHTML = iconFirefighter(iconSize);
            b.addEventListener('click', () => setOpen(!state.open, true));
            return b;
        };
        const fab = makeButton('extKbFab', 30);
        if (!document.getElementById('globalHelpBtn')) document.body.classList.add('extkb-no-help');
        // Mobile banner (injected by help.js): sit just before its help button
        const bannerHelp = document.getElementById('mobileBannerHelp');
        const bannerBtn = bannerHelp ? makeButton('extKbBannerBtn', 26) : null;
        if (bannerBtn) bannerHelp.parentNode.insertBefore(bannerBtn, bannerHelp);

        const panel = document.createElement('div');
        panel.id = 'extKbPanel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', kbName);
        panel.innerHTML = `
            <div class="extkb-head">
                <span class="extkb-title"></span>
                <button type="button" class="extkb-iconbtn" id="extKbNew" title="Start a new conversation">${ICON_NEW}</button>
                <button type="button" class="extkb-iconbtn" id="extKbClose" title="Close the assistant window">${ICON_CLOSE}</button>
            </div>
            <div class="extkb-body" id="extKbBody" aria-live="polite"></div>
            <div class="extkb-foot">
                <textarea id="extKbInput" rows="2" placeholder="Ask a question…"
                    title="Type your question — Enter to send, Shift+Enter for a new line"></textarea>
                <div class="extkb-foot-row">
                    <span class="extkb-note" id="extKbCount"></span>
                    <button type="button" class="btn-primary btn-sm" id="extKbSend" title="Send your question to the knowledge base">Send</button>
                </div>
            </div>`;
        panel.querySelector('.extkb-title').textContent = kbName;

        document.body.appendChild(fab);
        document.body.appendChild(panel);
        els = {
            buttons: [fab, bannerBtn].filter(Boolean), panel,
            body: panel.querySelector('#extKbBody'),
            input: panel.querySelector('#extKbInput'),
            send: panel.querySelector('#extKbSend'),
            count: panel.querySelector('#extKbCount'),
        };
        els.input.maxLength = maxChars;

        panel.querySelector('#extKbClose').addEventListener('click', () => setOpen(false));
        panel.querySelector('#extKbNew').addEventListener('click', newConversation);
        els.send.addEventListener('click', send);
        els.input.addEventListener('input', updateCount);
        els.input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
        });
        document.addEventListener('keydown', (e) => {
            const confirmOpen = document.getElementById('customConfirmModal')?.style.display === 'flex';
            if (e.key === 'Escape' && state.open && !confirmOpen && !document.querySelector('.modal[style*="block"]')) setOpen(false);
        });

        render();
        updateCount();
        if (state.open) setOpen(true, false);   // reopened after navigation: no focus (no keyboard pop-up on phones)
    }

    function setOpen(open, focus) {
        state.open = open;
        saveState();
        els.panel.classList.toggle('open', open);
        els.buttons.forEach(b => { b.classList.toggle('active', open); b.setAttribute('aria-expanded', String(open)); });
        if (open) { scrollToEnd(); if (focus) els.input.focus(); }
    }

    function updateCount() {
        const n = els.input.value.length;
        els.count.textContent = n > maxChars * 0.8 ? `${n} / ${maxChars}` : 'AI answers can be wrong — check the source document.';
    }

    function scrollToEnd() { els.body.scrollTop = els.body.scrollHeight; }

    function render() {
        let html = '';
        if (!state.messages.length) {
            html = `<div class="extkb-intro">Ask a question about the documents in the <strong>${esc(kbName)}</strong>.
                Follow-up questions in the same conversation keep their context; use + to start over.
                The conversation is kept only in this browser tab.</div>`;
        }
        for (const m of state.messages) {
            if (m.role === 'user') {
                html += `<div class="extkb-msg extkb-user">${esc(m.text)}</div>`;
            } else if (m.role === 'error') {
                html += `<div class="extkb-msg extkb-error">${esc(m.text)}</div>`;
            } else {
                let src = '';
                if (Array.isArray(m.sources) && m.sources.length) {
                    src = '<div class="extkb-sources"><strong>Sources:</strong><ul>' + m.sources.map(s =>
                        s.url && /^https?:\/\//i.test(s.url)
                            ? `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a></li>`
                            : `<li>${esc(s.title)}</li>`).join('') + '</ul></div>';
                }
                html += `<div class="extkb-msg extkb-bot">${renderMarkdown(m.text)}${src}</div>`;
            }
        }
        if (busy) html += '<div class="extkb-typing" title="Waiting for an answer"><span></span><span></span><span></span></div>';
        els.body.innerHTML = html;
        els.send.disabled = busy;
        scrollToEnd();
    }

    async function newConversation() {
        if (busy) return;
        if (state.messages.length && typeof window.confirmAction === 'function') {
            const ok = await window.confirmAction('New conversation', 'Clear this conversation and start a new one?');
            if (!ok) return;
        }
        state = { conversationId: newId(), messages: [], open: true };
        saveState();
        render();
        els.input.focus();
    }

    async function send() {
        const question = els.input.value.trim();
        if (!question || busy) return;
        state.messages.push({ role: 'user', text: question });
        els.input.value = '';
        updateCount();
        busy = true;
        saveState();
        render();
        try {
            const res = await fetch('/api/external-kb/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question, conversationId: state.conversationId }),
            });
            let data = {};
            try { data = await res.json(); } catch (e) { /* non-JSON */ }
            if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
            state.messages.push({ role: 'bot', text: data.answer, sources: data.sources || [] });
        } catch (e) {
            state.messages.push({ role: 'error', text: e.message || 'The knowledge base could not answer.' });
            if (typeof window.showToast === 'function') window.showToast(e.message || 'The knowledge base could not answer.', 'error');
        } finally {
            busy = false;
            saveState();
            render();
            els.input.focus();
        }
    }

    // ── Boot ────────────────────────────────────────────────────────────────
    async function init() {
        try {
            const status = await getStatus();
            if (!status || !status.enabled) return;
            kbName = status.name || kbName;
            maxChars = status.maxQuestionChars || maxChars;
            build();
        } catch (e) { /* assistant unavailable — show nothing */ }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
