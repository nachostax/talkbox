'use strict';
const SILENCE = 60000; // mic turns itself off after a minute of silence
// Address: listener.html#<session>[,<tab that asked, when this runs in its own tab>]
const [ID, OWNER] = location.hash.slice(1).split(',');
let cur = null, tab = Number(OWNER) || null;

const send = async data => {
  try { await chrome.tabs.sendMessage(tab, { to: 'page', id: ID, ...data }); }
  catch { if (cur) finish(cur); } // page is gone: mic off
};

function finish(s, error) {
  if (cur !== s) return;
  cur = null;
  clearTimeout(s.timer);
  s.rec.abort();
  send({ type: 'end', error }).finally(() => { if (OWNER) window.close(); });
}

function heard(s) {
  clearTimeout(s.timer);
  s.timer = setTimeout(() => finish(s), SILENCE);
}

function listen(s) {
  const rec = s.rec = new webkitSpeechRecognition();
  const began = Date.now();
  rec.lang = s.lang;
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = e => {
    if (cur !== s) return;
    heard(s);
    let final = '', interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript.trim();
      if (e.results[i].isFinal) final += ' ' + t; else interim += ' ' + t;
    }
    send({ type: 'text', final: final.trim(), interim: interim.trim() });
  };
  rec.onerror = e => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') finish(s, e.error);
  };
  rec.onend = () => {
    if (cur !== s) return;
    if (s.stopping) return finish(s);
    s.fast = Date.now() - began < 1000 ? s.fast + 1 : 0;
    if (s.fast >= 5) return finish(s, 'unavailable');
    listen(s);
  };
  rec.start();
}

chrome.runtime.onMessage.addListener(msg => {
  if (msg.to !== 'listener' || msg.id !== ID || !cur) return;
  if (msg.type !== 'stop') return finish(cur);
  const s = cur;
  s.stopping = true;
  s.rec.stop();
  setTimeout(() => finish(s), 2000);
});

(async () => {
  if (!ID) return;
  tab ??= (await chrome.tabs.getCurrent()).id;
  const { lang } = await chrome.storage.local.get({ lang: 'es-ES' });
  cur = { lang, stopping: false, fast: 0 };
  send({ type: 'ready' });
  heard(cur);
  listen(cur);
})();
