# Dusk: dark mode for Gmail

Dark mode for all of Gmail, **including email content**, with WCAG-safe contrast.

![Dusk in Gmail](store/screenshots/dusk-1.png)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-v3-555)
![No data collected](https://img.shields.io/badge/data%20collected-none-2ea44f)

## Install

**Chrome Web Store:** coming soon (in review).

**From source:**
1. Download this repository (or the zip from [Releases](../../releases)) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension` folder.
4. Reload Gmail.

Toggle: **⌥ Option + ⇧ Shift + D** (Windows/Linux: Alt+Shift+D). Change it at `chrome://extensions/shortcuts`.

Best with Gmail's **Default** theme (Settings → Theme). With Gmail's own dark theme on, Dusk only darkens the areas that stay light.

## Features
- **Themes:** Graphite, Midnight, Ocean, Forest, Mocha, Plum. All dark; only the tone changes.
- **Contrast:** Soft and Standard keep email text at **≥ 4.5:1 (AA)**; High keeps it at **≥ 7:1 (AAA)**.
- **Readable mail:** low-contrast text is recolored just enough to pass. Mid-tone buttons get a background nudge.
- **Media stays real:** photos, videos and video thumbnails keep their original colors. Transparent logos are darkened with the text so they don't vanish.
- **Read vs unread:** unread conversations sit on a raised row with bright bold text; read ones recede with dimmer text (still ≥ 4.5:1).
- **Themed accents:** Gmail's blue highlights take the theme's hue at the same luminance, so contrast is unchanged. The selected row gets a ≥ 3:1 bar.
- **Accessible:** no white flash on load, screen-reader announcement on toggle, full keyboard support, reduced-motion and forced-colors support. Printing and Compose are untouched.

| Before / after | Themes |
|---|---|
| ![Before and after](store/screenshots/dusk-2.png) | ![Themes](store/screenshots/dusk-4.png) |

## Privacy
Dusk runs entirely in your browser. It makes no network requests, has no analytics and collects no data. The only thing it stores is your settings, via `chrome.storage.sync`. Permissions: `storage`, plus a content script on `https://mail.google.com/*`. Full policy: [PRIVACY.md](PRIVACY.md).

## How it works
`invert + hue-rotate` darkens the page and media are filtered back. A luma-neutral color matrix adds the theme tint. A contrast engine checks every text run in each email against what is actually displayed. Turning Dusk off removes a few classes and Gmail is back exactly as it was.

## Known limits
- Text on background images can't be checked (the real background is unknown).
- Very saturated yellows and cyans in photos can look slightly muted.

## Project layout
```
extension/          the extension itself (load this folder unpacked)
dev/                build and check scripts, Gmail-like test pages
dev/store-shots/    pages that render the store screenshots and promo tiles
store/              Chrome Web Store texts, screenshots and promo images
```

## Development
No build step and no dependencies: the `extension` folder is loaded as is.

- `node dev/build-themes.mjs` regenerates `extension/themes.js` and fails on any WCAG regression.
- `node dev/check-accents.cjs` checks the selected-row case for every theme.
- `node dev/check-rows.cjs` checks read and unread rows for every theme and level.
- `dev/mock-gmail.html` is a Gmail-like test page (`?native=dark` simulates Gmail's dark theme). Serve the repo root, e.g. `python3 -m http.server 8766`, and open `http://localhost:8766/dev/mock-gmail.html`.
- `python3 dev/make-icons.py extension/icons` redraws the icons.
- Packaging: `cd extension && zip -r ../dusk-gmail-dark-mode.zip . -x '.*'`

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License
[MIT](LICENSE). Popup font: [Inter](https://rsms.me/inter/) 4.1 by Rasmus Andersson, SIL OFL 1.1 (`extension/fonts/Inter-LICENSE.txt`).

Gmail is a trademark of Google LLC. Dusk is an independent project and is not affiliated with or endorsed by Google.
