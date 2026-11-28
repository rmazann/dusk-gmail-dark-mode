'use strict';

const DEFAULTS = {
  enabled: true,
  contrast: 'standard', // 'soft' | 'standard' | 'high'
  theme: 'graphite',     // see themes.js
  dimImages: true,
  fixContrast: true,
  neutralGray: true
};

async function updateActionTitle(enabled) {
  const commands = await chrome.commands.getAll();
  const toggle = commands.find((c) => c.name === 'toggle-dark-mode');
  const shortcut = toggle && toggle.shortcut ? ` (${toggle.shortcut})` : '';
  await chrome.action.setTitle({
    title: `Dusk: ${enabled ? 'On' : 'Off'}${shortcut}`
  });
  await chrome.action.setBadgeText({ text: enabled ? '' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: '#3c3c3c' });
}

chrome.runtime.onInstalled.addListener(async () => {
  // Fill in missing keys without overwriting what the user already chose.
  const current = await chrome.storage.sync.get(DEFAULTS);
  await chrome.storage.sync.set(current);
  await updateActionTitle(current.enabled);
});

chrome.runtime.onStartup.addListener(async () => {
  const { enabled } = await chrome.storage.sync.get({ enabled: DEFAULTS.enabled });
  await updateActionTitle(enabled);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-dark-mode') return;
  const { enabled } = await chrome.storage.sync.get({ enabled: DEFAULTS.enabled });
  await chrome.storage.sync.set({ enabled: !enabled });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.enabled) {
    updateActionTitle(changes.enabled.newValue !== false);
  }
});
