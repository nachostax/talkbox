'use strict';
(() => {
  if (!(document.documentElement instanceof HTMLElement)) return;
  const SIZE = 24;
  const TYPES = ['text', 'search', 'url', 'email', 'tel'];
  const PRIVATE = /password|cc-|one-time-code/i;
  const CARD = /card.?(num|no)|cvv|cvc|iban|tarjeta/i;

  /* ---------- finding the box ---------- */
  function deepActive() {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }
  function boxFor(el) {
    if (!el) return null;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el.disabled || el.readOnly) return null;
      if (el instanceof HTMLInputElement && !TYPES.includes(el.type)) return null;
      if (PRIVATE.test(el.autocomplete) || CARD.test(`${el.name} ${el.id}`)) return null;
    } else if (el.isContentEditable) {
      while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
    } else return null;
    const r = el.getBoundingClientRect();
    return r.width >= 80 && r.height >= 14 ? el : null;
  }

  /* ---------- the button ---------- */
  const host = document.createElement('div');
  host.popover = 'manual'; // top layer: above anything the page draws
  host.style.cssText = 'all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;width:24px;height:24px';
  const root = host.attachShadow({ mode: 'closed' });
  const btn = document.createElement('div');
  btn.setAttribute('role', 'button');
  btn.setAttribute('aria-label', 'Dictar');
  btn.style.cssText = 'width:24px;height:24px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:#fff;background:#23252b;opacity:.85;box-shadow:0 1px 4px #0006';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.style.cssText = 'width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round';
  for (const d of ['M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', 'M5 11a7 7 0 0 0 14 0M12 18v3']) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  btn.append(svg);
  const cleanBtn = btn.cloneNode(true);
  cleanBtn.setAttribute('aria-label', 'Limpiar texto');
  cleanBtn.style.cssText += ';position:absolute;left:-28px;top:0;display:none';
  cleanBtn.firstChild.replaceChildren(...['M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8z', 'M19 16v4M17 18h4'].map(d => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    return p;
  }));
  const bubble = document.createElement('div');
  bubble.style.cssText = 'position:absolute;right:0;bottom:30px;width:max-content;max-width:300px;max-height:120px;overflow:hidden;padding:6px 10px;border-radius:10px;background:#181a1f;color:#f2f2f3;font:13px/1.4 system-ui,sans-serif;box-shadow:0 2px 10px #0006;pointer-events:none;display:none';
  root.append(btn, cleanBtn, bubble);

  let box = null, session = null, pending = '', bubbleTimer = 0;

  function say(text, ms) {
    clearTimeout(bubbleTimer);
    bubble.textContent = text;
    bubble.style.display = text ? 'block' : 'none';
    if (ms) bubbleTimer = setTimeout(() => say(''), ms);
  }
  function paint() {
    btn.style.background = session ? '#e5484d' : '#23252b';
    btn.style.opacity = session && session.stopping ? '.5' : session ? '1' : '.85';
  }
  function showClean() {
    cleanBtn.style.display = cleaning || spoken(box) ? 'grid' : 'none';
    cleanBtn.style.opacity = cleaning ? '.5' : '.85';
  }
  function hide() {
    if (host.isConnected) host.remove();
  }
  function place() {
    if (!box || !box.isConnected) return hide();
    const r = box.getBoundingClientRect();
    const bottom = Math.min(r.bottom, innerHeight), right = Math.min(r.right, innerWidth);
    if (bottom <= 0 || r.top >= innerHeight || right <= 0 || r.left >= innerWidth) return hide();
    const parent = box.closest('dialog[open]') || document.documentElement;
    if (host.parentNode !== parent) { hide(); parent.append(host); }
    if (!host.matches(':popover-open')) host.showPopover();
    showClean();
    const top = r.height < 60 ? r.top + (r.height - SIZE) / 2 : bottom - SIZE - 6;
    host.style.left = right - SIZE - 6 + 'px';
    host.style.top = top + 'px';
    const below = top < 70;
    bubble.style.bottom = below ? 'auto' : '30px';
    bubble.style.top = below ? '30px' : 'auto';
  }

  /* ---------- writing ---------- */
  function charBefore(el) {
    if ('value' in el) return el.value.slice(0, el.selectionStart ?? el.value.length).slice(-1);
    const tree = el.getRootNode();
    const sel = tree.getSelection ? tree.getSelection() : getSelection();
    if (!sel || !sel.rangeCount) return '';
    const { startContainer: n, startOffset: o } = sel.getRangeAt(0);
    return n.nodeType === 3 && o > 0 ? n.data[o - 1] : '';
  }
  // What was dictated last in each box, so cleaning never touches the rest of it.
  const dictated = new WeakMap();
  const contents = el => ('value' in el ? el.value : el.textContent).replace(/\u00a0/g, ' ');
  const spoken = el => {
    const t = el && dictated.get(el)?.trim();
    return t && contents(el).includes(t) ? t : '';
  };
  function textBefore(el) {
    if ('value' in el) return el.value.slice(0, el.selectionStart ?? el.value.length);
    const tree = el.getRootNode();
    const sel = tree.getSelection ? tree.getSelection() : getSelection();
    if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return '';
    const r = document.createRange();
    r.setStart(el, 0);
    r.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
    return r.toString().replace(/\u00a0/g, ' ');
  }
  function insert(el, text) {
    if (!text || !el.isConnected) return;
    const active = deepActive();
    if (active !== el && !el.contains(active)) {
      el.focus({ preventScroll: true });
      if (!('value' in el)) getSelection().selectAllChildren(el), getSelection().collapseToEnd();
    }
    const prev = charBefore(el);
    if (prev && !/[\s(¿¡"'“«]/.test(prev) && !/^[.,;:!?)]/.test(text)) text = ' ' + text;
    const last = dictated.get(el) || '';
    dictated.set(el, (last && textBefore(el).endsWith(last) ? last : '') + text);
    type(el, text);
  }
  function type(el, text) {
    const before = el.value;
    const ok = document.execCommand('insertText', false, text);
    if ('value' in el && (!ok || el.value === before)) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      const at = el.selectionStart ?? before.length, to = el.selectionEnd ?? at;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, before.slice(0, at) + text + before.slice(to));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }

  function select(el, text) {
    if ('value' in el) {
      const at = contents(el).lastIndexOf(text);
      if (el.selectionStart === null) el.select(); // email boxes have no positions
      else el.setSelectionRange(at, at + text.length);
      return;
    }
    const from = contents(el).lastIndexOf(text), to = from + text.length;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
    let pos = 0, started = false;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const end = pos + n.data.length;
      if (!started && from < end) { r.setStart(n, from - pos); started = true; }
      if (started && to <= end) { r.setEnd(n, to - pos); break; }
      pos = end;
    }
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  let cleaning = false;
  async function cleanUp() {
    if (cleaning) return;
    const el = box;
    if (session) commit();
    const old = spoken(el);
    if (!old) return;
    cleaning = true;
    paint();
    say('Limpiando…');
    const res = await post('clean', undefined, 'background', { text: old });
    cleaning = false;
    paint();
    if (!res) return say('Recarga la página', 3000);
    if (res.error) return say(res.error, 4000);
    if (spoken(el) !== old) return say('El texto ha cambiado', 3000);
    say('');
    if (res.text === old) return;
    const text = el instanceof HTMLInputElement ? res.text.replace(/\s*\n\s*/g, ' ') : res.text;
    const active = deepActive();
    el.focus({ preventScroll: true });
    select(el, old);
    await new Promise(r => setTimeout(r, 40)); // lets rich editors notice the selection
    type(el, text);
    dictated.set(el, text);
    if (active && active !== el && !el.contains(active)) active.focus({ preventScroll: true });
  }

  /* ---------- dictation ---------- */
  function post(type, id, to = 'listener', extra) {
    try { return chrome.runtime.sendMessage({ to, type, id, ...extra }).catch(() => {}); }
    catch { return null; } // extension was updated: page needs a reload
  }
  // The listener is a tiny invisible frame of the extension, so its one permission covers every site.
  let ear = null;
  function removeEar() {
    if (ear) ear.remove();
    ear = null;
  }
  function addEar(id) {
    ear = document.createElement('div');
    ear.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    const frame = document.createElement('iframe');
    frame.allow = 'microphone';
    frame.tabIndex = -1;
    frame.style.cssText = 'width:1px;height:1px;border:0';
    frame.src = chrome.runtime.getURL('listener.html') + '#' + id;
    ear.attachShadow({ mode: 'closed' }).append(frame);
    document.documentElement.append(ear);
  }
  async function useTab(s) {
    s.tab = true;
    removeEar();
    const allowed = await post('tab', s.id, 'background');
    if (!allowed && session === s) end('not-allowed');
  }
  function start() {
    if (!chrome.runtime?.id) return say('Recarga la página', 3000);
    const s = session = { id: crypto.randomUUID(), el: box, stopping: false, ready: false, tab: false };
    pending = '';
    addEar(s.id);
    setTimeout(() => { if (session === s && !s.ready && !s.tab) useTab(s); }, 1500);
    paint();
  }
  function end(error) {
    const s = session, rest = pending;
    session = null;
    pending = '';
    removeEar();
    say(error ? ERRORS[error] || 'Voz no disponible' : '', error ? 3000 : 0);
    paint();
    insert(s.el, rest);
  }
  function stop() {
    session.stopping = true;
    post('stop', session.id);
    paint();
  }
  // Writes what has been heard so far and ends right now.
  function commit() {
    const s = session, text = pending;
    session = null;
    pending = '';
    post('abort', s.id);
    removeEar();
    say('');
    paint();
    insert(s.el, text);
  }
  const ERRORS = { 'not-allowed': 'Micrófono sin permiso: pulsa el icono de Talkbox', 'audio-capture': 'No hay micrófono', network: 'Sin conexión' };

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.to !== 'page' || !session || msg.id !== session.id) return;
    if (msg.type === 'ready') session.ready = true;
    else if (msg.type === 'text') {
      pending = msg.interim;
      say(pending);
      insert(session.el, msg.final);
    } else if (msg.error === 'not-allowed' && !session.tab) useTab(session); // this site blocks the mic
    else end(msg.error);
  });

  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    root.addEventListener(type, e => {
      e.preventDefault(); // keeps the cursor in the box
      e.stopPropagation();
      if (type !== 'click' || !e.isTrusted) return; // a page can't press it for you
      if (cleanBtn.contains(e.target)) return void cleanUp();
      if (!session) start(); else if (!session.stopping) stop();
    });
  }
  // Enter usually sends the message, so write the last words first.
  addEventListener('keydown', e => {
    if (session && e.isTrusted && e.key === 'Enter' && !e.shiftKey && !e.isComposing) commit();
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && session) commit(); });
  addEventListener('pagehide', () => { if (session) post('abort', session.id); });

  let on = false; // until the extension says so
  function power(value) {
    on = value;
    if (!on && session) commit();
    if (!on) { box = null; hide(); }
    tick();
  }
  chrome.runtime.onMessage.addListener(msg => {
    if (msg.to === 'page' && msg.type === 'power') power(msg.on);
  });
  post('power', undefined, 'background')?.then(value => power(value !== false));

  function tick() {
    if (!on || document.hidden) return;
    const active = deepActive();
    const next = boxFor(active);
    if (session && next && next !== session.el) {
      commit();
      active.focus({ preventScroll: true });
    }
    box = next || (session ? session.el : null);
    place();
  }
  document.addEventListener('focusin', tick, true);
  addEventListener('scroll', place, { capture: true, passive: true });
  addEventListener('resize', place);
  setInterval(tick, 250); // boxes that move, grow or appear without a focus event
  tick();
})();
