<p align="center">
  <img src="https://raw.githubusercontent.com/norvak-sys/.github/main/profile/assets/norvak-banner.png" alt="NORVAK" width="100%">
</p>

# NORVAK Wallpaper

A web wallpaper for Wallpaper Engine on Windows. The animated reactor, clock and visual presets work independently of any telemetry feed.

## Project status

NORVAK Wallpaper is a public source preview. The repository publishes the web wallpaper source and public Node.js checks only. It does not publish installers, executables, releases or Steam Workshop items, and it does not connect to NORVAK Core or another live telemetry source.

The public build runs offline. Live telemetry is disabled and is not offered as a setting. The signed receiver modules remain in the repository as reference code for review and lab work.

## Preview

<p align="center">
  <img src="./wallpaper_j04/preview.jpg" alt="Cyan reactor surrounded by concentric instrument rings" width="384">
</p>

`wallpaper_j04/preview.jpg` is the existing project asset. Additional real screenshots of the running wallpaper, demo mode and diagnostics panel are not yet included in this repository.

## Install in Wallpaper Engine

1. Install Wallpaper Engine on Windows. Wallpaper Engine is a separate application and is not included in this repository.
2. In Wallpaper Engine, choose the option to open a local wallpaper and select [the web project](wallpaper_j04/project.json).
3. Keep the whole `wallpaper_j04` folder together. The page loads `index.html`, scripts, styles and assets locally from that folder.
4. Select a theme and adjust brightness, motion, diagnostics and other options in the wallpaper properties.
5. The wallpaper starts offline. The status line shows `DEAKTIVIERT`. The visual status demo (`Statusdemo (nur visuell)`) does not connect to an assistant or service.

This repository does not upload the wallpaper to the Steam Workshop and does not change `visibility: private` in `wallpaper_j04/project.json`.

## Standalone demo mode

Demo mode is off by default. Enable **Demo-Modus** (`demo`) in the Wallpaper Engine wallpaper properties to show synthetic values.

- [wallpaper_j04/demo-source.js](wallpaper_j04/demo-source.js) generates the values locally on each poll tick from a fixed seed and the current time.
- The demo path never calls the live receiver, the feed, a network API or a `data/` file, and it never uses a signed frame.
- A permanent amber `DEMO` chip in the footer and a detailed marker in the diagnostics panel identify the values as synthetic.
- Demo mode never shows `ONLINE` or a linked state. Its status label is `DEMO`.
- Turning the mode off, or switching between demo and offline, resets the controller, cache and all previous values.

The public build has no live or TTL property. `wallpaper_j04/demo-source.js` uses 32 GiB RAM and 10 GiB VRAM as synthetic totals; these are not readings from your computer.

## Telemetry and known limitations

- **Live telemetry is disabled in this public build.** The page configures no snapshot URL and no key file, never fetches `data/` files, and offers no live setting. Do not publish live keys, pairing files, snapshots or telemetry captures.
- The signed receiver code (`wallpaper_j04/signed-source.js`, `wallpaper_j04/signed-frame.js`, `wallpaper_j04/live-status.js`) is included for reference and lab work only.
- **Open review finding R1:** `receiver.reset()` in `wallpaper_j04/signed-source.js` does not invalidate an in-flight request. A request started before `reset()` can still update receiver state, frame and values afterwards. This path is not reachable in the public build because live telemetry is disabled. Do not enable live telemetry before this finding is resolved. R1 is documented and intentionally left unchanged in this publication candidate.
- `wallpaper_j04/project.json` keeps `visibility: private`; no Workshop publication is performed.
- NORVAK Wallpaper is a browser/Web wallpaper for Wallpaper Engine. It requires Wallpaper Engine and Windows; it is not a standalone executable or installer.
- Automated checks run in Node.js with DOM stubs and synthetic data. They do not validate Wallpaper Engine rendering, GPU usage, audio-device behavior or visual layout. Check these manually in Wallpaper Engine after UI changes.

## Supported features

- Animated reactor, local clock and date, and the diagnostics HUD.
- Four color schemes, a custom accent color, display presets (`COMMAND`, `SPECTRUM`, `AMBIENT`, `GAMING`), layout options and performance modes.
- Audio visualizer for the `SPECTRUM` preset when Wallpaper Engine provides its audio callback.
- Diagnostics panel with selectable CPU, GPU, RAM, VRAM, airflow and NVMe rows. Without demo mode or a lab feed, no live readings are shown.
- Visual-only status demo (`Statusdemo (nur visuell)`); it does not connect to a service.
- Optional standalone demo mode with clearly marked synthetic values.
- Local assets only; no bundled third-party JavaScript libraries, fonts or media.

## Tests

Run the public checks with Node.js (no external packages, no network, no private test vectors):

```
node tests/j04/lab/verify-demo.cjs
node tests/j04/lab/verify-hf01.cjs
node tests/j04/lab/probe-receiver-reset.cjs
```

- `verify-demo.cjs` checks project metadata, demo isolation, UI markers and mode switching.
- `verify-hf01.cjs` checks async mode-switch and timer behavior.
- `probe-receiver-reset.cjs` is a read-only diagnostic for the open R1 finding. It generates a fresh ephemeral test key inside the test process, replaces `fetch` only inside the test process, and exits 0 while reporting the observed receiver behavior. It is not a pass/fail regression test.

Optional module-level timing check (Node.js only; not a renderer or GPU benchmark):

```
node tests/j04/lab/demo-bench.cjs
```

The checks use only Node built-ins and synthetic inline values. The 29 J04 test vectors from the private release branch are not present in this public repository and were not run. Wallpaper Engine rendering and visual validation are not part of the automated tests.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local requirements, checks, pull request rules and test data rules. [The entry point](wallpaper_j04/index.html) loads local assets. Preserve property keys and DOM IDs when changing visible labels so existing settings and scripts continue to work. Check the offline view, demo mode, theme switching and window resizing in Wallpaper Engine after changes.

- [Security policy](SECURITY.md)
- [Contributing guide](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## License and third-party notices

The [MIT License](LICENSE) applies to original NORVAK code. The wallpaper bundles no third-party JavaScript libraries, fonts or media; it uses fonts provided by Windows. Wallpaper Engine is a separate application and is not included. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the third-party inventory and trademark notes.
