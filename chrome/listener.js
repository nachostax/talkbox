'use strict';
const SILENCE = 60000; // mic turns itself off after a minute of silence
let cur = null;

const send = (s, data) => chrome.runtime.sendMessage({ to: 'page', id: s.id, target: s.target, ...data }).catch(() => {});

function finish(s, error) {
  if (cur !== s) return;
  cur = null;
  clearTimeout(s.timer);
  s.rec.abort();
  send(s, { type: 'end', error });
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
    send(s, { type: 'text', final: final.trim(), interim: interim.trim() });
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
  if (msg.to !== 'listener') return;
  if (msg.type === 'start') {
    if (cur) finish(cur);
    cur = { id: msg.id, target: msg.target, lang: msg.lang, stopping: false, fast: 0 };
    heard(cur);
    listen(cur);
  } else if (cur && cur.id === msg.id) {
    if (msg.type === 'stop') {
      const s = cur;
      s.stopping = true;
      s.rec.stop();
      setTimeout(() => finish(s), 2000);
    } else finish(cur);
  }
});
