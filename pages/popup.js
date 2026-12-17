/* AWS Console Guard - toolbar popup: who am I, which region, quick rule. */
(function () {
  'use strict';
  const { h, clear, toast, btn } = window.UI;
  const G = window.Guard;
  const app = document.getElementById('app');

  async function currentTabIdentity() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return null;
      return await chrome.tabs.sendMessage(tab.id, { type: 'getIdentity' });
    } catch (e) { return null; } // not an AWS console tab (no content script)
  }

  async function render() {
    const [{ rules = [], settings = {} }, { recent = [] }, got] = await Promise.all([
      chrome.storage.sync.get(['rules', 'settings']), chrome.storage.local.get('recent'), currentTabIdentity()]);
    clear(app);
    const ident = got && got.identity;
    if (ident && (ident.account || ident.alias)) {
      const look = G.resolve(rules, ident, settings);
      const card = h('div', { class: 'idcard', style: { '--c': look.color } },
        h('span', { class: 'env' }, look.envLabel),
        h('div', { class: 'name', title: look.label }, look.label),
        h('div', { class: 'kv2' },
          h('span', { class: 'k' }, 'Account'), h('span', { class: 'v' }, G.formatAccount(ident.account, settings.maskAccount) || '–'),
          ident.alias ? [h('span', { class: 'k' }, 'Alias'), h('span', { class: 'v' }, ident.alias)] : null,
          ident.role ? [h('span', { class: 'k' }, 'Role'), h('span', { class: 'v' }, ident.role)] : null,
          ident.user ? [h('span', { class: 'k' }, 'Session'), h('span', { class: 'v' }, ident.user)] : null,
          h('span', { class: 'k' }, 'Region'), h('span', { class: 'v' }, ident.region || '–'),
          ident.service ? [h('span', { class: 'k' }, 'Service'), h('span', { class: 'v' }, ident.service)] : null),
        look.regionWarning ? h('div', { class: 'warn' }, `⚠ ${ident.region} is not an allowed region. Allowed: ${look.allowedRegions.join(', ')}`) : null);
      app.appendChild(card);
      app.appendChild(ruleForm(rules, ident, G.matchRule(rules, ident)));
    } else {
      app.appendChild(h('div', { class: 'notconsole' },
        h('div', { style: { fontSize: '26px' } }, '🛡️'),
        h('h3', null, 'No AWS console in this tab'),
        h('div', { class: 'muted mt-8' }, 'Open the AWS Management Console and the account, role and region appear here.')));
    }
    if (recent.length) {
      app.appendChild(h('div', { class: 'section-title' }, 'Recently seen accounts'));
      const list = h('div', { class: 'recent' });
      recent.slice(0, 6).forEach((r) => {
        const look = G.resolve(rules, r, settings);
        list.appendChild(h('div', { class: 'r', title: (r.regions || []).join(', ') },
          h('span', { class: 'dot', style: { background: look.color } }),
          h('span', { class: 't' }, h('b', null, look.known ? look.label : (r.alias || 'Unlabelled')), ' ', h('span', { class: 'subtle mono' }, G.formatAccount(r.account, settings.maskAccount))),
          h('span', { class: 'subtle' }, look.envLabel)));
      });
      app.appendChild(list);
    }
    app.appendChild(h('div', { class: 'foot' },
      h('span', { class: 'subtle' }, `${rules.length} rule${rules.length === 1 ? '' : 's'}`),
      btn('Manage rules ›', () => chrome.runtime.openOptionsPage(), { sm: true })));
  }

  function ruleForm(rules, ident, existing) {
    const r = existing || { label: ident.alias || '', env: 'dev', color: '', regions: [] };
    const env = h('select', { class: 'input' }, Object.keys(G.ENVS).map((k) => h('option', { value: k, selected: k === (r.env || 'other') }, G.ENVS[k].label)));
    const color = h('input', { type: 'color', value: r.color || G.ENVS[r.env || 'dev'].color });
    env.addEventListener('change', () => { color.value = G.ENVS[env.value].color; });
    const label = h('input', { class: 'input', value: r.label || '', placeholder: 'e.g. Data lake prod' });
    const regions = h('input', { class: 'input', value: (r.regions || []).join(', '), placeholder: 'e.g. us-east-1, eu-west-1 (blank = any)' });
    const save = async () => {
      const next = rules.filter((x) => x !== existing);
      next.push({ account: ident.account, alias: existing ? existing.alias : '', label: label.value, env: env.value, color: color.value, regions: regions.value, confirm: existing && existing.confirm !== undefined && existing.env === env.value ? existing.confirm : undefined });
      const { rules: clean, errors } = G.cleanRules(next);
      if (errors.length) { toast(errors[0]); return; }
      await chrome.storage.sync.set({ rules: clean });
      toast('Saved. The console tab updates now.');
      render();
    };
    return h('div', null,
      h('div', { class: 'section-title' }, existing ? 'Rule for this account' : 'Add a rule for this account'),
      h('div', { class: 'form' },
        h('label', { class: 'full' }, 'Label', label),
        h('label', null, 'Environment', env),
        h('label', null, 'Colour', color),
        h('label', { class: 'full' }, 'Allowed regions', regions)),
      h('div', { class: 'row mt-8' }, btn(existing ? 'Update rule' : 'Save rule', save, { kind: 'primary', sm: true }),
        h('span', { class: 'subtle', style: { fontSize: '11.5px' } }, 'Production asks before destructive actions.')));
  }

  render();
})();
