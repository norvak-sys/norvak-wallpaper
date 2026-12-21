# Contributing to NORVAK Wallpaper

Thank you for your interest in NORVAK Wallpaper. This guide covers local requirements, checks, pull requests, protected modules, and test data rules.

## Local requirements

- Windows 10 or Windows 11.
- Wallpaper Engine for manual preview and layout checks. It is not needed for the Node.js checks.
- Node.js 26.x for the public checks. The publication candidate was validated with Node.js 26.15.0. No `npm install` is required.
- Git.

The wallpaper has no build step. The page is plain HTML, CSS and JavaScript under `wallpaper_j04/`.

## Local checks

Run these commands from the repository root before opening a pull request. The CI workflow uses the same checks on `windows-latest`.

```powershell
node tests/j04/lab/verify-demo.cjs
node tests/j04/lab/verify-hf01.cjs
node tests/j04/lab/probe-receiver-reset.cjs
```

- `verify-demo.cjs` runs the public demo, metadata, isolation and UI-marker checks.
- `verify-hf01.cjs` runs the async mode-switch and timer behavior checks.
- `probe-receiver-reset.cjs` is a read-only diagnostic for the open finding R1. It exits 0 and reports the observed receiver behavior; it is not a pass/fail regression test.

Check JavaScript and JSON syntax for every changed `.js` and `.cjs` file. The CI workflow runs this over all files under `wallpaper_j04/` and `tests/`:

```powershell
node --check wallpaper_j04/script.js
node --check wallpaper_j04/demo-source.js
node -e "JSON.parse(require('node:fs').readFileSync('wallpaper_j04/project.json', 'utf8')); console.log('project.json: OK')"
```

Optional module-level timing check (Node.js only; not a renderer or GPU benchmark):

```powershell
node tests/j04/lab/demo-bench.cjs
```

For UI changes, also load [wallpaper_j04/project.json](wallpaper_j04/project.json) in Wallpaper Engine and check the offline view, demo mode and its markers, theme switching, resizing and pause/visibility behavior. Report the Windows version and Wallpaper Engine version with manual results. The automated checks use DOM stubs and do not cover rendering, GPU load or audio hardware.

## Pull request process

1. Open an issue for a bug report or feature proposal when practical. Use the issue forms in `.github/ISSUE_TEMPLATE/`.
2. Fork the repository or create a focused branch. Keep each pull request limited to one change.
3. Update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
4. Run the local checks above and fix failures caused by your change.
5. Open a pull request and complete the pull request template. Describe the change, tests run and any manual Wallpaper Engine checks.
6. Respond to review comments. Maintainers decide whether and when to merge.

Do not attach prebuilt executables, release archives, signing keys, snapshots, pairing files or private reports to a pull request. This repository publishes source only. It does not create releases automatically and does not upload anything to the Steam Workshop.

No Contributor License Agreement (CLA) and no Developer Certificate of Origin (DCO) sign-off is required for contributions at this time. The maintainers will announce any change to this rule before it applies.

## Protected security modules and open finding R1

The following modules are protected security code:

- `wallpaper_j04/signed-frame.js`
- `wallpaper_j04/signed-source.js`
- `wallpaper_j04/live-status.js`
- `wallpaper_j04/reactor.js`

Changes to these modules need explicit security review and a documented SHA256 before/after comparison. Do not mix unrelated refactoring or formatting into them. Live telemetry remains disabled in the public build.

**R1 is open:** `receiver.reset()` in `wallpaper_j04/signed-source.js` does not invalidate an in-flight request. A request started before `reset()` can still update receiver state, frame and values afterwards. This is not reachable in the public offline/demo build because live telemetry is disabled. Do not enable live telemetry and do not claim the receiver is production-ready until R1 is fixed in a separately approved change. Treat `probe-receiver-reset.cjs` as a diagnostic, not as a test that should fail while R1 remains open.

## Synthetic test data and privacy

Use synthetic readings and inline fixtures in tests, issues and pull requests.

- Do not commit production keys, personal keys, signing keys, pairing files, `data/j04` snapshots or live telemetry captures.
- Do not include usernames, hostnames, machine-specific paths or full private exports in code, logs, fixtures, issues or pull requests.
- `tests/j04/lab/probe-receiver-reset.cjs` generates a fresh ephemeral P-256 key pair in memory and replaces `fetch` only inside the test process. It uses `https://example.invalid/snapshot` as a placeholder and writes no keys or data.
- The 29 J04 test vectors from the private release branch are not part of this public repository. Do not add private vectors without separate approval. Public checks must run with their own synthetic values and Node.js built-ins only.
- Keep `project.json` free of live or TTL settings unless a separately approved live feature changes that rule.

Report suspected vulnerabilities through the private process in [SECURITY.md](SECURITY.md), not in a public issue.

## Licensing

Original NORVAK Wallpaper code is licensed under the [MIT License](LICENSE). Contributions are accepted under the same license unless stated otherwise.

Do not add third-party JavaScript libraries, fonts, images or other assets unless their license is compatible and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) is updated with the source, license and attribution. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before adding assets. The current source tree bundles no third-party libraries, fonts or media.
