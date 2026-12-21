<p align="center">
  <img src="https://raw.githubusercontent.com/norvak-sys/.github/main/profile/assets/norvak-banner.png" alt="NORVAK" width="100%">
</p>

# NORVAK Wallpaper

A web wallpaper for Wallpaper Engine on Windows. The animated reactor, clock and visual presets work independently of the optional local telemetry feed.

## Preview

<p align="center">
  <img src="./wallpaper_j04/preview.jpg" alt="Cyan reactor surrounded by concentric instrument rings" width="384">
</p>

1. Open the Wallpaper Engine editor and load [the web project](wallpaper_j04/project.json) from its existing folder. Keep the scripts, styles and HTML together.
2. Select a theme and adjust background brightness and motion.
3. Leave live data disabled for an offline preview. The status demo is visual only. It does not connect to an assistant.

## Telemetry

The optional live display uses signed readings from NORVAK Core. Missing or expired data should appear unavailable. Keep pairing material and live captures private. Use synthetic values to reproduce display issues.

## Development

[The entry point](wallpaper_j04/index.html) loads local assets. Preserve property keys and DOM IDs when changing visible labels so existing settings and scripts continue to work. Check the offline view, theme switching and window resizing in Wallpaper Engine after changes.

## License

The [MIT License](LICENSE) applies to original NORVAK code. Wallpaper Engine is a separate application. Third-party assets and trademarks remain subject to their own terms.
