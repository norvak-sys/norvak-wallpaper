# Changelog

All notable changes to NORVAK Wallpaper are recorded in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This project does not yet publish dated releases or version tags; unreleased changes are grouped below.

## [Unreleased]

### Added

- Standalone demo mode, off by default, with synthetic values from `wallpaper_j04/demo-source.js`. Demo mode uses no receiver, feed, signed frame, network request or `data/` file.
- Amber `DEMO` footer chip and a detailed diagnostics-panel marker to identify synthetic values. Demo mode never shows `ONLINE` or a linked state.
- Public Node.js checks using built-ins and synthetic data only: `verify-demo.cjs`, `verify-hf01.cjs`, `probe-receiver-reset.cjs` and the optional module timing script `demo-bench.cjs`.
- Security policy (`SECURITY.md`), contribution guide (`CONTRIBUTING.md`), this changelog, third-party notices (`THIRD_PARTY_NOTICES.md`), GitHub issue forms and a pull request template.
- Windows CI workflow (`.github/workflows/windows-ci.yml`) for pushes and pull requests to `main`, with manual dispatch. It runs JavaScript/JSON syntax checks and the public Node.js checks without npm installs, Rust steps, artifact uploads or automatic publication.

### Changed

- The public build now runs offline by default. Live telemetry is disabled and is not offered as a setting; the status remains `DEAKTIVIERT`.
- Removed the public `live` and `ttl` wallpaper properties. The receiver is configured with no snapshot URL and no key URL, and the page never fetches `data/` files.
- Added the `demo` wallpaper property (`Demo-Modus`, default `false`). Mode changes reset the controller, feed, receiver, demo source and displayed values, and discard late async poll results.
- README now documents project status, installation in Wallpaper Engine, demo mode, supported features, known limitations, tests, policy links, MIT licensing and third-party notes. The NORVAK banner and `wallpaper_j04/preview.jpg` are kept.
- Updated `wallpaper_j04/index.html`, `wallpaper_j04/script.js` and `wallpaper_j04/style.css` for demo loading, markers, mode isolation and status handling.

### Security

- No production keys, pairing files, snapshots, telemetry captures or private test vectors are included in the public source candidate.
- The protected security modules remain byte-identical to the reviewed preparation baseline; SHA256 values are documented in the publication validation. The receiver code is included as reference only; live telemetry is disabled.

### Known issues

- **R1 (open):** `receiver.reset()` in `wallpaper_j04/signed-source.js` does not invalidate an in-flight request, so a late response can update receiver state, frame and values after reset. It is not reachable in the public offline/demo build while live telemetry is disabled. Do not enable live telemetry before a separately approved fix. See the README, `SECURITY.md` and the receiver lifecycle engineering handoff.
- Automated checks do not cover Wallpaper Engine rendering, GPU load, audio hardware or visual layout. Manual validation in Wallpaper Engine is still required.
- The 29 J04 test vectors from the private release branch are not included and were not run against this public candidate.
