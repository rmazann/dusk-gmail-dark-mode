# Chrome Web Store: copy-paste texts for Dusk

## Store listing tab

**Description** (Detailed description):

Dusk gives all of Gmail a dark mode, including the content of your emails, while keeping text readable.

• Dark mode for the whole Gmail interface and every email body
• Readable by design: low-contrast text is recolored just enough to meet WCAG (AA by default, AAA in High mode)
• Six themes: Graphite, Midnight, Ocean, Forest, Mocha, Plum
• Three contrast levels: Soft, Standard, High
• Photos and videos keep their real colors
• Clear read/unread rows
• No white flash on load
• Keyboard shortcut: Alt+Shift+D (change it at chrome://extensions/shortcuts)
• Printing and Compose are not affected

Privacy: Dusk runs entirely in your browser. It does not collect, send or store your emails or any personal data. Your settings sync via your Chrome account.

Works best with Gmail's Default theme.

**Category:** Productivity (or Accessibility)
**Language:** English

---

## Privacy practices tab

**Single purpose description:**
Dusk applies a readable dark mode to Gmail (mail.google.com), including email content, and adjusts low-contrast text so it stays legible.

**Permission justification: storage**
Saves the user's settings (on/off, theme, contrast level and display options) with chrome.storage.sync so they persist and sync between the user's devices. No other data is stored.

**Host permission justification (https://mail.google.com/\*)**
The content script must run on Gmail to apply the dark theme and to measure the colors of text inside emails so it can fix low-contrast text. All processing happens locally in the page; nothing is read for any other purpose and nothing is sent anywhere.

**Are you using remote code?** No, I am not using remote code.

**Data usage — what to tick:**
- Data types: tick **Website content** (the extension reads text colors and page structure on Gmail to adjust contrast, locally only). Leave the rest unticked.
- Tick all three certifications:
  - I do not sell or transfer user data to third parties, outside of the approved use cases
  - I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://github.com/rmazann/dusk-gmail-dark-mode/blob/main/PRIVACY.md (or the Gist link)

---

## Distribution tab
- Payments: Free
- Visibility: Public
- Regions: All regions
