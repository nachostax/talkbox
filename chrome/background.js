'use strict';
const showLang = lang => chrome.action.setBadgeText({ text: lang.slice(0, 2).toUpperCase() });
const getLang = async () => (await chrome.storage.local.get({ lang: 'es-ES' })).lang;

// Chrome's own switch for this extension: once set to Allow it stays that way.
const micSettings = () => chrome.tabs.create({
  url: 'chrome://settings/content/siteDetails?site=' + encodeURIComponent(chrome.runtime.getURL(''))
});
const micAllowed = async () => (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
chrome.runtime.onInstalled.addListener(async () => {
  chrome.action.setBadgeBackgroundColor({ color: '#e5484d' });
  showLang(await getLang());
  if (!await micAllowed()) micSettings();
});
chrome.runtime.onStartup.addListener(async () => showLang(await getLang()));

chrome.action.onClicked.addListener(async () => {
  if (!await micAllowed()) return micSettings();
  const lang = (await getLang()).startsWith('es') ? 'en-GB' : 'es-ES';
  await chrome.storage.local.set({ lang });
  showLang(lang);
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
