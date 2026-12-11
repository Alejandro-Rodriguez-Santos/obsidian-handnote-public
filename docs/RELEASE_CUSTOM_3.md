# 0.12.10-custom.3

Unofficial public-edition preview from this fork. Not an official upstream release.

## Fix

- Fix lasso selection export failing for PNG, SVG and PDF with `Cannot read properties of undefined (reading 'board')`.
- Avoid a collision with Obsidian Modal's internal `selection` field when opening the export dialog.
- Make the browser test Modal reproduce that behavior and add a regression check through the real selection menu.
- Retains custom.2 features, including selection save/copy and current-view PNG save/copy.

## Install with BRAT

Requires Obsidian 1.11.4 or newer and BRAT 1.1.0 or newer.

1. Back up your notes and `.obsidian/plugins/handnote/`, including settings.
2. In BRAT, add a beta plugin with frozen version, or change the version tracked for this fork.
3. Repository: `Alejandro-Rodriguez-Santos/obsidian-handnote-public`.
4. Choose **0.12.10-custom.3**, install/update, and restart Obsidian.

Uses the existing `handnote` ID and replaces the installed plugin code. Do not uninstall the plugin first. No files are automatically deployed to any vault.

## Validation

- Export browser tests: 13/13 passed; targeted unit tests: 10/10 passed.
- Full suites: 372/374 unit tests and 125/128 browser tests passed. Remaining failures are pre-existing, documented in `TESTING.md`.
- Typecheck, production build, packaging and release checks passed.
- Both lasso types and all three export formats exercised against a private local document in an isolated test environment; no private document is included in this release or repository history.
- Physical Obsidian/iPad validation of this fix remains pending. Test on a duplicate note first.

Clipboard output remains PNG, including when SVG or PDF is selected. Selection output uses rectangular bounds fitted to selected content.
