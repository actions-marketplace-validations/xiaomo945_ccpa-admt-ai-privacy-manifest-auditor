import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  CREEM_ADMT_NOTICE_KIT_URL,
  CREEM_COMPLIANCE_PACK_URL,
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  OFFLINE_GRACE_MS,
  WEB_GRADER_URL,
  buildStarterGpcJson,
  buildStarterPrivacyXcprivacy,
  claimKeyFromCheckoutId,
  extractCheckoutId,
  isProCacheValid,
  scanDocumentContent,
  scanWorkspace,
  verifyLiveSecGpc,
} = require('../src/auditor');
const { resolveSafeSarifPath, runCli, writeGithubOutputs } = require('../src/cli');

test('scanDocumentContent detects CCPA ADMT gap and missing Sec-GPC check', () => {
  const code = [
    'export async function evaluateCandidate(profile) {',
    '  const score = await runResumeScreeningModel(profile);',
    '  gtag("event", "candidate_scored");',
    '  return score;',
    '}',
  ].join('\n');
  const res = scanDocumentContent('src/hiring.ts', code, '/repo/src/hiring.ts');
  assert.ok(res.findings.some((f) => f.rule === 'CCPA_ADMT_PREUSE_NOTICE_MISSING' && f.severity === 'CRITICAL'));
  assert.ok(res.findings.some((f) => f.rule === 'US_GPC_CLIENT_SIGNAL_MISSING' && f.severity === 'HIGH'));
});

test('scanWorkspace flags missing PrivacyInfo.xcprivacy when Swift calls UserDefaults & SystemBootTime', async () => {
  const tmpRoot = path.join('E:\\Temp', `admt-privacy-test-${Date.now()}`);
  fs.mkdirSync(tmpRoot, { recursive: true });
  try {
    fs.writeFileSync(
      path.join(tmpRoot, 'SessionStore.swift'),
      'import Foundation\nlet x = UserDefaults.standard.string(forKey: "k")\nlet t = ProcessInfo.processInfo.systemUptime\n',
      'utf8',
    );
    fs.writeFileSync(path.join(tmpRoot, 'tracker.js'), 'fbq("track", "PageView");\n', 'utf8');

    const auditBefore = scanWorkspace(tmpRoot);
    assert.ok(auditBefore.findings.some((f) => f.rule === 'APPLE_PRIVACY_MANIFEST_MISSING' && f.severity === 'CRITICAL'));
    assert.ok(auditBefore.findings.some((f) => f.rule === 'US_GPC_WELL_KNOWN_MISSING'));

    fs.mkdirSync(path.join(tmpRoot, '.well-known'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, '.well-known', 'gpc.json'), buildStarterGpcJson(), 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'PrivacyInfo.xcprivacy'), buildStarterPrivacyXcprivacy(), 'utf8');

    const auditAfter = scanWorkspace(tmpRoot);
    assert.equal(auditAfter.findings.some((f) => f.rule === 'APPLE_PRIVACY_MANIFEST_MISSING'), false);
    assert.equal(auditAfter.findings.some((f) => f.rule === 'US_GPC_WELL_KNOWN_MISSING'), false);

    const outFile = path.join(tmpRoot, 'gh_out.txt');
    const summaryFile = path.join(tmpRoot, 'gh_summary.md');
    writeGithubOutputs(outFile, { test_key: 'a\nb' });
    assert.equal(fs.readFileSync(outFile, 'utf8').trim(), 'test_key=a b');
    assert.throws(() => resolveSafeSarifPath(tmpRoot, '../escape.json'));

    const cliRes = await runCli({
      dir: tmpRoot,
      sarif: '.admt-privacy-audit/report.sarif.json',
      stepSummaryPath: summaryFile,
      githubOutputPath: outFile,
    });
    assert.equal(cliRes.exitCode, 0);
    assert.ok(fs.existsSync(path.join(tmpRoot, '.admt-privacy-audit/report.sarif.json')));
    assert.ok(fs.readFileSync(summaryFile, 'utf8').includes(WEB_GRADER_URL));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('verifyLiveSecGpc + Creem Checkout ID claim + 14-day grace + strict Track B isolation', async () => {
  const res = await verifyLiveSecGpc('https://example.com', '', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, valid: true }),
    }),
  });
  assert.equal(res.compliant, true);

  const throttled = await verifyLiveSecGpc('https://example.com', '', {
    fetchImpl: async () => ({ ok: false, status: 402, json: async () => ({}) }),
  });
  assert.equal(throttled.quotaExceeded, true);
  assert.ok(throttled.message.includes(CREEM_STARTER_PASS_9_URL));

  assert.equal(extractCheckoutId('ch_admtTest12345'), 'ch_admtTest12345');
  const now = Date.now();
  assert.equal(isProCacheValid({ apiKey: 'hei_live_1234567890', activatedAt: now - OFFLINE_GRACE_MS + 1000 }, now), true);

  const claimed = await claimKeyFromCheckoutId('ch_admtTest12345', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, apiKey: 'hei_live_claimed_999', tier: 'starter_pass', monthlyQuota: 1000 }),
    }),
  });
  assert.equal(claimed.monthlyQuota, 1000);

  assert.ok(CREEM_COMPLIANCE_PACK_URL.startsWith('https://www.creem.io/product/'));
  assert.ok(CREEM_ADMT_NOTICE_KIT_URL.startsWith('https://www.creem.io/product/'));
  assert.ok(CREEM_PRO_49_URL.startsWith('https://www.creem.io/product/'));

  const files = ['package.json', 'README.md', 'CHANGELOG.md', 'action.yml', 'src/auditor.js', 'src/extension.js', 'src/cli.js', 'scripts/build-vsix.mjs', 'tests/auditor.test.mjs'];
  const banned = [
    new RegExp(['useaitools', 'me'].join('\\.'), 'i'),
    new RegExp(['g', 'mail\\.com'].join(''), 'i'),
    new RegExp(['per', 'manent'].join(''), 'i'),
    new RegExp(['life', 'time'].join(''), 'i'),
    new RegExp(['for', 'ever'].join(''), 'i'),
    new RegExp(['per', 'petual'].join(''), 'i'),
    new RegExp(['u', 'sdt'].join(''), 'i'),
    new RegExp(['trc', '20'].join(''), 'i'),
    new RegExp(['erc', '20'].join(''), 'i'),
    /\u2014/,
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(import.meta.dirname, '..', rel), 'utf8');
    for (const pat of banned) {
      assert.equal(pat.test(content), false, `${rel} matched banned pattern ${pat}`);
    }
  }
});
