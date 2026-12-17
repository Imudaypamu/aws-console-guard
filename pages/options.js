/* AWS Console Guard - options dashboard: rules, behaviour, activity, import / export, rule tester. */
(function () {
  'use strict';
  const { h, clear, toast, btn, hero, kpis, card, empty, table, fmt } = window.UI;
  const C = window.Charts;
  const G = window.Guard;
  const app = document.getElementById('app');
  let rules = [], settings = {}, recent = [], guards = [], dirty = false;

  async function load() {
    const s = await chrome.storage.sync.get(['rules', 'settings']);
    const l = await chrome.storage.local.get(['recent', 'guards']);
    rules = (s.rules || []).map((r) => Object.assign({}, r));
    settings = Object.assign({}, G.DEFAULT_SETTINGS, s.settings || {});
    recent = l.recent || []; guards = l.guards || [];
    dirty = false; render();
  }

  function render() {
    clear(app);
    app.appendChild(hero({
      icon: '🛡️', title: 'AWS Console Guard', subtitle: 'Know which account and region you are in before you click. Rules sync across your browsers.',
      actions: [btn('Import', () => document.getElementById('importFile').click()), btn('Export', exportRules), btn('Save rules', save, { kind: 'primary' })],
      meta: [`${rules.length} rules`, dirty ? 'Unsaved changes' : 'Saved']
    }));
    const prod = rules.filter((r) => r.env === 'prod').length;
    const week = guards.filter((g) => g.at > Date.now() - 7 * 864e5).length;
    const unknown = recent.filter((r) => !G.matchRule(rules, r)).length;
    app.appendChild(kpis([
      { label: 'Rules', value: fmt.num(rules.length), foot: `${prod} production` },
      { label: 'Accounts seen', value: fmt.num(recent.length), foot: unknown ? `${unknown} without a rule` : 'all labelled', status: unknown ? 'warning' : '' },
      { label: 'Destructive clicks stopped', value: fmt.num(guards.length), foot: `${week} in the last 7 days` },
      { label: 'Confirmation', value: settings.confirmMode === 'type' ? 'Type name' : 'One click', foot: 'for production accounts' }
    ]));
    const grid = h('div', { class: 'grid' });
    grid.appendChild(card('Account rules', rulesEditor(), { span: 12, hint: 'Match by 12-digit account id, or by alias pattern such as *-prod', tools: [btn('+ Add rule', () => { rules.push({ account: '', alias: '', label: '', env: 'dev', color: G.ENVS.dev.color, regions: [] }); dirty = true; render(); }, { sm: true })] }));
    grid.appendChild(card('Preview', previewEl(), { span: 6, hint: 'How each rule looks in the console' }));
    grid.appendChild(card('Rule tester', tester(), { span: 6, hint: 'Paste an ARN, account id or console URL' }));
    grid.appendChild(card('Recently seen accounts', recentEl(), { span: 7 }));
    grid.appendChild(card('Stopped destructive clicks', activityEl(), { span: 5, hint: 'Last 14 days' }));
    grid.appendChild(card('Behaviour', settingsEl(), { span: 12 }));
    app.appendChild(grid);
  }

  // ---------------------------------------------------------------- rules editor
  function rulesEditor() {
    if (!rules.length) return empty('🏷️', 'No rules yet', 'Add a rule for each AWS account: give it a label, an environment and the regions you work in.', btn('+ Add your first rule', () => { rules.push({ account: '', alias: '', label: '', env: 'prod', color: G.ENVS.prod.color, regions: [] }); dirty = true; render(); }, { kind: 'primary' }));
    const { errors } = G.cleanRules(rules);
    const tbl = h('table', { class: 'rules' },
      h('thead', null, h('tr', null, ['', 'Account id', 'Alias pattern', 'Label', 'Environment', 'Colour', 'Allowed regions', 'Confirm', ''].map((t) => h('th', null, t)))));
    const body = h('tbody');
    rules.forEach((r, i) => {
      const set = (k) => (e) => { r[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; dirty = true; if (k === 'env') { r.color = G.ENVS[r.env].color; r.confirm = G.ENVS[r.env].confirm; render(); } };
      const bad = errors.some((e) => e.startsWith(`Rule ${i + 1}:`));
      body.appendChild(h('tr', { class: bad ? 'bad' : '' },
        h('td', null, h('span', { class: 'swatch', style: { background: r.color || G.ENVS[r.env || 'other'].color } })),
        h('td', null, h('input', { class: 'input mono', value: r.account ? G.formatAccount(r.account) : '', placeholder: '1234-5678-9012', oninput: set('account'), 'aria-label': 'Account id' })),
        h('td', null, h('input', { class: 'input', value: r.alias || '', placeholder: 'acme-*-prod', oninput: set('alias'), 'aria-label': 'Alias pattern' })),
        h('td', null, h('input', { class: 'input', value: r.label || '', placeholder: 'Data lake prod', oninput: set('label'), 'aria-label': 'Label' })),
        h('td', null, h('select', { class: 'input', onchange: set('env'), 'aria-label': 'Environment' }, Object.keys(G.ENVS).map((k) => h('option', { value: k, selected: k === r.env }, G.ENVS[k].label)))),
        h('td', null, h('input', { type: 'color', value: r.color || G.ENVS[r.env || 'other'].color, oninput: set('color'), 'aria-label': 'Colour' })),
        h('td', null, h('input', { class: 'input mono', value: Array.isArray(r.regions) ? r.regions.join(', ') : (r.regions || ''), placeholder: 'any', oninput: set('regions'), 'aria-label': 'Allowed regions' })),
        h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: r.confirm === undefined ? G.ENVS[r.env || 'other'].confirm : !!r.confirm, onchange: set('confirm'), title: 'Ask before destructive actions', 'aria-label': 'Confirm destructive actions' })),
        h('td', null, btn('✕', () => { rules.splice(i, 1); dirty = true; render(); }, { sm: true, kind: 'ghost', title: 'Remove rule' }))));
    });
    tbl.appendChild(body);
    return h('div', null, tbl, errors.length ? h('div', { class: 'msgs' }, errors.map((e) => h('div', null, '✕ ' + e))) : null);
  }

  async function save() {
    const { rules: clean, errors } = G.cleanRules(rules);
    if (errors.length) { toast(errors[0]); render(); return; }
    await chrome.storage.sync.set({ rules: clean });
    toast(`Saved ${clean.length} rules. Open console tabs update now.`);
    load();
  }

  function exportRules() {
    const blob = new Blob([JSON.stringify({ format: 'aws-console-guard', version: 1, rules: G.cleanRules(rules).rules, settings }, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'aws-console-guard-rules.json' });
    document.body.appendChild(a); a.click(); a.remove();
  }

  document.getElementById('importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const { rules: clean, errors } = G.cleanRules(j);
      if (!clean.length) { toast(errors[0] || 'No rules in that file'); return; }
      const byKey = new Map(rules.map((r) => [G.normalizeAccount(r.account) || 'alias:' + r.alias, r]));
      clean.forEach((r) => byKey.set(r.account || 'alias:' + r.alias, r));
      rules = [...byKey.values()];
      if (j.settings) settings = Object.assign({}, settings, j.settings);
      dirty = true; render();
      toast(`Imported ${clean.length} rules${errors.length ? `, ${errors.length} skipped` : ''}. Press Save.`);
    } catch (err) { toast('Not a valid JSON file'); }
  });

  // ---------------------------------------------------------------- preview / tester
  function previewEl() {
    const list = rules.length ? rules : [{ label: 'Example prod', env: 'prod' }, { label: 'Example dev', env: 'dev' }];
    return h('div', { class: 'preview' }, list.map((r) => {
      const env = G.ENVS[r.env] || G.ENVS.other;
      return h('span', { class: 'pill2', style: { background: r.color || env.color } }, h('span', { class: 'env' }, env.label), r.label || r.alias || G.formatAccount(r.account) || 'Unnamed');
    }));
  }

  function tester() {
    const input = h('textarea', { class: 'input', placeholder: 'arn:aws:sts::123456789012:assumed-role/AWSReservedSSO_DataEngineer_0a1b2c3d4e5f6a7b/jane\nor https://eu-west-1.console.aws.amazon.com/glue/home?region=eu-west-1' });
    const out = h('div');
    const run = () => {
      const text = input.value.trim(); clear(out);
      if (!text) return;
      const ident = { account: '', region: '' };
      text.split(/\s+/).forEach((tok) => {
        const a = G.parseArn(tok);
        if (a) Object.assign(ident, { account: a.account, role: a.role, user: a.user });
        else if (/^https?:/.test(tok)) { const u = G.parseConsoleUrl(tok); ident.region = u.region || ident.region; ident.account = ident.account || u.account; }
        else if (G.normalizeAccount(tok)) ident.account = G.normalizeAccount(tok);
        else if (G.REGIONS.includes(tok)) ident.region = tok;
        else ident.alias = tok;
      });
      const look = G.resolve(rules, ident, settings);
      out.appendChild(h('div', { class: 'result', style: { background: look.color } },
        h('b', null, look.envLabel + ' · ' + look.label),
        h('div', null, `Account ${G.formatAccount(ident.account) || '–'}${ident.role ? ' · role ' + ident.role : ''}${ident.region ? ' · ' + ident.region : ''}`),
        h('div', null, look.known ? (look.confirm ? 'Destructive actions ask for confirmation.' : 'No confirmation step.') : 'No rule matches. It shows as UNKNOWN.'),
        look.regionWarning ? h('div', null, `⚠ Region ${ident.region} is outside ${look.allowedRegions.join(', ')}`) : null));
    };
    input.addEventListener('input', run);
    return h('div', { class: 'tester' }, input, out);
  }

  // ---------------------------------------------------------------- recent & activity
  function recentEl() {
    if (!recent.length) return empty('👀', 'No accounts seen yet', 'Open the AWS console; every account you visit is listed here so you can label it.');
    return table(recent.map((r) => Object.assign({}, r, { look: G.resolve(rules, r, settings) })), [
      { key: 'account', label: 'Account', render: (r) => h('span', { class: 'mono' }, G.formatAccount(r.account, settings.maskAccount)) },
      { key: 'alias', label: 'Alias / role', render: (r) => h('span', null, r.alias || '–', r.role ? h('div', { class: 'subtle' }, r.role) : null) },
      { key: 'env', label: 'Rule', sortValue: (r) => r.look.envLabel, render: (r) => r.look.known ? h('span', null, h('span', { class: 'swatch', style: { background: r.look.color, display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', marginRight: '6px' } }), r.look.label) : btn('+ Add rule', () => { rules.push({ account: r.account, alias: '', label: r.alias || '', env: 'dev', color: G.ENVS.dev.color, regions: r.regions || [] }); dirty = true; render(); }, { sm: true }) },
      { key: 'regions', label: 'Regions used', fmt: (v) => (v || []).join(', ') || '–' },
      { key: 'visits', label: 'Visits', num: true },
      { key: 'lastSeen', label: 'Last seen', num: true, fmt: (v) => new Date(v).toLocaleString() }
    ], { search: false, sort: { key: 'lastSeen', dir: 'desc' }, pageSize: 8 });
  }

  function activityEl() {
    if (!guards.length) return empty('✓', 'Nothing stopped yet', 'When a destructive button is clicked in a production account, it shows up here.');
    const days = []; const counts = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5); const key = d.toDateString();
      days.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
      counts.push(guards.filter((g) => new Date(g.at).toDateString() === key).length);
    }
    const byAction = {};
    guards.forEach((g) => { const k = g.action.split(' ').slice(0, 2).join(' '); byAction[k] = (byAction[k] || 0) + 1; });
    return h('div', null,
      C.columns({ categories: days, series: [{ name: 'Stopped clicks', values: counts }] }, { height: 160 }),
      h('div', { class: 'mt-8' }, C.hbars(Object.entries(byAction).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value), { limit: 6, valueLabel: 'Clicks' })));
  }

  // ---------------------------------------------------------------- settings
  function settingsEl() {
    const opts = [
      ['frame', 'Coloured frame', 'A thin border around the whole console in the account colour.'],
      ['pill', 'Account pill', 'A badge in the bottom-left corner with environment, label, role and region.'],
      ['titlePrefix', 'Tab title prefix', 'Adds [PROD], [DEV] and so on to the tab title.'],
      ['unknownBanner', 'Show unknown accounts', 'Show a grey pill for accounts without a rule.'],
      ['maskAccount', 'Mask account ids', 'Show only the last 4 digits (for screen sharing).']
    ];
    const box = h('div', { class: 'toggles' }, opts.map(([k, t, d]) => h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: !!settings[k], onchange: async (e) => { settings[k] = e.target.checked; await chrome.storage.sync.set({ settings }); toast('Saved'); } }),
      h('div', null, h('b', null, t), h('div', { class: 'd' }, d)))));
    const mode = h('label', { class: 'toggle' },
      h('select', { class: 'input', onchange: async (e) => { settings.confirmMode = e.target.value; await chrome.storage.sync.set({ settings }); toast('Saved'); render(); } },
        h('option', { value: 'type', selected: settings.confirmMode === 'type' }, 'Type the environment name'),
        h('option', { value: 'click', selected: settings.confirmMode === 'click' }, 'One click')),
      h('div', null, h('b', null, 'Confirmation style'), h('div', { class: 'd' }, 'How production accounts confirm Delete, Terminate, Stop and similar buttons.')));
    box.appendChild(mode);
    return box;
  }

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  chrome.storage.onChanged.addListener((ch) => { if (!dirty && (ch.rules || ch.recent || ch.guards)) load(); });
  load();
})();
