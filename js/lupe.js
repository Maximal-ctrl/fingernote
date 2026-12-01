// Schreiblupe: großes Schreibfeld unten, das einen kleinen Bereich der Seite vergrößert zeigt.
// Was im Feld geschrieben wird, landet über die normale Stiftverarbeitung (Druck, Glättung, Formen, Rückgängig)
// genau in diesem Bereich. Der Bereich rückt beim Schreiben am rechten Rand automatisch weiter.
import { el } from './util.js';
import * as ink from './ink.js';

let state = null;

export const lupeOpen = () => !!state;

export function toggleLupe(ed) {
  if (state) { closeLupe(); return; }
  const L = ed.currentLayout();
  if (!L) return;
  const page = L.page;
  const pad = el('canvas', { class: 'lupe-pad' });
  const frame = el('div', { class: 'lupe-frame' });
  const zoomLab = el('span', { class: 'lupe-z' });
  const btn = (t, title, fn) => { const b = el('button', { class: 'lupe-btn', type: 'button', title, 'aria-label': title }, t); b.addEventListener('click', fn); return b; };
  const bar = el('div', { class: 'lupe-bar' },
    btn('◀', 'Bereich nach links', () => move(-0.6, 0)), btn('▶', 'Bereich nach rechts', () => move(0.6, 0)),
    btn('↵', 'Neue Zeile', () => newLine()), btn('▲', 'nach oben', () => move(0, -0.5)), btn('▼', 'nach unten', () => move(0, 0.5)),
    btn('−', 'kleiner zoomen', () => zoom(1.25)), zoomLab, btn('+', 'größer zoomen', () => zoom(0.8)),
    el('span', { class: 'lupe-sp' }), btn('Schließen', 'Schreiblupe schließen', () => closeLupe()));
  const box = el('div', { class: 'lupe glass' }, bar, pad);
  ed.stage.append(frame);
  document.body.append(box);
  // Zielbereich in Seiteneinheiten: links am sichtbaren Bereich, Höhe aus dem Seitenverhältnis des Felds
  const c = ed.toPage(L, ed.W * 0.15, ed.H * 0.3);
  const st = state = { ed, L, page, pad, frame, box, zoomLab, w: page.infinite ? 360 : Math.min(360, page.w * 0.36), x: Math.max(0, c.x), y: Math.max(0, c.y), raf: 0, dirty: true, pid: null };
  const margin = page.infinite ? -Infinity : 40;
  function geom() {
    const r = pad.getBoundingClientRect();
    return { r, h: st.w * (r.height / Math.max(1, r.width)) };
  }
  function clampPos() {
    if (page.infinite) return;
    const { h } = geom();
    st.x = Math.max(0, Math.min(page.w - st.w, st.x));
    st.y = Math.max(0, Math.min(page.h - h, st.y));
  }
  function move(fx, fy) { const { h } = geom(); st.x += st.w * fx; st.y += h * fy; clampPos(); st.dirty = true; }
  function newLine() { const { h } = geom(); st.x = page.infinite ? st.x0 ?? st.x : margin; st.y += h * 0.75; clampPos(); st.dirty = true; }
  function zoom(f) { st.w = Math.max(120, Math.min(page.infinite ? 1200 : page.w, st.w * f)); clampPos(); st.dirty = true; }
  st.x0 = st.x;
  // Seitenpunkt → Bildschirmpunkt (für die Weitergabe an den Editor)
  const toClient = (u, v) => {
    const { r, h } = geom();
    const px = st.x + (u / r.width) * st.w, py = st.y + (v / r.height) * h;
    const s = ed.toScreen(st.L, px, py);
    return [s.sx + ed.rect.left, s.sy + ed.rect.top];
  };
  const forward = (type, e) => {
    const r = pad.getBoundingClientRect();
    const [cx, cy] = toClient(e.clientX - r.left, e.clientY - r.top);
    ed.live.dispatchEvent(new PointerEvent(type, {
      pointerId: 9000 + (e.pointerId % 1000), pointerType: e.pointerType === 'touch' ? 'pen' : e.pointerType, clientX: cx, clientY: cy,
      pressure: e.pressure || 0.5, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, isPrimary: true,
    }));
  };
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (st.pid != null) return; // nur ein Stift/Finger
    st.pid = e.pointerId;
    try { pad.setPointerCapture(e.pointerId); } catch { /* synthetisch */ }
    st.L = ed.layout.find((q) => q.page === page) || st.L;
    forward('pointerdown', e);
    st.dirty = true;
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== st.pid) return;
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const q of (list.length ? list : [e])) forward('pointermove', q);
    st.dirty = true;
  });
  const up = (e) => {
    if (e.pointerId !== st.pid) return;
    forward(e.type === 'pointercancel' ? 'pointercancel' : 'pointerup', e);
    st.pid = null;
    // am rechten Rand automatisch weiterrücken
    const r = pad.getBoundingClientRect();
    if (e.clientX - r.left > r.width * 0.78) {
      if (!page.infinite && st.x + st.w * 1.6 > page.w - margin) newLine(); else move(0.6, 0);
    }
    st.dirty = true;
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  // Rahmen auf der Seite verschieben
  frame.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    try { frame.setPointerCapture(e.pointerId); } catch { /* */ }
    const s0 = { x: st.x, y: st.y, cx: e.clientX, cy: e.clientY };
    const mv = (ev) => { st.x = s0.x + (ev.clientX - s0.cx) / ed.view.s; st.y = s0.y + (ev.clientY - s0.cy) / ed.view.s; clampPos(); st.dirty = true; };
    const end = () => { frame.removeEventListener('pointermove', mv); frame.removeEventListener('pointerup', end); frame.removeEventListener('pointercancel', end); };
    frame.addEventListener('pointermove', mv); frame.addEventListener('pointerup', end); frame.addEventListener('pointercancel', end);
  });
  // Zeichnen: Seitenausschnitt + laufender Strich
  let lastV = -1, lastView = '';
  const loop = () => {
    if (state !== st) return;
    st.raf = requestAnimationFrame(loop);
    const view = `${ed.view.tx},${ed.view.ty},${ed.view.s}`;
    const v = page._v || 0;
    const drawing = ed.action && ed.action.stroke && ed.action.page === page;
    if (!st.dirty && v === lastV && view === lastView && !drawing) return;
    st.dirty = false; lastV = v; lastView = view;
    const { r, h } = geom();
    const d = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (pad.width !== W) pad.width = W;
    if (pad.height !== H) pad.height = H;
    ink.renderPageToCanvas(pad, page, W / st.w, { region: { x: st.x, y: st.y, w: st.w, h } });
    if (drawing) {
      const ctx = pad.getContext('2d');
      ctx.setTransform(W / st.w, 0, 0, H / h, -st.x * (W / st.w), -st.y * (H / h));
      ink.drawStroke(ctx, ed.action.stroke);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Rahmen auf der Seite
    const a = ed.toScreen(st.L, st.x, st.y);
    frame.style.transform = `translate(${a.sx}px, ${a.sy}px)`;
    frame.style.width = `${st.w * ed.view.s}px`; frame.style.height = `${h * ed.view.s}px`;
    zoomLab.textContent = `${Math.round((r.width / st.w / ed.view.s) * 100)} %`;
  };
  requestAnimationFrame(loop);
  ed.lupeClose = closeLupe;
}

export function closeLupe() {
  const st = state; if (!st) return;
  state = null;
  cancelAnimationFrame(st.raf);
  st.box.remove(); st.frame.remove();
  st.ed.lupeClose = null;
}
