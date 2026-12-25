'use strict';
importScripts('clean.js');
// Web pages can never read the keys. Newer Chromes can also shut out our own in-page script
// (which doesn't read them); Chrome 138 doesn't have this function.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
const isOn = async () => (await chrome.storage.local.get({ on: true })).on;
async function showBadge() {
  const { lang, on } = await chrome.storage.local.get({ lang: 'es-ES', on: true });
  chrome.action.setBadgeBackgroundColor({ color: on ? '#e5484d' : '#6b7080' });
  chrome.action.setBadgeText({ text: on ? lang.slice(0, 2).toUpperCase() : 'OFF' });
}
chrome.storage.onChanged.addListener(async changes => {
  if (changes.lang || changes.on) showBadge();
  if (!changes.on) return;
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { to: 'page', type: 'power', on: changes.on.newValue }).catch(() => {});
  }
});

// Chrome's own switch for this extension: once set to Allow it stays that way.
const micSettings = () => chrome.tabs.create({
  url: 'chrome://settings/content/siteDetails?site=' + encodeURIComponent(chrome.runtime.getURL(''))
});
const micAllowed = async () => (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
chrome.runtime.onInstalled.addListener(async () => {
  showBadge();
  if (!await micAllowed()) micSettings();
});
chrome.runtime.onStartup.addListener(showBadge);
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.to !== 'background' || msg.type !== 'power') return;
  isOn().then(reply);
  return true;
});

// For sites that block the microphone inside them: listen from a background tab,
// which never takes focus and closes itself when you finish.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.to !== 'background' || msg.type !== 'tab') return;
  (async () => {
    const allowed = await micAllowed();
    if (allowed) await chrome.tabs.create({ url: `listener.html#${msg.id},${sender.tab.id}`, active: false });
    reply(allowed);
  })();
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.to !== 'background' || msg.type !== 'clean') return;
  chrome.storage.local.get({ keys: [] }).then(({ keys }) => clean(msg.text, keys)).then(reply);
  return true;
});
