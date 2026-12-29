'use strict';

const fs = require('node:fs');
const path = require('node:path');

const API_BASE_URL = 'https://einvoice-api.tryouraitools.com';
const LIVE_GPC_ENDPOINT = `${API_BASE_URL}/v1/validate/sec-gpc`;
const KEY_CLAIM_API_URL = `${API_BASE_URL}/v1/keys/claim`;
const KEY_CLAIM_URL = `${API_BASE_URL}/claim`;
const WEB_GRADER_URL =
  'https://tryouraitools.com/tools/ca-admt-gpc-notice-grader/?utm_source=openvsx&utm_medium=ext&utm_campaign=exp018_admt_privacy';
const CREEM_STARTER_PASS_9_URL = 'https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL';
const CREEM_COMPLIANCE_PACK_URL = 'https://www.creem.io/product/prod_4PLpRylHKkJvatLkeJQiUX';
const CREEM_ADMT_NOTICE_KIT_URL = 'https://www.creem.io/product/prod_2aFwfluO92dDHwNnLTdLkC';
const CREEM_PRO_49_URL = 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';
const MANAGER_EXPENSE_NOTE =
  'Subject: Compliance Approval - CCPA ADMT 2027, Sec-GPC & iOS PrivacyInfo.xcprivacy Toolkit ($9-$49)\n\nHi Manager,\nCalifornia CCPA ADMT rules enforce on 2027-01-01 ($2,849-$8,547/violation) alongside Apple PrivacyInfo.xcprivacy App Store checks. I am requesting company-card approval for the $9 Starter Pass (1,000 live Sec-GPC checks/30d) or ADMT Legal Ops Kit via Creem (instant PDF/VAT receipt included).';

const OFFLINE_GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_SCAN_FILE_BYTES = 512 * 1024;
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  '.nuxt',
  'dist',
  'build',
  'out',
  'coverage',
  '.venv',
  'venv',
  'Pods',
  'DerivedData',
  '.admt-privacy-audit',
]);

const CODE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.html', '.py']);
const IOS_CODE_EXTS = new Set(['.swift', '.m', '.mm']);

const ADMT_TRIGGER_RE =
  /(?:resume[_-]?screen|candidate[_-]?scor|credit[_-]?scor|loan[_-]?eligib|tenant[_-]?screen|employee[_-]?monitor|automated[_-]?decision|behavioral[_-]?profil|risk[_-]?scor(?:e|ing)|\bhiring(?:decision|score|model)?\b|\badmt\b)/i;
const ADMT_NOTICE_SIGNALS_RE =
  /\b(?:admt|pre[-_ ]?use[_ ]?notice|opt[-_ ]?out|human[-_ ]?review|appeal[-_ ]?decision|california[-_ ]?privacy|ccpa)\b/i;

const TRACKER_RE = /\b(?:gtag|fbq|analytics\.track|mixpanel\.track|tiktokAnalytics|pixel\s*\()\b/i;
const GPC_SIGNAL_RE = /\b(?:globalPrivacyControl|sec-gpc)\b/i;

const APPLE_REQUIRED_APIS = [
  {
    id: 'USER_DEFAULTS',
    category: 'NSPrivacyAccessedAPICategoryUserDefaults',
    defaultReason: 'CA92.1',
    regex: /\b(?:UserDefaults\.standard|NSUserDefaults)\b/,
  },
  {
    id: 'FILE_TIMESTAMP',
    category: 'NSPrivacyAccessedAPICategoryFileTimestamp',
    defaultReason: 'C617.1',
    regex: /\b(?:URLResourceKey\.contentModificationDateKey|NSFileModificationDate|creationDate)\b/,
  },
  {
    id: 'SYSTEM_BOOT_TIME',
    category: 'NSPrivacyAccessedAPICategorySystemBootTime',
    defaultReason: '35F9.1',
    regex: /\b(?:ProcessInfo\.processInfo\.systemUptime|mach_absolute_time)\b/,
  },
  {
    id: 'DISK_SPACE',
    category: 'NSPrivacyAccessedAPICategoryDiskSpace',
    defaultReason: 'E174.1',
    regex: /\b(?:volumeAvailableCapacityKey|volumeTotalCapacityKey|NSFileSystemFreeSize)\b/,
  },
];

function extractCheckoutId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^ch_[a-zA-Z0-9_-]{6,120}$/.test(trimmed)) return trimmed;
  const qMatch = trimmed.match(/[?&]checkout_?id=(ch_[a-zA-Z0-9_-]{6,120})/i);
  if (qMatch) return qMatch[1];
  const pMatch = trimmed.match(/\/(ch_[a-zA-Z0-9_-]{6,120})(?:[/?#]|$)/);
  if (pMatch) return pMatch[1];
  return null;
}

function isProCacheValid(cacheObj, nowMs = Date.now()) {
  if (!cacheObj || !cacheObj.apiKey) return false;
  const ts = Number(cacheObj.activatedAt || 0);
  if (!Number.isFinite(ts) || ts <= 0) return true;
  return nowMs - ts <= OFFLINE_GRACE_MS;
}

async function claimKeyFromCheckoutId(rawInput, { fetchImpl = fetch } = {}) {
  const checkoutId = extractCheckoutId(rawInput);
  if (!checkoutId) {
    throw new Error('Invalid Creem checkout ID. Paste a ch_... checkout ID or Bearer key.');
  }
  const res = await fetchImpl(KEY_CLAIM_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checkout_id: checkoutId }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.ok || !data.apiKey) {
    throw new Error(`Activation failed (${(data && data.error) || `HTTP_${res.status}`})`);
  }
  return {
    ok: true,
    apiKey: String(data.apiKey),
    tier: String(data.tier || 'starter_pass'),
    monthlyQuota: Number(data.monthlyQuota || 1000),
    checkoutId,
    activatedAt: Date.now(),
  };
}

function sanitizePublicHttpsUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return '';
  }
  if (u.protocol !== 'https:') return '';
  const host = u.hostname.toLowerCase();
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
    return '';
  }
  return u.toString();
}

