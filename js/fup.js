// FUP – Funktionsplan (Funktionsbausteinsprache, wie bei LOGO!/TIA) für den Anlagenplan.
// Bausteine: Eingang, Ausgang, UND, ODER, NICHT, XOR, SR (Setzen dominant), RS (Rücksetzen dominant),
// steigende Flanke, Einschaltverzögerung (TON), Ausschaltverzögerung (TOF), Zähler (CTU), Taktgeber, Konstante.
// Daten: { blocks: [{id, type, x, y, p: {...}}], links: [{id, from, to, port}] }  (port = Eingangsnummer am Ziel)
import { el, uid } from './util.js';
import { toast, dialog } from './ui.js';
import { getSym } from './schem-symbols.js';

export const BLOCKS = {
  in: { name: 'Eingang', ins: 0, cat: 'Ein-/Ausgänge', color: '#2e9e47' },
  out: { name: 'Ausgang', ins: 1, outs: 0, cat: 'Ein-/Ausgänge', color: '#d97706' },
  const1: { name: 'Konstante 1', ins: 0, cat: 'Ein-/Ausgänge', color: '#6b7280' },
  and: { name: 'UND', sym: '&', ins: 2, var: true, cat: 'Logik', color: '#1f5eff' },
  or: { name: 'ODER', sym: '≥1', ins: 2, var: true, cat: 'Logik', color: '#1f5eff' },
  not: { name: 'NICHT', sym: '1', inv: true, ins: 1, cat: 'Logik', color: '#1f5eff' },
  xor: { name: 'XOR', sym: '=1', ins: 2, cat: 'Logik', color: '#1f5eff' },
  sr: { name: 'Speicher SR', sym: 'SR', ins: 2, labels: ['S', 'R'], cat: 'Speicher & Flanke', color: '#8b3dff' },
  rs: { name: 'Speicher RS', sym: 'RS', ins: 2, labels: ['S', 'R'], cat: 'Speicher & Flanke', color: '#8b3dff' },
  rtrig: { name: 'Flanke steigend', sym: 'P', ins: 1, cat: 'Speicher & Flanke', color: '#8b3dff' },
  ftrig: { name: 'Flanke fallend', sym: 'N', ins: 1, cat: 'Speicher & Flanke', color: '#8b3dff' },
  ton: { name: 'Einschaltverzögerung', sym: 'TON', ins: 1, param: 't', def: 2, cat: 'Zeiten & Zähler', color: '#0e9488' },
  tof: { name: 'Ausschaltverzögerung', sym: 'TOF', ins: 1, param: 't', def: 2, cat: 'Zeiten & Zähler', color: '#0e9488' },
  tp: { name: 'Impuls', sym: 'TP', ins: 1, param: 't', def: 1, cat: 'Zeiten & Zähler', color: '#0e9488' },
  clk: { name: 'Taktgeber', sym: '⎍', ins: 0, param: 't', def: 1, cat: 'Zeiten & Zähler', color: '#0e9488' },
  ctu: { name: 'Zähler (vorwärts)', sym: 'CTU', ins: 2, labels: ['CU', 'R'], param: 'n', def: 5, cat: 'Zeiten & Zähler', color: '#0e9488' },
};

const insOf = (b) => (BLOCKS[b.type].var ? b.p.n || 2 : BLOCKS[b.type].ins);
const BW = 132, ROW = 24, HEAD = 26;
const blockH = (b) => HEAD + Math.max(1, insOf(b)) * ROW + 6;
const outPort = (b) => [b.x + BW, b.y + HEAD + (Math.max(1, insOf(b)) * ROW) / 2];
const inPort = (b, i) => [b.x, b.y + HEAD + ROW * i + ROW / 2];

