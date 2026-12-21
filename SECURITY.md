# Security Policy

## Reporting a vulnerability

Report suspected security vulnerabilities privately. Do not publish sensitive security findings in public GitHub issues, pull requests, or discussions.

**Preferred channel:** GitHub Private Vulnerability Reporting, when it is enabled for this repository.

1. Open the repository **Security** tab on GitHub: [norvak-wallpaper security](https://github.com/norvak-sys/norvak-wallpaper/security)
2. Select **Report a vulnerability** to start a private advisory.
3. Direct link: [Report a vulnerability](https://github.com/norvak-sys/norvak-wallpaper/security/advisories/new)

If private vulnerability reporting is not shown in the Security tab, open a minimal public issue that asks the maintainers for a private reporting route. Do not include vulnerability details, reproduction steps, logs, keys, snapshots, or personal data in that issue.

## What to include

A useful report contains:

- A short description of the vulnerability and its impact.
- The affected commit SHA or repository state.
- The Windows version, Wallpaper Engine version, and component involved (wallpaper page and UI, standalone demo mode, signed receiver reference code, public tests, or CI).
- Minimal reproduction steps using synthetic data where possible.
- Relevant log lines or screenshots only after removing usernames, hostnames, full machine paths, keys, pairing data, `data/` snapshots, live telemetry, and personal data.

## Scope

This policy covers original NORVAK Wallpaper source code in this repository, including the web wallpaper page under `wallpaper_j04/`, the standalone demo source, the public Node.js checks under `tests/j04/lab/`, and the signed receiver modules that remain in the repository as reference code.

The public build has live telemetry disabled and configures no snapshot URL and no key file. Findings that require a custom lab build with live data should state that clearly and use synthetic test data.

Wallpaper Engine, Windows, and other third-party products retain their own security policies. Report issues in those products to their maintainers. If a third-party issue also affects NORVAK Wallpaper, report it privately here and include a link to the upstream report if one exists.

## Response expectations

This project is maintained on a best-effort basis. No response time, fix deadline, or disclosure timeline is guaranteed. Maintainers will review the report, ask for missing details if needed, and coordinate a fix and disclosure through the private advisory when appropriate.

## Please do not include

- Signing keys, private keys, PINs, pairing files, `data/` snapshots, or `data/j04` files.
- Live telemetry captures, production configuration, or complete private diagnostic dumps.
- Personal data, usernames, hostnames, or full private system paths.
- Secrets in public issues, pull requests, commit messages, or screenshots.

Use synthetic data or redacted excerpts whenever possible. The signed receiver reference code has a known open security review finding; live telemetry is disabled pending further security validation. Report any new impact or a bypass of the stated offline-only behavior privately through the process above. Do not post details publicly.
