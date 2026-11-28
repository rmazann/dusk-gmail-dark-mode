# Contributing to Dusk

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Reporting a bug
Open an issue and include:
- Chrome version and OS
- Dusk theme and contrast level
- Whether Gmail's own theme is Default or Dark
- What you expected and what you saw. A screenshot helps a lot, but **blur or crop any personal email content** first.

## Making a change
1. Fork the repo and create a branch.
2. Load `extension/` unpacked at `chrome://extensions` and test in Gmail.
3. If you touch colors or themes, run the checks; they must pass:
   ```
   node dev/build-themes.mjs
   node dev/check-accents.cjs
   node dev/check-rows.cjs
   ```
4. Keep the extension dependency-free, with no network requests and no new permissions unless clearly needed. Explain why in the PR if you add one.
5. Open a pull request describing what changed and how you tested it.

## Ground rules
- Text inside emails must stay at or above WCAG AA (4.5:1), or AAA in High mode.
- Turning Dusk off must restore Gmail exactly.
- Never read, store or send email content anywhere.