/** Laufzeit: wertet den Plan zyklisch aus. sig(key) liefert Eingangswerte, Ausgänge landen in out (key → bool). */
export class FupRuntime {
  constructor(fup) { this.fup = fup || { blocks: [], links: [] }; this.st = new Map(); this.val = new Map(); this.out = new Map(); }
  step(dt, sig) {
    const { blocks, links } = this.fup;
    const inputsOf = (b) => { const a = []; for (const l of links) if (l.to === b.id) a[l.port] = l.from; return a; };
    // mehrere Durchläufe, damit Rückkopplungen (Selbsthaltung über Bausteine) stabil werden
    for (let pass = 0; pass < 4; pass++) {
      for (const b of blocks) {
        const ins = inputsOf(b).map((id) => !!this.val.get(id));
        const n = insOf(b);
        for (let i = 0; i < n; i++) if (ins[i] === undefined) ins[i] = b.type === 'and';
        const st = this.st.get(b.id) || {};
        let v = false;
        switch (b.type) {
          case 'in': v = !!sig(b.p.sig) !== !!b.p.neg; break;
          case 'const1': v = true; break;
          case 'out': v = ins[0]; break;
          case 'and': v = ins.slice(0, n).every(Boolean); break;
          case 'or': v = ins.slice(0, n).some(Boolean); break;
          case 'not': v = !ins[0]; break;
          case 'xor': v = !!ins[0] !== !!ins[1]; break;
          case 'sr': if (ins[0]) st.q = true; else if (ins[1]) st.q = false; v = !!st.q; break;
          case 'rs': if (ins[1]) st.q = false; else if (ins[0]) st.q = true; v = !!st.q; break;
          case 'rtrig': v = ins[0] && !st.last; if (pass === 3) st.last = ins[0]; break;
          case 'ftrig': v = !ins[0] && !!st.last; if (pass === 3) st.last = ins[0]; break;
          case 'ton': if (pass === 0) st.t = ins[0] ? (st.t || 0) + dt : 0; v = ins[0] && st.t >= (b.p.t ?? 2); break;
          case 'tof': if (pass === 0) st.t = ins[0] ? 0 : (st.t ?? 99) + dt; v = ins[0] || st.t < (b.p.t ?? 2); break;
          case 'tp': if (pass === 0) { if (ins[0] && !st.last) st.t = 0; st.last = ins[0]; if (st.t != null) st.t += dt; } v = st.t != null && st.t < (b.p.t ?? 1); break;
          case 'clk': if (pass === 0) st.t = ((st.t || 0) + dt) % (2 * (b.p.t ?? 1)); v = st.t < (b.p.t ?? 1); break;
          case 'ctu':
            if (pass === 0) { if (ins[1]) st.c = 0; else if (ins[0] && !st.last) st.c = (st.c || 0) + 1; st.last = ins[0]; }
            v = (st.c || 0) >= (b.p.n ?? 5); break;
          default: break;
        }
        this.st.set(b.id, st);
        this.val.set(b.id, v);
        if (b.type === 'out' && b.p.act) this.out.set(b.p.act, v);
      }
    }
    // nicht mehr belegte Ausgänge entfernen
    const acts = new Set(blocks.filter((b) => b.type === 'out' && b.p.act).map((b) => b.p.act));
    for (const k of [...this.out.keys()]) if (!acts.has(k)) this.out.delete(k);
  }
  /** Ist dieser Aktor durch den FUP gesteuert? */
  controls(key) { return this.fup.blocks.some((b) => b.type === 'out' && b.p.act === key); }
  counter(id) { return (this.st.get(id) || {}).c || 0; }
}

/**
 * FUP-Editor (Vollbild). signals/actions: [{key, label, group}], live(): FupRuntime|null für Live-Anzeige.
 * Rückgabe: Promise<fup|null>
 */
