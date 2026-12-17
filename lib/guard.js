/*
 * AWS Console Guard - pure logic (no browser APIs): identity parsing, rule matching,
 * destructive-action detection. Loaded by the content script, service worker, popup,
 * options page and the Node tests.
 */
(function (root) {
  'use strict';

  const ENVS = {
    prod: { label: 'PROD', short: 'PRD', color: '#d13212', confirm: true },
    staging: { label: 'STAGING', short: 'STG', color: '#e07b00', confirm: false },
    dev: { label: 'DEV', short: 'DEV', color: '#1d8102', confirm: false },
    sandbox: { label: 'SANDBOX', short: 'SBX', color: '#0073bb', confirm: false },
    other: { label: 'OTHER', short: 'AWS', color: '#545b64', confirm: false }
  };
  const UNKNOWN = { label: 'UNKNOWN', short: '?', color: '#545b64', confirm: false };

  const DEFAULT_SETTINGS = {
    frame: true, pill: true, titlePrefix: true, unknownBanner: true,
    confirmMode: 'type', // 'type' = type the environment name, 'click' = one click
    maskAccount: false
  };

  const REGIONS = ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'af-south-1', 'ap-east-1', 'ap-south-1', 'ap-south-2', 'ap-southeast-1', 'ap-southeast-2',
    'ap-southeast-3', 'ap-southeast-4', 'ap-southeast-5', 'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3', 'ca-central-1', 'ca-west-1', 'eu-central-1',
    'eu-central-2', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-south-1', 'eu-south-2', 'eu-north-1', 'il-central-1', 'me-south-1', 'me-central-1',
    'mx-central-1', 'sa-east-1', 'us-gov-east-1', 'us-gov-west-1'];
  const REGION_RE = /\b((?:us|af|ap|ca|eu|il|me|mx|sa)(?:-gov)?-(?:east|west|south|north|central|northeast|southeast|southwest|northwest)-\d)\b/;

  /** Format "123456789012" as "1234-5678-9012" (or masked "••••-••••-9012"). */
  function formatAccount(id, mask) {
    const d = String(id || '').replace(/\D/g, '');
    if (d.length !== 12) return String(id || '');
    return mask ? '••••-••••-' + d.slice(8) : `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}`;
  }
  function normalizeAccount(v) {
    const d = String(v || '').replace(/[\s-]/g, '');
    return /^\d{12}$/.test(d) ? d : '';
  }

  /** Parse an ARN (sts assumed-role, iam user/role, root). */
  function parseArn(arn) {
    const m = /^arn:(aws[\w-]*):(sts|iam)::(\d{12}):(.+)$/.exec(String(arn || '').trim());
    if (!m) return null;
    const res = m[4];
    let kind = 'unknown', role = '', user = '';
    let r;
    if ((r = /^assumed-role\/([^/]+)\/(.+)$/.exec(res))) { kind = 'assumed-role'; role = r[1]; user = r[2]; }
    else if ((r = /^user\/(?:.*\/)?([^/]+)$/.exec(res))) { kind = 'iam-user'; user = r[1]; }
    else if ((r = /^role\/(?:.*\/)?([^/]+)$/.exec(res))) { kind = 'role'; role = r[1]; }
    else if (res === 'root') { kind = 'root'; user = 'root'; }
    else if ((r = /^federated-user\/(.+)$/.exec(res))) { kind = 'federated'; user = r[1]; }
    const sso = /^AWSReservedSSO_(.+?)_[0-9a-f]{8,}$/i.exec(role);
    return { partition: m[1], account: m[3], kind, role: sso ? sso[1] : role, ssoRole: !!sso, user };
  }

  /** Parse the console's aws-userInfo cookie value (URL-encoded JSON). */
  function parseUserInfoCookie(cookieHeader) {
    const m = /(?:^|;\s*)aws-userInfo=([^;]+)/.exec(String(cookieHeader || ''));
    if (!m) return null;
    let raw = m[1];
    try { raw = decodeURIComponent(raw); } catch (e) { /* already decoded */ }
    try {
      const j = JSON.parse(raw);
      const a = parseArn(j.arn) || {};
      return { account: a.account || '', alias: j.alias || '', arn: j.arn || '', role: a.role || '', user: a.user || j.username || '', kind: a.kind || '', source: 'cookie' };
    } catch (e) { return null; }
  }

  /** Region, service and (multi-session) account from a console URL. */
  function parseConsoleUrl(href) {
    let u;
    try { u = new URL(href); } catch (e) { return { region: '', service: '', account: '', console: false }; }
    const host = u.hostname;
    const isConsole = /(^|\.)console\.aws\.amazon\.com$|(^|\.)console\.amazonaws-us-gov\.com$|(^|\.)console\.amazonaws\.cn$/.test(host);
    let region = '';
    const q = u.searchParams.get('region') || (/[#&?]region=([a-z0-9-]+)/.exec(u.hash) || [])[1] || '';
    const hostRegion = (REGION_RE.exec(host) || [])[1] || '';
    region = q || hostRegion;
    const ms = /^(\d{12})-[a-z0-9]+\./.exec(host); // multi-session: 123456789012-abc123.us-east-1.console...
    const seg = u.pathname.split('/').filter(Boolean)[0] || '';
    const service = seg === 'console' ? 'home' : seg;
    const GLOBAL = new Set(['iam', 'iamv2', 'billing', 'cost-management', 'organizations', 'route53', 'cloudfront', 'support', 'trustedadvisor']);
    if (!region && GLOBAL.has(service)) region = 'global';
    return { region, service, account: ms ? ms[1] : '', console: isConsole };
  }

  /** Account id from the text of the console's account menu ("Role/user @ 1234-5678-9012"). */
  function accountFromText(text) {
    const m = /\b(\d{4})-(\d{4})-(\d{4})\b/.exec(String(text || '')) || /\b(\d{12})\b/.exec(String(text || ''));
    return m ? (m.length === 4 ? m[1] + m[2] + m[3] : m[1]) : '';
  }

  /** Merge identity evidence (first non-empty wins, in priority order). */
  function mergeIdentity(...parts) {
    const out = { account: '', alias: '', arn: '', role: '', user: '', kind: '', region: '', service: '', sources: [] };
    for (const p of parts) {
      if (!p) continue;
      for (const k of Object.keys(out)) if (k !== 'sources' && !out[k] && p[k]) out[k] = p[k];
      if (p.source && (p.account || p.arn)) out.sources.push(p.source);
    }
    out.account = normalizeAccount(out.account);
    return out;
  }

  /** Find the rule for an identity. Rules match by account id, or by alias pattern (glob with *). */
  function matchRule(rules, ident) {
    if (!ident) return null;
    const list = Array.isArray(rules) ? rules : [];
    const byId = list.find((r) => normalizeAccount(r.account) && normalizeAccount(r.account) === ident.account);
    if (byId) return byId;
    if (ident.alias) {
      const byAlias = list.find((r) => r.alias && new RegExp('^' + String(r.alias).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(ident.alias));
      if (byAlias) return byAlias;
    }
    return null;
  }

  /** The look and behaviour for an identity: env, colour, label, region warning, confirm. */
  function resolve(rules, ident, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    const rule = matchRule(rules, ident);
    const env = rule ? (ENVS[rule.env] || ENVS.other) : UNKNOWN;
    const allowed = rule && Array.isArray(rule.regions) ? rule.regions.filter(Boolean) : [];
    const regionWarning = !!(ident && ident.region && ident.region !== 'global' && allowed.length && !allowed.includes(ident.region));
    return {
      known: !!rule,
      env: rule ? (rule.env || 'other') : 'unknown',
      envLabel: env.label,
      short: env.short,
      color: (rule && rule.color) || env.color,
      label: (rule && rule.label) || (ident && ident.alias) || (ident && ident.account ? formatAccount(ident.account, s.maskAccount) : 'AWS'),
      account: ident ? formatAccount(ident.account, s.maskAccount) : '',
      confirm: rule ? (rule.confirm !== undefined ? !!rule.confirm : env.confirm) : false,
      regionWarning,
      allowedRegions: allowed,
      show: !!rule || s.unknownBanner
    };
  }

  const DESTRUCTIVE = /^(delete|terminate|remove|detach|stop|disable|purge|empty|destroy|deregister|revoke|drop|reboot|force\s+delete|permanently\s+delete|cancel\s+(?:job|run|deployment))\b/i;
  const NOT_DESTRUCTIVE = /\b(filter|filters|column|columns|selection|tag\s+filter|from\s+view|preference|sort)\b/i;
  /** Is this button/link text a destructive action? */
  function isDestructive(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 48) return false;
    return DESTRUCTIVE.test(t) && !NOT_DESTRUCTIVE.test(t);
  }

  /** Validate and clean rules from the options page or an import. */
  function cleanRules(input) {
    const list = Array.isArray(input) ? input : (input && Array.isArray(input.rules) ? input.rules : []);
    const out = []; const errors = [];
    list.forEach((r, i) => {
      const account = normalizeAccount(r.account);
      if (!account && !r.alias) { errors.push(`Rule ${i + 1}: needs a 12-digit account id or an alias pattern`); return; }
      const env = ENVS[r.env] ? r.env : 'other';
      const color = /^#[0-9a-f]{6}$/i.test(r.color || '') ? r.color : ENVS[env].color;
      const regions = (Array.isArray(r.regions) ? r.regions : String(r.regions || '').split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean);
      const bad = regions.filter((x) => !REGIONS.includes(x));
      if (bad.length) errors.push(`Rule ${i + 1}: unknown region ${bad.join(', ')}`);
      out.push({ account, alias: String(r.alias || '').trim(), label: String(r.label || '').trim().slice(0, 40), env, color, regions: regions.filter((x) => REGIONS.includes(x)), confirm: r.confirm === undefined ? ENVS[env].confirm : !!r.confirm });
    });
    return { rules: out, errors };
  }

  const api = { ENVS, UNKNOWN, DEFAULT_SETTINGS, REGIONS, formatAccount, normalizeAccount, parseArn, parseUserInfoCookie, parseConsoleUrl, accountFromText, mergeIdentity, matchRule, resolve, isDestructive, cleanRules };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Guard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
