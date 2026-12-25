'use strict';
const $ = id => document.getElementById(id);
const fab = $('fab'), panel = $('panel'), slot = $('slot'), text = $('text'), mic = $('mic'),
  copyBtn = $('copy'), clearBtn = $('clear'), closeBtn = $('close'), floatBtn = $('float'),
  langBtn = $('lang'), status = $('status');

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('talkbox.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('talkbox.' + k, JSON.stringify(v)); } catch {} }
};

/* ---------- speech ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, wanted = false, lang = store.get('lang', 'en-GB');

const join = (...parts) => parts.map(p => p.trim()).filter(Boolean).join(' ');
const save = () => store.set('text', text.value);

function setListening(on) {
  wanted = on;
  mic.classList.toggle('on', on);
}

function session() {
  const r = new SR();
  const base = text.value;
  r.lang = lang;
  r.interimResults = true;
  // Android Chrome repeats words in continuous mode, so it restarts per phrase instead.
  r.continuous = !/Android/i.test(navigator.userAgent);
  r.onresult = e => {
    if (r !== rec) return;
    let final = '', interim = '';
    for (const res of e.results) {
      if (res.isFinal) final = join(final, res[0].transcript);
      else interim = join(interim, res[0].transcript);
    }
    text.value = join(base, final, interim);
    text.scrollTop = text.scrollHeight;
    save();
  };
  r.onerror = e => {
    if (r !== rec || e.error === 'no-speech' || e.error === 'aborted') return;
    const msg = { 'not-allowed': 'Mic blocked', 'service-not-allowed': 'Mic blocked',
      'audio-capture': 'No mic', network: 'Offline' };
    status.textContent = msg[e.error] || e.error;
    setListening(false);
  };
  r.onend = () => {
    if (r !== rec) return;
    rec = null;
    if (wanted) session();
  };
  rec = r;
  try { r.start(); } catch { rec = null; setListening(false); }
}

function start() {
  if (!SR) { status.textContent = 'Speech not supported in this browser'; return; }
  if (wanted) return;
  status.textContent = '';
  setListening(true);
  session();
}

// Drop the running session at once, so late results can't overwrite the text.
function stop() {
  setListening(false);
  const r = rec;
  rec = null;
  if (r) r.abort();
}

/* ---------- controls ---------- */
mic.onclick = () => (wanted ? stop() : start());

text.value = store.get('text', '');
text.addEventListener('input', () => {
  save();
  if (wanted) { stop(); start(); } // restart from the edited text
});

copyBtn.onclick = async () => {
  if (wanted) stop();
  const win = copyBtn.ownerDocument.defaultView;
  try {
    await win.navigator.clipboard.writeText(text.value);
  } catch {
    text.select();
    if (!copyBtn.ownerDocument.execCommand('copy')) return;
  }
  copyBtn.textContent = 'Copied';
  setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
};

clearBtn.onclick = () => {
  const was = wanted;
  stop();
  text.value = '';
  save();
  if (was) start();
};

const showLang = () => (langBtn.textContent = lang.slice(0, 2).toUpperCase());
langBtn.onclick = () => {
  lang = lang.startsWith('en') ? 'es-ES' : 'en-GB';
  store.set('lang', lang);
  showLang();
  if (wanted) { stop(); start(); }
};
showLang();

function open() {
  panel.hidden = false;
  fab.hidden = true;
  start();
}
closeBtn.onclick = () => {
  stop();
  panel.hidden = true;
  fab.hidden = false;
  place();
};

/* ---------- movable mic ---------- */
let pos = store.get('pos', { x: 1, y: 0.5 }); // fractions of free space; default right edge
let drag = null, dragged = false;
const M = 12, SIZE = 64;
const clamp = v => Math.min(1, Math.max(0, v));
const free = () => ({ w: innerWidth - SIZE - M * 2, h: innerHeight - SIZE - M * 2 });

function place() {
  const f = free();
  fab.style.left = M + pos.x * f.w + 'px';
  fab.style.top = M + pos.y * f.h + 'px';
}
fab.addEventListener('pointerdown', e => {
  const b = fab.getBoundingClientRect();
  drag = { x: e.clientX, y: e.clientY, dx: e.clientX - b.left, dy: e.clientY - b.top };
  dragged = false;
  fab.setPointerCapture(e.pointerId);
});
fab.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!dragged && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
  dragged = true;
  const f = free();
  pos = { x: clamp((e.clientX - drag.dx - M) / f.w), y: clamp((e.clientY - drag.dy - M) / f.h) };
  place();
});
const endDrag = () => { if (drag && dragged) store.set('pos', pos); drag = null; };
fab.addEventListener('pointerup', endDrag);
fab.addEventListener('pointercancel', endDrag);
fab.addEventListener('click', () => { if (!dragged) open(); dragged = false; });
addEventListener('resize', place);
place();

/* ---------- always-on-top window (desktop Chrome / Edge) ---------- */
if ('documentPictureInPicture' in window) {
  floatBtn.hidden = false;
  floatBtn.onclick = async () => {
    let pip;
    try {
      pip = await documentPictureInPicture.requestWindow({ width: 320, height: 260 });
    } catch { status.textContent = "Couldn't float"; return; }
    const css = pip.document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('style.css', location.href).href;
    pip.document.head.append(css);
    pip.document.body.className = 'pip';
    const holder = pip.document.createElement('div');
    holder.id = 'slot';
    holder.append(panel);
    pip.document.body.append(holder);
    pip.addEventListener('pagehide', () => {
      stop();
      slot.append(panel);
      panel.hidden = true;
      fab.hidden = false;
      place();
    });
  };
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
