'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const {
  CREEM_ADMT_NOTICE_KIT_URL,
  CREEM_COMPLIANCE_PACK_URL,
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  KEY_CLAIM_URL,
  MANAGER_EXPENSE_NOTE,
  WEB_GRADER_URL,
  buildMarkdownReport,
  buildSarifReport,
  buildStarterGpcJson,
  buildStarterPrivacyXcprivacy,
  claimKeyFromCheckoutId,
  extractCheckoutId,
  isProCacheValid,
  scanWorkspace,
  verifyLiveSecGpc,
} = require('./auditor');

const PRO_CACHE_SECRET_KEY = 'ccpaAdmtAuditor.proCacheJson';
const REVIEW_COUNT_KEY = 'ccpaAdmtAuditor.cleanCount';
const REVIEW_DISMISSED_KEY = 'ccpaAdmtAuditor.reviewDismissed';
const OPEN_VSX_REVIEW_URL = 'https://open-vsx.org/extension/flyinghippo/ccpa-admt-ai-privacy-manifest-auditor/reviews';

async function getActiveProSession(context) {
  try {
    const raw = await context.secrets.get(PRO_CACHE_SECRET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isProCacheValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function maybePromptForReview(context) {
  try {
    if (context.globalState.get(REVIEW_DISMISSED_KEY)) return;
    const next = (Number(context.globalState.get(REVIEW_COUNT_KEY)) || 0) + 1;
    await context.globalState.update(REVIEW_COUNT_KEY, next);
    if (next !== 4) return;
    const choice = await vscode.window.showInformationMessage(
      'CCPA ADMT & Privacy Guard completed 4 compliance audits cleanly. Leave a quick review on Open VSX?',
      'Open VSX Review',
      "Don't ask again",
    );
    await context.globalState.update(REVIEW_DISMISSED_KEY, true);
    if (choice === 'Open VSX Review') {
      vscode.env.openExternal(vscode.Uri.parse(OPEN_VSX_REVIEW_URL));
    }
  } catch {
    // ignore UI prompt errors
  }
}

class AuditTreeItem extends vscode.TreeItem {
  constructor(label, description = '', command = undefined) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.command = command;
  }
}

class AdmtTreeProvider {
  constructor() {
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._emitter.event;
    this.lastAudit = null;
    this.hasPro = false;
    this.lastLiveGpc = null;
  }

  refresh(audit, hasPro, liveGpc = this.lastLiveGpc) {
    this.lastAudit = audit;
    this.hasPro = Boolean(hasPro);
    this.lastLiveGpc = liveGpc;
    this._emitter.fire();
  }

  getTreeItem(el) {
    return el;
  }

  getChildren(el) {
    if (el) return [];
    const items = [
      new AuditTreeItem(
        this.hasPro ? 'Tier: STARTER PASS / PRO ACTIVE' : 'Tier: FREE LOCAL + 3/DAY LIVE GPC',
        this.hasPro ? '14-Day Offline Grace Active' : 'Unlock $9 Pass / ADMT Kit / $49 Pro',
        { command: this.hasPro ? 'ccpaAdmtAuditor.activateKey' : 'ccpaAdmtAuditor.openUpgrade', title: 'Manage Plan' },
      ),
      new AuditTreeItem('Scan Workspace Now (Free)', 'ADMT 2027, Sec-GPC & PrivacyInfo.xcprivacy', {
        command: 'ccpaAdmtAuditor.scanWorkspace',
        title: 'Scan Workspace',
      }),
      new AuditTreeItem(
        this.lastLiveGpc ? `Live Sec-GPC: ${this.lastLiveGpc}` : 'Verify Live URL Sec-GPC (3 free/day)',
        'Opt-in public URL header check',
        { command: 'ccpaAdmtAuditor.verifyLiveSecGpc', title: 'Verify Live URL Sec-GPC' },
      ),
      new AuditTreeItem('Generate .well-known/gpc.json (Free)', '1-Click Global Privacy Control starter', {
        command: 'ccpaAdmtAuditor.generateGpcManifest',
        title: 'Generate gpc.json',
      }),
      new AuditTreeItem('Generate iOS PrivacyInfo.xcprivacy (Free)', 'Required Reason API XML starter', {
        command: 'ccpaAdmtAuditor.generateXcprivacy',
        title: 'Generate PrivacyInfo.xcprivacy',
      }),
      new AuditTreeItem('Export SARIF 2.1.0 & Legal Sign-Off (Pro)', 'CI Code Scanning + Markdown checklist', {
        command: 'ccpaAdmtAuditor.exportAuditReport',
        title: 'Export Audit Report',
      }),
      new AuditTreeItem('Copy Manager Expense Note', 'Instant Creem PDF/VAT receipt wording', {
        command: 'ccpaAdmtAuditor.copyExpenseNote',
        title: 'Copy Expense Note',
      }),
    ];

    if (!this.hasPro) {
      items.splice(
        1,
        0,
        new AuditTreeItem('Activate Starter Pass / Checkout ID', 'Paste ch_... or hei_... (1-field)', {
          command: 'ccpaAdmtAuditor.activateKey',
          title: 'Activate Starter Pass',
        }),
      );
    }

    if (this.lastAudit) {
      const m = this.lastAudit.metrics;
      items.push(
        new AuditTreeItem(
          `Findings: ${m.criticalCount} Critical, ${m.highCount} High, ${m.warnCount} Warn`,
          `${this.lastAudit.scannedFiles.length} file(s)`,
        ),
      );
      for (const f of this.lastAudit.findings.slice(0, 25)) {
        const command =
          f.fullPath && fs.existsSync(f.fullPath)
            ? {
                command: 'vscode.open',
                title: 'Open Finding',
                arguments: [
                  vscode.Uri.file(f.fullPath),
                  { selection: new vscode.Range(Math.max(0, (f.line || 1) - 1), 0, Math.max(0, (f.line || 1) - 1), 0) },
                ],
              }
            : undefined;
        items.push(new AuditTreeItem(`[${f.severity}] ${f.rule}`, `${f.file}:${f.line || 1}`, command));
      }
    }
    return items;
  }
}

async function openUpgradePicker() {
  const pick = await vscode.window.showQuickPick(
    [
      {
        label: '$(pass) 30-Day Starter Pass - $9 one-time (Creem)',
        description: '1,000 live Sec-GPC checks/30d + SARIF & Legal Ops Audit Export',
        url: CREEM_STARTER_PASS_9_URL,
      },
      {
        label: '$(checklist) CCPA ADMT Notice & Risk Assessment Kit (Creem)',
        description: 'Ready-to-publish Pre-Use Notice, Opt-Out Modal & Risk Workbook',
        url: CREEM_ADMT_NOTICE_KIT_URL,
      },
      {
        label: '$(shield) 2027 Compliance Starter Pack - $9 (Creem)',
        description: 'Instant PDF/VAT receipt compliance starter pack',
        url: CREEM_COMPLIANCE_PACK_URL,
      },
      {
        label: '$(credit-card) Unlimited Pro CI Plan - $49/mo (Creem)',
        description: 'Team multi-repo compliance automation',
        url: CREEM_PRO_49_URL,
      },
      {
        label: '$(globe) Open Interactive CA ADMT & GPC Grader',
        description: 'tryouraitools.com/tools/ca-admt-gpc-notice-grader/',
        url: WEB_GRADER_URL,
      },
      {
        label: '$(key) Claim Key from Creem Checkout ID (ch_...)',
        description: 'Instant 1-step activation',
        url: KEY_CLAIM_URL,
      },
      {
        label: '$(note) Copy Manager Expense Approval Note',
        description: 'Company card + Creem PDF/VAT receipt wording',
        copyExpense: true,
      },
    ],
    { placeHolder: 'CCPA ADMT 2027 & Privacy Manifest Pro (Company Card Friendly)' },
  );
  if (!pick) return;
  if (pick.copyExpense) {
    await vscode.env.clipboard.writeText(MANAGER_EXPENSE_NOTE);
    vscode.window.showInformationMessage('Copied Manager Expense Note to clipboard.');
    return;
  }
  if (pick.url) {
    await vscode.env.openExternal(vscode.Uri.parse(pick.url));
  }
}

async function activateKeyFlow(context, refreshCallback) {
  const raw = await vscode.window.showInputBox({
    prompt: 'Paste your Creem Checkout ID (ch_...) or Bearer Key (hei_...) with 14-day offline grace',
    placeHolder: 'ch_... or hei_...',
    ignoreFocusOut: true,
    password: true,
  });
  if (!raw || !raw.trim()) return false;
  const trimmed = raw.trim();

  if (extractCheckoutId(trimmed)) {
    try {
      const claimed = await claimKeyFromCheckoutId(trimmed);
      await context.secrets.store(PRO_CACHE_SECRET_KEY, JSON.stringify(claimed));
      await refreshCallback();
      vscode.window.showInformationMessage(`Activated ${claimed.tier} (${claimed.monthlyQuota} checks, 14-day offline grace).`);
      return true;
    } catch (err) {
      vscode.window.showErrorMessage(err && err.message ? err.message : 'Checkout ID activation failed.');
      return false;
    }
  }

  if (/^(?:hei_|creem_|pro_)[A-Za-z0-9_-]{8,}$/i.test(trimmed)) {
    await context.secrets.store(PRO_CACHE_SECRET_KEY, JSON.stringify({ apiKey: trimmed, tier: 'pro', activatedAt: Date.now() }));
    await refreshCallback();
    vscode.window.showInformationMessage('Starter Pass / Pro key saved locally with 14-day offline grace.');
    return true;
  }

  vscode.window.showErrorMessage('Invalid format. Paste a Creem checkout ID (ch_...) or Bearer key (hei_...).');
  return false;
}

function updateDiagnostics(collection, audit) {
  collection.clear();
  if (!audit || !audit.findings) return;
  const grouped = new Map();
  for (const f of audit.findings) {
    if (!f.fullPath || !fs.existsSync(f.fullPath)) continue;
    const lineIdx = Math.max(0, (Number(f.line) || 1) - 1);
    const sev =
      f.severity === 'CRITICAL'
        ? vscode.DiagnosticSeverity.Error
        : f.severity === 'HIGH'
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information;
    const diag = new vscode.Diagnostic(new vscode.Range(lineIdx, 0, lineIdx, 120), `[${f.rule}] ${f.detail}`, sev);
    diag.source = 'CCPA ADMT & Privacy';
    diag.code = f.rule;
    if (!grouped.has(f.fullPath)) grouped.set(f.fullPath, []);
    grouped.get(f.fullPath).push(diag);
  }
  for (const [filePath, diags] of grouped.entries()) {
    collection.set(vscode.Uri.file(filePath), diags);
  }
}

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection('ccpa-admt-privacy');
  const treeProvider = new AdmtTreeProvider();
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 94);
  statusBar.command = 'ccpaAdmtAuditor.scanWorkspace';
  statusBar.show();

  let criticalNotified = false;

  const getPrimaryRoot = () => {
    const folders = vscode.workspace.workspaceFolders;
    return folders && folders.length > 0 ? folders[0].uri.fsPath : '';
  };

  const runRefresh = async ({ interactive = false } = {}) => {
    const root = getPrimaryRoot();
    const proSession = await getActiveProSession(context);
    let audit;
    if (root) {
      audit = scanWorkspace(root);
    } else {
      const activeDoc = vscode.window.activeTextEditor?.document;
      if (activeDoc && activeDoc.uri.scheme === 'file') {
        const relName = path.basename(activeDoc.uri.fsPath);
        const fileFindings = scanDocumentContent(relName, activeDoc.getText(), activeDoc.uri.fsPath) || [];
        const criticalCount = fileFindings.filter((f) => f.severity === 'CRITICAL').length;
        const highCount = fileFindings.filter((f) => f.severity === 'HIGH').length;
        const warnCount = fileFindings.filter((f) => f.severity === 'WARN').length;
        audit = {
          scannedFiles: [relName],
          findings: fileFindings,
          metrics: { criticalCount, highCount, warnCount, totalCount: fileFindings.length },
        };
      } else {
        statusBar.text = '$(shield) ADMT/GPC Ready';
        treeProvider.refresh(null, Boolean(proSession));
        return null;
      }
    }

    updateDiagnostics(diagnostics, audit);
    treeProvider.refresh(audit, Boolean(proSession));

    const { criticalCount, highCount, warnCount } = audit.metrics;
    const totalRisks = criticalCount + highCount;
    if (criticalCount > 0) {
      statusBar.text = `$(warning) ADMT/GPC: ${criticalCount} Critical (Fix)`;
    } else if (highCount > 0) {
      statusBar.text = `$(warning) ADMT/GPC: ${highCount} High (Fix)`;
    } else {
      statusBar.text = '$(shield) ADMT/GPC: Clean';
    }

    if (interactive) {
      if (totalRisks + warnCount > 0) {
        const pick = await vscode.window.showQuickPick(
          [
            {
              label: '$(eye) Preview ADMT 2027, Sec-GPC & PrivacyInfo Fix Report (.md)',
              description: `${criticalCount} Critical, ${highCount} High, ${warnCount} Warn in ${audit.scannedFiles.length} file(s)`,
              action: 'preview',
            },
            {
              label: '$(file-add) Generate Starter /.well-known/gpc.json',
              description: 'Publish Sec-GPC opt-out manifest locally',
              action: 'gpc',
            },
            {
              label: '$(device-mobile) Generate Starter iOS PrivacyInfo.xcprivacy',
              description: 'Fix missing Apple required-reason API declarations',
              action: 'xcprivacy',
            },
            {
              label: '$(pass) 30-Day Starter Pass - $9 (Creem PDF/VAT Receipt)',
              description: '1,000 live Sec-GPC checks + SARIF & Legal Ops Audit Export',
              url: CREEM_STARTER_PASS_9_URL,
            },
            {
              label: '$(globe) Open Free CA ADMT & Sec-GPC Grader',
              description: 'tryouraitools.com/tools/ca-admt-gpc-notice-grader/',
              url: WEB_GRADER_URL,
            },
            {
              label: '$(note) Copy Manager Expense Note (PDF/VAT Receipt)',
              description: 'Company card reimbursement wording',
              action: 'expense',
            },
          ],
          { placeHolder: `CCPA ADMT & Privacy: ${totalRisks + warnCount} finding(s) - Preview fixes or unlock export` },
        );
        if (pick?.action === 'preview') {
          const doc = await vscode.workspace.openTextDocument({
            language: 'markdown',
            content: buildMarkdownReport(audit),
          });
          await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        } else if (pick?.action === 'gpc') {
          await vscode.commands.executeCommand('ccpaAdmtAuditor.generateGpcManifest');
        } else if (pick?.action === 'xcprivacy') {
          await vscode.commands.executeCommand('ccpaAdmtAuditor.generateXcprivacy');
        } else if (pick?.action === 'expense') {
          await vscode.commands.executeCommand('ccpaAdmtAuditor.copyExpenseNote');
        } else if (pick?.url) {
          vscode.env.openExternal(vscode.Uri.parse(pick.url));
        }
      } else {
        vscode.window.showInformationMessage(`CCPA ADMT & Privacy: Clean (${audit.scannedFiles.length} file(s) scanned).`);
      }
      await maybePromptForReview(context);
    }
    return audit;
  };

  context.subscriptions.push(
    diagnostics,
    statusBar,
    vscode.window.registerTreeDataProvider('ccpaAdmtAuditorView', treeProvider),
    vscode.commands.registerCommand('ccpaAdmtAuditor.scanWorkspace', async () => runRefresh({ interactive: true })),
    vscode.commands.registerCommand('ccpaAdmtAuditor.verifyLiveSecGpc', async () => {
      const targetUrl = await vscode.window.showInputBox({
        prompt: 'Enter a public HTTPS URL to verify Sec-GPC & /.well-known/gpc.json (3 free/day)',
        placeHolder: 'https://yoursite.com',
        ignoreFocusOut: true,
      });
      if (!targetUrl) return;
      const proSession = await getActiveProSession(context);
      try {
        const res = await verifyLiveSecGpc(targetUrl, proSession ? proSession.apiKey : '');
        if (res.quotaExceeded) {
          const choice = await vscode.window.showWarningMessage(res.message, 'Get $9 Starter Pass', 'Activate Key', 'Copy Expense Note');
          if (choice === 'Get $9 Starter Pass') vscode.env.openExternal(vscode.Uri.parse(CREEM_STARTER_PASS_9_URL));
          else if (choice === 'Activate Key') await activateKeyFlow(context, () => runRefresh());
          else if (choice === 'Copy Expense Note') {
            await vscode.env.clipboard.writeText(MANAGER_EXPENSE_NOTE);
          }
          return;
        }
        const label = res.compliant ? 'PASS (GPC Honored)' : 'GAPS FOUND';
        treeProvider.refresh(treeProvider.lastAudit, Boolean(proSession), `${label}`);
        const pick = await vscode.window.showInformationMessage(`Live Sec-GPC Check: ${label}`, 'Open CA ADMT Grader');
        if (pick === 'Open CA ADMT Grader') {
          vscode.env.openExternal(vscode.Uri.parse(WEB_GRADER_URL));
        }
      } catch (err) {
        vscode.window.showErrorMessage(err && err.message ? err.message : 'Live Sec-GPC request failed.');
      }
    }),
    vscode.commands.registerCommand('ccpaAdmtAuditor.generateGpcManifest', async () => {
      const root = getPrimaryRoot();
      if (!root) return;
      const outDir = path.join(root, '.well-known');
      const outFile = path.join(outDir, 'gpc.json');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(outFile, buildStarterGpcJson(), 'utf8');
      await runRefresh({ interactive: false });
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(outFile));
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand('ccpaAdmtAuditor.generateXcprivacy', async () => {
      const root = getPrimaryRoot();
      if (!root) return;
      const outFile = path.join(root, 'PrivacyInfo.xcprivacy');
      if (fs.existsSync(outFile)) {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(outFile));
        await vscode.window.showTextDocument(doc);
        return;
      }
      fs.writeFileSync(outFile, buildStarterPrivacyXcprivacy(), 'utf8');
      await runRefresh({ interactive: false });
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(outFile));
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand('ccpaAdmtAuditor.exportAuditReport', async () => {
      const root = getPrimaryRoot();
      if (!root) return;
      const proSession = await getActiveProSession(context);
      if (!proSession) {
        const choice = await vscode.window.showInformationMessage(
          'Exporting SARIF 2.1.0 & Legal Ops ADMT/Privacy Sign-Off requires a $9 Starter Pass or Pro key.',
          'Unlock ($9 / $19 / $49)',
          'Activate Key (ch_...)',
          'Copy Expense Note',
        );
        if (choice === 'Unlock ($9 / $19 / $49)') await openUpgradePicker();
        else if (choice === 'Activate Key (ch_...)') await activateKeyFlow(context, () => runRefresh());
        else if (choice === 'Copy Expense Note') {
          await vscode.env.clipboard.writeText(MANAGER_EXPENSE_NOTE);
        }
        return;
      }
      const audit = scanWorkspace(root);
      const outDir = path.join(root, '.admt-privacy-audit');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'report.sarif.json'), JSON.stringify(buildSarifReport(audit), null, 2), 'utf8');
      fs.writeFileSync(path.join(outDir, 'ADMT_PRIVACY_AUDIT_REPORT.md'), buildMarkdownReport(audit), 'utf8');
      vscode.window.showInformationMessage('Exported .admt-privacy-audit/report.sarif.json & ADMT_PRIVACY_AUDIT_REPORT.md');
    }),
    vscode.commands.registerCommand('ccpaAdmtAuditor.activateKey', async () => activateKeyFlow(context, () => runRefresh())),
    vscode.commands.registerCommand('ccpaAdmtAuditor.openUpgrade', openUpgradePicker),
    vscode.commands.registerCommand('ccpaAdmtAuditor.copyExpenseNote', async () => {
      await vscode.env.clipboard.writeText(MANAGER_EXPENSE_NOTE);
      vscode.window.showInformationMessage('Copied Manager Expense Note + Creem PDF/VAT receipt wording.');
    }),
    vscode.workspace.onDidOpenTextDocument(() => {
      runRefresh({ interactive: false });
    }),
    vscode.window.onDidChangeActiveTextEditor((ed) => {
      if (ed?.document) runRefresh({ interactive: false });
    }),
    vscode.workspace.onDidSaveTextDocument(() => {
      runRefresh({ interactive: false });
    }),
  );

  runRefresh({ interactive: false });
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
