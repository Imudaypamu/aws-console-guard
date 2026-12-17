/* AWS Console Guard - service worker: toolbar badge per tab, recent accounts, guard counter. */
'use strict';

const MAX_RECENT = 15;

chrome.runtime.onInstalled.addListener(async (details) => {
  const { rules } = await chrome.storage.sync.get('rules');
  if (!rules) await chrome.storage.sync.set({ rules: [] });
  if (details.reason === 'install') chrome.runtime.openOptionsPage().catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !msg.type) return;
  if (msg.type === 'identity' && sender.tab) {
    handleIdentity(sender.tab.id, msg.identity, msg.look).then(() => reply({ ok: true }));
    return true;
  }
  if (msg.type === 'guarded') {
    countGuard(msg).then(() => reply({ ok: true }));
    return true;
  }
});

async function handleIdentity(tabId, ident, look) {
  if (!look) return;
  await chrome.action.setBadgeText({ tabId, text: look.known ? look.short : (ident && ident.account ? '?' : '') });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: look.color });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(() => {});
  await chrome.action.setTitle({ tabId, title: `AWS Console Guard\n${look.envLabel} · ${look.label}${ident && ident.region ? ' · ' + ident.region : ''}` });
  if (!ident || !ident.account) return;
  const { recent = [] } = await chrome.storage.local.get('recent');
  const others = recent.filter((r) => r.account !== ident.account);
  const prev = recent.find((r) => r.account === ident.account) || {};
  const entry = { account: ident.account, alias: ident.alias || prev.alias || '', role: ident.role || prev.role || '', region: ident.region || prev.region || '',
    lastSeen: Date.now(), visits: (prev.visits || 0) + 1, regions: [...new Set([...(prev.regions || []), ident.region].filter((x) => x && x !== 'global'))].slice(-8) };
  await chrome.storage.local.set({ recent: [entry, ...others].slice(0, MAX_RECENT) });
}

async function countGuard(msg) {
  const { guards = [] } = await chrome.storage.local.get('guards');
  guards.unshift({ at: Date.now(), action: String(msg.action || '').slice(0, 60), account: msg.account || '' });
  await chrome.storage.local.set({ guards: guards.slice(0, 200) });
}
