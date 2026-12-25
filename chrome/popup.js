'use strict';
const $ = id => document.getElementById(id);
const showLang = lang => {
  $('es').classList.toggle('on', lang.startsWith('es'));
  $('en').classList.toggle('on', lang.startsWith('en'));
  chrome.action.setBadgeText({ text: lang.slice(0, 2).toUpperCase() });
};
const setLang = lang => { chrome.storage.local.set({ lang }); showLang(lang); };
const showFound = () => {
  $('found').textContent = parseKeys($('keys').value).map(k => providerOf(k)?.name || 'no reconocida').join(' · ');
};
$('es').onclick = () => setLang('es-ES');
$('en').onclick = () => setLang('en-GB');
$('mic').onclick = () => chrome.tabs.create({
  url: 'chrome://settings/content/siteDetails?site=' + encodeURIComponent(chrome.runtime.getURL(''))
});
$('keys').oninput = () => { chrome.storage.local.set({ keys: parseKeys($('keys').value) }); showFound(); };
(async () => {
  const { lang, keys } = await chrome.storage.local.get({ lang: 'es-ES', keys: [] });
  showLang(lang);
  $('keys').value = keys.join('\n');
  showFound();
  $('mic').hidden = (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
})();
