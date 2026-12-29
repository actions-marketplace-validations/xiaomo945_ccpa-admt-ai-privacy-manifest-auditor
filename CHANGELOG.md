# Changelog

## 1.0.4 (2026-12-29)
- Aligned all active pricing, command titles, and quota copy to unified Track B one-time passes: `2 free calls/day per IP`, `$9` 30-Day Solo Pass (`prod_2yrRHr0OZdowtBmDmryynL`, 1,000 checks, zero auto-renew), and `$49` 90-Day Team Pass (`prod_1CENIyBiLdpYRZkObnGTce`, up to 5 devs, 15,000 shared checks, zero auto-renew). Removed legacy `$49/mo` (`prod_7O6F`) active offer.

## 1.0.3 (2026-12-26)
- Upgraded StatusBar click into an interactive CCPA ADMT 2027, Sec-GPC & PrivacyInfo.xcprivacy Auto-Fix Webview Panel (`createWebviewPanel`) featuring CSS `blur(4px)` remediation preview, 1-click live `einvoice-api.tryouraitools.com/v1/validate/sec-gpc` verification, `$9` 30d Solo / `$49` 90d Team Pass (`prod_1CENIyBiLdpYRZkObnGTce`), and inline `ch_...` license activation.

## 1.0.2 (2026-12-26)
- Removed startup warning popup so `activate()` silently scans workspaces and standalone files on `onDidOpenTextDocument` / `onDidChangeActiveTextEditor` (`onLanguage` lazy triggers).
- Clicking the StatusBar (`$(warning) ADMT/GPC: N Critical/High (Fix)`) opens an interactive QuickPick with Markdown audit preview, starter manifest generators, and Creem `$9` Starter Pass.

## 1.0.1 (2026-12-26)
- Added lazy workspace activation for `pyproject.toml`, `next.config.*`, and `index.html` alongside `package.json` and iOS Swift/PrivacyInfo files.
- Moved Free vs `$9` / `$19` / `$49/mo` conversion comparison table, Jan 1, 2027 CCPA ADMT citation, Creem VAT/PDF expense note CTA, and Open VSX UTM tags above the fold in README.

## 1.0.0 (2026-12-26)
- Initial Open VSX, VS Code, and GitHub Action (`@v1`) release.
- Local zero-upload scanner for California CCPA ADMT 2027 pre-use notice & opt-out gaps, `Sec-GPC` / `navigator.globalPrivacyControl` & `/.well-known/gpc.json` compliance, and Apple iOS `PrivacyInfo.xcprivacy` Required Reason APIs (`UserDefaults`, file timestamps, disk space, system uptime).
- Added free `.well-known/gpc.json` and `PrivacyInfo.xcprivacy` starter generators.
- Added opt-in Live URL `Sec-GPC` checker (`einvoice-api.tryouraitools.com/v1/validate/sec-gpc`), SARIF 2.1.0 & Markdown Legal Ops sign-off report export, 1-step Creem Checkout ID activation with 14-day offline grace cache, and Manager Expense Note copy command.
