/* AWS Console Guard - content script for AWS console pages. */
(function () {
  'use strict';
  if (window.__acgLoaded) return;
  window.__acgLoaded = true;
  const G = globalThis.Guard;
  let rules = [], settings = Object.assign({}, G.DEFAULT_SETTINGS), look = null, ident = null, host = null, shadow = null;
  let baseTitle = null, lastKey = '';

  // ---------------------------------------------------------------- identity
  function domIdentity() {
    const out = { source: 'page' };
    const meta = document.querySelector('meta[name="awsc-session-data"]');
    if (meta) {
      try { const j = JSON.parse(meta.content); out.account = j.accountId || ''; out.alias = j.accountAlias || ''; out.arn = j.sessionArn || j.arn || ''; } catch (e) { out.account = G.accountFromText(meta.content); }
    }
    if (!out.account) {
      const btn = document.querySelector('[data-testid="awsc-nav-account-menu-button"], #nav-usernameMenu, [data-testid="more-menu__awsc-nav-account-menu-button"]');
      if (btn) out.account = G.accountFromText(btn.textContent + ' ' + (btn.getAttribute('aria-label') || ''));
    }
    if (out.arn) { const a = G.parseArn(out.arn); if (a) { out.role = a.role; out.user = a.user; } }
    return out;
  }

  function readIdentity() {
    const url = G.parseConsoleUrl(location.href);
    return G.mergeIdentity(
      url.account ? { account: url.account, source: 'url' } : null,
      G.parseUserInfoCookie(document.cookie),
      domIdentity(),
      { region: url.region, service: url.service }
    );
  }

  // ---------------------------------------------------------------- UI (shadow DOM, isolated from the console's CSS)
  const CSS = `
    :host { all: initial; }
    .frame { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; box-shadow: inset 0 0 0 4px var(--c); }
    .pill { position: fixed; left: 12px; bottom: 12px; z-index: 2147483647; display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 8px;
      border-radius: 999px; background: var(--c); color: #fff; font: 600 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
      box-shadow: 0 4px 14px rgba(0,0,0,.28); cursor: default; user-select: none; max-width: 60vw; }
    .pill .env { background: rgba(255,255,255,.22); border-radius: 999px; padding: 2px 7px; letter-spacing: .04em; }
    .pill .sub { font-weight: 500; opacity: .92; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pill .warn { background: #fff; color: #b0081b; border-radius: 999px; padding: 2px 7px; }
    .pill button { all: unset; cursor: pointer; opacity: .8; padding: 0 2px; font-size: 14px; }
    .pill button:hover { opacity: 1; }
    .pill.min .sub, .pill.min .warn { display: none; }
    .back { position: fixed; inset: 0; background: rgba(15,20,30,.55); z-index: 2147483647; display: flex; align-items: center; justify-content: center; }
    .modal { width: min(460px, 92vw); background: #fff; color: #16191f; border-radius: 12px; overflow: hidden; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; box-shadow: 0 20px 60px rgba(0,0,0,.4); }
    .modal .bar { background: var(--c); color: #fff; padding: 12px 16px; font-weight: 700; font-size: 15px; }
    .modal .body { padding: 14px 16px; }
    .modal .what { font-weight: 700; }
    .modal code { background: #f2f3f3; padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, Consolas, monospace; }
    .modal input { width: 100%; box-sizing: border-box; margin-top: 8px; padding: 8px 10px; border: 1px solid #aab7b8; border-radius: 6px; font: inherit; }
    .modal .row { display: flex; gap: 8px; justify-content: flex-end; padding: 0 16px 14px; }
    .modal button { font: 600 13px system-ui, sans-serif; padding: 8px 14px; border-radius: 6px; border: 1px solid #aab7b8; background: #fff; cursor: pointer; }
    .modal button.go { background: var(--c); border-color: var(--c); color: #fff; }
    .modal button.go:disabled { opacity: .45; cursor: not-allowed; }`;

  function ensureHost() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement('div');
    host.id = 'acg-root';
    shadow = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
  }

  function render() {
    if (!ident || !look) return;
    ensureHost();
    host.style.setProperty('--c', look.color);
    shadow.innerHTML = '';
    const style = document.createElement('style'); style.textContent = CSS; shadow.appendChild(style);
    if (!look.show) return;
    if (settings.frame) { const f = document.createElement('div'); f.className = 'frame'; shadow.appendChild(f); }
    if (settings.pill) {
      const p = document.createElement('div');
      p.className = 'pill' + (sessionStorage.getItem('acg-min') ? ' min' : '');
      p.title = [look.label, ident.account && G.formatAccount(ident.account, settings.maskAccount), ident.role && `role ${ident.role}`, ident.user, ident.region && `region ${ident.region}`].filter(Boolean).join('\n');
      const env = document.createElement('span'); env.className = 'env'; env.textContent = look.envLabel;
      const sub = document.createElement('span'); sub.className = 'sub';
      sub.textContent = [look.label !== look.account ? look.label : '', look.account, ident.role, ident.region].filter(Boolean).join(' · ');
      p.append(env, sub);
      if (look.regionWarning) { const w = document.createElement('span'); w.className = 'warn'; w.textContent = `⚠ ${ident.region} not allowed`; w.title = 'Allowed regions: ' + look.allowedRegions.join(', '); p.appendChild(w); }
      const b = document.createElement('button'); b.textContent = p.classList.contains('min') ? '›' : '‹'; b.title = 'Collapse or expand';
      b.addEventListener('click', () => { const min = !p.classList.contains('min'); p.classList.toggle('min', min); b.textContent = min ? '›' : '‹'; if (min) sessionStorage.setItem('acg-min', '1'); else sessionStorage.removeItem('acg-min'); });
      p.appendChild(b);
      shadow.appendChild(p);
    }
    applyTitle();
  }

  function applyTitle() {
    if (!look) return;
    const prefix = settings.titlePrefix && look.known ? `[${look.envLabel}] ` : '';
    const t = document.title.replace(/^\[[A-Z?]+\]\s/, '');
    if (baseTitle !== t) baseTitle = t;
    const want = prefix + baseTitle;
    if (document.title !== want) document.title = want;
  }

  // ---------------------------------------------------------------- destructive-action guard
  let confirming = false;
  function onClick(e) {
    if (!look || !look.confirm || confirming) return;
    const el = e.target && e.target.closest && e.target.closest('button, a, [role="button"], [role="menuitem"], input[type="submit"], input[type="button"]');
    if (!el || el.dataset.acgOk === '1') { if (el) delete el.dataset.acgOk; return; }
    const text = (el.value || el.textContent || el.getAttribute('aria-label') || '').trim();
    if (!G.isDestructive(text)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    ask(text.replace(/\s+/g, ' '), () => { el.dataset.acgOk = '1'; el.click(); });
  }

  function ask(action, proceed) {
    ensureHost(); confirming = true;
    const back = document.createElement('div'); back.className = 'back';
    const word = look.envLabel.toLowerCase();
    back.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="acg-t"><div class="bar" id="acg-t">⚠ ${esc(look.envLabel)} account</div>
      <div class="body"><div>You are about to <span class="what"></span> in <b></b>${ident.region ? ` (region <code></code>)` : ''}.</div>
      ${settings.confirmMode === 'type' ? `<div style="margin-top:10px">Type <code>${esc(word)}</code> to continue.</div><input autocomplete="off" spellcheck="false" aria-label="Type ${esc(word)} to confirm">` : ''}</div>
      <div class="row"><button class="cancel">Cancel</button><button class="go">Continue</button></div></div>`;
    back.querySelector('.what').textContent = action;
    back.querySelector('b').textContent = `${look.label} ${look.account && look.label !== look.account ? '(' + look.account + ')' : ''}`.trim();
    const code = back.querySelector('.body code'); if (code && ident.region) code.textContent = ident.region;
    const input = back.querySelector('input'); const go = back.querySelector('.go');
    if (input) { go.disabled = true; input.addEventListener('input', () => { go.disabled = input.value.trim().toLowerCase() !== word; }); }
    const close = () => { back.remove(); confirming = false; document.removeEventListener('keydown', onKey, true); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } if (ev.key === 'Enter' && !go.disabled) { ev.preventDefault(); close(); proceed(); } };
    document.addEventListener('keydown', onKey, true);
    back.querySelector('.cancel').addEventListener('click', close);
    go.addEventListener('click', () => { if (!go.disabled) { close(); proceed(); } });
    back.addEventListener('click', (ev) => { if (ev.target === back) close(); });
    shadow.appendChild(back);
    (input || go).focus();
    chrome.runtime.sendMessage({ type: 'guarded', action, account: ident.account }).catch(() => {});
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- lifecycle
  function refresh() {
    const next = readIdentity();
    const key = JSON.stringify([next.account, next.alias, next.region, next.role]);
    ident = next;
    look = G.resolve(rules, ident, settings);
    render();
    if (key !== lastKey) {
      lastKey = key;
      chrome.runtime.sendMessage({ type: 'identity', identity: ident, look }).catch(() => {});
    }
  }

  async function load() {
    const got = await chrome.storage.sync.get(['rules', 'settings']);
    rules = got.rules || [];
    settings = Object.assign({}, G.DEFAULT_SETTINGS, got.settings || {});
    refresh();
  }

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'sync') return;
    if (ch.rules) rules = ch.rules.newValue || [];
    if (ch.settings) settings = Object.assign({}, G.DEFAULT_SETTINGS, ch.settings.newValue || {});
    lastKey = ''; refresh();
  });
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.type === 'getIdentity') { reply({ identity: ident, look }); }
  });

  document.addEventListener('click', onClick, true);
  // the console is a single-page app: watch for URL and account-menu changes
  let lastHref = location.href, timer = null;
  const mo = new MutationObserver(() => {
    if (look && settings.titlePrefix && !document.title.startsWith(`[${look.envLabel}] `) && look.known) applyTitle();
    clearTimeout(timer);
    timer = setTimeout(() => { if (location.href !== lastHref || !ident || !ident.account) { lastHref = location.href; refresh(); } if (host && !document.documentElement.contains(host)) render(); }, 400);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  load();
})();
