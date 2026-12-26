# CCPA ADMT 2027, Sec-GPC & iOS PrivacyInfo.xcprivacy Auditor

Protect **Cursor, Windsurf, Claude Code, and VS Code** codebases ahead of **January 1, 2027 California CCPA ADMT enforcement** (`$2,849-$8,547/violation`), live **Sec-GPC / Global Privacy Control** audits, and **Apple App Store `PrivacyInfo.xcprivacy`** Required Reason API checks.

> **Company Card Friendly (Instant Creem PDF/VAT Receipt, Zero Account Required):**
> - **100% Local Zero-Upload Scanner + Free Starter Generators**: Unlimited local audits of AI/ADMT workflows, `navigator.globalPrivacyControl`, `.well-known/gpc.json`, and Swift/Obj-C Required Reason APIs (`UserDefaults`, file timestamps, disk space, system uptime), plus free 1-click `.well-known/gpc.json` and `PrivacyInfo.xcprivacy` starter generation.
> - **Interactive CA ADMT & GPC Notice Grader**: [tryouraitools.com/tools/ca-admt-gpc-notice-grader/](https://tryouraitools.com/tools/ca-admt-gpc-notice-grader/?utm_source=openvsx&utm_medium=ext&utm_campaign=exp018_admt_privacy)
> - **30-Day Starter Pass ($9 one-time, 1,000 live `Sec-GPC` checks)**: [Get $9 Starter Pass via Creem](https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL)
> - **CCPA ADMT Notice & Risk Assessment Kit (Creem)**: [Get ADMT Legal Ops Kit](https://www.creem.io/product/prod_2aFwfluO92dDHwNnLTdLkC)
> - **2027 Compliance Starter Pack ($9)**: [Get Compliance Starter Pack](https://www.creem.io/product/prod_4PLpRylHKkJvatLkeJQiUX)
> - **Pro CI Tier ($49/mo)**: [Upgrade via Creem](https://www.creem.io/product/prod_7O6FEwgIIW0GwdAYcWuif2) | Claim Bearer Key: [/claim](https://einvoice-api.tryouraitools.com/claim)

| Capability | Free Local | 30-Day Pass ($9) | Pro CI ($49/mo) |
| :--- | :---: | :---: | :---: |
| CCPA ADMT 2027 Pre-Use Notice & Opt-Out Scanner | Unlimited | Unlimited | Unlimited |
| Apple `PrivacyInfo.xcprivacy` Required Reason API Audit | Unlimited | Unlimited | Unlimited |
| Free `.well-known/gpc.json` & `PrivacyInfo.xcprivacy` Generators | Included | Included | Included |
| Opt-In Live URL `Sec-GPC` Header Verification | 3/day | 1,000 / 30d | 10,000+/mo |
| SARIF 2.1.0 & Legal Ops Markdown Audit Export | - | Included | Included |

## Companion GitHub Action (`@v1`)

```yaml
name: CCPA ADMT, Sec-GPC & PrivacyInfo Audit
on: [pull_request]
jobs:
  privacy-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: xiaomo945/ccpa-admt-ai-privacy-manifest-auditor@v1
        with:
          target-dir: '.'
          sarif-output: '.admt-privacy-audit/report.sarif.json'
          fail-on-critical: 'true'
```

## License

MIT
