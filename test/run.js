'use strict';
const { describe, test, run, assert } = require('./harness');
const G = require('../lib/guard');

describe('identity', () => {
  test('parses SSO assumed-role ARNs', () => {
    const a = G.parseArn('arn:aws:sts::123456789012:assumed-role/AWSReservedSSO_DataEngineer_0a1b2c3d4e5f6a7b/jane@example.com');
    assert.deepStrictEqual([a.account, a.kind, a.role, a.ssoRole, a.user], ['123456789012', 'assumed-role', 'DataEngineer', true, 'jane@example.com']);
    assert.strictEqual(G.parseArn('arn:aws:iam::111122223333:user/ops/bob').user, 'bob');
    assert.strictEqual(G.parseArn('arn:aws:iam::111122223333:root').kind, 'root');
    assert.strictEqual(G.parseArn('arn:aws-us-gov:sts::111122223333:assumed-role/Admin/x').partition, 'aws-us-gov');
    assert.strictEqual(G.parseArn('not an arn'), null);
  });
  test('reads the aws-userInfo cookie', () => {
    const v = encodeURIComponent(JSON.stringify({ alias: 'acme-data-prod', arn: 'arn:aws:sts::123456789012:assumed-role/Admin/jane', username: 'assumed-role/Admin/jane' }));
    const i = G.parseUserInfoCookie(`noflush_Region=us-east-1; aws-userInfo=${v}; other=1`);
    assert.deepStrictEqual([i.account, i.alias, i.role, i.user], ['123456789012', 'acme-data-prod', 'Admin', 'jane']);
    assert.strictEqual(G.parseUserInfoCookie('a=1'), null);
    assert.strictEqual(G.parseUserInfoCookie('aws-userInfo=%7Bbroken'), null);
  });
  test('reads region, service and multi-session account from console URLs', () => {
    assert.deepStrictEqual(G.parseConsoleUrl('https://eu-west-1.console.aws.amazon.com/glue/home?region=eu-west-1#/v2/etl-jobs'), { region: 'eu-west-1', service: 'glue', account: '', console: true });
    assert.strictEqual(G.parseConsoleUrl('https://console.aws.amazon.com/s3/buckets?region=ap-south-1').region, 'ap-south-1');
    assert.strictEqual(G.parseConsoleUrl('https://us-east-1.console.aws.amazon.com/iam/home#/roles').region, 'us-east-1');
    assert.strictEqual(G.parseConsoleUrl('https://console.aws.amazon.com/iam/home').region, 'global');
    const ms = G.parseConsoleUrl('https://123456789012-abcd1234.us-west-2.console.aws.amazon.com/ec2/home?region=us-west-2');
    assert.deepStrictEqual([ms.account, ms.region, ms.service], ['123456789012', 'us-west-2', 'ec2']);
    assert.strictEqual(G.parseConsoleUrl('https://example.com/').console, false);
    assert.strictEqual(G.parseConsoleUrl('nope').region, '');
  });
  test('finds account ids in menu text and merges evidence', () => {
    assert.strictEqual(G.accountFromText('Admin/jane @ 1234-5678-9012'), '123456789012');
    assert.strictEqual(G.accountFromText('Account ID: 210987654321'), '210987654321');
    assert.strictEqual(G.accountFromText('no id'), '');
    const m = G.mergeIdentity({ account: '1234-5678-9012', source: 'url' }, { account: '999999999999', alias: 'x', source: 'cookie' }, { region: 'eu-west-1' });
    assert.deepStrictEqual([m.account, m.alias, m.region, m.sources.join()], ['123456789012', 'x', 'eu-west-1', 'url,cookie']);
  });
  test('formats and masks account ids', () => {
    assert.strictEqual(G.formatAccount('123456789012'), '1234-5678-9012');
    assert.strictEqual(G.formatAccount('123456789012', true), '••••-••••-9012');
    assert.strictEqual(G.normalizeAccount('1234 5678 9012'), '123456789012');
    assert.strictEqual(G.normalizeAccount('12345'), '');
  });
});

describe('rules', () => {
  const rules = [
    { account: '1234-5678-9012', label: 'Data lake prod', env: 'prod', regions: ['us-east-1', 'eu-west-1'] },
    { alias: 'acme-*-dev', label: 'Dev accounts', env: 'dev' },
    { account: '210987654321', env: 'prod', confirm: false, color: '#123456' }
  ];
  test('match by account id first, then alias glob', () => {
    assert.strictEqual(G.matchRule(rules, { account: '123456789012' }).label, 'Data lake prod');
    assert.strictEqual(G.matchRule(rules, { account: '555555555555', alias: 'ACME-sales-dev' }).label, 'Dev accounts');
    assert.strictEqual(G.matchRule(rules, { account: '555555555555', alias: 'acme-dev' }), null);
    assert.strictEqual(G.matchRule(null, { account: '1' }), null);
  });
  test('resolve: colours, region warnings and confirmation', () => {
    const prod = G.resolve(rules, { account: '123456789012', region: 'ap-south-1' });
    assert.deepStrictEqual([prod.known, prod.envLabel, prod.color, prod.confirm, prod.regionWarning], [true, 'PROD', '#d13212', true, true]);
    assert.strictEqual(G.resolve(rules, { account: '123456789012', region: 'eu-west-1' }).regionWarning, false);
    assert.strictEqual(G.resolve(rules, { account: '123456789012', region: 'global' }).regionWarning, false);
    const custom = G.resolve(rules, { account: '210987654321' });
    assert.deepStrictEqual([custom.color, custom.confirm, custom.label], ['#123456', false, '2109-8765-4321']);
    const unknown = G.resolve(rules, { account: '444455556666', alias: 'mystery' }, { unknownBanner: false });
    assert.deepStrictEqual([unknown.known, unknown.env, unknown.label, unknown.show, unknown.confirm], [false, 'unknown', 'mystery', false, false]);
    assert.strictEqual(G.resolve(rules, { account: '123456789012' }, { maskAccount: true }).account, '••••-••••-9012');
  });
  test('cleanRules validates and normalises', () => {
    const { rules: out, errors } = G.cleanRules({ rules: [
      { account: '1234-5678-9012', env: 'prod', regions: 'us-east-1, eu-west-1 mars-1', color: 'red' },
      { label: 'no id' },
      { alias: '*-sandbox', env: 'weird' }
    ] });
    assert.strictEqual(out.length, 2);
    assert.deepStrictEqual(out[0].regions, ['us-east-1', 'eu-west-1']);
    assert.strictEqual(out[0].color, '#d13212');
    assert.strictEqual(out[0].confirm, true);
    assert.strictEqual(out[1].env, 'other');
    assert.ok(errors.some((e) => /unknown region mars-1/.test(e)));
    assert.ok(errors.some((e) => /Rule 2: needs/.test(e)));
  });
});

describe('destructive actions', () => {
  test('flags destructive buttons', () => {
    ['Delete', 'Delete bucket', 'Terminate instance', 'Empty', 'Stop job run', 'Detach policy', 'Force delete', 'Deregister AMI', 'Disable key', 'Permanently delete'].forEach((t) => assert.ok(G.isDestructive(t), t));
  });
  test('ignores safe or filter-related buttons', () => {
    ['Create bucket', 'Run job', 'Delete filter', 'Remove column', 'Clear filters', 'Start crawler', '', 'Delete '.repeat(10), 'Stop sort'].forEach((t) => assert.ok(!G.isDestructive(t), t));
  });
});

run();
