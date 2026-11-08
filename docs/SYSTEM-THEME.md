# System theme

The desktop app can paint Codekin in the desktop's own colors. When it finds a palette file, the
theme picker offers **System** as the first theme, and it is the default for anyone who hasn't picked a
theme. Switching the desktop theme retints open windows within a second, without a reload.

In a browser, or in the desktop app without a palette file, there is no System theme. If the choice
syncs to such a device, that device paints Dark.

## Where the palette comes from

The desktop shell (`desktop/src-tauri/src/theme.rs`) follows one JSON file:

| Source | Path |
|---|---|
| `CODEKIN_DESKTOP_THEME_FILE` (any platform) | Any path |
| Linux default ([Omarchy](https://omarchy.org)) | `$XDG_STATE_HOME/omarchy/current/theme/codekin.json` (`~/.local/state/…`) |

On Omarchy, `desktop/scripts/install-linux.sh` installs `desktop/linux/omarchy/codekin.json.tpl` into
`~/.config/omarchy/themed/`. Omarchy renders it from each theme's `colors.toml` on every
`omarchy theme set`, the same way it themes its terminals and editors. To change the mapping, edit your
copy of the template (the install script keeps an edited copy), then run `omarchy theme refresh`.

Any other desktop can write the file itself, for example from a theme-change hook, and point
`CODEKIN_DESKTOP_THEME_FILE` at it.

## Format

The same theme definition `scripts/generate-themes.mjs` uses for the built-in themes:

```json
{
  "name": "Omarchy",
  "scheme": "dark",
  "neutral": ["#f2e8f3", "#d6cbd8", "…10 more…", "#281d2a"],
  "keys": {
    "primary": "#d696e3", "secondary": "#d696e3", "accent": "#81c1b6",
    "error": "#e48b9a", "warning": "#d7d28e", "success": "#bcc775"
  },
  "syntax": { "keyword": "#d696e3", "string": "#bcc775" }
}
```

| Field | |
|---|---|
| `name` | Optional; the picker shows *System (name)* |
| `scheme` | `dark` or `light`: selects the polarity rules (`[data-scheme]`) |
| `neutral` | 12 colors, strongest text first, the page last. Step 2 is body text, 4 secondary text, 5 faint text, 8–9 borders, 10 raised surfaces, 11 sidebar and cards, 12 the page |
| `keys` | One color per intent family: `primary` (buttons, brand), `secondary`, `accent` (links, focus), `error`, `warning`, `success` |
| `syntax` | Optional highlight.js colors: `keyword builtin function string number comment variable regexp meta selector deletion`. Missing ones come from the keys |

All colors are `#rrggbb`. A file that isn't a complete palette is ignored.

Codekin derives the 12-step ramp of each family from its key, as for the built-in themes. It also
moves the text and border steps just far enough to meet the contrast floors in
[THEME-SELECTOR-SPEC.md](THEME-SELECTOR-SPEC.md) §6, so a low-contrast desktop theme still reads well.

## Page contract

The shell sets `window.__CODEKIN_SYSTEM_THEME__` before the page's scripts run, sets it again after
every page load, and dispatches `codekin:system-theme` on `window` whenever the file changes
(`null` when it disappears). `src/themes/system.ts` validates the palette and installs the
`[data-theme="system"]` rule. `public/theme-init.js` paints its neutrals before first paint.
