## Summary

Describe what this pull request changes and why.

## Related issue

Link the related issue, or write "None".

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Documentation update
- [ ] Build, CI, or release hygiene
- [ ] Refactoring or formatting only

## Testing

List the commands you ran and their results. All public checks use Node.js built-ins and synthetic data only.

- [ ] `node tests/j04/lab/verify-demo.cjs`
- [ ] `node tests/j04/lab/verify-hf01.cjs`
- [ ] `node tests/j04/lab/probe-receiver-reset.cjs` (read-only diagnostic; reports open R1 and exits 0)
- [ ] `node --check` on changed `.js` and `.cjs` files
- [ ] `JSON.parse` on `wallpaper_j04/project.json` when it changed
- [ ] Manual check in Wallpaper Engine for UI changes (or not applicable)

Optional module-level timing check (not a renderer or GPU benchmark): `node tests/j04/lab/demo-bench.cjs`.

## Checklist

- [ ] The change is focused and does not include unrelated edits.
- [ ] Documentation and `CHANGELOG.md` are updated for user-visible changes.
- [ ] New or changed tests use synthetic data only, with no private vectors or network access.
- [ ] No signing keys, private keys, pairing files, `data/` snapshots, live telemetry, personal data, usernames, hostnames, or private paths are included.
- [ ] Protected modules (`signed-frame.js`, `signed-source.js`, `live-status.js`, `reactor.js`) are unchanged, or the pull request explains the approved security review and documents SHA256 before/after.
- [ ] The pull request does not enable live telemetry or change `visibility: private` in `project.json`.
- [ ] No third-party dependencies or assets were added without updating `THIRD_PARTY_NOTICES.md` and checking the license.
- [ ] No prebuilt executables, release archives, automatic releases, or Steam Workshop uploads are included.
- [ ] No CI badge is added or claimed before a GitHub Actions run succeeds.

## Additional notes

Add the Wallpaper Engine version, Windows version, GPU/driver details, or manual check notes when relevant. Report suspected security vulnerabilities privately through `SECURITY.md`, not in this pull request. Keep the known R1 limitation in mind for any change that touches the receiver or claims live readiness.
