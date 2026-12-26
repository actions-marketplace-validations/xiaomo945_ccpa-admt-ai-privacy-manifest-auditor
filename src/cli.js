'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  CREEM_ADMT_NOTICE_KIT_URL,
  CREEM_COMPLIANCE_PACK_URL,
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  KEY_CLAIM_URL,
  WEB_GRADER_URL,
  buildMarkdownReport,
  buildSarifReport,
  scanWorkspace,
  verifyLiveSecGpc,
} = require('./auditor');

function parseCliArgs(argv) {
  const opts = {
    dir: '.',
    liveUrl: '',
    sarif: '',
    failOnCritical: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) opts.dir = argv[++i];
    else if (arg === '--live-url' && argv[i + 1]) opts.liveUrl = argv[++i];
    else if (arg === '--sarif' && argv[i + 1]) opts.sarif = argv[++i];
    else if (arg === '--fail-on-critical') opts.failOnCritical = true;
    else if (arg === '--json') opts.json = true;
  }
  return opts;
}

function resolveSafeSarifPath(rootDir, rawSarifPath) {
  const clean = String(rawSarifPath || '').trim();
  if (!clean) return '';
  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, clean);
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    throw new Error('sarif-output path must stay inside the target workspace directory.');
  }
  return candidate;
}

function writeGithubOutputs(outputPath, values) {
  if (!outputPath) return;
  const lines = Object.entries(values).map(([k, v]) => `${k}=${String(v ?? '').replace(/\r?\n/g, ' ')}`);
  fs.appendFileSync(outputPath, lines.join('\n') + '\n', 'utf8');
}

function buildCiSummary(audit, { sarifPath = '', liveGpcResult = null } = {}) {
  const lines = [buildMarkdownReport(audit).trimEnd()];
  if (liveGpcResult) {
    lines.push(
      `- **Live Sec-GPC URL Check (${liveGpcResult.url})**: ${liveGpcResult.quotaExceeded ? liveGpcResult.message : liveGpcResult.compliant ? 'PASS' : 'GAPS FOUND'}`,
    );
  }
  if (sarifPath) {
    lines.push(`- **SARIF 2.1.0 Report**: \`${sarifPath}\``);
  }
  lines.push(
    '',
    '### CA CCPA ADMT 2027 Notice Grader & Team Compliance Kits (Creem Direct)',
    `- **Interactive CA ADMT & GPC Grader**: [tryouraitools.com/tools/ca-admt-gpc-notice-grader/](${WEB_GRADER_URL})`,
    `- **30-Day Solo Pass ($9 one-time, 1,000 live Sec-GPC checks, zero auto-renew)**: [Get $9 Solo Pass via Creem](${CREEM_STARTER_PASS_9_URL})`,
    `- **90-Day Team Project Pass ($49 one-time, up to 5 devs, 15,000 checks, single VAT receipt)**: [Get $49 Team Pass](https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce)`,
    `- **2027 Compliance Starter Pack ($9)**: [Get Starter Pack](${CREEM_COMPLIANCE_PACK_URL})`,
    `- **CCPA ADMT Notice & Risk Assessment Kit ($19)**: [Get ADMT Kit](${CREEM_ADMT_NOTICE_KIT_URL})`,
    `- **Unlimited Pro CI Plan ($49/mo)**: [Upgrade via Creem](${CREEM_PRO_49_URL}) | [Claim Bearer Key](${KEY_CLAIM_URL})`,
    '',
  );
  return lines.join('\n');
}

async function runCli({
  dir = '.',
  liveUrl = '',
  sarif = '',
  failOnCritical = false,
  json = false,
  proKey = process.env.INPUT_PRO_KEY || '',
  stepSummaryPath = process.env.GITHUB_STEP_SUMMARY || '',
  githubOutputPath = process.env.GITHUB_OUTPUT || '',
  fetchImpl = fetch,
} = {}) {
  const rootDir = path.resolve(String(dir || '.'));
  const audit = scanWorkspace(rootDir);
  let liveGpcResult = null;
  if (liveUrl) {
    try {
      liveGpcResult = await verifyLiveSecGpc(liveUrl, proKey, { fetchImpl });
    } catch (err) {
      liveGpcResult = { ok: false, url: liveUrl, compliant: false, message: err && err.message ? err.message : String(err) };
    }
  }

  let resolvedSarif = '';
  if (sarif) {
    resolvedSarif = resolveSafeSarifPath(rootDir, sarif);
    fs.mkdirSync(path.dirname(resolvedSarif), { recursive: true });
    fs.writeFileSync(resolvedSarif, JSON.stringify(buildSarifReport(audit), null, 2), 'utf8');
  }

  const relativeSarif = resolvedSarif ? path.relative(rootDir, resolvedSarif).replace(/\\/g, '/') : '';
  const summaryMd = buildCiSummary(audit, { sarifPath: relativeSarif, liveGpcResult });

  if (stepSummaryPath) {
    fs.appendFileSync(stepSummaryPath, `${summaryMd}\n`, 'utf8');
  }

  writeGithubOutputs(githubOutputPath, {
    files_scanned: audit.scannedFiles.length,
    critical_count: audit.metrics.criticalCount,
    high_count: audit.metrics.highCount,
    warn_count: audit.metrics.warnCount,
    sarif_path: relativeSarif,
  });

  if (json) {
    console.log(JSON.stringify({ ...audit, liveGpcResult }, null, 2));
  } else {
    console.log(summaryMd);
  }

  if (failOnCritical && audit.metrics.criticalCount > 0) {
    return { exitCode: 1, audit, liveGpcResult, sarifPath: relativeSarif };
  }
  return { exitCode: 0, audit, liveGpcResult, sarifPath: relativeSarif };
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  runCli(opts)
    .then((res) => {
      process.exitCode = res.exitCode;
    })
    .catch((err) => {
      console.error(`[ccpa-admt-auditor] Error: ${err && err.message ? err.message : String(err)}`);
      process.exitCode = 1;
    });
}

module.exports = {
  buildCiSummary,
  parseCliArgs,
  resolveSafeSarifPath,
  runCli,
  writeGithubOutputs,
};