export function openFupEditor({ fup: src, signals, actions, title = 'FUP-Steuerung', live = null }) {
  return new Promise((resolve) => {
    const fup = JSON.parse(JSON.stringify(src || { blocks: [], links: [] }));
    const undo = [];
    let sel = null; // {kind:'block'|'link', id}
    let drag = null;
    const view = { x: 40, y: 40, s: 1 };
    const cv = el('canvas', { class: 'fup-canvas' });
    const ctx = cv.getContext('2d');
    const stage = el('div', { class: 'fup-stage' }, cv);
    const bar = el('div', { class: 'fup-ctx' });
    const pal = el('div', { class: 'fup-pal' });
    const cats = {};
    for (const [k, b] of Object.entries(BLOCKS)) (cats[b.cat] = cats[b.cat] || []).push([k, b]);
    for (const [c, list] of Object.entries(cats)) {
      pal.append(el('div', { class: 'fup-pal-h' }, c));
      for (const [k, b] of list) {
        const t = el('button', { class: 'fup-pal-b', type: 'button', style: { '--c': b.color } }, el('span', { class: 'fup-pal-s' }, b.sym || (k === 'in' ? 'E' : k === 'out' ? 'A' : '1')), el('span', null, b.name));
        t.addEventListener('click', () => addBlock(k));
        pal.append(t);
      }
    }
    const root = el('div', { class: 'sx-root fup-root' },
      el('div', { class: 'sx-head' },
        el('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen'),
        el('div', { class: 'sx-title' }, el('b', null, title), el('span', { class: 'fup-sub' }, 'Bausteine links antippen · von ● (Ausgang) zu ○ (Eingang) ziehen = verbinden · Baustein antippen = Einstellungen')),
        el('button', { class: 'btn', onclick: () => { const s = undo.pop(); if (s) { Object.assign(fup, JSON.parse(s)); sel = null; changed(); } } }, 'Rückgängig'),
        el('button', { class: 'btn primary', onclick: () => close(fup) }, 'Speichern')),
      el('div', { class: 'sx-body' }, pal, el('div', { class: 'sx-center' }, bar, stage)));
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add('show'));
    const push = () => { undo.push(JSON.stringify(fup)); if (undo.length > 100) undo.shift(); };

    const sigLabel = (key) => (signals.find((s) => s.key === key) || {}).label || 'nicht gewählt';
    const actLabel = (key) => (actions.find((s) => s.key === key) || {}).label || 'nicht gewählt';

    function addBlock(type) {
      push();
      const r = stage.getBoundingClientRect();
      const n = fup.blocks.length;
      const b = { id: 'b' + uid(), type, x: (r.width / 2 - view.x) / view.s - BW / 2 + (n % 5) * 14, y: (r.height / 2 - view.y) / view.s - 30 + (n % 5) * 14, p: {} };
      if (BLOCKS[type].param) b.p[BLOCKS[type].param] = BLOCKS[type].def;
      if (BLOCKS[type].var) b.p.n = 2;
      if (type === 'in' && signals[0]) b.p.sig = signals[0].key;
      if (type === 'out' && actions[0]) b.p.act = actions[0].key;
      fup.blocks.push(b);
      sel = { kind: 'block', id: b.id };
      changed();
      if (type === 'in' || type === 'out') editBlock(b);
    }

    async function editBlock(b) {
      const def = BLOCKS[b.type];
      const rows = [];
      let pick = null, num = null, neg = null, nIn = null;
      if (b.type === 'in' || b.type === 'out') {
        const list = b.type === 'in' ? signals : actions;
        if (!list.length) { toast(b.type === 'in' ? 'In der Anlage gibt es noch keine Signale (Bedienpult, Sensor, Endlagenschalter …).' : 'In der Anlage gibt es noch nichts zum Ansteuern (Band, Schieber, Bohrer …).', { ms: 4000 }); }
        const groups = {};
        for (const s of list) (groups[s.group] = groups[s.group] || []).push(s);
        pick = el('select', { class: 'inp' }, Object.entries(groups).map(([g, l]) => el('optgroup', { label: g }, l.map((s) => el('option', { value: s.key, selected: (b.type === 'in' ? b.p.sig : b.p.act) === s.key ? true : null }, s.label)))));
        rows.push(el('label', { class: 'sx-fld' }, el('span', null, b.type === 'in' ? 'Signal aus der Anlage' : 'Ansteuern'), pick));
        if (b.type === 'in') { neg = el('input', { type: 'checkbox', class: 'switch' }); neg.checked = !!b.p.neg; rows.push(el('label', { class: 'sx-row' }, neg, el('span', null, 'negiert (Öffner-Verhalten)'))); }
      }
      if (def.param) {
        num = el('input', { class: 'inp', type: 'number', min: '0', step: def.param === 't' ? '0.1' : '1', value: String(b.p[def.param]) });
        rows.push(el('label', { class: 'sx-fld' }, el('span', null, def.param === 't' ? 'Zeit in Sekunden' : 'Sollwert (Anzahl)'), num));
      }
      if (def.var) { nIn = el('input', { class: 'inp', type: 'number', min: '2', max: '6', step: '1', value: String(b.p.n || 2) }); rows.push(el('label', { class: 'sx-fld' }, el('span', null, 'Anzahl Eingänge'), nIn)); }
      if (!rows.length) rows.push(el('p', { class: 'field-hint' }, `${def.name}: keine Einstellungen.`));
      const r = await dialog({ title: def.name, body: el('div', { class: 'fup-dlg' }, ...rows), buttons: [{ label: 'Löschen', value: 'del', danger: true }, { label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }] });
      if (r === 'del') { delBlock(b.id); return; }
      if (!r) return;
      push();
      if (pick) { if (b.type === 'in') b.p.sig = pick.value; else b.p.act = pick.value; }
      if (neg) b.p.neg = neg.checked;
      if (num) b.p[def.param] = Math.max(0, parseFloat(num.value) || 0);
      if (nIn) { b.p.n = Math.max(2, Math.min(6, parseInt(nIn.value, 10) || 2)); fup.links = fup.links.filter((l) => l.to !== b.id || l.port < b.p.n); }
      changed();
    }
    function delBlock(id) { push(); fup.blocks = fup.blocks.filter((b) => b.id !== id); fup.links = fup.links.filter((l) => l.from !== id && l.to !== id); sel = null; changed(); }

    // ------------------------------------------------ Zeichnen
    function resize() {
      const r = stage.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      cv.width = r.width * d; cv.height = r.height * d; cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; view.d = d;
    }
    function paint() {
      const d = view.d || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#f6f7fa'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.setTransform(d * view.s, 0, 0, d * view.s, d * view.x, d * view.y);
      // Raster
      ctx.fillStyle = 'rgba(60,80,120,.18)';
      const x0 = -view.x / view.s, y0 = -view.y / view.s, x1 = x0 + cv.width / d / view.s, y1 = y0 + cv.height / d / view.s;
      for (let y = Math.floor(y0 / 24) * 24; y < y1; y += 24) for (let x = Math.floor(x0 / 24) * 24; x < x1; x += 24) ctx.fillRect(x - 1, y - 1, 2, 2);
      const rt = live && live();
      const on = (id) => rt && rt.val.get(id);
      // Verbindungen
      for (const l of fup.links) {
        const a = fup.blocks.find((b) => b.id === l.from), z = fup.blocks.find((b) => b.id === l.to);
        if (!a || !z) continue;
        const [ax, ay] = outPort(a), [zx, zy] = inPort(z, l.port);
        const mx = Math.max(ax + 20, (ax + zx) / 2);
        ctx.strokeStyle = sel && sel.kind === 'link' && sel.id === l.id ? '#6a5cff' : on(a.id) ? '#16a34a' : '#3d424d';
        ctx.lineWidth = on(a.id) ? 3 : 2;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(mx, ay); ctx.lineTo(mx, zy); ctx.lineTo(zx, zy); ctx.stroke();
      }
      if (drag && drag.kind === 'wire') {
        ctx.strokeStyle = '#6a5cff'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(drag.ax, drag.ay); ctx.lineTo(drag.mx, drag.my); ctx.stroke(); ctx.setLineDash([]);
      }
      // Bausteine
      ctx.textBaseline = 'middle';
      for (const b of fup.blocks) {
        const def = BLOCKS[b.type], h = blockH(b), isSel = sel && sel.kind === 'block' && sel.id === b.id;
        const active = on(b.id);
        ctx.shadowColor = 'rgba(0,0,0,.12)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
        ctx.fillStyle = '#ffffff'; roundRect(b.x, b.y, BW, h, 10); ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = def.color; roundRect(b.x, b.y, BW, HEAD, 10, true); ctx.fill();
        ctx.lineWidth = isSel ? 3 : 1.2; ctx.strokeStyle = isSel ? '#6a5cff' : active ? '#16a34a' : '#c5cad3';
        roundRect(b.x, b.y, BW, h, 10); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '700 13px -apple-system, "Segoe UI", Roboto, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(def.sym ? `${def.sym}  ${def.name}` : def.name, b.x + 9, b.y + HEAD / 2 + 1, BW - 14);
        // Inhalt
        ctx.fillStyle = '#16161a'; ctx.font = '12px -apple-system, "Segoe UI", Roboto, sans-serif';
        const mid = b.y + HEAD + (Math.max(1, insOf(b)) * ROW) / 2 + 3;
        if (b.type === 'in') wrapText(sigLabel(b.p.sig) + (b.p.neg ? ' (negiert)' : ''), b.x + 10, b.y + HEAD + 13, BW - 20);
        else if (b.type === 'out') wrapText(actLabel(b.p.act), b.x + 16, b.y + HEAD + 13, BW - 22);
        else if (def.param) { ctx.textAlign = 'right'; ctx.fillText(def.param === 't' ? `${String(b.p.t).replace('.', ',')} s` : `n = ${b.p.n}${rt && b.type === 'ctu' ? ` (${rt.counter(b.id)})` : ''}`, b.x + BW - 18, mid); }
        // Eingänge
        for (let i = 0; i < insOf(b); i++) {
          const [px, py] = inPort(b, i);
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#3d424d'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(px, py, 6, 0, 7); ctx.fill(); ctx.stroke();
          if (def.labels) { ctx.fillStyle = '#555'; ctx.textAlign = 'left'; ctx.fillText(def.labels[i], px + 10, py + 1); }
        }
        if (def.inv) { const [px, py] = outPort(b); ctx.strokeStyle = '#3d424d'; ctx.beginPath(); ctx.arc(px - 4, py, 4, 0, 7); ctx.stroke(); }
        if (def.outs !== 0) {
          const [px, py] = outPort(b);
          ctx.fillStyle = active ? '#16a34a' : '#3d424d';
          ctx.beginPath(); ctx.arc(px, py, 7, 0, 7); ctx.fill();
        }
        if (b.type === 'out' && rt) { ctx.fillStyle = active ? '#16a34a' : '#c5cad3'; ctx.beginPath(); ctx.arc(b.x + BW - 14, b.y + HEAD + 14, 6, 0, 7); ctx.fill(); }
      }
      if (!fup.blocks.length) {
        ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = '#6b7280'; ctx.textAlign = 'center'; ctx.font = '15px -apple-system, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('Links Bausteine antippen – z. B. Eingang „Start“ → SR-Speicher → Ausgang „Band läuft“', cv.width / d / 2, cv.height / d / 2);
      }
    }
    function roundRect(x, y, w, h, r, topOnly) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      if (topOnly) { ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); } else { ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); }
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }
    function wrapText(t, x, y, w) {
      ctx.textAlign = 'left';
      const words = String(t).split(' '); let line = '', yy = y;
      for (const wd of words) { const tst = line ? line + ' ' + wd : wd; if (ctx.measureText(tst).width > w && line) { ctx.fillText(line, x, yy); line = wd; yy += 14; } else line = tst; }
      ctx.fillText(line, x, yy);
    }
    function changed() { paint(); ctxBar(); }
    function ctxBar() {
      bar.replaceChildren();
      const b = sel && sel.kind === 'block' && fup.blocks.find((q) => q.id === sel.id);
      if (b) bar.append(el('b', null, BLOCKS[b.type].name), el('button', { class: 'ctx-btn', onclick: () => editBlock(b) }, 'Einstellungen'), el('button', { class: 'ctx-btn', onclick: () => { push(); const c = { ...JSON.parse(JSON.stringify(b)), id: 'b' + uid(), x: b.x + 30, y: b.y + 30 }; fup.blocks.push(c); sel = { kind: 'block', id: c.id }; changed(); } }, 'Duplizieren'), el('button', { class: 'ctx-btn danger', onclick: () => delBlock(b.id) }, 'Löschen'));
      else if (sel && sel.kind === 'link') bar.append(el('b', null, 'Verbindung'), el('button', { class: 'ctx-btn danger', onclick: () => { push(); fup.links = fup.links.filter((l) => l.id !== sel.id); sel = null; changed(); } }, 'Löschen'));
      else bar.append(el('span', { class: 'ctx-hint' }, `${fup.blocks.length} Bausteine · ${fup.links.length} Verbindungen${live && live() ? ' · Live-Anzeige: grün = 1' : ''}`));
    }

    // ------------------------------------------------ Eingabe
    const toW = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) - view.x) / view.s, ((e.clientY - r.top) - view.y) / view.s]; };
    const pts = new Map(); let pinch = null;
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.s, x: view.x, y: view.y, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; drag = null; return; }
      const [x, y] = toW(e);
      // Ausgang angefasst → Verbindung ziehen
      for (const b of fup.blocks) { if (BLOCKS[b.type].outs === 0) continue; const [px, py] = outPort(b); if (Math.hypot(px - x, py - y) < 13) { drag = { kind: 'wire', from: b.id, ax: px, ay: py, mx: x, my: y }; return; } }
      const hit = [...fup.blocks].reverse().find((b) => x >= b.x - 6 && x <= b.x + BW && y >= b.y && y <= b.y + blockH(b));
      if (hit) { sel = { kind: 'block', id: hit.id }; drag = { kind: 'move', b: hit, dx: x - hit.x, dy: y - hit.y, moved: false, t: performance.now() }; changed(); return; }
      // Verbindung antippen
      for (const l of fup.links) {
        const a = fup.blocks.find((q) => q.id === l.from), z = fup.blocks.find((q) => q.id === l.to); if (!a || !z) continue;
        const [ax, ay] = outPort(a), [zx, zy] = inPort(z, l.port), mx = Math.max(ax + 20, (ax + zx) / 2);
        const near = (x0, y0, x1, y1) => { const L = Math.hypot(x1 - x0, y1 - y0) || 1; const t = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (L * L))); return Math.hypot(x - x0 - t * (x1 - x0), y - y0 - t * (y1 - y0)) < 8; };
        if (near(ax, ay, mx, ay) || near(mx, ay, mx, zy) || near(mx, zy, zx, zy)) { sel = { kind: 'link', id: l.id }; changed(); return; }
      }
      sel = null; changed();
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    });
    cv.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const s = Math.max(0.35, Math.min(2.5, pinch.s * d / pinch.d)); const r = cv.getBoundingClientRect();
        const cx = (a[0] + b[0]) / 2 - r.left, cy = (a[1] + b[1]) / 2 - r.top, pcx = pinch.cx - r.left, pcy = pinch.cy - r.top;
        view.x = cx - (pcx - pinch.x) * s / pinch.s; view.y = cy - (pcy - pinch.y) * s / pinch.s; view.s = s; paint(); return;
      }
      if (!drag) return;
      const [x, y] = toW(e);
      if (drag.kind === 'move') { if (!drag.moved) { push(); drag.moved = true; } drag.b.x = Math.round((x - drag.dx) / 12) * 12; drag.b.y = Math.round((y - drag.dy) / 12) * 12; paint(); }
      else if (drag.kind === 'wire') { drag.mx = x; drag.my = y; paint(); }
      else if (drag.kind === 'pan') { view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy; paint(); }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pinch) { if (pts.size < 2) pinch = null; drag = null; return; }
      if (!drag) return;
      const d = drag; drag = null;
      if (d.kind === 'wire') {
        const [x, y] = toW(e);
        for (const b of fup.blocks) {
          if (b.id === d.from) continue;
          for (let i = 0; i < insOf(b); i++) {
            const [px, py] = inPort(b, i);
            if (Math.hypot(px - x, py - y) < 16) { push(); fup.links = fup.links.filter((l) => !(l.to === b.id && l.port === i)); fup.links.push({ id: 'l' + uid(), from: d.from, to: b.id, port: i }); changed(); return; }
          }
        }
        paint();
      } else if (d.kind === 'move' && !d.moved && performance.now() - d.t < 400) { /* Antippen: Auswahl, Doppeltippen = Einstellungen */
        const now = performance.now();
        if (d.b.lastTap && now - d.b.lastTap < 400) editBlock(d.b);
        d.b.lastTap = now;
      } else changed();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) { const r = cv.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; const s = Math.max(0.35, Math.min(2.5, view.s * Math.exp(-e.deltaY * 0.01))); view.x = mx - (mx - view.x) * s / view.s; view.y = my - (my - view.y) * s / view.s; view.s = s; } else { view.x -= e.deltaX; view.y -= e.deltaY; } paint(); }, { passive: false });
    cv.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    const onKey = (e) => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return; if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); if (sel.kind === 'block') delBlock(sel.id); else { push(); fup.links = fup.links.filter((l) => l.id !== sel.id); sel = null; changed(); } } };
    document.addEventListener('keydown', onKey);
    const onResize = () => { resize(); paint(); };
    window.addEventListener('resize', onResize);
    let liveT = live ? setInterval(paint, 150) : 0;
    function close(v) {
      clearInterval(liveT);
      document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize);
      root.classList.remove('show'); setTimeout(() => root.remove(), 180);
      resolve(v);
    }
    setTimeout(() => { resize(); changed(); }, 30);
  });
}

