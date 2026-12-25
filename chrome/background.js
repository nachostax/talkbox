'use strict';
// Passes messages between the page you're in and the hidden page that listens.
const showLang = lang => chrome.action.setBadgeText({ text: lang.slice(0, 2).toUpperCase() });
const getLang = async () => (await chrome.storage.local.get({ lang: 'es-ES' })).lang;

let opening = null;
async function ensureListener() {
  if (await chrome.offscreen.hasDocument()) return;
  opening ??= chrome.offscreen.createDocument({
    url: 'listener.html', reasons: ['USER_MEDIA'], justification: 'Dictado por voz'
  }).finally(() => { opening = null; });
  await opening;
}
const askForMic = () => chrome.tabs.create({ url: 'permission.html' });
const toListener = msg => chrome.runtime.sendMessage({ ...msg, to: 'listener' }).catch(() => {});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.action.setBadgeBackgroundColor({ color: '#e5484d' });
  showLang(await getLang());
  if (reason === 'install') askForMic();
});
chrome.runtime.onStartup.addListener(async () => showLang(await getLang()));

chrome.action.onClicked.addListener(async () => {
  const lang = (await getLang()).startsWith('es') ? 'en-GB' : 'es-ES';
  await chrome.storage.local.set({ lang });
  showLang(lang);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.to === 'background') {           // from a page
    const target = { tabId: sender.tab.id, frameId: sender.frameId };
    (async () => {
      if (msg.type === 'start') {
        const lang = await getLang();
        await ensureListener();
        await toListener({ type: 'start', id: msg.id, lang, target });
      } else if (await chrome.offscreen.hasDocument()) {
        await toListener({ type: msg.type, id: msg.id });
      }
    })();
  } else if (msg.to === 'page') {          // from the listener
    if (msg.error === 'not-allowed') askForMic();
    chrome.tabs.sendMessage(msg.target.tabId, msg, { frameId: msg.target.frameId })
      .catch(() => toListener({ type: 'abort', id: msg.id })); // page is gone: mic off
  }
});