async function verifyLiveSecGpc(rawUrl, apiKey = '', { fetchImpl = fetch } = {}) {
  const cleanUrl = sanitizePublicHttpsUrl(rawUrl);
  if (!cleanUrl) {
    throw new Error('Provide a valid public https:// URL (e.g. https://yoursite.com).');
  }
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${String(apiKey).trim()}`;
  const res = await fetchImpl(LIVE_GPC_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url: cleanUrl }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 402 || res.status === 429) {
    return {
      ok: false,
      quotaExceeded: true,
      status: res.status,
      url: cleanUrl,
      message: data.message || `Free daily live Sec-GPC limit reached (2 free calls/day per IP). Unlock 1,000 live checks for $9 (30d, zero auto-renew): ${CREEM_STARTER_PASS_9_URL}`,
    };
  }
  if (!res.ok) {
    throw new Error(data.error || data.message || `Live Sec-GPC audit returned HTTP ${res.status}`);
  }
  return {
    ok: true,
    quotaExceeded: false,
    url: cleanUrl,
    compliant: Boolean(data.valid ?? data.compliant ?? data.ok),
    raw: data,
  };
}

function parsePrivacyManifest(xmlText) {
  const xml = String(xmlText || '');
  const categories = new Set();
  const re = /NSPrivacyAccessedAPICategory([A-Za-z0-9_]+)/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    categories.add(`NSPrivacyAccessedAPICategory${m[1]}`);
  }
  const hasTrackingKey = /<key>\s*NSPrivacyTracking\s*<\/key>/i.test(xml);
  const trackingEnabled = /<key>\s*NSPrivacyTracking\s*<\/key>\s*<true\s*\/>/i.test(xml);
  const hasReasonCodes = /<string>\s*[A-Z0-9]{4}\.\d+\s*<\/string>/.test(xml);
  return { categories, hasTrackingKey, trackingEnabled, hasReasonCodes };
}

function scanDocumentContent(relPath, content, fullPath = '') {
  const text = String(content || '');
  const ext = path.extname(relPath).toLowerCase();
  const base = path.basename(relPath);
  const findings = [];
  const usedAppleApis = [];

  if (base === 'gpc.json') {
    try {
      const parsed = JSON.parse(text);
      if (parsed.gpc !== true) {
        findings.push({
          rule: 'US_GPC_MANIFEST_FALSE',
          severity: 'CRITICAL',
          file: relPath,
          fullPath,
          line: 1,
          detail: `${relPath} must contain {"gpc": true, "lastUpdate": "YYYY-MM-DD"} for Global Privacy Control verification.`,
        });
      }
    } catch {
      findings.push({
        rule: 'US_GPC_MANIFEST_INVALID_JSON',
        severity: 'CRITICAL',
        file: relPath,
        fullPath,
        line: 1,
        detail: `${relPath} is malformed JSON.`,
      });
    }
    return { findings, usedAppleApis };
  }

  if (base === 'PrivacyInfo.xcprivacy') {
    const manifest = parsePrivacyManifest(text);
    if (!manifest.hasTrackingKey) {
      findings.push({
        rule: 'APPLE_PRIVACY_MISSING_TRACKING_KEY',
        severity: 'HIGH',
        file: relPath,
        fullPath,
        line: 1,
        detail: 'PrivacyInfo.xcprivacy is missing NSPrivacyTracking boolean key required by App Store Connect.',
      });
    }
    if (manifest.categories.size > 0 && !manifest.hasReasonCodes) {
      findings.push({
        rule: 'APPLE_PRIVACY_MISSING_REASON_CODE',
        severity: 'CRITICAL',
        file: relPath,
        fullPath,
        line: 1,
        detail: 'PrivacyInfo.xcprivacy declares Required Reason API categories without a valid reason code (e.g. CA92.1, C617.1).',
      });
    }
    return { findings, usedAppleApis };
  }

  const lines = text.split(/\r?\n/);

  if (CODE_EXTS.has(ext)) {
    const admtMatch = ADMT_TRIGGER_RE.exec(text);
    if (admtMatch && !ADMT_NOTICE_SIGNALS_RE.test(text)) {
      const lineNum = text.slice(0, admtMatch.index).split(/\r?\n/).length;
      findings.push({
        rule: 'CCPA_ADMT_PREUSE_NOTICE_MISSING',
        severity: 'CRITICAL',
        file: relPath,
        fullPath,
        line: lineNum,
        detail: `Automated decision-making logic ("${admtMatch[0]}") lacks CCPA ADMT 2027 pre-use notice or opt-out handling ($2,849-$8,547/violation risk).`,
      });
    }

    lines.forEach((line, idx) => {
      if (TRACKER_RE.test(line) && !GPC_SIGNAL_RE.test(text)) {
        findings.push({
          rule: 'US_GPC_CLIENT_SIGNAL_MISSING',
          severity: 'HIGH',
          file: relPath,
          fullPath,
          line: idx + 1,
          detail: `Tracking pixel/call lacks navigator.globalPrivacyControl / Sec-GPC suppression check.`,
        });
      }
    });
  }

  if (IOS_CODE_EXTS.has(ext)) {
    for (const api of APPLE_REQUIRED_APIS) {
      const m = api.regex.exec(text);
      if (m) {
        const lineNum = text.slice(0, m.index).split(/\r?\n/).length;
        usedAppleApis.push({ ...api, file: relPath, fullPath, line: lineNum });
      }
    }
  }

  return { findings, usedAppleApis };
}

function scanWorkspace(rootDir) {
  const resolved = path.resolve(rootDir || '.');
  if (!fs.existsSync(resolved)) {
    return { scannedFiles: [], findings: [], metrics: { criticalCount: 0, highCount: 0, warnCount: 0, totalCount: 0 } };
  }

  const candidateFiles = [];
  const walk = (dirPath, depth) => {
    if (candidateFiles.length >= 300 || depth > 5) return;
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (candidateFiles.length >= 300) break;
      const full = path.join(dirPath, ent.name);
      const rel = path.relative(resolved, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) continue;
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (
          CODE_EXTS.has(ext) ||
          IOS_CODE_EXTS.has(ext) ||
          ent.name === 'PrivacyInfo.xcprivacy' ||
          ent.name === 'gpc.json'
        ) {
          try {
            if (fs.statSync(full).size <= MAX_SCAN_FILE_BYTES) {
              candidateFiles.push({ rel, full, base: ent.name });
            }
          } catch {
            // ignore
          }
        }
      }
    }
  };
  walk(resolved, 0);

  const findings = [];
  const allUsedAppleApis = [];
  const xcprivacyCategories = new Set();
  let hasXcprivacy = false;
  let hasTrackerCode = false;
  let hasGpcJson = false;

  for (const cand of candidateFiles) {
    let content = '';
    try {
      content = fs.readFileSync(cand.full, 'utf8');
    } catch {
      continue;
    }
    if (cand.base === 'PrivacyInfo.xcprivacy') {
      hasXcprivacy = true;
      for (const cat of parsePrivacyManifest(content).categories) xcprivacyCategories.add(cat);
    }
    if (cand.base === 'gpc.json') hasGpcJson = true;
    if (CODE_EXTS.has(path.extname(cand.rel).toLowerCase()) && TRACKER_RE.test(content)) {
      hasTrackerCode = true;
    }

    const res = scanDocumentContent(cand.rel, content, cand.full);
    findings.push(...res.findings);
    allUsedAppleApis.push(...res.usedAppleApis);
  }

  if (hasTrackerCode && !hasGpcJson) {
    findings.push({
      rule: 'US_GPC_WELL_KNOWN_MISSING',
      severity: 'HIGH',
      file: '.well-known/gpc.json',
      fullPath: path.join(resolved, '.well-known', 'gpc.json'),
      line: 1,
      detail: 'Web/tracking scripts detected without a .well-known/gpc.json support resource.',
    });
  }

  if (allUsedAppleApis.length > 0 && !hasXcprivacy) {
    const uniqCats = Array.from(new Set(allUsedAppleApis.map((a) => a.category)));
    findings.push({
      rule: 'APPLE_PRIVACY_MANIFEST_MISSING',
      severity: 'CRITICAL',
      file: 'PrivacyInfo.xcprivacy',
      fullPath: path.join(resolved, 'PrivacyInfo.xcprivacy'),
      line: 1,
      detail: `iOS code calls Apple Required Reason APIs (${uniqCats.join(', ')}) but PrivacyInfo.xcprivacy is missing.`,
    });
  } else if (hasXcprivacy) {
    for (const api of allUsedAppleApis) {
      if (!xcprivacyCategories.has(api.category)) {
        findings.push({
          rule: 'APPLE_REQUIRED_REASON_API_UNDECLARED',
          severity: 'CRITICAL',
          file: api.file,
          fullPath: api.fullPath,
          line: api.line,
          detail: `${api.file}:${api.line} calls ${api.id} API without declaring ${api.category} (${api.defaultReason}) in PrivacyInfo.xcprivacy.`,
        });
      }
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'CRITICAL').length;
  const highCount = findings.filter((f) => f.severity === 'HIGH').length;
  const warnCount = findings.filter((f) => f.severity === 'WARN').length;

  return {
    scannedFiles: candidateFiles.map((c) => c.rel),
    findings,
    metrics: { criticalCount, highCount, warnCount, totalCount: findings.length },
  };
}

function buildStarterGpcJson() {
  return JSON.stringify(
    {
      gpc: true,
      lastUpdate: '2026-12-26',
    },
    null,
    2,
  ) + '\n';
}

function buildStarterPrivacyXcprivacy(categories = APPLE_REQUIRED_APIS) {
  const dictEntries = categories
    .map(
      (c) => `    <dict>
      <key>NSPrivacyAccessedAPIType</key>
      <string>${c.category}</string>
      <key>NSPrivacyAccessedAPITypeReasons</key>
      <array>
        <string>${c.defaultReason}</string>
      </array>
    </dict>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>NSPrivacyTracking</key>
  <false/>
  <key>NSPrivacyTrackingDomains</key>
  <array/>
  <key>NSPrivacyCollectedDataTypes</key>
  <array/>
  <key>NSPrivacyAccessedAPITypes</key>
  <array>
${dictEntries}
  </array>
</dict>
</plist>
`;
}

function buildSarifReport(audit) {
  const results = (audit.findings || []).map((f) => ({
    ruleId: String(f.rule || 'CCPA_ADMT_PRIVACY_FINDING'),
    level: f.severity === 'CRITICAL' ? 'error' : f.severity === 'HIGH' ? 'warning' : 'note',
    message: { text: String(f.detail || '') },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: String(f.file || '.') },
          region: { startLine: Math.max(1, Number(f.line) || 1) },
        },
      },
    ],
  }));

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'CCPA ADMT 2027, Sec-GPC & iOS PrivacyInfo.xcprivacy Auditor',
            informationUri: WEB_GRADER_URL,
            version: '1.0.0',
          },
        },
        results,
      },
    ],
  };
}

function buildMarkdownReport(audit) {
  const m = audit.metrics || { criticalCount: 0, highCount: 0, warnCount: 0, totalCount: 0 };
  const lines = [
    '# CCPA ADMT 2027, Sec-GPC & iOS PrivacyInfo.xcprivacy Audit',
    '',
    `- **Files Scanned**: ${(audit.scannedFiles || []).length}`,
    `- **CRITICAL**: ${m.criticalCount} | **HIGH**: ${m.highCount} | **WARN**: ${m.warnCount}`,
    '',
  ];
  if (!audit.findings || audit.findings.length === 0) {
    lines.push('No CCPA ADMT, Sec-GPC, or PrivacyInfo.xcprivacy gaps detected.');
  } else {
    lines.push('| Severity | Rule | File | Line | Detail |');
    lines.push('| :--- | :--- | :--- | :---: | :--- |');
    for (const f of audit.findings.slice(0, 80)) {
      const safeDetail = String(f.detail || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      lines.push(`| ${f.severity} | \`${f.rule}\` | \`${f.file}\` | ${f.line || 1} | ${safeDetail} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = {
  API_BASE_URL,
  APPLE_REQUIRED_APIS,
  CREEM_ADMT_NOTICE_KIT_URL,
  CREEM_COMPLIANCE_PACK_URL,
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  KEY_CLAIM_API_URL,
  KEY_CLAIM_URL,
  LIVE_GPC_ENDPOINT,
  MANAGER_EXPENSE_NOTE,
  OFFLINE_GRACE_MS,
  WEB_GRADER_URL,
  buildMarkdownReport,
  buildSarifReport,
  buildStarterGpcJson,
  buildStarterPrivacyXcprivacy,
  claimKeyFromCheckoutId,
  extractCheckoutId,
  isProCacheValid,
  parsePrivacyManifest,
  sanitizePublicHttpsUrl,
  scanDocumentContent,
  scanWorkspace,
  verifyLiveSecGpc,
};
