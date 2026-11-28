'use strict';

const DEFAULTS = { enabled: true, contrast: 'standard', theme: 'graphite', dimImages: true, fixContrast: true, neutralGray: true };
const THEMES = self.DUSK_THEMES;
const HINTS = { soft: 'Text ≥ 4.5:1 · AA', standard: 'Text ≥ 4.5:1 · AA', high: 'Text ≥ 7:1 · AAA' };
const TOGGLES = ['fixContrast', 'dimImages', 'neutralGray'];

const $ = (id) => document.getElementById(id);
const toggle = $('toggle');

// Theme swatches (native radio group: arrow keys move between them).
for (const [id, theme] of Object.entries(THEMES)) {
  const label = document.createElement('label');
  label.className = 'swatch';
  label.title = theme.name;
  label.style.setProperty('--sw', theme.swatch);
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'theme';
  input.value = id;
  input.setAttribute('aria-label', theme.name);
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.setAttribute('aria-hidden', 'true');
  label.append(input, dot);
  $('swatches').append(label);
}

// The popup previews the theme it is set to.
function paint(themeId) {
  const theme = THEMES[themeId] || THEMES.graphite;
  for (const [key, value] of Object.entries(theme.ui)) {
    // switchOn -> --switch-on
    document.documentElement.style.setProperty(`--${key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`, value);
  }
  $('theme-name').textContent = theme.name;
}

// Moon + "Dark mode" when on, sun + "Light mode" when off.
function setMode(enabled) {
  toggle.setAttribute('aria-checked', String(enabled));
  document.querySelector('.top').dataset.mode = enabled ? 'dark' : 'light';
  $('mode-label').textContent = `${enabled ? 'Dark' : 'Light'} mode for Gmail`;
}

function render(s) {
  setMode(s.enabled);
  paint(s.theme);
  for (const r of document.querySelectorAll('input[name="theme"]')) r.checked = r.value === s.theme;
  for (const r of document.querySelectorAll('input[name="contrast"]')) r.checked = r.value === s.contrast;
  $('contrast-hint').textContent = HINTS[s.contrast] || HINTS.standard;
  for (const key of TOGGLES) $(key).checked = s[key];
}

const save = (patch) => chrome.storage.sync.set(patch);

async function init() {
  render(await chrome.storage.sync.get(DEFAULTS));
  // Animate the mark only after the first paint, so opening the popup never animates.
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('ready')));

  toggle.addEventListener('click', () => {
    const enabled = toggle.getAttribute('aria-checked') !== 'true';
    setMode(enabled);
    save({ enabled });
  });
  for (const r of document.querySelectorAll('input[name="theme"]')) {
    r.addEventListener('change', () => { paint(r.value); save({ theme: r.value }); });
  }
  for (const r of document.querySelectorAll('input[name="contrast"]')) {
    r.addEventListener('change', () => { $('contrast-hint').textContent = HINTS[r.value]; save({ contrast: r.value }); });
  }
  for (const key of TOGGLES) $(key).addEventListener('change', (e) => save({ [key]: e.target.checked }));

  // Stay in sync when the keyboard shortcut is used while the popup is open.
  chrome.storage.onChanged.addListener(async (_changes, area) => {
    if (area === 'sync') render(await chrome.storage.sync.get(DEFAULTS));
  });

  const commands = await chrome.commands.getAll();
  const cmd = commands.find((c) => c.name === 'toggle-dark-mode');
  const shortcut = cmd && cmd.shortcut ? cmd.shortcut : 'Not set';
  $('shortcut').textContent = shortcut;
  $('edit-shortcut').setAttribute('aria-label', `Keyboard shortcut: ${shortcut}. Change`);
  $('edit-shortcut').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

  // Ask the open Gmail tab whether Gmail's own dark theme is on.
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id !== undefined) {
      const status = await chrome.tabs.sendMessage(tab.id, { type: 'gdm:status' });
      $('native-note').hidden = !(status && status.nativeDark);
    }
  } catch (_) {
    // Not a Gmail tab.
  }
}

init();
