# AWS Console Guard

> Never run the wrong command in the wrong AWS account again.

© 2026 Imudaypamu · Source: [github.com/Imudaypamu/aws-console-guard](https://github.com/Imudaypamu/aws-console-guard)

**AWS Console Guard** is a Microsoft Edge and Google Chrome extension for anyone who works across several AWS accounts. Every AWS console page gets a coloured frame, an account pill and a `[PROD]` tab title. A wrong region is flagged. Delete, Terminate and Stop buttons in production ask you to confirm first.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-1757ac) ![Edge](https://img.shields.io/badge/Edge-supported-0078d7) ![Chrome](https://img.shields.io/badge/Chrome-supported-4285f4) ![No tracking](https://img.shields.io/badge/data-stays%20local-00b894)

## Why

With SSO and many accounts open in many tabs, the console looks the same in dev and prod. This extension puts the account, role and region where you cannot miss them. It also adds one deliberate step in front of the buttons that hurt.

## Features

| | |
|---|---|
| **Account colours** | A thin frame and a pill (environment · label · account · role · region) on every console page, in the colour of the account's environment. |
| **Tab titles** | `[PROD] S3 Management Console` so you can tell tabs apart. |
| **Region guard** | Give a rule its allowed regions (for example `us-east-1, eu-west-1`); any other region shows a warning in the pill and the popup. |
| **Production confirmation** | In production accounts, buttons like *Delete*, *Terminate*, *Stop job run*, *Empty bucket*, *Detach policy* and *Deregister* open a dialog first. You either type `prod` or click once (your choice). Filter buttons like *Delete filter* are ignored. |
| **Toolbar badge** | `PRD`, `STG`, `DEV`, `SBX` on the extension icon for the current tab. |
| **Popup** | Shows who you are (account, alias, role, SSO permission set, session, region, service). You can add or edit the rule for this account in two clicks. |
| **Dashboard** | Rules editor with validation, live preview and a rule tester (paste an ARN or console URL). Also lists recently seen accounts with one-click labelling, a chart of stopped clicks, and behaviour settings. |
| **Import / export** | Share one JSON rule file with your team. Rules sync through your browser profile. |
| **Screen-share mode** | Mask account ids to `••••-••••-9012`. |

### How the account is detected

1. Multi-session console URLs (`123456789012-xxxx.us-east-1.console.aws.amazon.com`).
2. The console's `aws-userInfo` cookie (account ARN, alias, role).
3. The account menu in the console header (fallback).

The region comes from the `region=` URL parameter or the regional host name. IAM, Billing, Route 53 and other global services count as `global`.

## Rules

| Field | Example | Notes |
|---|---|---|
| Account id | `1234-5678-9012` | Matched first. Dashes optional. |
| Alias pattern | `acme-*-prod` | Used when no account id matches. `*` is a wildcard. Not case-sensitive. |
| Label | `Data lake prod` | Shown in the pill and popup. |
| Environment | PROD / STAGING / DEV / SANDBOX / OTHER | Sets the default colour and whether destructive actions need confirming. |
| Colour | `#d13212` | Override the environment colour. |
| Allowed regions | `us-east-1, eu-west-1` | Blank means any region. |
| Confirm | ✓ | Ask before destructive actions (on by default for PROD). |

Export format:

```json
{
  "format": "aws-console-guard",
  "version": 1,
  "rules": [
    { "account": "123456789012", "alias": "", "label": "Data lake prod", "env": "prod", "color": "#d13212", "regions": ["us-east-1"], "confirm": true },
    { "account": "", "alias": "acme-*-dev", "label": "Dev accounts", "env": "dev", "color": "#1d8102", "regions": [], "confirm": false }
  ]
}
```

## Privacy

- Permission requested: `storage` only. The content script runs only on AWS console domains.
- Nothing leaves your browser. There are no network calls, analytics or remote code.
- Rules and settings live in `chrome.storage.sync`. Recently seen accounts and the stopped-click log live in `chrome.storage.local`.

<!-- common:start -->
## Installation

Works in **Microsoft Edge** and **Google Chrome** (Manifest V3, version 114 or newer) and other Chromium browsers.

**From a release**

1. Download `aws-console-guard-x.y.z.zip` from the [Releases](https://github.com/Imudaypamu/aws-console-guard/releases) page and unzip it.
2. Open `edge://extensions` (Edge) or `chrome://extensions` (Chrome).
3. Turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
4. Pin the extension from the puzzle-piece menu so its icon stays in the toolbar.

**From source**

```bash
git clone https://github.com/Imudaypamu/aws-console-guard.git
```
Then use **Load unpacked** on the cloned folder. After you edit a file, click the reload icon on the extension's card.

## Development

| Task | Command |
|---|---|
| Run unit tests | `node test/run.js` |
| Build the store / release zip | `python scripts/package.py` → `dist/aws-console-guard-<version>.zip` |
| Debug | `edge://extensions` → the extension's card → **Inspect views** (service worker or page) |

Plain JavaScript with **no dependencies, no build step and no remote code**. Everything runs locally in your browser, and nothing is sent anywhere.

```
manifest.json   # Manifest V3
background.js   # service worker
lib/            # logic with no browser APIs (unit-tested in Node)
shared/         # UI kit: ui.css, charts.js (SVG charts), theme.js (light/dark)
icons/          # 16, 32, 48 and 128 px icons
test/           # zero-dependency unit tests
```

## Branching model

| Branch | Purpose |
|---|---|
| `main` | Stable, released code. Every release is tagged. |
| `develop` | Integration branch. Feature branches merge here first. |
| `release` | Release staging: version bump, changelog and final checks before merging into `main`. |

Workflow: `feature/*` → `develop` → `release` → `main` (tagged `vX.Y.Z`).

## License

[MIT](LICENSE) · © 2026 Imudaypamu · Source: [github.com/Imudaypamu/aws-console-guard](https://github.com/Imudaypamu/aws-console-guard)
<!-- common:end -->