// ------------------------------------------------------------------ Signale und Aktoren einer Anlage

const IO = {
  panel: { sig: [['start', 'Taster Start (grün)'], ['stop', 'Taster Stopp (rot)'], ['quit', 'Taster Quittieren (gelb)']] },
  estop: { sig: [['pressed', 'Not-Halt betätigt']] },
  barrier: { sig: [['occ', 'Lichtschranke unterbrochen']] },
  curtain: { sig: [['occ', 'Lichtgitter unterbrochen']] },
  limit: { sig: [['act', 'Endlagenschalter betätigt']] },
  prox: { sig: [['act', 'Sensor: Teil erkannt']] },
  conv: { sig: [['end', 'Teil am Bandende']], act: [['run', 'Band läuft']] },
  belt: { sig: [['end', 'Teil am Bandende']], act: [['run', 'Band läuft']] },
  curve: { sig: [['end', 'Teil am Kurvenende']], act: [['run', 'Kurve läuft']] },
  pusher: { sig: [['in', 'Schieber eingefahren (hinten)'], ['out', 'Schieber ausgefahren (vorne)']], act: [['ext', 'Schieber ausfahren']] },
  drill: { sig: [['up', 'Bohrer oben'], ['down', 'Bohrer unten'], ['part', 'Teil unter dem Bohrer']], act: [['on', 'Bohren (Spindel an + abwärts)']] },
  lift: { sig: [['top', 'Hubtisch oben'], ['bottom', 'Hubtisch unten']], act: [['up', 'Hubtisch heben']] },
  tower: { act: [['g', 'Signalsäule grün'], ['y', 'Signalsäule gelb'], ['r', 'Signalsäule rot']] },
  source: { act: [['feed', 'Teil zuführen']] },
  gate: { sig: [['closed', 'Schutztür geschlossen']] },
  station: { sig: [['busy', 'Station arbeitet']] },
  machine: { sig: [['busy', 'Maschine arbeitet']] },
};

/** Liste der Signale (Eingänge für den FUP) und Aktoren (Ausgänge) der Anlage. */
export function plantIO(parts) {
  const signals = [], actions = [];
  for (const p of parts) {
    const sym = getSym(p.type);
    if (!sym || !sym.model) continue;
    const io = IO[sym.model];
    if (!io) continue;
    const who = `${p.ref ? p.ref + ' ' : ''}${sym.name.replace(/\s*\(.*\)$/, '')}`;
    for (const [k, l] of io.sig || []) signals.push({ key: `${p.id}:${k}`, label: `${p.ref || sym.name.split(' ')[0]}: ${l}`, group: who });
    for (const [k, l] of io.act || []) actions.push({ key: `${p.id}:${k}`, label: `${p.ref || sym.name.split(' ')[0]}: ${l}`, group: who });
  }
  return { signals, actions };
}
