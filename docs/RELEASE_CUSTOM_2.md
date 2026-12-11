# 0.12.10-custom.2

Unofficial public-edition preview from this fork, based on HandNote 0.12.10.
Not an official upstream release.

## Changes

- Export selected lasso content as PNG, SVG or PDF from the floating selection toolbar, in notebooks and infinite boards.
- Selection exports use a rectangle fitted to the selected objects, not a polygonal crop of the freehand lasso.
- Save or copy the selection directly to the clipboard. Clipboard output is always PNG, without saving a file.
- Export the current view as PNG now offers the same save/clipboard dialog, preserving the viewport framing.
- Includes the custom page ranges and clipboard exports from custom.1.

## Install with BRAT

Requires Obsidian 1.11.4 or newer and BRAT 1.1.0 or newer.

1. Back up your HandNote documents and `.obsidian/plugins/handnote/`, including `data.json`.
2. In BRAT use **Add a beta plugin with frozen version** (or change the tracked version if this fork is already installed).
3. Repository: `Alejandro-Rodriguez-Santos/obsidian-handnote-public`.
4. Select **0.12.10-custom.2** and install.
5. Enable HandNote and restart Obsidian.

This retains the `handnote` plugin ID and replaces the existing plugin code; it does not install a separate copy. Do not uninstall the existing plugin just to switch builds. Avoid community-directory updates while testing this fork.

Only release assets are published; nothing is automatically installed into any vault. Test on a duplicate document first. To roll back, restore backed-up plugin files or select custom.1 in BRAT. Removing BRAT tracking alone does not restore old code.

## Verification and limitations

- Feature implementation: typecheck, production build, packaging and release checks passed.
- Export browser tests: 12/12 passed.
- Full suites: 372/374 unit tests and 124/127 browser tests passed. The two unit and three browser failures reproduce on the starting revision; see `TESTING.md`.
- Physical Obsidian/iPad/Safari validation of the new selection and viewport flows remains pending. Automated browser tests do not replace device testing.
- Clipboard permissions/support are required; clipboard output is PNG even for SVG/PDF selections.

See `TESTING.md` for detailed manual test instructions.
