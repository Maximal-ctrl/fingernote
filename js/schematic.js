// Stromlaufplan-Editor: Blätter mit Schriftfeld, Bauteile nach IEC 60617, Verdrahtung im Raster,
// automatische BMK, Kontaktspiegel & Querverweise, Prüfung, Stückliste, Netzliste, PDF/SVG/PNG.
import { el, uid, clamp, debounce, safeFileName, dateStamp, getSettings, saveSettings } from './util.js';
import { icon } from './icons.js';
import { toast, dialog, menu, prompt, confirm, progress, closePopover, popover, toggle } from './ui.js';
import { openSymbolEditor } from './symed.js';
import { NORM, SYMBOLS, CATEGORIES, INSTALL_CATEGORIES, CABINET_CATEGORIES, PLANT_CATEGORIES, cab, xf, termLayout, isTerm, partPins, partBox, isVertical, drawSymbol, getSym, registerCustom, unregisterCustom, allSymbols } from './schem-symbols.js';
import * as store from './store.js';
import { buildPdf } from './pdfio.js';
import { field } from './pickers.js';
import { offerFile } from './editor-ui.js';

export const SHEET_SIZES = { A4: { w: 297, h: 210, cols: 8, rows: 4, label: 'A4 quer' }, A3: { w: 420, h: 297, cols: 10, rows: 6, label: 'A3 quer' } };
const GRID = 5;
const LW = 0.4; // Strichbreite (DIN EN 61082: 0,25–0,5 mm) – etwas kräftiger für bessere Lesbarkeit
const INK = '#16161a';
const SEL = '#6a5cff';
const FRAME = '#16161a';

/** Flächen eines Schaltschranks, die bestückt werden können (je ein Blatt). */
export const CAB_FACES = [
  ['plate', 'Montageplatte'], ['door-out', 'Tür – außen'], ['door-in', 'Tür – innen'],
  ['left-out', 'Seitenwand links – außen'], ['left-in', 'Seitenwand links – innen'],
  ['right-out', 'Seitenwand rechts – außen'], ['right-in', 'Seitenwand rechts – innen'],
  ['top-out', 'Dach – außen'], ['top-in', 'Dach – innen'], ['bottom-out', 'Boden – außen'], ['bottom-in', 'Boden – innen'],
];
export const faceName = (f) => (CAB_FACES.find((x) => x[0] === (f || 'plate')) || CAB_FACES[0])[1];

export function newSheetData(size = 'A4', title = 'Blatt 1') {
  return { size, parts: [], wires: [], texts: [], ink: [], walls: [], meta: { title, date: new Date().toLocaleDateString('de-DE'), rev: '' } };
}

const snap = (v, g = GRID) => Math.round(v / g) * g;
const round1 = (v) => Math.round(v * 10) / 10;
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const key = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
const same = (ax, ay, bx, by) => Math.abs(ax - bx) < 0.01 && Math.abs(ay - by) < 0.01;
const onSeg = (px, py, ax, ay, bx, by) => {
  if (Math.abs(ay - by) < 0.01) return Math.abs(py - ay) < 0.01 && px > Math.min(ax, bx) + 0.01 && px < Math.max(ax, bx) - 0.01;
  if (Math.abs(ax - bx) < 0.01) return Math.abs(px - ax) < 0.01 && py > Math.min(ay, by) + 0.01 && py < Math.max(ay, by) - 0.01;
  return false;
};
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

/** Linienzug aufräumen: doppelte und gerade Zwischenpunkte entfernen. */
function simplify(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1], n = out.length;
    if (n >= 2 && same(out[n - 2], out[n - 1], x, y)) continue;
    if (n >= 4) {
      const ax = out[n - 4], ay = out[n - 3], bx = out[n - 2], by = out[n - 1];
      if ((Math.abs(ax - bx) < 0.01 && Math.abs(bx - x) < 0.01) || (Math.abs(ay - by) < 0.01 && Math.abs(by - y) < 0.01)) { out[n - 2] = x; out[n - 1] = y; continue; }
    }
    out.push(x, y);
  }
  return out;
}

/** Endpunkt eines Leitungszugs verschieben und rechtwinklig halten („Gummiband“). */
function moveEnd(pts, atStart, nx, ny) {
  let p = pts.slice();
  if (!atStart) { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
  const [x0, y0, x1, y1] = p;
  const horiz = Math.abs(y0 - y1) < 0.01;
  if (p.length === 4) {
    // zwei Punkte: Ecke einfügen
    if (horiz) p = [nx, ny, x1, ny, x1, y1]; else p = [nx, ny, nx, y1, x1, y1];
  } else {
    p[0] = nx; p[1] = ny;
    if (horiz) p[3] = ny; else p[2] = nx;
  }
  p = simplify(p);
  if (!atStart) { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
  return p;
}

/** L-förmige Verbindung von (ax,ay) nach (bx,by). */
function lRoute(ax, ay, bx, by, vertFirst) {
  if (same(ax, ay, bx, by)) return [];
  if (Math.abs(ax - bx) < 0.01 || Math.abs(ay - by) < 0.01) return [bx, by];
  return vertFirst ? [ax, by, bx, by] : [bx, ay, bx, by];
}

// ---------------------------------------------------------------- Stifte (Canvas / SVG)
class CanvasPen {
  constructor(ctx, minLw) { this.ctx = ctx; this.lw = Math.max(LW, minLw || 0); }
  line(x1, y1, x2, y2, color, dash) {
    const c = this.ctx;
    c.strokeStyle = color; c.lineWidth = this.lw;
    if (dash) c.setLineDash([1.2, 1]);
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    if (dash) c.setLineDash([]);
  }
  poly(pts, close, fill, stroke, lw) {
    const c = this.ctx;
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    if (close) c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = stroke; c.lineWidth = lw || this.lw; c.stroke(); }
  }
  circle(cx, cy, r, fill, stroke) {
    const c = this.ctx;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = this.lw; c.stroke(); }
  }
  text(x, y, s, size, align, color, base = 'alphabetic', bold, rot) {
    const c = this.ctx;
    if (rot) { c.save(); c.translate(x, y); c.rotate(-Math.PI / 2); x = 0; y = 0; }
    c.font = `${bold ? '600 ' : ''}${size}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
    c.textAlign = align || 'left'; c.textBaseline = base; c.fillStyle = color;
    c.fillText(s, x, y);
    if (rot) c.restore();
  }
}

class SvgPen {
  constructor() { this.out = []; }
  esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  f(n) { return Math.round(n * 100) / 100; }
  line(x1, y1, x2, y2, color, dash) { this.out.push(`<line x1="${this.f(x1)}" y1="${this.f(y1)}" x2="${this.f(x2)}" y2="${this.f(y2)}" stroke="${color}" stroke-width="${LW}"${dash ? ' stroke-dasharray="1.2 1"' : ''}/>`); }
  poly(pts, close, fill, stroke, lw) {
    const p = []; for (let i = 0; i < pts.length; i += 2) p.push(`${this.f(pts[i])},${this.f(pts[i + 1])}`);
    this.out.push(`<${close ? 'polygon' : 'polyline'} points="${p.join(' ')}" fill="${fill || 'none'}" stroke="${stroke || 'none'}" stroke-width="${lw || LW}" stroke-linejoin="round" stroke-linecap="round"/>`);
  }
  circle(cx, cy, r, fill, stroke) { this.out.push(`<circle cx="${this.f(cx)}" cy="${this.f(cy)}" r="${this.f(r)}" fill="${fill || 'none'}" stroke="${stroke || 'none'}" stroke-width="${LW}"/>`); }
  text(x, y, s, size, align, color, base = 'alphabetic', bold, rot) {
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const dy = base === 'middle' ? ' dominant-baseline="central"' : '';
    this.out.push(`<text x="${this.f(x)}" y="${this.f(y)}" font-size="${size}" font-family="Arial, Helvetica, sans-serif"${bold ? ' font-weight="600"' : ''} text-anchor="${anchor}"${dy}${rot ? ` transform="rotate(-90 ${this.f(x)} ${this.f(y)})"` : ''} fill="${color}">${this.esc(s)}</text>`);
  }
  svg(w, h) { return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${this.out.join('')}</svg>`; }
}

// ---------------------------------------------------------------- Auswertung
/**
 * Verbindungen, Verbindungspunkte, Netze, Kontaktnummern, Querverweise und Prüfung über alle Blätter.
 */
export function analyze(sheets) {
  const parent = new Map();
  const find = (a) => { let r = a; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); let c = a; while (c !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
  const union = (a, b) => { if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const touch = (a) => { if (!parent.has(a)) parent.set(a, a); };
  const junctions = sheets.map(() => []);
  const pinInfo = []; // {s, part, pin, node}
  const dangling = sheets.map(() => []);

  sheets.forEach((sh, s) => {
    const P = (x, y) => `${s}|${key(x, y)}`;
    const ends = new Map(); // key -> count of wire ends
    const pinsAt = new Map();
    const points = []; // Punkte, die T-Abzweige bilden können
    for (const w of sh.wires) {
      const p = w.pts;
      for (let i = 0; i + 2 < p.length; i += 2) union(P(p[i], p[i + 1]), P(p[i + 2], p[i + 3]));
      if (p.length >= 2) touch(P(p[0], p[1]));
      for (const [x, y] of [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]]) {
        const k = key(x, y);
        ends.set(k, (ends.get(k) || 0) + 1);
        points.push([x, y]);
      }
    }
    for (const part of sh.parts) {
      const sym = getSym(part.type);
      if (!sym) continue;
      for (const pin of partPins(part)) {
        const node = `pin:${part.id}:${pin.i}`;
        union(node, P(pin.x, pin.y));
        const k = key(pin.x, pin.y);
        pinsAt.set(k, (pinsAt.get(k) || 0) + 1);
        points.push([pin.x, pin.y]);
        pinInfo.push({ s, part, pin, node, k });
      }
      if (sym.kind === 'net' && part.ref) union(`net:${part.ref.trim()}`, `pin:${part.id}:0`);
      if (sym.kind === 'gnd') union(`net:${sym.net}`, `pin:${part.id}:0`);
    }
    // T-Abzweige: Endpunkt/Anschluss liegt mitten auf einem Leitungsabschnitt
    const through = new Map();
    for (const w of sh.wires) {
      const p = w.pts;
      for (let i = 0; i + 2 < p.length; i += 2) {
        for (const [x, y] of points) {
          if (onSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3])) {
            union(P(x, y), P(p[i], p[i + 1]));
            const k = key(x, y);
            through.set(k, (through.get(k) || 0) + 2);
          }
        }
      }
    }
    // Verbindungspunkte (nur an Enden/T – nie an bloßen Kreuzungen)
    const seen = new Set();
    for (const [x, y] of points) {
      const k = key(x, y);
      if (seen.has(k)) continue;
      seen.add(k);
      const deg = (ends.get(k) || 0) + (pinsAt.get(k) || 0) + (through.get(k) || 0);
      if (deg >= 3 && (ends.get(k) || 0) > 0) junctions[s].push([x, y]);
      if ((ends.get(k) || 0) === 1 && !(pinsAt.get(k)) && !(through.get(k))) dangling[s].push([x, y]);
    }
    // Anschlüsse ohne Verbindung
    for (const pi of pinInfo.filter((q) => q.s === s)) {
      pi.connected = (ends.get(pi.k) || 0) + (through.get(pi.k) || 0) > 0 || (pinsAt.get(pi.k) || 0) > 1;
    }
  });

  // Netze
  const groups = new Map();
  for (const pi of pinInfo) {
    const r = find(pi.node);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(pi);
  }
  const netName = new Map();
  for (const k of parent.keys()) if (k.startsWith('net:')) { const r = find(k); if (!netName.has(r)) netName.set(r, k.slice(4)); }
  let auto = 0;
  const nets = [];
  for (const [r, list] of groups) {
    const real = list.filter((q) => !['net', 'gnd'].includes(getSym(q.part.type).kind));
    if (!real.length) continue;
    const name = netName.get(r) || `N${++auto}`;
    nets.push({ name, pins: real });
    for (const q of list) q.net = name;
  }

  // Kontaktspiegel & Querverweise
  const col = (sh, x) => {
    const S = SHEET_SIZES[sh.size] || SHEET_SIZES.A4;
    const x0 = 10, cw = (S.w - 15) / S.cols;
    return clamp(Math.floor((x - x0) / cw) + 1, 1, S.cols);
  };
  const loc = (s, part) => `${s + 1}.${col(sheets[s], part.x)}`;
  const coils = new Map();
  const contacts = new Map();
  sheets.forEach((sh, s) => {
    for (const part of sh.parts) {
      const sym = getSym(part.type);
      const ref = (part.ref || '').trim();
      if (!sym || !ref) continue;
      if (sym.kind === 'coil') coils.set(ref, { s, part, loc: loc(s, part) });
      if (['no', 'nc', 'co'].includes(sym.kind)) {
        if (!contacts.has(ref)) contacts.set(ref, []);
        contacts.get(ref).push({ s, part, kind: sym.kind, loc: loc(s, part) });
      }
    }
  });
  const pinLabels = new Map(); // part.id -> [Beschriftungen]
  const mirror = new Map(); // coil part.id -> [{label, loc, kind}]
  const xref = new Map(); // contact part.id -> loc der Spule
  for (const [ref, list] of contacts) {
    list.sort((a, b) => a.s - b.s || a.part.x - b.part.x || a.part.y - b.part.y);
    // Hauptkontakte (Schütz) nach EN 60947: 1-2, 3-4, 5-6 – Hilfskontakte mit Ordnungsziffer: 13-14, 21-22 …
    let mainN = 0, auxN = 0;
    // Funktionsziffern nach DIN EN 50005: Zeitrelais 5-6 / 7-8, thermisches Überlastrelais 95-96 / 97-98
    const coilT = coils.get(ref) ? (getSym(coils.get(ref).part.type)?.sim || coils.get(ref).part.type) : '';
    const timed = ['coil_on', 'coil_off', 'staircase', 'flasher'].includes(coilT);
    const ovl = sheets.some((sh2) => sh2.parts.some((q) => (q.ref || '').trim() === ref && q.type === 'overload'));
    let ovlNo = 0, ovlNc = 0;
    list.forEach((c) => {
      const t = c.part.type;
      let labels;
      if (t === 'main3') labels = ['1', '2', '3', '4', '5', '6'];
      else if (t === 'main' || t === 'breaker') { const a = mainN * 2 + 1; mainN++; labels = [String(a), String(a + 1)]; }
      else if (ovl && (c.kind === 'no' || c.kind === 'nc')) {
        // Überlastrelais: 95-96 (Öffner), 97-98 (Schließer); weitere Kontakte 05-06 / 07-08
        if (c.kind === 'nc') labels = ovlNc++ ? ['05', '06'] : ['95', '96'];
        else labels = ovlNo++ ? ['07', '08'] : ['97', '98'];
      } else {
        const n = ++auxN;
        if (timed) labels = c.kind === 'no' ? [`${n}7`, `${n}8`] : c.kind === 'nc' ? [`${n}5`, `${n}6`] : [`${n}5`, `${n}6`, `${n}8`];
        else labels = c.kind === 'no' ? [`${n}3`, `${n}4`] : c.kind === 'nc' ? [`${n}1`, `${n}2`] : [`${n}1`, `${n}2`, `${n}4`];
      }
      pinLabels.set(c.part.id, labels);
      const coil = coils.get(ref);
      if (coil) {
        xref.set(c.part.id, coil.loc);
        if (!mirror.has(coil.part.id)) mirror.set(coil.part.id, []);
        if (t === 'main3') for (const l of ['1-2', '3-4', '5-6']) mirror.get(coil.part.id).push({ label: l, loc: c.loc, kind: c.kind, part: c.part, main: true });
        else mirror.get(coil.part.id).push({ label: labels.join('-'), loc: c.loc, kind: c.kind, part: c.part, main: t === 'main' });
      }
    });
  }
  for (const [, c] of coils) pinLabels.set(c.part.id, ['A1', 'A2']);
  // Eigene Anschlussbezeichnungen (z. B. geänderte Kontaktnummern) haben Vorrang
  for (const sh of sheets) for (const part of sh.parts) {
    if (!Array.isArray(part.pl) || !part.pl.some(Boolean)) continue;
    const auto = pinLabels.get(part.id) || [];
    pinLabels.set(part.id, partPins(part).map((pin, i) => part.pl[i] || auto[i] || ''));
  }
  // Kontaktspiegel mit den tatsächlichen Nummern
  for (const [, list] of mirror) for (const e of list) if (e.part) {
    const l = (pinLabels.get(e.part.id) || []).filter(Boolean);
    if (e.part.type === 'main3' && l.length === 6) { const k = ['1-2', '3-4', '5-6'].indexOf(e.label); e.label = k >= 0 ? `${l[k * 2]}-${l[k * 2 + 1]}` : e.label; }
    else e.label = l.join('-');
  }

  // Prüfung
  const issues = [];
  const refCount = new Map();
  sheets.forEach((sh, s) => {
    for (const part of sh.parts) {
      const sym = getSym(part.type);
      if (!sym) continue;
      const ref = (part.ref || '').trim();
      const quiet = sym.kind === 'deco' || String(sym.cat).startsWith('Installation');
      if (sym.kind !== 'net' && sym.kind !== 'gnd' && !quiet) {
        if (!ref) issues.push({ s, part, text: `${sym.name} ohne Betriebsmittelkennzeichen (BMK)` });
        else if (!['no', 'nc', 'co'].includes(sym.kind) && !['fuse', 'overload'].includes(part.type)) { // mehrpolig gezeichnet: gleiches BMK erlaubt
          const k = ref.toLowerCase();
          if (refCount.has(k)) issues.push({ s, part, text: `BMK ${ref} ist doppelt vergeben` });
          refCount.set(k, true);
        }
      }
      if (['no', 'nc', 'co'].includes(sym.kind) && !sym.own && ref && !coils.has(ref) && /^-?[KQ]/i.test(ref)) {
        issues.push({ s, part, text: `Kontakt ${ref}: keine passende Spule gefunden` });
      }
    }
  });
  // Fachliche Hinweise
  const allParts = sheets.flatMap((sh, s) => sh.parts.map((part) => ({ s, part, sym: getSym(part.type) }))).filter((x) => x.sym);
  const refsOf = (pred) => new Set(allParts.filter(pred).map((x) => (x.part.ref || '').trim()).filter(Boolean));
  const contactRefs = refsOf((x) => ['no', 'nc', 'co'].includes(x.sym.kind));
  for (const [ref, c] of coils) if (!contactRefs.has(ref)) issues.push({ s: c.s, part: c.part, text: `Hinweis: Spule ${ref} hat im Plan keine Kontakte` });
  for (const x of allParts.filter((q) => q.part.type === 'overload' && q.part.ref)) {
    const r = x.part.ref.trim();
    if (!allParts.some((q) => (q.part.ref || '').trim() === r && q.sym.kind === 'nc')) issues.push({ s: x.s, part: x.part, text: `Überlastrelais ${r}: Öffner 95-96 fehlt im Steuerstromkreis – das Schütz fällt bei Überlast nicht ab` });
  }
  // Motoren: Überlastschutz im Hauptstromkreis und Verriegelung der Wendeschaltung
  const netPins = new Map(), partNetSet = new Map();
  for (const pi of pinInfo) {
    if (!pi.net) continue;
    if (!netPins.has(pi.net)) netPins.set(pi.net, []);
    netPins.get(pi.net).push(pi);
    if (!partNetSet.has(pi.part.id)) partNetSet.set(pi.part.id, new Set());
    partNetSet.get(pi.part.id).add(pi.net);
  }
  const stOf = (part) => { const y = getSym(part.type); return (y && y.sim) || part.type; };
  const PASS = new Set(['main', 'main3', 'overload', 'mpcb', 'breaker', 'fuse', 'terminal']);
  const autoNet = (n) => !/^(L\d?|N|PE|PEN|[+-]?\d+ ?V(DC|AC)?|L[+-]|M|GND)$/i.test(n); // Versorgungspotentiale (L1, N, +24V …) nicht durchlaufen
  for (const m of allParts.filter((x) => ['motor', 'motor3', 'motor6', 'motor_brake'].includes(stOf(x.part)))) {
    const seenN = new Set([...(partNetSet.get(m.part.id) || [])].filter(autoNet)), seenP = new Set([m.part.id]), found = [];
    let frontier = [...seenN];
    for (let hop = 0; hop < 4 && frontier.length; hop++) {
      const next = [];
      for (const n of frontier) for (const q of netPins.get(n) || []) {
        if (seenP.has(q.part.id) || !PASS.has(stOf(q.part))) continue;
        seenP.add(q.part.id); found.push(q.part);
        for (const n2 of partNetSet.get(q.part.id) || []) if (autoNet(n2) && !seenN.has(n2)) { seenN.add(n2); next.push(n2); }
      }
      frontier = next;
    }
    const mref = (m.part.ref || '').trim() || m.sym.name;
    if (found.length && !found.some((q) => ['overload', 'mpcb'].includes(stOf(q)))) issues.push({ s: m.s, part: m.part, text: `Hinweis: Motor ${mref} hat keinen Überlastschutz (Motorschutzrelais oder Motorschutzschalter) im Hauptstromkreis` });
    const ks = [...new Set(found.filter((q) => ['main', 'main3'].includes(stOf(q))).map((q) => (q.ref || '').trim()).filter(Boolean))];
    if (stOf(m.part) === 'motor3' && ks.length === 2) {
      for (const [a, b] of [ks, [ks[1], ks[0]]]) {
        const ca = coils.get(a); if (!ca) continue;
        const ok = allParts.some((q) => q.s === ca.s && q.sym.kind === 'nc' && (q.part.ref || '').trim() === b && Math.abs(q.part.x - ca.part.x) < 6);
        if (!ok) issues.push({ s: ca.s, part: ca.part, text: `Wendeschaltung: Öffner ${b} fehlt im Strompfad der Spule ${a} – ohne gegenseitige Verriegelung droht ein Kurzschluss` });
      }
    }
    // Stern-Dreieck: Stern- und Dreieckschütz müssen gegenseitig verriegelt sein
    if (stOf(m.part) === 'motor6' && ks.length >= 3) {
      const k3 = found.filter((q) => stOf(q) === 'main3');
      const sideNets = (q, side) => [0, 2, 4].map((i) => (pinInfo.find((pi) => pi.part.id === q.id && pi.pin.i === i + side) || {}).net);
      let star = null, starOther = null;
      for (const q of k3) for (const side of [0, 1]) { const n = sideNets(q, side); if (n.every(Boolean) && new Set(n).size === 1) { star = q; starOther = sideNets(q, 1 - side); } }
      const delta = star && k3.find((q) => q.ref !== star.ref && [0, 1].some((side) => sideNets(q, side).some((n) => n && starOther.includes(n))));
      if (star && delta) {
        const a0 = (star.ref || '').trim(), b0 = (delta.ref || '').trim();
        for (const [a, b] of [[a0, b0], [b0, a0]]) {
          const ca = coils.get(a); if (!ca) continue;
          if (!allParts.some((q) => q.sym.kind === 'nc' && (q.part.ref || '').trim() === b && q.s === ca.s && Math.abs(q.part.x - ca.part.x) < 6)) issues.push({ s: ca.s, part: ca.part, text: `Stern-Dreieck: Öffner ${b} fehlt im Strompfad der Spule ${a} – Stern- und Dreieckschütz müssen gegenseitig verriegelt sein` });
        }
      }
    }
  }
  // Kennbuchstaben nach DIN EN 81346-2 (übliche Zuordnung)
  const LETTER = { motor: 'M', motor3: 'M', motor6: 'M', motor_brake: 'M', lamp: 'PE', led: 'PE', fuse: 'F', breaker: 'FQ', mpcb: 'QF', rcd: 'F', overload: 'F', pb_no: 'S', pb_nc: 'S', estop: 'S', switch: 'SQ', terminal: 'X', coil: 'KQ', coil_on: 'K', coil_off: 'K', transformer: 'T', heater: 'E' };
  for (const x of allParts) {
    const want = LETTER[x.part.type]; const m = (x.part.ref || '').trim().match(/^-?([A-Z]+)\d/);
    if (want && m && !want.includes(m[1][0])) issues.push({ s: x.s, part: x.part, text: `Hinweis: ${x.part.ref} (${x.sym.name}) – üblicher Kennbuchstabe nach DIN EN 81346-2: ${want.split('').map((l) => '-' + l).join(' oder ')}` });
  }
  for (const pi of pinInfo) {
    if (!pi.connected && !['net', 'gnd', 'plc'].includes(getSym(pi.part.type).kind) && !String(getSym(pi.part.type).cat).startsWith('Installation')) issues.push({ s: pi.s, part: pi.part, text: `${pi.part.ref || getSym(pi.part.type).name}: Anschluss ${pinLabels.get(pi.part.id)?.[pi.pin.i] || pi.pin.name || pi.pin.i + 1} ist nicht verbunden` });
  }
  dangling.forEach((list, s) => list.forEach(([x, y]) => issues.push({ s, at: [x, y], text: 'Offenes Leitungsende' })));
  return { junctions, nets, pinLabels, mirror, xref, issues, loc };
}

// ---------------------------------------------------------------- Aufbau: Unterlagen, Kanäle, Hutschienen
/** Unterlage, auf der aufgebaut wird: Montageplatte im Schrank oder frei (Lochblech, Prüfbrett) */
export const CAB_BASES = [
  ['plate', 'Montageplatte', 'im Schaltschrank'],
  ['perf', 'Lochblech', 'frei, ohne Gehäuse – z. B. Übungs- oder Prüfaufbau'],
  ['board', 'Prüfbrett', 'Holzplatte ohne Gehäuse – z. B. Ausbildung'],
];
export const baseOf = (w) => (w && w.base) || 'plate';
export const baseName = (b) => (CAB_BASES.find((x) => x[0] === b) || CAB_BASES[0])[1];
export const DUCT_WIDTHS = [15, 25, 30, 40, 60, 80, 100, 120];
export const DUCT_HEIGHTS = [30, 40, 60, 80, 100];
/** Echte Maße einer Hutschiene / eines Kabelkanals in mm */
export function wallMm(w) {
  const k = w.k || 0.2, [ax, ay, bx, by] = w.pts;
  const horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
  const wid = Math.round((w.t || 7) / k);
  const len = Math.round((horiz ? Math.abs(bx - ax) : Math.abs(by - ay)) / k);
  const h = w.h || (w.kind === 'duct' ? (wid <= 30 ? 40 : 60) : wid > 20 ? 7.5 : 5.5);
  return { horiz, len, wid, h, k };
}
/** Band-Rechteck (Planeinheiten) einer Hutschiene / eines Kanals bzw. einer Platte */
export function wallBox(w) {
  const [ax, ay, bx, by] = w.pts;
  if (w.kind === 'plate') return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by), horiz: true };
  const horiz = Math.abs(ay - by) <= Math.abs(ax - bx), t = (w.t || 7) / 2;
  return horiz ? { x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: ay - t, y1: ay + t, horiz } : { x0: ax - t, x1: ax + t, y0: Math.min(ay, by), y1: Math.max(ay, by), horiz };
}
export function wallLabel(w) {
  const m = wallMm(w);
  if (w.kind === 'duct') return `Kabelkanal ${m.wid} × ${m.h}`;
  if (w.kind === 'rail') return `TS${m.wid}${m.h === 15 ? ' × 15' : ''}`;
  return w.label;
}
export function plateLabel(w, k) {
  const W = Math.round(Math.abs(w.pts[2] - w.pts[0]) / k), H = Math.round(Math.abs(w.pts[3] - w.pts[1]) / k);
  return `${w.face ? (w.label || '').replace(/\s*\d+\s*×\s*\d+\s*mm$/, '') || 'Fläche' : baseName(baseOf(w))} ${W} × ${H} mm`;
}

// ---------------------------------------------------------------- Blatt zeichnen
function drawWall(pen, w, isSel, fillInfo) {
    const c = isSel ? SEL : '#55555e';
    if (!w.kind || w.kind === 'wall') { pen.poly(w.pts, false, null, c, w.t || 2.4); return; }
    const [ax, ay, bx, by] = w.pts;
    if (w.kind === 'plate') {
      const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
      const base = w.face ? 'plate' : baseOf(w), k = w.k || 0.2;
      if (base === 'board') {
        pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, '#ecd9b8', isSel ? SEL : '#a8875a', 0.5);
        // Maserung
        const n = Math.max(3, Math.round((y1 - y0) / 9));
        for (let i = 1; i < n; i++) { const y = y0 + (y1 - y0) * i / n + Math.sin(i * 2.3) * 0.8; pen.line(x0 + 1, y, x1 - 1, y + Math.sin(i) * 0.6, '#dcc39a'); }
      } else if (base === 'perf') {
        pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, '#eef0f2', isSel ? SEL : '#6c707a', 0.5);
        // Lochraster Ø 6,5 mm im Abstand 20 mm (Rand 15 mm)
        const pitch = 20 * k, rr = 3.25 * k, m = 15 * k;
        const nx = Math.floor((x1 - x0 - 2 * m) / pitch), ny = Math.floor((y1 - y0 - 2 * m) / pitch);
        const ox = x0 + (x1 - x0 - nx * pitch) / 2, oy = y0 + (y1 - y0 - ny * pitch) / 2;
        if (nx * ny < 6000) for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) pen.circle(ox + i * pitch, oy + j * pitch, rr, '#c4c8ce', null);
      } else {
        pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, '#f3f4f6', isSel ? SEL : '#6c707a', 0.5);
      }
      const r = Math.min(3, (x1 - x0) * 0.02);
      if (base !== 'board') for (const [hx, hy] of [[x0 + 4 * r, y0 + 4 * r], [x1 - 4 * r, y0 + 4 * r], [x0 + 4 * r, y1 - 4 * r], [x1 - 4 * r, y1 - 4 * r]]) pen.circle(hx, hy, r, '#ffffff', '#9aa0a8');
      if (w.label) pen.text(x0, y1 + 3.2, w.label, 2.2, 'left', '#6c707a');
      return;
    }
    // Hutschiene / Kabelkanal: Band entlang einer Geraden
    const horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
    const t = w.t || 7;
    const x0 = horiz ? Math.min(ax, bx) : ax - t / 2, x1 = horiz ? Math.max(ax, bx) : ax + t / 2;
    const y0 = horiz ? ay - t / 2 : Math.min(ay, by), y1 = horiz ? ay + t / 2 : Math.max(ay, by);
    const len = horiz ? x1 - x0 : y1 - y0;
    const k = w.k || 0.2;
    if (w.kind === 'rail') {
      pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, '#c3c8cf', isSel ? SEL : '#7d838c', 0.3);
      const e = t * 0.14;
      if (horiz) { pen.line(x0, y0 + e, x1, y0 + e, '#8d939c'); pen.line(x0, y1 - e, x1, y1 - e, '#8d939c'); }
      else { pen.line(x0 + e, y0, x0 + e, y1, '#8d939c'); pen.line(x1 - e, y0, x1 - e, y1, '#8d939c'); }
      // Langlöcher 15 × 5,2 mm im Raster 25 mm
      const sl = 15 * k, sw = 5.2 * k, pitch = 25 * k;
      for (let d = pitch / 2; d + sl / 2 < len; d += pitch) {
        const cx = horiz ? x0 + d : (x0 + x1) / 2, cy = horiz ? (y0 + y1) / 2 : y0 + d;
        const hw = horiz ? sl / 2 : sw / 2, hh = horiz ? sw / 2 : sl / 2;
        pen.poly([cx - hw, cy - hh, cx + hw, cy - hh, cx + hw, cy + hh, cx - hw, cy + hh], true, '#ffffff', '#8d939c', 0.2);
      }
    } else {
      pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, '#a9aeb6', isSel ? SEL : '#6c707a', 0.3);
      const step = 12.5 * k, fin = t * 0.22;
      for (let d = step; d < len; d += step) {
        if (horiz) { pen.line(x0 + d, y0, x0 + d, y0 + fin, '#7d838c'); pen.line(x0 + d, y1, x0 + d, y1 - fin, '#7d838c'); }
        else { pen.line(x0, y0 + d, x0 + fin, y0 + d, '#7d838c'); pen.line(x1, y0 + d, x1 - fin, y0 + d, '#7d838c'); }
      }
      const lab = fillInfo ? `${w.label} – ${fillInfo.n} Leitungen · ${fillInfo.pct} %` : w.label;
      if (lab && len > 30) pen.text((x0 + x1) / 2, (y0 + y1) / 2, lab, Math.min(2.4, t * 0.45), 'center', fillInfo && fillInfo.pct > 70 ? '#d62828' : '#3d424d', 'middle', false, !horiz);
    }
  }

function renderSheetWallsOnly(pen, w) { drawWall(pen, w, true); }

/** Aufbauplan: Bemaßung der Montageplatte, Gehäusemaß und Geräteliste neben der Platte. */
/** Bohrung/Ausschnitt eines Anbaugeräts (mm) – für Bohrplan und Bohrliste */
export function holeOf(type) {
  if (/^cab_door_(btn|btn_red|lamp|sel|key|pot|buzzer|estop)$/.test(type)) return { d: 22.3, txt: 'Ø 22,3' };
  if (type === 'cab_gland_m20') return { d: 20.5, txt: 'Ø 20,5 (M20)' };
  if (type === 'cab_gland_m25') return { d: 25.5, txt: 'Ø 25,5 (M25)' };
  if (type === 'cab_gland_m32') return { d: 32.5, txt: 'Ø 32,5 (M32)' };
  if (type === 'cab_m12') return { d: 16.2, txt: 'Ø 16,2 (M16)' };
  if (type === 'cab_door_tower') return { d: 22.3, txt: 'Ø 22,3 (Sockel)' };
  if (type === 'cab_fan' || type === 'cab_fan_out') return { w: 125, h: 125, txt: '□ 125 × 125' };
  if (type === 'cab_hmi') return { w: 197, h: 141, txt: '□ 197 × 141' };
  if (type === 'cab_door_main' || type === 'cab_main_side') return { d: 22.3, txt: 'Ø 22,3 + 4 × Ø 4,3 (lt. Hersteller)' };
  if (/^cab_(cee|schuko_out|cee_inlet|harting)/.test(type)) return { txt: 'Ausschnitt lt. Hersteller' };
  return null;
}

const LIST_HEADS = ['BMK', 'Menge', 'Benennung', 'Typ / Nr. / Artikel'];
/** Überschriften: Pos. + die vier gespeicherten (listHeads bleibt wie in 5.04, Pos. separat) */
function listHeads(M) { const h = [...LIST_HEADS]; (M.listHeads || []).forEach((x, i) => { if (x) h[i] = x; }); return [M.listPosHead || 'Pos.', ...h]; }
function drawCabExtras(pen, sh, S, cab) {
  const k = cab.k || 0.2;
  const DIM = '#3a5fbf';
  const plates = (sh.walls || []).filter((w) => w.kind === 'plate');
  let right = 0;
  for (const w of plates) {
    const x0 = Math.min(w.pts[0], w.pts[2]), x1 = Math.max(w.pts[0], w.pts[2]), y0 = Math.min(w.pts[1], w.pts[3]), y1 = Math.max(w.pts[1], w.pts[3]);
    right = Math.max(right, x1);
    const W = Math.round((x1 - x0) / k), H = Math.round((y1 - y0) / k);
    // Maßlinien oben und links
    const yd = y0 - 4, xd = x0 - 4;
    pen.line(x0, yd, x1, yd, DIM); pen.line(x0, yd - 1.2, x0, y0 - 0.5, DIM); pen.line(x1, yd - 1.2, x1, y0 - 0.5, DIM);
    for (const [ax, dir] of [[x0, 1], [x1, -1]]) pen.poly([ax, yd, ax + dir * 1.6, yd - 0.55, ax + dir * 1.6, yd + 0.55], true, DIM, null);
    pen.text((x0 + x1) / 2, yd - 0.8, String(W), 2.3, 'center', DIM);
    pen.line(xd, y0, xd, y1, DIM); pen.line(xd - 1.2, y0, x0 - 0.5, y0, DIM); pen.line(xd - 1.2, y1, x0 - 0.5, y1, DIM);
    for (const [ay, dir] of [[y0, 1], [y1, -1]]) pen.poly([xd, ay, xd - 0.55, ay + dir * 1.6, xd + 0.55, ay + dir * 1.6], true, DIM, null);
    pen.text(xd - 0.9, (y0 + y1) / 2, String(H), 2.3, 'center', DIM, 'alphabetic', false, true);
    const hw = Math.round((W + 50) / 50) * 50, hh = Math.round((H + 50) / 50) * 50;
    const fm = sh.meta && sh.meta.mount && sh.meta.mount !== 'plate';
    const bs = baseOf(w);
    pen.text(x0, yd - 4.2, fm ? `${faceName(sh.meta.mount)} ${W} × ${H} mm · Maßstab 1:${Math.round(1 / k)}` : bs !== 'plate' ? `${baseName(bs)} ${W} × ${H} mm (frei, ohne Gehäuse) · Maßstab 1:${Math.round(1 / k)}` : `Montageplatte ${W} × ${H} mm (Gehäuse ${hw} × ${hh} mm) · Maßstab 1:${Math.round(1 / k)}`, 2.6, 'left', DIM, 'alphabetic', true);
  }
  // Bohrplan auf Tür/Wänden: Mittelpunkt, Bohrung, Koordinaten ab linker oberer Ecke
  const holes = [];
  const face = sh.meta && sh.meta.mount && sh.meta.mount !== 'plate';
  if (cab.drill && face && plates[0]) {
    const w = plates[0], x0 = Math.min(w.pts[0], w.pts[2]), y0 = Math.min(w.pts[1], w.pts[3]);
    const RED = '#d6336c';
    for (const p of sh.parts) {
      const hle = holeOf(p.type); if (!hle) continue;
      const r = hle.d ? (hle.d / 2) * k : 0;
      const ext = Math.max(r, ((hle.w || 0) / 2) * k) + 1.4;
      pen.line(p.x - ext, p.y, p.x + ext, p.y, RED); pen.line(p.x, p.y - ext, p.x, p.y + ext, RED);
      if (hle.d) pen.circle(p.x, p.y, r, null, RED);
      if (hle.w) pen.poly([p.x - hle.w / 2 * k, p.y - hle.h / 2 * k, p.x + hle.w / 2 * k, p.y - hle.h / 2 * k, p.x + hle.w / 2 * k, p.y + hle.h / 2 * k, p.x - hle.w / 2 * k, p.y + hle.h / 2 * k], true, null, RED, 0.25);
      const mx = Math.round((p.x - x0) / k), my = Math.round((p.y - y0) / k);
      holes.push({ p, hle, mx, my });
      pen.text(p.x + ext * 0.75, p.y - ext * 0.75, `B${holes.length}`, 2.1, 'left', RED, 'alphabetic', true);
    }
    pen.text(x0, Math.max(...plates.map((q) => Math.max(q.pts[1], q.pts[3]))) + 4, 'Bohrplan: Maße in mm ab linker oberer Ecke (Außenansicht) – siehe Bohrtabelle', 2.2, 'left', RED);
  }
  // Bohrtabelle rechts (unter der Geräteliste)
  if (holes.length) {
    const nDev = cab.list ? sh.parts.filter((p) => getSym(p.type)?.kind === 'cab' && p.ref).length : -2;
    const tx = right + 12, tw = S.w - 10 - tx, rh = 3.2;
    let ty = 22 + (nDev + 2) * 3.4 + 8;
    if (tw > 55) {
      pen.text(tx, ty - 2.5, 'Bohrtabelle (mm)', 2.6, 'left', '#d6336c', 'alphabetic', true);
      const cols = [0, 8, 22, 33, 44];
      ['Nr.', 'BMK', 'x', 'y', 'Bohrung / Ausschnitt'].forEach((h, i) => pen.text(tx + cols[i] + 0.8, ty + 2.3, h, 1.9, 'left', '#d6336c', 'alphabetic', true));
      pen.line(tx, ty + rh, tx + tw, ty + rh, '#d6336c');
      holes.forEach((q, i) => {
        const y = ty + rh * (i + 2) - 0.9;
        if (y > S.h - 42) return;
        [`B${i + 1}`, q.p.ref || '', String(q.mx), String(q.my), q.hle.txt].forEach((t, j) => pen.text(tx + cols[j] + 0.8, y, t, 1.9, 'left', '#3a3f4b'));
      });
    }
  }
  // Geräteliste rechts neben der Platte
  if (!cab.list) return;
  // Zeilen der Geräteliste. Zusammengefasst (Standard): gleiche Klemmen je Leiste und Massenteile wie Endhalter,
  // Abschlussdeckel, Querverbinder als eine Zeile mit Menge und Nummernbereich – sonst jedes Teil einzeln.
  const devs = cabListRows(sh, cab.group !== false);
  const tx = right + 12, tw = S.w - 10 - tx;
  if (!devs.length || tw < 55) return;
  const rh = 3.4, ty0 = 22;
  const maxRows = Math.floor((S.h - 40 - ty0) / rh) - 1;
  const M = sh.meta || {};
  const hit = (x0, y0, x1, y1, k) => { if (cab.hits) cab.hits.push({ x0, y0, x1, y1, ...k }); };
  const title = M.listTitle || `Geräte – ${faceName(M.mount)}${cab.group !== false ? ' (zusammengefasst)' : ''}`;
  pen.text(tx, ty0 - 2.5, title, 2.6, 'left', '#16161a', 'alphabetic', true);
  hit(tx, ty0 - 6, tx + tw, ty0, { kind: 'title', val: title });
  const cp = 8, c1 = 13, cm = 8, c3 = Math.min(30, tw * 0.32);
  const heads = listHeads(M);
  const x1 = tx + cp, x2 = x1 + c1, x3 = x2 + cm, x4 = tx + tw - c3;
  const cols = [[tx, x1], [x1, x2], [x2, x3], [x3, x4], [x4, tx + tw]];
  pen.poly([tx, ty0, tx + tw, ty0, tx + tw, ty0 + rh, tx, ty0 + rh], true, '#f2f3f7', '#b9bfcc', 0.2);
  pen.text(tx + 1, ty0 + 2.4, heads[0], 2, 'left', '#16161a', 'alphabetic', true);
  pen.text(x1 + 1, ty0 + 2.4, heads[1], 2, 'left', '#16161a', 'alphabetic', true);
  pen.text(x3 - 1, ty0 + 2.4, heads[2], 2, 'right', '#16161a', 'alphabetic', true);
  pen.text(x3 + 1, ty0 + 2.4, heads[3], 2, 'left', '#16161a', 'alphabetic', true);
  pen.text(x4 + 1, ty0 + 2.4, heads[4], 2, 'left', '#16161a', 'alphabetic', true);
  cols.forEach(([a, b], ci) => hit(a, ty0, b, ty0 + rh, { kind: 'head', col: ci, val: heads[ci] }));
  const cut = (t, n) => (t.length > n ? t.slice(0, Math.max(1, n - 1)) + '…' : t);
  devs.slice(0, maxRows).forEach((r, i) => {
    const y = ty0 + rh * (i + 1);
    pen.poly([tx, y, tx + tw, y, tx + tw, y + rh, tx, y + rh], true, r.head ? '#f5f6f9' : '#ffffff', '#d5d9e2', 0.15);
    pen.text(tx + 1, y + 2.4, cut(String(r.pos || ''), Math.floor(cp / 1.05)), 1.9, 'left', '#16161a');
    pen.text(x1 + 1, y + 2.4, cut(String(r.ref || (r.wallRow ? '' : '–')), Math.floor(c1 / 1.1)), 2, 'left', '#16161a', 'alphabetic', true);
    pen.text(x3 - 1, y + 2.4, `${r.qty}`, 1.9, 'right', r.qty > 1 ? '#1d3f8f' : '#16161a', 'alphabetic', r.qty > 1);
    pen.text(x3 + 1, y + 2.4, cut(String(r.name), Math.floor((x4 - x3) / 1.05)), 1.9, 'left', '#16161a', 'alphabetic', !!r.head);
    pen.text(x4 + 1, y + 2.4, cut(String(r.typ || ''), Math.floor(c3 / 1.05)), 1.9, 'left', '#555');
    const field = ['pos', 'ref', 'qty', 'name', 'typ'];
    cols.forEach(([a, b], ci) => hit(a, y, b, y + rh, { kind: 'cell', row: r, col: ci, field: field[ci] }));
  });
  if (devs.length > maxRows) pen.text(tx, ty0 + rh * (maxRows + 1) + 2.6, `… und ${devs.length - maxRows} weitere`, 1.9, 'left', '#555');
}

/** Massenteile: Endhalter, Abschlussdeckel, Trennplatten, Querverbinder, Markierer … (keine Klemmen, keine Gruppenschilder) */
export function isMassPart(p, sy = getSym(p.type)) {
  if (!sy || sy.sign || isTerm(p, sy)) return false;
  return !!sy.overlay || /Abschluss|Endhalter|Brücken|Beschriftung|Phasenschienen|Erden/.test(sy.sub || '') || /^cab_(term_end|holder|term_bridge)$/.test(p.type);
}
/** Nummern als Bereiche: 1–5, 7, 9–10 */
function numRanges(nums) {
  const v = [...new Set(nums)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < v.length; i++) { let j = i; while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++; out.push(j > i ? `${v[i]}–${v[j]}` : `${v[i]}`); i = j; }
  return out.join(', ');
}
/** Stabiler Schlüssel einer Listenzeile (für die eigene Reihenfolge) */
function listKey(r) { return r.extra != null ? 'x' + r.extra : `${r.head ? 'h' : 'p'}${(r.parts && r.parts[0] && r.parts[0].id) || r.ref}`; }
const byRef = (a, b) => (a.ref || '~').localeCompare(b.ref || '~', 'de', { numeric: true }) || (b.head ? 1 : 0) - (a.head ? 1 : 0) || (a.n || 0) - (b.n || 0);
/** Zeilen der Geräteliste (auch für die Stückliste nutzbar) */
export function cabListRows(sh, group = true) {
  const TL = termLayout(sh.parts), rows = [];
  const cabParts = sh.parts.filter((p) => getSym(p.type)?.kind === 'cab');
  const stripOf = (p) => { const sc = TL.sections.find((x) => x.terms.includes(p)); return (sc && sc.name) || p.ref || ''; };
  for (const p of cabParts) {
    const sy = getSym(p.type);
    if (isTerm(p, sy) || isMassPart(p, sy)) continue;
    if (!p.ref && !sy.sign) continue;
    rows.push({ pos: p.pos || '', ref: p.ref || '', qty: p.qty || 1, name: p.desc || sy.name, typ: p.note || p.val || '', parts: [p] });
  }
  const terms = cabParts.filter((p) => isTerm(p)), mass = cabParts.filter((p) => isMassPart(p));
  if (!group) {
    for (const p of terms) rows.push({ ref: `${stripOf(p)}:${TL.num.get(p.id) || '?'}`, qty: 1, name: p.desc || getSym(p.type).name, typ: p.note || p.val || '', n: +TL.num.get(p.id) || 0, parts: [p], strip: true });
    for (const p of mass) rows.push({ ref: p.ref || '', qty: p.qty || 1, name: p.desc || getSym(p.type).name, typ: p.note || p.val || '', parts: [p] });
  } else {
    // Klemmen: je Leiste eine Kopfzeile mit Gesamtzahl, darunter gleiche Klemmen zusammengefasst mit Nummernbereich
    const strips = new Map();
    for (const p of terms) {
      const st = stripOf(p);
      if (!strips.has(st)) strips.set(st, new Map());
      const g = strips.get(st), k = `${p.type}|${p.val || ''}|${p.note || ''}|${p.desc || ''}`;
      if (!g.has(k)) g.set(k, { p, nums: [], n: 0, parts: [] });
      const e = g.get(k); e.n++; e.parts.push(p); const nn = +TL.num.get(p.id); if (!isNaN(nn)) e.nums.push(nn);
    }
    for (const [st, g] of strips) {
      const all = [...g.values()], total = all.reduce((a, e) => a + e.n, 0), nums = all.flatMap((e) => e.nums);
      if (g.size > 1) rows.push({ ref: st, qty: total, name: ((sh.meta && sh.meta.headNames) || {})[st] || `Klemmleiste ${st} gesamt`, typ: nums.length ? `Nr. ${numRanges(nums)}` : '', head: true, parts: all.flatMap((e) => e.parts), strip: true });
      for (const e of all.sort((a, b) => Math.min(...a.nums) - Math.min(...b.nums))) rows.push({ ref: st, qty: e.n, name: e.p.desc || getSym(e.p.type).name, typ: e.p.note || [e.nums.length ? `Nr. ${numRanges(e.nums)}` : '', e.p.val || ''].filter(Boolean).join(' · '), parts: e.parts, strip: true });
    }
    const mg = new Map();
    for (const p of mass) { const k = `${p.type}|${p.val || ''}|${p.desc || ''}|${p.note || ''}`; if (!mg.has(k)) mg.set(k, { p, n: 0, refs: new Set(), parts: [] }); const e = mg.get(k); e.n++; e.parts.push(p); if (p.ref) e.refs.add(p.ref); }
    for (const e of mg.values()) rows.push({ ref: [...e.refs].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).join(', '), qty: e.n, name: e.p.desc || getSym(e.p.type).name, typ: e.p.note || e.p.val || '', parts: e.parts, mass: true });
  }
  for (const r of rows) if (r.pos == null) { const ps = [...new Set((r.parts || []).map((q) => q.pos || ''))]; r.pos = ps.length === 1 ? ps[0] : ''; }
  const extra = ((sh.meta && sh.meta.listExtra) || []).map((r, i) => ({ pos: r.pos || '', ref: r.ref || '', qty: r.qty || '', name: r.name || '', typ: r.typ || '', extra: i }));
  // immer zuerst: Montageplatte (mit Maßen), Hutschienen, Verdrahtungskanal
  const fixed = [];
  const walls = sh.walls || [];
  for (const w of walls.filter((x) => x.kind === 'plate')) {
    const b = wallBox(w), k = w.k || 0.2, bs = w.face ? 'plate' : baseOf(w);
    const nm = sh.meta && sh.meta.mount && sh.meta.mount !== 'plate' ? faceName(sh.meta.mount) : bs === 'plate' ? 'Montageplatte' : baseName(bs);
    fixed.push({ pos: wallPos(w), ref: '', qty: 1, name: w.desc || nm, typ: w.note || `${Math.round((b.x1 - b.x0) / k)} × ${Math.round((b.y1 - b.y0) / k)} mm`, walls: [w], wallRow: true });
  }
  const lens = (ws) => { const L = ws.map((w) => wallMm(w).len); return L.length > 1 ? `${L.join(' + ')} = ${L.reduce((a, b) => a + b, 0)} mm` : `${L[0]} mm`; };
  const rails = walls.filter((x) => x.kind === 'rail');
  if (rails.length) { const wid = wallMm(rails[0]).wid; fixed.push({ pos: wallPos(rails[0]), ref: '', qty: rails.length, name: rails[0].desc || `Hutschiene TS${wid >= 30 ? 35 : 15}`, typ: rails[0].note || lens(rails), walls: rails, wallRow: true }); }
  const ducts = walls.filter((x) => x.kind === 'duct');
  if (ducts.length) { const m = wallMm(ducts[0]); fixed.push({ pos: wallPos(ducts[0]), ref: '', qty: ducts.length, name: ducts[0].desc || 'Verdrahtungskanal', typ: ducts[0].note || `${m.wid} × ${m.h} mm · ${lens(ducts)}`, walls: ducts, wallRow: true }); }
  const order = sh.meta && sh.meta.listOrder;
  if (order && order.length) {
    // eigene Reihenfolge (in der Tabelle verschoben); neue Teile kommen sortiert ans Ende
    const pos = new Map(order.map((k, i) => [k, i]));
    const all = rows.sort(byRef).concat(extra);
    return fixed.concat(all.map((r, i) => [r, pos.has(listKey(r)) ? pos.get(listKey(r)) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]));
  }
  return fixed.concat(rows.sort((a, b) => (a.ref || '~').localeCompare(b.ref || '~', 'de', { numeric: true }) || (b.head ? 1 : 0) - (a.head ? 1 : 0) || (a.n || 0) - (b.n || 0)).concat(extra));
}

/** Gerouteten Schrankverdrahtung zeichnen. */
export function drawCabWires(pen, W, opt = {}) {
  for (const w of W.wires) {
    if (opt.only && opt.only !== w.id) continue;
    pen.poly(w.pts, false, null, opt.mono ? '#d62828' : w.color, opt.hl === w.id ? 0.7 : 0.25);
  }
}

/** Leitung → Netzname (über Anschlüsse an Enden/Knicken, dann über berührende Leitungen) */
export function wireNets(sh, idx, A) {
  const at = new Map();
  for (const n of A.nets) for (const q of n.pins) if (q.s === idx) at.set(`${Math.round(q.pin.x * 100)},${Math.round(q.pin.y * 100)}`, n.name);
  const wn = new Map();
  for (const w of sh.wires) for (let i = 0; i < w.pts.length; i += 2) { const k = `${Math.round(w.pts[i] * 100)},${Math.round(w.pts[i + 1] * 100)}`; if (at.has(k)) { wn.set(w.id, at.get(k)); break; } }
  for (let pass = 0; pass < 6; pass++) for (const w of sh.wires) {
    if (wn.has(w.id)) continue;
    for (const v of sh.wires) {
      if (!wn.has(v.id)) continue;
      const touch = w.pts.some((_, i) => i % 2 === 0 && v.pts.some((__, j) => j % 2 === 0 && Math.abs(w.pts[i] - v.pts[j]) < 0.01 && Math.abs(w.pts[i + 1] - v.pts[j + 1]) < 0.01));
      if (touch) { wn.set(w.id, wn.get(v.id)); break; }
    }
  }
  return wn;
}

function drawNetNumbers(pen, sh, idx, A) {
  const wn = wireNets(sh, idx, A);
  const done = new Set();
  // je Netz die längste Leitung beschriften
  const best = new Map();
  for (const w of sh.wires) {
    const n = wn.get(w.id); if (!n) continue;
    let L = 0, seg = null;
    for (let i = 0; i + 3 < w.pts.length; i += 2) { const l = Math.hypot(w.pts[i + 2] - w.pts[i], w.pts[i + 3] - w.pts[i + 1]); if (l > L) { L = l; seg = i; } }
    if (seg != null && (!best.has(n) || best.get(n).L < L)) best.set(n, { w, seg, L });
  }
  for (const [n, { w, seg, L }] of best) {
    if (L < 6 || done.has(n)) continue;
    done.add(n);
    const x = (w.pts[seg] + w.pts[seg + 2]) / 2, y = (w.pts[seg + 1] + w.pts[seg + 3]) / 2;
    const vert = Math.abs(w.pts[seg] - w.pts[seg + 2]) < 0.01;
    const tw = n.length * 1.3 + 1.2;
    if (vert) { pen.poly([x + 0.6, y - 1.3, x + 0.6 + tw, y - 1.3, x + 0.6 + tw, y + 1.1, x + 0.6, y + 1.1], true, '#ffffff', null); pen.text(x + 1.1, y + 0.6, n, 1.9, 'left', '#1f5eff'); }
    else { pen.poly([x - tw / 2, y - 2.9, x + tw / 2, y - 2.9, x + tw / 2, y - 0.6, x - tw / 2, y - 0.6], true, '#ffffff', null); pen.text(x, y - 1.1, n, 1.9, 'center', '#1f5eff'); }
  }
}

// ---------------------------------------------------------------- Aufbauplan: Positionsnummern & BMK-Beschriftung
/** Feste Positionen: 1 Montageplatte, 2 Hutschienen, 3 Verdrahtungskanal (änderbar) */
export const POS_DEF = { plate: '1', rail: '2', duct: '3' };
export function wallPos(w) { return w.pos != null ? String(w.pos) : POS_DEF[w.kind] || ''; }
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
/** Beschriftungen, die man im Aufbauplan frei verschieben kann: Positionsnummern (mit Hinweislinie) und BMK über dem Gerät */
export function cabLabels(sh, cab) {
  const out = [];
  if (cab.pos !== false) for (const w of sh.walls || []) {
    if (!['plate', 'rail', 'duct'].includes(w.kind)) continue;
    const t = wallPos(w); if (!t || w.posHide) continue;
    const b = wallBox(w);
    const horiz = w.kind === 'plate' || (b.x1 - b.x0) >= (b.y1 - b.y0);
    const base = w.kind === 'plate' ? [b.x1, b.y0] : horiz ? [b.x1, b.y0] : [b.x1, b.y1];
    const def = w.kind === 'plate' ? [-6, -2.5] : horiz ? [-5, -2.6] : [2.5, -3];
    const o = w.posOff || def;
    out.push({ key: 'posOff', obj: w, wall: true, kind: 'pos', text: t, x: base[0] + o[0], y: base[1] + o[1], o, box: b, size: 2.4 });
  }
  const seenT = new Set();
  for (const p of sh.parts) {
    const sy = getSym(p.type);
    if (!sy || sy.kind !== 'cab') continue;
    const b = partBox(p), box = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
    const cx = (b.x0 + b.x1) / 2;
    const tk = isTerm(p, sy) ? `${p.ref}|${p.pos}` : null; // Klemmleiste: Position nur einmal
    if (tk && seenT.has(tk)) continue;
    if (tk) seenT.add(tk);
    if (cab.pos !== false && p.pos && !p.posHide) { const o = p.posOff || [Math.max(2.5, (b.x1 - b.x0) / 2 - 1.5), -6.5]; out.push({ key: 'posOff', obj: p, kind: 'pos', text: String(p.pos), x: cx + o[0], y: b.y0 + o[1], o, box, size: 2.4 }); }
    const narrow = sy.din && (b.x1 - b.x0) / (p.k || 0.2) < 12; // schmale Geräte: BMK bleibt senkrecht über dem Gerät
    if (cab.refTop && p.ref && !sy.sign && !isTerm(p, sy) && !p.rot && !narrow) {
      const o = p.refOff || [0, -1.2];
      out.push({ key: 'refOff', obj: p, kind: 'ref', text: p.ref, x: cx + o[0], y: b.y0 + o[1], o, box, size: 2.3 });
    }
  }
  return out;
}
function drawCabLabels(pen, sh, cab, sel) {
  const L = cabLabels(sh, cab);
  for (const l of L) {
    const isSel = sel && (l.obj.id && ((sel.parts && sel.parts.has(l.obj.id)) || (sel.walls && sel.walls.has(l.obj.id))));
    const c = isSel ? SEL : '#16161a';
    const w = l.text.length * l.size * 0.56;
    if (l.kind === 'pos') {
      // Hinweislinie vom Text zum nächsten Punkt des Bauteils
      const b = l.box, ax = clampN(l.x, b.x0, b.x1), ay = clampN(l.y, b.y0, b.y1);
      const inside = l.x > b.x0 && l.x < b.x1 && l.y > b.y0 && l.y < b.y1;
      const sx = l.x, sy = l.y + 0.7;
      if (!inside && Math.hypot(ax - sx, ay - sy) > 1.2) pen.line(sx, sy, ax, ay, c);
    }
    // weißer Grund, damit die Beschriftung auch über Kanal und Schiene lesbar bleibt
    pen.poly([l.x - w / 2 - 0.4, l.y - l.size * 0.82, l.x + w / 2 + 0.4, l.y - l.size * 0.82, l.x + w / 2 + 0.4, l.y + 0.5, l.x - w / 2 - 0.4, l.y + 0.5], true, '#ffffff', null);
    if (l.kind === 'pos') {
      const sy = l.y + 0.7, b = l.box;
      if (!(l.x > b.x0 && l.x < b.x1 && l.y > b.y0 && l.y < b.y1)) pen.line(l.x - w / 2, sy, l.x + w / 2, sy, c);
      pen.text(l.x, l.y, l.text, l.size, 'center', c);
    } else pen.text(l.x, l.y, l.text, l.size, 'center', c, 'alphabetic', true);
    if (cab.lhits) cab.lhits.push({ ...l, x0: l.x - w / 2 - 1, x1: l.x + w / 2 + 1, y0: l.y - l.size - 0.8, y1: l.y + 1.2 });
  }
}

export function renderSheet(pen, sheets, idx, A, meta = {}, opt = {}) {
  const sh = sheets[idx];
  const S = SHEET_SIZES[sh.size] || SHEET_SIZES.A4;
  const { sel, hover } = opt;
  // Rahmen mit Spalteneinteilung
  const x0 = 10, y0 = 5, x1 = S.w - 5, y1 = S.h - 5, cw = (x1 - x0) / S.cols;
  pen.poly([x0, y0, x1, y0, x1, y1, x0, y1], true, null, FRAME, 0.5);
  pen.line(x0, y0 + 5, x1, y0 + 5, FRAME);
  for (let c = 0; c < S.cols; c++) {
    if (c) pen.line(x0 + c * cw, y0, x0 + c * cw, y0 + 5, FRAME);
    pen.text(x0 + c * cw + cw / 2, y0 + 3.7, String(c + 1), 3, 'center', FRAME);
  }
  // Zeileneinteilung links und rechts (A, B, C …) – Koordinatensystem nach DIN EN 61082
  const ry0 = y0 + 5, rh = (y1 - ry0) / S.rows;
  pen.line(x0 + 5, ry0, x0 + 5, y1, FRAME);
  pen.line(x1 - 5, ry0, x1 - 5, y1 - 22, FRAME);
  for (let r = 0; r < S.rows; r++) {
    const yy = ry0 + r * rh;
    if (r) { pen.line(x0, yy, x0 + 5, yy, FRAME); if (yy < y1 - 22) pen.line(x1 - 5, yy, x1, yy, FRAME); }
    const L = String.fromCharCode(65 + r);
    pen.text(x0 + 2.5, yy + rh / 2 + 1.1, L, 3, 'center', FRAME);
    if (yy + rh / 2 < y1 - 24) pen.text(x1 - 2.5, yy + rh / 2 + 1.1, L, 3, 'center', FRAME);
  }
  // Schriftfeld
  const tw = 130, th = 22, tx = x1 - tw, ty = y1 - th;
  pen.poly([tx, ty, x1, ty, x1, y1, tx, y1], true, '#ffffff', FRAME, 0.5);
  pen.line(tx + 80, ty, tx + 80, y1, FRAME);
  pen.line(tx, ty + 11, x1, ty + 11, FRAME);
  pen.line(tx + 80, ty + 5.5, x1, ty + 5.5, FRAME);
  pen.line(tx + 80, ty + 16.5, x1, ty + 16.5, FRAME);
  const lab = (x, y, t) => pen.text(x, y, t, 1.8, 'left', '#6c6c75');
  lab(tx + 1.5, ty + 2.6, 'Projekt'); pen.text(tx + 1.5, ty + 8.8, meta.project || '', 3.6, 'left', INK, 'alphabetic', true);
  lab(tx + 1.5, ty + 13.6, 'Blatt / Funktion'); pen.text(tx + 1.5, ty + 19.6, sh.meta.title || '', 3.6, 'left', INK, 'alphabetic', true);
  lab(tx + 81.5, ty + 2.2, 'Zeichner'); pen.text(tx + 81.5, ty + 4.8, meta.author || '', 2.4, 'left', INK);
  lab(tx + 81.5, ty + 7.7, 'Datum'); pen.text(tx + 81.5, ty + 10.3, sh.meta.date || '', 2.4, 'left', INK);
  lab(tx + 81.5, ty + 13.2, 'Firma / Schule'); pen.text(tx + 81.5, ty + 15.8, meta.company || '', 2.4, 'left', INK);
  lab(tx + 81.5, ty + 18.7, 'Blatt'); pen.text(tx + 81.5, ty + 21.3, `${idx + 1} von ${sheets.length}${sh.meta.rev ? '   Rev. ' + sh.meta.rev : ''}${sh.meta.scale ? '   M ' + sh.meta.scale : ''}`, 2.4, 'left', INK);

  // Wände (Installationsplan)
  const order = { plate: 0, duct: 1, rail: 2 };
  for (const w of [...(sh.walls || [])].sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3))) drawWall(pen, w, sel && sel.walls && sel.walls.has(w.id), opt.cabW && opt.cabW.fill.get(w.id));
  if (opt.cab) drawCabExtras(pen, sh, S, opt.cab);

  // Leitungen
  for (const w of sh.wires) {
    const c = sel && sel.wires.has(w.id) ? SEL : INK;
    pen.poly(w.pts, false, null, c);
    // Aderzahl (Schrägstriche) und Leitungsbezeichnung am längsten Abschnitt
    if (w.n || w.label) {
      let best = 0, bl = -1;
      for (let i = 0; i + 2 < w.pts.length; i += 2) { const l = Math.hypot(w.pts[i + 2] - w.pts[i], w.pts[i + 3] - w.pts[i + 1]); if (l > bl) { bl = l; best = i; } }
      const ax = w.pts[best], ay = w.pts[best + 1], bx = w.pts[best + 2], by = w.pts[best + 3];
      const mx = (ax + bx) / 2, my = (ay + by) / 2, horiz = Math.abs(ay - by) < 0.01;
      const n = Math.min(w.n || 0, 7);
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * 1.4;
        if (horiz) pen.line(mx + o - 0.9, my + 1.6, mx + o + 0.9, my - 1.6, c);
        else pen.line(mx - 1.6, my + o + 0.9, mx + 1.6, my + o - 0.9, c);
      }
      if (w.label) pen.text(horiz ? mx : mx + 2.4, horiz ? my - 2.6 : my + 1, w.label, 2.2, horiz ? 'center' : 'left', c);
    }
  }
  for (const [x, y] of A.junctions[idx] || []) pen.circle(x, y, 0.75, INK, null);

  // Bauteile
  const TL = sh.parts.some((q) => getSym(q.type)?.kind === 'cab') ? termLayout(sh.parts) : null;
  for (const part of sh.parts) {
    const sym = getSym(part.type);
    if (!sym) continue;
    const isSel = sel && sel.parts.has(part.id);
    const c = isSel ? SEL : INK;
    drawSymbol(pen, part, c);
    const box = partBox(part);
    if (sym.kind === 'net') {
      const pins = partPins(part);
      const right = (part.rot || 0) % 4 !== 2;
      pen.text(pins[0].x + (right ? 1.6 : -1.6), pins[0].y - 1, part.ref || '?', 3, right ? 'left' : 'right', c, 'alphabetic', true);
      continue;
    }
    if (opt.edit && part.lock) {
      // kleines Schloss
      const lx = box.x1 + 0.5, ly = box.y0 - 0.5;
      pen.poly([lx - 1.2, ly, lx + 1.2, ly, lx + 1.2, ly + 1.8, lx - 1.2, ly + 1.8], true, '#9a9aa3', null);
      pen.poly([lx - 0.75, ly, lx - 0.75, ly - 0.9, lx + 0.75, ly - 0.9, lx + 0.75, ly], false, null, '#9a9aa3');
    }
    if (sym.kind === 'gnd' || sym.kind === 'deco') continue;
    if (sym.kind === 'cab' && TL && (sym.sign || isTerm(part, sym))) {
      // Klemmen: Nummer auf dem Markierer · Gruppenschild: Text im Schild
      const bw = box.x1 - box.x0, cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      const tc = isSel ? SEL : '#16161a';
      if (sym.sign) {
        const t = part.ref || part.val || '';
        if (t) pen.text(cx + 0.35, cy - 1.2, t, Math.min(1.9, Math.max(0.8, bw * 0.62)), 'center', tc, 'middle', true, true);
      } else {
        const n = TL.num.get(part.id) || '';
        const k = part.k || 0.2, mid = xf(part, 0, 0);
        if (n) pen.text(mid[0], mid[1], n, Math.min(n.length > 2 ? 1.4 : 1.8, Math.max(0.7, bw * (n.length > 2 ? 0.9 : 0.6) / Math.max(1, n.length * 0.62))), 'center', tc, 'middle', true, n.length > 2);
        void k;
      }
      continue;
    }
    if (sym.kind === 'cab' && sym.labY != null && !part.rot) {
      // Reiheneinbaugeräte: BMK im Schildfeld oben, Bemessungswert (z. B. C16) unter dem Kipphebel
      const k = part.k || 0.2, bw = box.x1 - box.x0;
      const tc = isSel ? SEL : '#16161a';
      if (part.ref && !(opt.cab && opt.cab.refTop && !(sym.din && bw / k < 12))) { const [lx, ly] = xf(part, 0, sym.labY); pen.text(lx, ly, part.ref, Math.min(2.4, 8.4 * k * 1.1, (bw - 1.2 * k) / Math.max(1, part.ref.length * 0.62)), 'center', tc, 'middle', true); }
      if (part.val) { const [vx, vy] = xf(part, 0, 15.5); pen.text(vx, vy, part.val, Math.min(1.7, (bw - 1.6 * k) / Math.max(1, part.val.length * 0.58)), 'center', isSel ? SEL : '#3d424d', 'middle', true); }
      continue;
    }
    if (sym.kind === 'cab') {
      const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
      const narrow = bw < bh * 0.45;
      const fs = Math.max(0.9, Math.min(3, (narrow ? bh : bw) * 0.09, (narrow ? bw : bh) * 0.45));
      const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      const dark = ['#3b4048', '#2f333a', '#1f2329', '#2f8a46', '#1d4fa0'].includes(sym.ops[0][5]);
      const tc = isSel ? SEL : dark ? '#ffffff' : '#16161a';
      if (sym.din && bw / (part.k || 0.2) < 12) {
        // schmale Hutschienengeräte: BMK senkrecht über dem Gerät (wie im Aufbauplan üblich)
        if (part.ref) pen.text(cx + 0.6, box.y0 - 0.8, part.ref, Math.min(1.9, Math.max(1, bw * 0.55)), 'left', isSel ? SEL : '#16161a', 'alphabetic', true, true);
      } else {
        if (part.ref && !(opt.cab && opt.cab.refTop && !part.rot)) pen.text(cx, cy - (narrow ? 0 : fs * 0.3), part.ref, fs, 'center', tc, 'middle', true, narrow);
        if (part.val && !narrow && bh > fs * 4) pen.text(cx, cy + fs * 1.1, part.val, fs * 0.75, 'center', tc, 'middle');
      }
      continue;
    }
    if (String(sym.cat).startsWith('Installation') && !part.showRef) {
      if (part.val) pen.text(box.x1 + 1, box.y0 - 0.6, part.val, 2.2, 'left', c);
      continue;
    }
    const vert = isVertical(part);
    const lines = [];
    if (part.ref && !part.noLabel) lines.push([part.ref, true]);
    if (part.val && !part.noLabel) lines.push([part.val, false]);
    const xr = A.xref.get(part.id);
    if (xr) lines.push([`/${xr}`, false]);
    if (vert) {
      let y = (box.y0 + box.y1) / 2 - (lines.length - 1) * 1.7 + 1;
      for (const [t, b] of lines) { pen.text(box.x0 - 1.8, y, t, b ? 3 : 2.5, 'right', c, 'alphabetic', b); y += 3.4; }
    } else {
      let y = box.y0 - 1.6 - (lines.length - 1) * 3.2;
      for (const [t, b] of lines) { pen.text((box.x0 + box.x1) / 2, y, t, b ? 3 : 2.5, 'center', c, 'alphabetic', b); y += 3.2; }
    }
    // Anschlussbezeichnungen (Kontakte, Spulen)
    const pl = A.pinLabels.get(part.id);
    if (pl) {
      partPins(part).forEach((pin, i) => {
        if (!pl[i]) return;
        const up = pin.y < part.y;
        pen.text(pin.x + 1, pin.y + (up ? 3 : -1.2), pl[i], 1.9, 'left', '#6c6c75');
      });
    }
    // Kontaktspiegel unter der Spule
    const m = A.mirror.get(part.id);
    if (m) {
      let y = box.y1 + 4 + (vert ? 4 : 0);
      const x = vert ? box.x0 - 1.8 - 18 : box.x0;
      for (const e of [...m].sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0))) {
        // Kontaktspiegel mit kleinen Schaltzeichen (Schließer / Öffner / Wechsler), Nummern und Fundstelle
        const G = '#4b4b55', gx = x + 0.6, gy = y - 0.9, h = 1.1;
        pen.line(gx, gy - h, gx, gy - h * 0.45, G); pen.line(gx, gy + h, gx, gy + h * 0.45, G);
        if (e.kind === 'nc') { pen.line(gx, gy - h * 0.45, gx + 0.8, gy - h * 0.45, G); pen.line(gx, gy + h * 0.45, gx + 1, gy - h * 0.6, G); }
        else if (e.kind === 'co') { pen.line(gx + 1.1, gy - h, gx + 1.1, gy - h * 0.45, G); pen.line(gx, gy + h * 0.45, gx + 1.1, gy - h * 0.55, G); }
        else pen.line(gx, gy + h * 0.45, gx - 0.9, gy - h * 0.55, G);
        pen.text(x + 2.6, y, `${e.label}  /${e.loc}`, 2.2, 'left', G);
        y += 2.8;
      }
    }
  }
  // Klemmleisten-Abschnitte: Klammer über den Klemmen mit Gruppenname (vom Gruppenschild bzw. Leisten-BMK)
  const rowTop = new Map(), rowEnd = new Map();
  if (TL) for (const sc of TL.sections) { const r = Math.round(sc.row * 2); rowTop.set(r, Math.min(rowTop.get(r) ?? Infinity, sc.y0)); }
  if (TL) for (const sc of TL.sections) {
    if (!sc.terms.length && !sc.sign) continue;
    if (!sc.name) continue;
    const r = Math.round(sc.row * 2), y = rowTop.get(r) - 1.4, x0 = sc.sign ? (partBox(sc.sign).x0 + partBox(sc.sign).x1) / 2 : sc.x0 + 0.3, x1 = sc.x1 - 0.3;
    const BR = sc.sign ? '#3a5fbf' : '#8a90a0';
    if (x1 > x0 + 0.5) { pen.line(x0, y, x1, y, BR); pen.line(x0, y, x0, y + 0.9, BR); pen.line(x1, y, x1, y + 0.9, BR); }
    const nums = sc.terms.map((q) => TL.num.get(q.id)).filter(Boolean);
    const rng = nums.length ? ` (${nums[0]}${nums.length > 1 ? '–' + nums[nums.length - 1] : ''})` : '';
    // Beschriftungen nebeneinanderliegender Abschnitte nicht übereinander schreiben: bei Bedarf eine Zeile höher
    const lab = `${sc.name}${sc.sub ? ' · ' + sc.sub : ''}${rng}`, fs = sc.sign ? 2.1 : 1.8, tw = lab.length * fs * 0.56;
    const used = rowEnd.get(r) || [];
    let lvl = 0; while (used.some(([a, b2, l]) => l === lvl && x0 < b2 + 0.8 && a < x0 + tw)) lvl++;
    used.push([x0, x0 + tw, lvl]); rowEnd.set(r, used);
    if (lvl) pen.line(x0, y, x0, y - 0.7 - lvl * 2.7 + 0.6, sc.sign ? '#3a5fbf' : '#8a90a0');
    pen.text(x0, y - 0.7 - lvl * 2.7, lab, fs, 'left', sc.sign ? '#1d3f8f' : '#5a6170', 'alphabetic', !!sc.sign);
  }
  if (opt.cab) drawCabLabels(pen, sh, opt.cab, sel);
  // Verbindungsnummern (Netz-/Potentialname) an den Leitungen
  if (opt.netNums && sh.wires.length && A) drawNetNumbers(pen, sh, idx, A);
  // Texte
  for (const t of sh.texts) {
    const c = sel && sel.texts.has(t.id) ? SEL : INK;
    String(t.text).split('\n').forEach((ln, i) => pen.text(t.x, t.y + i * t.size * 1.25, ln, t.size, 'left', c));
  }
  for (const k of sh.ink || []) {
    const c = sel && sel.ink && sel.ink.has(k.id) ? SEL : k.c || '#1f5eff';
    if (k.pts.length === 2) pen.circle(k.pts[0], k.pts[1], (k.w || 0.5) / 2, c, null);
    else pen.poly(k.pts, false, null, c, k.w || 0.5);
  }
  if (hover) pen.circle(hover[0], hover[1], 1.3, null, SEL);
}

/** Position des Schriftfelds (zum Antippen). */
export function titleRect(sh) {
  const S = SHEET_SIZES[sh.size] || SHEET_SIZES.A4;
  return { x0: S.w - 5 - 130, y0: S.h - 5 - 22, x1: S.w - 5, y1: S.h - 5 };
}

// ---------------------------------------------------------------- Editor
export class SchematicEditor {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('schematic');
    this.isOpen = false;
    this.view = { x: 0, y: 0, s: 3 };
    this.tool = 'select';
    this.sel = { parts: new Set(), wires: new Set(), texts: new Set() };
    this.hist = [];
    this.redoStack = [];
    this.pointers = new Map();
    this.clip = null;
    this.saveSoon = debounce(() => this.save(), 600);
    this.build();
    window.addEventListener('resize', () => { if (this.isOpen) this.resize(); });
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.isOpen) this.saveSoon.flush(); });
  }

  // ------------------------------------------------------------ Aufbau
  build() {
    const r = this.root;
    r.innerHTML = `
      <canvas class="sch-canvas"></canvas>
      <div class="sch-empty glass" hidden><b>Leerer Anlagenplan</b><span>Bauteile aus der Bibliothek setzen – Förderer, Kurven, Drehtische und Behälter docken automatisch in Flussrichtung an.</span><button class="btn primary sm" data-a="plantex">Beispielanlage einfügen</button><button class="btn sm" data-a="plantwiz">Linien-Assistent</button></div>
      <aside class="sch-lib glass" hidden>
        <div class="side-head"><span class="side-title">Bauteile</span><button class="ib sm" data-a="closelib" aria-label="Schließen">${icon('x')}</button></div>
        <label class="search sch-search">${icon('search')}<input type="search" placeholder="Suchen, z. B. Schütz" autocomplete="off"></label>
        <div class="sch-lib-list"></div>
      </aside>
      <div class="ed-top">
        <div class="ed-bars">
          <div class="float-bar glass ed-left">
            <button class="ib" data-a="back" title="Zur Bibliothek" aria-label="Zur Bibliothek">${icon('back')}</button>
            <button class="ib" data-a="lib" title="Bauteile" aria-label="Bauteile">${icon('grid')}</button>
            <div class="ed-titles">
              <button class="ed-title" data-a="rename"><span class="t"></span><span class="save-state"></span></button>
              <button class="chapter-chip" data-a="sheets"><span class="dot"></span><span class="cn"></span>${icon('chevronDown')}</button>
            </div>
          </div>
          <div class="float-bar glass ed-tools" role="toolbar"></div>
          <div class="float-bar glass ed-right">
            <button class="ib" data-a="undo" title="Rückgängig">${icon('undo')}</button>
            <button class="ib" data-a="redo" title="Wiederholen">${icon('redo')}</button>
            <button class="ib" data-a="more" title="Mehr: Exportieren, Ansicht, Einstellungen" aria-label="Mehr">${icon('more')}</button>
          </div>
        </div>
        <div class="ed-ctx"><div class="float-bar glass ctx-inner"></div></div>
      </div>
      <button class="pg-ind glass" data-a="sheets"></button>`;
    this.toolsEl = r.querySelector('.ed-tools');
    this.canvas = r.querySelector('.sch-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.ctxInner = r.querySelector('.ctx-inner');
    this.lib = r.querySelector('.sch-lib');
    this.libList = r.querySelector('.sch-lib-list');
    this.pgInd = r.querySelector('.pg-ind');
    r.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a],[data-tool]');
      if (!b || !r.contains(b)) return;
      if (b.dataset.tool) { this.setTool(b.dataset.tool); return; }
      this.action(b.dataset.a, b);
    });
    r.querySelector('.sch-search input').addEventListener('input', (e) => this.fillLib(e.target.value));
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', (e) => this.onUp(e, true));
    c.addEventListener('pointerleave', () => { this.hover = null; this.ghostAt = this.tool === 'place' ? this.ghostAt : null; this.draw(); });
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    const stop = (e) => e.preventDefault();
    c.addEventListener('touchstart', stop, { passive: false });
    c.addEventListener('touchmove', stop, { passive: false });
    c.addEventListener('contextmenu', stop);
    this.fillLib('');
  }

  buildTools() {
    const inst = this.kind === 'install';
    const cabm = this.kind === 'cabinet';
    if (this.kind === 'plant') {
      const T = (k, ic, t) => `<button class="tb" data-tool="${k}" title="${t}" aria-label="${t}">${icon(ic)}</button>`;
      const A = (k, ic, t) => `<button class="tb" data-a="${k}" title="${t}" aria-label="${t}">${icon(ic)}</button>`;
      this.toolsEl.innerHTML = [T('select', 'cursor', 'Auswählen & verschieben (V)'), T('lasso', 'lasso', 'Lasso-Auswahl (L)'), T('wall', 'layout', 'Hallenwand / Linie zeichnen'),
        T('draw', 'pen', 'Stift – frei zeichnen, Radierer in der Leiste darunter (P)'), T('text', 'text', 'Text (T)'), '<span class="tb-sep"></span>',
        A('fup', 'network', 'FUP-Steuerung (Funktionsplan): Bedienpult, Sensoren, Endlagenschalter mit Band, Schieber, Bohrer koppeln'),
        A('view3d', 'cube', '3D-Ansicht & Simulation der Anlage')].join('');
      return;
    }
    const T = (k, ic, t) => `<button class="tb" data-tool="${k}" title="${t}" aria-label="${t}">${icon(ic)}</button>`;
    const A = (k, ic, t) => `<button class="tb" data-a="${k}" title="${t}" aria-label="${t}">${icon(ic)}</button>`;
    this.toolsEl.innerHTML = [
      T('select', 'cursor', 'Auswählen & verschieben (V)'),
      T('lasso', 'lasso', 'Lasso-Auswahl (L)'),
      cabm ? T('plate', 'layout', 'Montageplatte aufziehen') : T('wire', 'wire', inst ? 'Leitung ziehen (W)' : 'Verdrahten (W)'),
      cabm ? T('rail', 'rail', 'Hutschiene ziehen') : inst ? T('wall', 'layout', 'Wand zeichnen') : A('netlabel', 'tag', 'Potential setzen (L1, N, PE, +24V …)'),
      cabm ? T('duct', 'duct', 'Kabelkanal ziehen') : null,
      T('draw', 'pen', 'Stift – frei zeichnen, Radierer in der Leiste darunter (P)'),
      T('text', 'text', 'Text (T)'),
      '<span class="tb-sep"></span>',
      cabm ? A('view3d', 'cube', '3D-Ansicht des Schaltschranks') : A('check', 'checkCircle', 'Plan prüfen'),
      !cabm && !inst ? A('simulate', 'play', 'Simulation starten') : null,
    ].filter(Boolean).join('');
  }

  fillLib(q) {
    const list = this.libList;
    list.innerHTML = '';
    const s = q.trim().toLowerCase();
    const syn = { schütz: 'relais spule kontakt', lampe: 'leuchte', erde: 'masse pe schutzleiter', taster: 'taster', klemme: 'klemme', quelle: 'batterie spannung' };
    const cats = this.kind === 'install' ? INSTALL_CATEGORIES : this.kind === 'cabinet' ? CABINET_CATEGORIES : this.kind === 'plant' ? PLANT_CATEGORIES : CATEGORIES;
    let ALL = null;
    for (const cat of cats) {
      if (cat === 'Eigene Bauteile' && !s) {
        // eigene Bauteile + Baukasten
        list.append(el('div', { class: 'nav-h' }, cat));
        const grid = el('div', { class: 'sym-grid' });
        const add = el('button', { class: 'sym-tile add', title: 'Eigenes Bauteil erstellen', html: `${icon('plus')}<span>${this.scaled() ? 'Neues Gerät' : 'Neues Bauteil'}</span>` });
        add.addEventListener('click', () => (this.scaled() ? this.deviceEditor() : this.symbolEditor()));
        grid.append(add);
        for (const [k, v] of Object.entries(allSymbols()).filter(([, v]) => v.custom && !v.ext && (v.kind === 'cab') === this.scaled())) {
          const b = el('button', { class: `sym-tile ${this.placeType === k && this.tool === 'place' ? 'on' : ''}`, title: NORM[k] ? `${v.name}\nSchaltzeichen nach DIN EN 60617, Nr. ${NORM[k]}` : v.name }, symbolPreview(k), el('span', null, v.name));
          b.addEventListener('click', () => this.startPlace(k));
          const ed = el('button', { class: 'sym-edit', 'aria-label': 'Bearbeiten', html: icon('pencil') });
          ed.addEventListener('click', (e) => { e.stopPropagation(); if (v.kind === 'cab') this.deviceEditor(v); else this.symbolEditor(v); });
          b.append(ed);
          grid.append(b);
        }
        list.append(grid);
        continue;
      }
      const words = s.split(/\s+/).filter(Boolean);
      const items = (ALL ||= Object.entries(allSymbols())).filter(([k, v]) => v.cat === cat && (!s || ((hay) => words.every((w) => hay.includes(w)))(`${v.name} ${v.prefix} ${k} ${cat} ${v.sub || ''} ${v.val || ''} ${v.tags || ''}`.toLowerCase()) || Object.entries(syn).some(([a, b]) => s.includes(a) && b.split(' ').some((w) => v.name.toLowerCase().includes(w)))));
      if (!items.length) continue;
      // Schaltschrank: Kategorien zum Auf- und Zuklappen, Vorschau erst beim Hinscrollen zeichnen (über 1000 Geräte)
      const big = this.kind === 'cabinet';
      if (big && !this.libOpen) this.libOpen = new Set(['Schaltschrank', 'Allgemeine Bauteile']);
      const open = !big || !!s || this.libOpen.has(cat);
      if (big) {
        const h = el('button', { class: `nav-h lib-cat ${open ? 'open' : ''}`, type: 'button', 'aria-expanded': String(open) }, el('span', { class: 'lib-chev', html: icon('chevronDown') }), el('span', null, cat), el('span', { class: 'lib-n' }, String(items.length)));
        h.addEventListener('click', () => { if (s) return; if (this.libOpen.has(cat)) this.libOpen.delete(cat); else this.libOpen.add(cat); this.fillLib(this.root.querySelector('.sch-search input').value || ''); });
        list.append(h);
        if (!open) continue;
      } else list.append(el('div', { class: 'nav-h' }, cat));
      const io = big ? (this.libIO ||= new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { const ph = e.target; this.libIO.unobserve(ph); ph.replaceWith(symbolPreview(ph.dataset.k)); } }, { rootMargin: '200px' })) : null;
      let grid = el('div', { class: 'sym-grid' }), lastSub = null, shown = 0;
      const cap = s ? 240 : 2000;
      for (const [k, v] of items) {
        if (shown++ >= cap) { list.append(grid); grid = el('div', { class: 'sym-grid' }); list.append(el('div', { class: 'side-empty' }, `… und ${items.length - cap} weitere – Suche genauer eingeben`)); break; }
        if (big && v.sub && v.sub !== lastSub) { if (grid.children.length) list.append(grid); grid = el('div', { class: 'sym-grid' }); list.append(el('div', { class: 'lib-sub' }, v.sub)); lastSub = v.sub; }
        let pv;
        if (io) { pv = el('span', { class: 'sym-ph', dataset: { k } }); io.observe(pv); } else pv = symbolPreview(k);
        const b = el('button', { class: `sym-tile ${this.placeType === k && this.tool === 'place' ? 'on' : ''}`, title: NORM[k] ? `${v.name}\nSchaltzeichen nach DIN EN 60617, Nr. ${NORM[k]}` : `${v.name}${v.val ? `\n${v.val}` : ''}` }, pv, el('span', null, v.name));
        b.addEventListener('click', () => this.startPlace(k));
        if (v.kind !== 'cab' && v.ops) {
          const ed = el('button', { class: 'sym-edit', title: 'Als eigenes Bauteil bearbeiten', 'aria-label': 'Bearbeiten', html: icon('pencil') });
          ed.addEventListener('click', (e) => { e.stopPropagation(); this.symbolEditor(v.custom ? v : { ...v, custom: false }); });
          b.append(ed);
        }
        grid.append(b);
      }
      list.append(grid);
    }
    if (!this.scaled()) this.fillExt(list, s);
    else if (!list.children.length) list.append(el('div', { class: 'side-empty' }, 'Kein Bauteil gefunden'));
  }

  /** Erweiterte Bibliothek (QElectroTech, > 8000 Schaltzeichen) unten in der Bauteilliste */
  fillExt(list, s) {
    const head = el('div', { class: 'nav-h qet-h' }, 'Erweiterte Bibliothek');
    const open = el('button', { class: 'btn qet-open', html: `${icon('search')}<span>Über 8000 Bauteile durchsuchen …</span>` });
    open.addEventListener('click', async () => {
      const { openBrowser } = await import('./qetlib.js');
      const d = await openBrowser();
      if (d) this.useExt(d);
    });
    list.append(head, open);
    const used = Object.entries(allSymbols()).filter(([, v]) => v.ext && (!s || `${v.name} ${v.en || ''}`.toLowerCase().includes(s)));
    if (used.length) {
      const grid = el('div', { class: 'sym-grid' });
      for (const [k, v] of used) {
        const b = el('button', { class: `sym-tile ${this.placeType === k && this.tool === 'place' ? 'on' : ''}`, title: NORM[k] ? `${v.name}\nSchaltzeichen nach DIN EN 60617, Nr. ${NORM[k]}` : v.name }, symbolPreview(k), el('span', null, v.name));
        b.addEventListener('click', () => this.startPlace(k));
        grid.append(b);
      }
      list.append(grid);
    }
    if (s.length >= 2) {
      const grid = el('div', { class: 'sym-grid' });
      const wait = el('div', { class: 'side-empty' }, 'Suche in der erweiterten Bibliothek …');
      list.append(wait, grid);
      import('./qetlib.js').then(async ({ search, tile }) => {
        const res = await search(s, 30);
        if (!wait.isConnected) return;
        wait.textContent = res.length ? `${res.length >= 30 ? 'Erste 30' : res.length} Treffer – mehr über „durchsuchen“` : 'Kein Treffer in der erweiterten Bibliothek';
        for (const it of res) grid.append(tile(it, (d) => this.useExt(d)));
      }).catch(() => { wait.textContent = 'Erweiterte Bibliothek offline nicht verfügbar'; });
    }
  }

  useExt(def) {
    registerCustom([def]);
    this.startPlace(def.id);
  }

  // ------------------------------------------------------------ Öffnen / Speichern
  async open(nbId, pageId) {
    const data = await store.loadNotebook(nbId);
    if (!data) { toast('Plan nicht gefunden.'); return false; }
    this.nb = data.nb;
    this.pages = data.pages;
    for (const p of this.pages) if (!p.sch) p.sch = newSheetData(this.nb.schSize || 'A4', 'Blatt');
    this.nb.schMeta = this.nb.schMeta || { project: this.nb.name, author: '', company: '' };
    this.kind = this.nb.mode === 'install' ? 'install' : this.nb.mode === 'cabinet' ? 'cabinet' : this.nb.mode === 'plant' ? 'plant' : 'schematic';
    this.cabK = 1 / (this.nb.cabScale || (this.nb.mode === 'plant' ? 50 : 5));
    for (const p of this.pages) { p.sch.ink = p.sch.ink || []; p.sch.walls = p.sch.walls || []; }
    // eigene Bauteile: Bibliothek des Kontos + im Plan gespeicherte Kopien
    registerCustom(getSettings().schCustom || []);
    registerCustom(this.nb.schSymbols || []);
    this.linkSheets = null; this.linkName = ''; this.cabW = null; this.cabWFor = null;
    this.loadLink();
    this.root.querySelector('.sch-search input').placeholder = { plant: 'Suchen, z. B. Förderer, Weiche', cabinet: 'Suchen, z. B. Schütz, Klemme', install: 'Suchen, z. B. Steckdose, Schalter' }[this.kind] || 'Suchen, z. B. Schütz';
    this.buildTools();
    this.idx = Math.max(0, this.pages.findIndex((p) => p.id === pageId));
    this.isOpen = true;
    this.root.hidden = false;
    this.hist = []; this.redoStack = [];
    this.clearSel();
    this.setTool('select');
    this.root.querySelector('.ed-title .t').textContent = this.nb.name;
    this.resize();
    this.fit();
    this.refreshSheet();
    this.setSave('saved');
    // neues Anlagenprojekt: Beispielanlage wählen, dann Stromlaufplan + Schaltschrank automatisch erzeugen und verknüpfen
    if (this.kind === 'plant' && this.nb.projectSetup) { delete this.nb.projectSetup; this.saveSoon(); setTimeout(() => this.projectSetup(), 450); return true; }
    if (!this.sheets().some((s) => s.parts.length) && this.W > 700) setTimeout(() => { this.toggleLib(true); this.fit(); }, 300);
    return true;
  }

  async projectSetup() {
    await this.plantDialog();
    if (!this.sheets().some((s) => s.parts.length)) { toast('Leere Anlage – später über „Mehr → Stromlaufplan aus Anlage erzeugen“ verknüpfen.', { ms: 5000 }); return; }
    await this.plantGenSchematic();
    this.fitContent();
  }

  async close() {
    if (this.sim) this.stopSim();
    this.saveSoon.cancel();
    await this.save();
    await this.makeThumb();
    this.isOpen = false;
    this.root.hidden = true;
    this.toggleLib(false);
    closePopover();
  }

  sheets() { return this.pages.map((p) => p.sch); }
  get sh() { return this.pages[this.idx].sch; }

  setSave(s) {
    const e = this.root.querySelector('.save-state');
    e.textContent = { saving: 'Speichert …', saved: 'Gespeichert', dirty: '', error: 'Nicht gespeichert!' }[s] || '';
    e.className = 'save-state ' + s;
  }

  async save() {
    if (!this.nb) return;
    const nb = this.nb;
    nb.pages = this.pages.map((p) => p.id);
    nb.updated = Date.now();
    nb.idx = this.pages.map((p) => [p.id, [p.sch.meta.title, ...p.sch.parts.map((x) => `${x.ref || ''} ${x.val || ''} ${x.note || ''} ${getSym(x.type)?.name || ''}`), ...p.sch.texts.map((t) => t.text)].join('\n')]);
    this.setSave('saving');
    try {
      await store.savePages(nb, this.pages, this.removed || []);
      this.removed = [];
      this.setSave('saved');
    } catch (e) { console.error(e); this.setSave('error'); toast('Speichern fehlgeschlagen.'); }
  }

  async makeThumb() {
    try {
      const c = document.createElement('canvas');
      this.renderTo(c, 0, 300 / (SHEET_SIZES[this.pages[0].sch.size] || SHEET_SIZES.A4).w);
      this.nb.thumb = c.toDataURL('image/jpeg', 0.8);
      await store.saveItem(this.nb);
    } catch (e) { console.warn(e); }
  }

  /** Änderung: vorher Zustand merken, dann speichern und neu zeichnen. */
  commit(before) {
    this.hist.push(before);
    if (this.hist.length > 150) this.hist.shift();
    this.redoStack = [];
    this.A = null;
    this.setSave('dirty');
    this.saveSoon();
    this.draw();
    this.updateCtx();
  }
  snap() { return JSON.stringify({ idx: this.idx, sch: this.sh }); }
  /** Schnappschuss aller Blätter (für Änderungen über mehrere Blätter) */
  snapAll() { return JSON.stringify({ idx: this.idx, all: this.pages.map((p) => p.sch) }); }
  restore(json) {
    const o = JSON.parse(json);
    this.idx = Math.min(o.idx, this.pages.length - 1);
    if (o.all) o.all.forEach((sch, i) => { if (this.pages[i]) this.pages[i].sch = sch; });
    else this.pages[this.idx].sch = o.sch;
    this.clearSel();
    this.A = null;
    this.saveSoon();
    this.refreshSheet();
  }
  undo() { const s = this.hist.pop(); if (!s) { toast('Nichts zum Rückgängigmachen'); return; } this.redoStack.push(s.includes('"all":[') ? this.snapAll() : this.snap()); this.restore(s); }
  redo() { const s = this.redoStack.pop(); if (!s) { toast('Nichts zum Wiederholen'); return; } this.hist.push(s.includes('"all":[') ? this.snapAll() : this.snap()); this.restore(s); }

  analysis() { if (!this.A) this.A = analyze(this.sheets()); return this.A; }
  /** Pläne mit Bauteilen in echten Maßen (Schaltschrank, Anlage) */
  scaled() { return this.kind === 'cabinet' || this.kind === 'plant'; }

  // ------------------------------------------------------------ Ansicht
  resize() {
    const r = this.root.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = this.W + 'px';
    this.canvas.style.height = this.H + 'px';
    this.rect = this.canvas.getBoundingClientRect();
    this.draw();
  }

  fit() {
    const S = SHEET_SIZES[this.sh.size] || SHEET_SIZES.A4;
    const top = this.topInset(), bottom = 60;
    const left = this.lib && !this.lib.hidden ? this.lib.getBoundingClientRect().right - this.root.getBoundingClientRect().left + 12 : 20;
    const s = Math.min((this.W - left - 20) / S.w, (this.H - top - bottom) / S.h);
    this.view = { s, x: left + (this.W - left - 20 - S.w * s) / 2, y: top + (this.H - top - bottom - S.h * s) / 2 };
    this.draw();
  }

  /** Auf den Inhalt des Blatts zoomen (z. B. nach dem Einfügen einer Vorlage) – lesbar statt ganzes Blatt winzig. */
  fitContent() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const p of this.sh.parts) { const bb = partBox(p); add(bb.x0, bb.y0); add(bb.x1, bb.y1); }
    for (const w of this.sh.wires) for (let i = 0; i < w.pts.length; i += 2) add(w.pts[i], w.pts[i + 1]);
    for (const t of this.sh.texts) add(t.x, t.y);
    if (!isFinite(x0)) { this.fit(); return; }
    this.fit();
    const pad = 12, top = this.topInset(), bottom = 70, left = 20;
    const bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
    const s = Math.min((this.W - left - 20) / bw, (this.H - top - bottom) / bh, this.view.s * 4);
    if (s <= this.view.s * 1.15) return; // Inhalt füllt das Blatt ohnehin
    this.view = { s, x: left + (this.W - left - 20 - bw * s) / 2 - (x0 - pad) * s, y: top + (this.H - top - bottom - bh * s) / 2 - (y0 - pad) * s };
    this.draw();
  }

  topInset() {
    const cx = this.root.querySelector('.ed-ctx');
    const b = (cx.hidden ? this.root.querySelector('.ed-bars') : cx).getBoundingClientRect();
    return Math.max(20, b.bottom - this.root.getBoundingClientRect().top + 10);
  }

  toWorld(sx, sy) { return [(sx - this.view.x) / this.view.s, (sy - this.view.y) / this.view.s]; }

  draw() {
    if (!this.isOpen || this.raf) return;
    const em = this.root.querySelector('.sch-empty');
    if (em) em.hidden = !(this.kind === 'plant' && this.sh && !this.sh.parts.length && !(this.sh.ink || []).length && !(this.sh.texts || []).length);
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  paint() {
    const c = this.ctx, d = this.dpr, v = this.view;
    // Verschieben/Zoomen mit den Fingern: das zuletzt gezeichnete Bild nur verschieben/skalieren statt alles neu zu zeichnen
    // (iPad: große Aufbaupläne mit vielen Geräten bleiben flüssig). Am Ende der Geste wird wieder scharf gezeichnet.
    const panning = !this.sim && (this.pinch || (this.drag && this.drag.kind === 'pan' && this.down && this.down.moved));
    if (panning && this.fullView) {
      if (!this.panCache) {
        const cc = document.createElement('canvas'); cc.width = this.canvas.width; cc.height = this.canvas.height;
        cc.getContext('2d').drawImage(this.canvas, 0, 0);
        this.panCache = { cv: cc, v: { ...this.fullView } };
      }
      const P = this.panCache, k = v.s / P.v.s;
      const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.getAttribute('data-theme') !== 'light' || document.documentElement.getAttribute('data-theme') === 'dark';
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = dark ? '#26262b' : '#e7e7ea';
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      c.setTransform(k, 0, 0, k, (v.x - P.v.x * k) * d, (v.y - P.v.y * k) * d);
      c.drawImage(P.cv, 0, 0);
      this.pgInd.textContent = `Blatt ${this.idx + 1} / ${this.pages.length} · ${Math.round(v.s / 3 * 100)} %`;
      return;
    }
    this.panCache = null;
    this.fullView = { ...v };
    const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.getAttribute('data-theme') !== 'light' || document.documentElement.getAttribute('data-theme') === 'dark';
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = dark ? '#26262b' : '#e7e7ea';
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const S = SHEET_SIZES[this.sh.size] || SHEET_SIZES.A4;
    c.setTransform(d * v.s, 0, 0, d * v.s, d * v.x, d * v.y);
    c.shadowColor = 'rgba(0,0,0,.15)'; c.shadowBlur = 12 * d; c.shadowOffsetY = 2 * d;
    c.fillStyle = '#fff'; c.fillRect(0, 0, S.w, S.h);
    c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
    // Raster
    if (v.s > 1.6) {
      c.fillStyle = 'rgba(60,80,120,.28)';
      const r = Math.max(0.18, 0.7 / v.s);
      const [wx0, wy0] = this.toWorld(0, 0), [wx1, wy1] = this.toWorld(this.W, this.H);
      for (let y = Math.max(GRID, snap(wy0)); y <= Math.min(S.h - GRID, wy1); y += GRID) for (let x = Math.max(GRID, snap(wx0)); x <= Math.min(S.w - GRID, wx1); x += GRID) c.fillRect(x - r / 2, y - r / 2, r, r);
    }
    const pen = new CanvasPen(c, 1 / v.s);
    const so = this.sheetOpt(this.idx);
    this.listHits = null;
    this.labelHits = null;
    if (so.cab) { so.cab.hits = this.listHits = []; if (!this.sim) so.cab.lhits = this.labelHits = []; }
    renderSheet(pen, this.sheets(), this.idx, this.analysis(), this.nb.schMeta, { sel: this.sim ? null : this.sel, hover: this.hover, edit: !this.sim, ...so });
    if (this.kind === 'cabinet' && this.nb.cabWires !== false) { const W = this.cabWiring(this.idx); if (W) drawCabWires(pen, W, { mono: this.nb.cabMono }); }
    if (this.sim) { c.save(); this.sim.draw(c, this.idx, v.s); c.restore(); }
    if (this.sim && this.simMeasure && this.probe) {
      // Prüfspitzen: rot (1. Punkt), schwarz (2. Punkt), Anzeige dazwischen
      const tip = (q, col) => { c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 0.6; c.beginPath(); c.arc(q.x, q.y, 2.2, 0, 7); c.fill(); c.stroke(); };
      const { a, b } = this.probe;
      if (a && b) { c.strokeStyle = 'rgba(229,56,59,.8)'; c.setLineDash([1.5, 1]); c.lineWidth = 0.5; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); c.setLineDash([]); }
      if (a) tip(a, '#e5383b');
      if (b) {
        tip(b, '#1d1d1f');
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, t = this.probe.text || '';
        c.font = '600 3.4px -apple-system, Segoe UI, sans-serif'; const w = c.measureText(t).width + 4;
        c.fillStyle = '#16161a'; c.beginPath(); c.roundRect ? c.roundRect(mx - w / 2, my - 7.5, w, 5.6, 1.4) : c.rect(mx - w / 2, my - 7.5, w, 5.6); c.fill();
        c.fillStyle = '#7CFC9A'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, mx, my - 4.7);
      }
    }
    // Vorschau: Bauteil platzieren
    if (this.tool === 'place' && this.ghostAt) {
      c.globalAlpha = 0.55;
      drawSymbol(pen, { type: this.placeType, x: this.ghostAt[0], y: this.ghostAt[1], rot: this.placeRot, mir: this.placeMir, k: getSym(this.placeType)?.kind === 'cab' ? this.cabK : 1 }, SEL);
      c.globalAlpha = 1;
    }
    // Vorschau: Leitung
    if (this.draft) {
      const p = this.draftPts();
      if (p.length >= 4) pen.poly(p, false, null, this.draft.wall ? 'rgba(85,85,94,.6)' : SEL, this.draft.wall ? (this.wallT || 4.8) : Math.max(0.5, 2 / v.s));
      c.fillStyle = SEL;
      for (let i = 0; i < p.length; i += 2) { c.beginPath(); c.arc(p[i], p[i + 1], Math.max(0.5, 2.5 / v.s), 0, 7); c.fill(); }
    }
    if (this.shapeDraft) {
      renderSheetWallsOnly(pen, this.shapeDraft);
    }
    if (this.kind === 'cabinet' && !this.sim) this.paintCabHelp(c);
    // Freihand in Arbeit
    if (this.inkDraft) {
      const k = this.inkDraft;
      if (k.pts.length === 2) pen.circle(k.pts[0], k.pts[1], k.w / 2, k.c, null); else pen.poly(k.pts, false, null, k.c, k.w);
    }
    // Radierer-Kreis
    if (this.tool === 'erase' && this.eraserAt && this.drag) {
      c.strokeStyle = 'rgba(90,90,90,.7)'; c.lineWidth = 1 / v.s;
      c.beginPath(); c.arc(this.eraserAt[0], this.eraserAt[1], this.eraserAt[2], 0, 7); c.stroke();
    }
    // Lasso
    if (this.lassoPts && this.lassoPts.length >= 4) {
      const L = this.lassoPts;
      c.beginPath(); c.moveTo(L[0], L[1]); for (let i = 2; i < L.length; i += 2) c.lineTo(L[i], L[i + 1]); c.closePath();
      c.fillStyle = 'rgba(106,92,255,.08)'; c.fill();
      c.setLineDash([2 / v.s, 2 / v.s]); c.strokeStyle = SEL; c.lineWidth = 1.2 / v.s; c.stroke(); c.setLineDash([]);
    }
    // Auswahlrahmen (Lasso: zum Verschieben hineintippen)
    if (this.tool === 'lasso' && this.selCount() && !this.lassoPts) {
      const b = this.selBox();
      if (b) { c.setLineDash([2 / v.s, 1.5 / v.s]); c.strokeStyle = SEL; c.lineWidth = 1 / v.s; c.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); c.setLineDash([]); }
    }
    // Rahmenauswahl
    if (this.band) {
      const [ax, ay, bx, by] = this.band;
      c.setLineDash([2 / v.s, 2 / v.s]);
      c.strokeStyle = SEL; c.lineWidth = 1 / v.s;
      c.fillStyle = 'rgba(106,92,255,.08)';
      c.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      c.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      c.setLineDash([]);
    }
    // Hervorhebung aus der Prüfung
    if (this.flashAt && performance.now() - this.flashAt.t < 2500) {
      c.strokeStyle = '#e5484d'; c.lineWidth = 2 / v.s;
      c.beginPath(); c.arc(this.flashAt.x, this.flashAt.y, 9, 0, 7); c.stroke();
      this.draw();
    }
    this.pgInd.textContent = `Blatt ${this.idx + 1} / ${this.pages.length} · ${Math.round(v.s / 3 * 100)} %`;
  }

  renderTo(canvas, idx, k) {
    const sh = this.pages[idx].sch;
    const S = SHEET_SIZES[sh.size] || SHEET_SIZES.A4;
    canvas.width = Math.round(S.w * k); canvas.height = Math.round(S.h * k);
    const c = canvas.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = '#fff'; c.fillRect(0, 0, S.w, S.h);
    { const pen2 = new CanvasPen(c, 0.9 / k); renderSheet(pen2, this.sheets(), idx, this.analysis(), this.nb.schMeta, this.sheetOpt(idx)); if (this.kind === 'cabinet' && this.nb.cabWires !== false) { const W = this.cabWiring(idx); if (W) drawCabWires(pen2, W, { mono: this.nb.cabMono }); } }
    return canvas;
  }

  // ------------------------------------------------------------ Werkzeuge
  setTool(t) {
    if (this.draft && t !== 'wire') this.finishWire();
    this.tool = t;
    this.root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    this.canvas.style.cursor = ['wire', 'wall', 'draw'].includes(t) ? 'crosshair' : t === 'place' ? 'copy' : 'default';
    if (t !== 'lasso' && t !== 'select') this.clearSel();
    if (t !== 'place') this.ghostAt = null;
    this.fillLib(this.root.querySelector('.sch-search input').value || '');
    this.updateCtx();
    this.draw();
  }

  startPlace(type) {
    this.placeType = type;
    this.placeRot = getSym(type).kind === 'net' ? 0 : 0;
    this.placeMir = false;
    this.clearSel();
    this.setTool('place');
    if (window.innerWidth < 900) this.toggleLib(false);
    toast(`${getSym(type).name}: auf das Blatt tippen`);
  }

  toggleLib(force) {
    const open = force != null ? force : this.lib.hidden;
    this.lib.hidden = !open;
    this.lib.style.top = this.topInset() - 4 + 'px';
    this.root.querySelector('[data-a="lib"]').classList.toggle('on', open);
  }

  clearSel() { this.sel = { parts: new Set(), wires: new Set(), texts: new Set(), ink: new Set(), walls: new Set() }; this.updateCtx(); }
  selCount() { const s = this.sel; return s.parts.size + s.wires.size + s.texts.size + s.ink.size + s.walls.size; }

  updateCtx() {
    const box = this.ctxInner;
    if (!box) return;
    if (this.sim) { this.simBar(); return; }
    box.innerHTML = '';
    if (this.kind === 'cabinet') {
      // Flächenwahl immer sichtbar: Montageplatte, Tür, Seitenwände, Dach, Boden – innen/außen
      const fb = el('button', { class: 'ctx-btn face-btn', title: 'Welche Fläche bestücken? Montageplatte, Tür, Seitenwände, Dach, Boden – innen/außen' },
        el('span', { html: icon('cabinet') }), el('b', { class: 'fb-l' }, faceName(this.sh.meta.mount)), el('span', { html: icon('chevronDown') }));
      fb.addEventListener('click', () => this.faceMenu(fb));
      box.append(fb, el('span', { class: 'ctx-sep' }));
    }
    const btn = (label, run, cls = '') => el('button', { class: `ctx-btn ${cls}`, onclick: run }, label);
    const hint = (t) => el('span', { class: 'ctx-hint' }, t);
    const sep = () => el('span', { class: 'ctx-sep' });
    if (this.tool === 'place') {
      box.append(hint(`Platzieren: ${getSym(this.placeType).name}`), sep());
      const psy = getSym(this.placeType);
      if (this.kind === 'cabinet' && (isTerm({ type: this.placeType }, psy) || isMassPart({ type: this.placeType }, psy))) {
        // Massenteile: mehrere auf einmal nebeneinander setzen
        const cur = this.placeN || 1;
        box.append(hint('Anzahl'), ...[1, 5, 10, 20, 50].map((n) => btn(String(n), () => { this.placeN = n; this.updateCtx(); }, cur === n ? 'on' : '')),
          btn([1, 5, 10, 20, 50].includes(cur) ? 'eigene …' : `${cur} Stück`, async () => { const v = await prompt('Wie viele nebeneinander setzen?', String(cur), { placeholder: 'z. B. 24' }); if (+v > 0) { this.placeN = Math.min(200, Math.round(+v)); this.updateCtx(); } }, [1, 5, 10, 20, 50].includes(cur) ? '' : 'on'), sep());
      }
      box.append(btn('Drehen', () => { this.placeRot = ((this.placeRot || 0) + 1) % 4; this.draw(); }),
        btn('Spiegeln', () => { this.placeMir = !this.placeMir; this.draw(); }),
        btn('Fertig', () => this.setTool('select'), 'primary'));
    } else if (this.tool === 'wire') {
      box.append(hint(this.draft ? 'Ecken antippen – auf einem Anschluss endet die Leitung' : 'Startpunkt antippen · oder mit dem Stift von Anschluss zu Anschluss ziehen'));
      if (this.draft) box.append(sep(), btn('Richtung wechseln', () => { this.vertFirst = !this.vertFirst; this.draw(); }), btn('Fertig', () => this.finishWire(), 'primary'), btn('Abbrechen', () => { this.draft = null; this.updateCtx(); this.draw(); }));
    } else if (this.tool === 'text') {
      box.append(hint('Auf das Blatt tippen, um einen Text zu setzen'));
    } else if (this.tool === 'lasso') {
      box.append(hint('Einkreisen zum Auswählen – danach ziehen zum Verschieben'));
      if (this.selCount()) box.append(sep(), btn('Auswahl aufheben', () => { this.clearSel(); this.draw(); }));
    } else if (this.tool === 'draw' || this.tool === 'erase') {
      const ink = this.inkStyle();
      box.append(btn(this.tool === 'draw' ? 'Stift' : 'Stift', () => this.setTool('draw'), this.tool === 'draw' ? 'on' : ''), btn('Radierer', () => this.setTool('erase'), this.tool === 'erase' ? 'on' : ''), sep());
      for (const c of ['#1f5eff', '#e5383b', '#139a52', '#16161a', '#f08c00', '#ffd400']) {
        const b = el('button', { class: `csw ${ink.c === c ? 'on' : ''}`, style: { '--c': c }, 'aria-label': 'Farbe' });
        b.addEventListener('click', () => { this.setInk({ c }); this.setTool('draw'); });
        box.append(b);
      }
      box.append(sep());
      [[0.35, 'fein'], [0.6, 'mittel'], [1.2, 'dick'], [4, 'Marker']].forEach(([w, l]) => box.append(btn(l, () => { this.setInk({ w }); this.setTool('draw'); }, ink.w === w ? 'on' : '')));
    } else if (this.tool === 'rail' || this.tool === 'duct' || this.tool === 'plate') {
      if (this.tool === 'plate') {
        const cur = this.plateBase || 'plate';
        box.append(hint('Unterlage: Ecke zu Ecke ziehen'), sep(), ...CAB_BASES.map(([id, name]) => btn(name, () => { this.plateBase = id; const pl = this.cabPlate(); if (pl && !pl.face) this.setBase(pl, id); this.updateCtx(); }, cur === id ? 'on' : '')));
      }
      if (this.tool === 'rail') box.append(hint('Hutschiene ziehen – rastet an Kanälen und Plattenrand'), sep(), btn('TS35', () => { this.railW = 35; this.updateCtx(); }, (this.railW || 35) === 35 ? 'on' : ''), btn('TS15', () => { this.railW = 15; this.updateCtx(); }, this.railW === 15 ? 'on' : ''),
        ...((this.railW || 35) === 35 ? [btn(this.railH === 15 ? '15 mm hoch' : '7,5 mm hoch', () => { this.railH = this.railH === 15 ? 7.5 : 15; this.updateCtx(); })] : []));
      if (this.tool === 'duct') {
        const cw = this.ductW || 60, chh = this.ductH || (cw <= 30 ? 40 : 60);
        box.append(hint('Kabelkanal ziehen'), sep());
        DUCT_WIDTHS.forEach((d) => box.append(btn(String(d), () => { this.ductW = d; this.updateCtx(); }, cw === d ? 'on' : '')));
        const own = btn(DUCT_WIDTHS.includes(cw) ? 'eigene …' : `${cw} mm`, async () => { const v = await prompt('Kanalbreite in mm', String(cw), { placeholder: 'z. B. 50' }); if (+v > 0) { this.ductW = +v; this.updateCtx(); } }, DUCT_WIDTHS.includes(cw) ? '' : 'on');
        const hb = btn(`Höhe ${chh} ▾`, () => popover(hb, el('div', { class: 'wall-pop' }, el('div', { class: 'pal-title' }, 'Kanalhöhe (mm)'), el('div', { class: 'chip-row' }, DUCT_HEIGHTS.map((h) => el('button', { class: `chip ${h === chh ? 'on' : ''}`, type: 'button', onclick: () => { closePopover(); this.ductH = h; this.updateCtx(); } }, String(h)))))));
        box.append(own, sep(), hb);
      }
    } else if (this.tool === 'wall') {
      box.append(hint('Wand: Start antippen, Ecken antippen, doppelt tippen beendet · oder ziehen'), sep(),
        btn('Außenwand', () => { this.wallT = 4.8; this.updateCtx(); }, (this.wallT || 4.8) === 4.8 ? 'on' : ''),
        btn('Innenwand', () => { this.wallT = 2.3; this.updateCtx(); }, this.wallT === 2.3 ? 'on' : ''));
      if (this.draft) box.append(sep(), btn('Fertig', () => this.finishWire(), 'primary'));
    } else if (this.selWall()) {
      this.wallCtx(box, this.selWall(), btn, hint, sep);
    } else if (this.selCount()) {
      const sel = this.selected();
      const locked = sel.parts.some((p) => p.lock) || sel.texts.some((t) => t.lock);
      box.append(hint(`${this.selCount()} ausgewählt${locked ? ' · gesperrt' : ''}`), sep());
      if (this.sel.parts.size === 1 && !this.sel.wires.size) box.append(btn('Eigenschaften', () => this.editProps()));
      if (this.sel.wires.size === 1 && !this.sel.parts.size) box.append(btn('Leitung …', () => this.editWire()));
      if (this.sel.texts.size === 1 && !this.sel.parts.size) box.append(btn('Text ändern', () => this.editText()));
      box.append(btn(locked ? 'Entsperren' : 'Sperren', () => this.lockSel(!locked)));
      if (!locked) box.append(btn('Drehen', () => this.rotateSel()), btn('Spiegeln', () => this.mirrorSel()));
      box.append(btn('Duplizieren', () => this.duplicate()), btn('Kopieren', () => this.copy()));
      if (!locked) box.append(btn('Löschen', () => this.deleteSel(), 'danger'));
    } else if (this.clip) {
      box.append(btn('Einfügen', () => this.paste()));
    }
    // leere Leiste ausblenden – im Ruhezustand bleibt die Oberfläche frei
    while (box.lastChild && box.lastChild.classList && box.lastChild.classList.contains('ctx-sep')) box.lastChild.remove();
    box.parentElement.hidden = !box.children.length;
    const undo = this.root.querySelector('[data-a="undo"]'), redo = this.root.querySelector('[data-a="redo"]');
    if (undo) { undo.disabled = !this.hist.length; redo.disabled = !this.redoStack.length; }
  }

  // ------------------------------------------------------------ Schaltschrank: Verdrahtung aus dem Stromlaufplan
  sheetOpt(idx) {
    if (this.kind !== 'cabinet') return { netNums: !!this.nb.netNums && this.kind === 'schematic' };
    return { cab: { k: this.cabK, list: this.nb.cabList !== false, group: this.nb.cabGroup !== false, drill: !!this.nb.cabDrill, refTop: this.nb.cabRefTop !== false, pos: this.nb.cabPos !== false }, cabW: this.cabWiring(idx) };
  }

  cabWiring(idx) {
    if (this.kind !== 'cabinet' || !this.linkSheets || !this.cabWireMod) return null;
    const A = this.analysis();
    if (this.cabWFor !== A || this.cabWIdx !== idx) {
      try { this.cabW = this.cabWireMod.computeWiring(this.sheets()[idx], this.linkSheets, this.cabK); } catch (e) { console.error(e); this.cabW = null; }
      this.cabWFor = A; this.cabWIdx = idx;
    }
    return this.cabW;
  }

  async loadLink() {
    this.linkSheets = null;
    if (this.kind !== 'cabinet' || !this.nb.linkSch) return;
    try {
      const data = await store.loadNotebook(this.nb.linkSch);
      if (!data || data.nb.deleted) { this.linkName = ''; return; }
      this.cabWireMod = await import('./cabwire.js');
      this.linkSheets = data.pages.map((p) => p.sch).filter(Boolean);
      this.linkName = data.nb.name;
      this.cabWFor = null;
      this.draw();
      // aus der Anlage erzeugter Schrank: beim ersten Öffnen automatisch bestücken
      if (this.nb.autoEquipOnOpen) { delete this.nb.autoEquipOnOpen; this.saveSoon(); setTimeout(() => this.autoEquip(), 400); }
    } catch (e) { console.error(e); }
  }

  async linkDialog() {
    const items = (await store.listItems()).filter((i) => i.kind === 'notebook' && !i.deleted && i.mode === 'schematic');
    if (!items.length) { toast('Lege zuerst einen Stromlaufplan an – dann kannst du ihn hier verknüpfen.', { ms: 4500 }); return; }
    const list = el('div', { class: 'move-list' }, items.map((it) => el('button', { class: `move-item ${it.id === this.nb.linkSch ? 'on' : ''}`, dataset: { id: it.id } }, el('span', { html: icon('circuit') }), el('span', null, it.name))));
    const r = await dialog({
      title: 'Stromlaufplan verknüpfen', body: el('div', null,
        el('p', { class: 'field-hint' }, 'Geräte mit gleichem BMK (z. B. -Q1, -K1, -X1) werden verbunden. Die Leitungen werden über die Kabelkanäle geführt – mit Kanalbelegung, Längen und Leitungsliste.'), list),
      buttons: [{ label: 'Abbrechen', value: null }, ...(this.nb.linkSch ? [{ label: 'Verknüpfung lösen', value: 'none', danger: true }] : [])],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(b.dataset.id); }),
    });
    if (!r) return;
    this.nb.linkSch = r === 'none' ? null : r;
    this.nb.cabWires = true;
    this.saveSoon();
    await this.loadLink();
    this.draw();
    const W = this.cabWiring(this.idx);
    if (W) toast(`${W.wires.length} Leitungen verlegt${W.missing.length ? ` · nicht im Schrank: ${W.missing.slice(0, 6).join(', ')}${W.missing.length > 6 ? ' …' : ''}` : ''}`, { ms: 5000 });
  }

  /** Fehlende Geräte aus dem verknüpften Stromlaufplan auf Hutschienen (Platte) und Tür setzen. */
  async autoEquip() {
    if (this.kind !== 'cabinet') return;
    if (!this.linkSheets) { await this.linkDialog(); if (!this.linkSheets) return; }
    const k = this.cabK;
    // BMK → Typen aus dem Stromlaufplan
    const refs = new Map();
    for (const sh of this.linkSheets) for (const p of sh.parts) {
      const r = (p.ref || '').trim(); if (!r) continue;
      const sym = getSym(p.type); if (!sym || sym.kind === 'net') continue;
      const e = refs.get(r) || { types: new Set(), n: 0, terms: [] };
      const st = sym.sim || p.type;
      e.types.add(st); e.n++;
      if (st === 'terminal') e.terms.push({ v: p.val || String(e.terms.length + 1), id: p.id });
      refs.set(r, e);
    }
    const have = new Set(this.pages.flatMap((pg) => pg.sch.parts.map((p) => (p.ref || '').trim())).filter(Boolean));
    const termNets = new Map();
    try { for (const n of analyze(this.linkSheets).nets) for (const q of n.pins) if (q.part.type === 'terminal') termNets.set(q.part.id, [...(termNets.get(q.part.id) || []), n.name]); } catch (err) { console.error(err); }
    const T = (e, ...l) => l.some((t) => e.types.has(t));
    const pick = (r, e) => {
      if (T(e, 'logo_24', 'logo_230')) return ['cab_logo', 'plate', 'A'];
      if (T(e, 'logo_dm8', 'logo_am2')) return ['cab_logo_dm', 'plate', 'A'];
      if (T(e, 's7_1214')) return ['cab_1214', 'plate', 'A'];
      if (T(e, 's7_1212')) return ['cab_1212', 'plate', 'A'];
      if (T(e, 's7_sm1221', 's7_sm1222', 's7_sm1231', 's7_sm1232')) return ['cab_sm1200', 'plate', 'A'];
      if (T(e, 's7_1511')) return ['cab_1511', 'plate', 'A'];
      if (T(e, 's7_di16', 's7_dq16', 's7_ai8')) return ['cab_sm1500', 'plate', 'A'];
      if (T(e, 's7_et200')) return ['cab_et200', 'plate', 'A'];
      if (T(e, 'sitop')) return ['cab_psu', 'plate', 'T'];
      if (T(e, 'mpcb')) return ['cab_mpcb', 'plate', 'Q'];
      if (T(e, 'vfd')) return ['cab_vfd', 'plate', 'T'];
      if (T(e, 'softstart')) return ['cab_soft', 'plate', 'T'];
      if (T(e, 'heater')) return ['cab_heater', 'plate', 'E'];
      if (T(e, 'thermo')) return ['cab_thermo', 'plate', 'B'];
      if (T(e, 'coil', 'coil_on', 'coil_off')) return T(e, 'main', 'main3') ? ['cab_contactor', 'plate', 'Q'] : ['cab_aux', 'plate', 'K'];
      if (T(e, 'main', 'main3')) return ['cab_main', 'plate', 'Q'];
      if (T(e, 'impulse')) return ['cab_impulse', 'plate', 'K'];
      if (T(e, 'staircase')) return ['cab_stair', 'plate', 'K'];
      if (T(e, 'flasher')) return ['cab_timer', 'plate', 'K'];
      if (T(e, 'rcd')) return ['cab_rcd4', 'plate', 'F'];
      if (T(e, 'breaker')) return ['cab_mcb1', 'plate', 'F'];
      if (T(e, 'overload')) return ['cab_ovl', 'plate', 'F'];
      if (T(e, 'surge')) return ['cab_spd', 'plate', 'F'];
      if (T(e, 'fuse')) return ['cab_term_fuse', 'plate', 'F'];
      if (T(e, 'meter')) return ['cab_meter', 'plate', 'P'];
      if (T(e, 'transformer')) return ['cab_bell', 'plate', 'T'];
      if (T(e, 'terminal')) return ['cab_term', 'plate', 'X'];
      if (T(e, 'estop')) return ['cab_door_estop', 'door-out', 'S'];
      if (T(e, 'pb_nc')) return ['cab_door_btn_red', 'door-out', 'S'];
      if (T(e, 'pb_no')) return ['cab_door_btn', 'door-out', 'S'];
      if (T(e, 'switch')) return ['cab_door_sel', 'door-out', 'S'];
      if (T(e, 'lamp', 'led')) return ['cab_door_lamp', 'door-out', 'P'];
      if (T(e, 'buzzer')) return ['cab_door_buzzer', 'door-out', 'P'];
      if (T(e, 'signal3')) return ['cab_door_tower', 'door-out', 'P'];
      return null;
    };
    const ORDER = ['Q', 'F', 'K', 'A', 'T', 'B', 'E', 'P', 'X', 'S'];
    // Motorabgänge sinngemäß nebeneinander: Motorschutz → Schütz(e) → Überlastrelais je Motor als Gruppe
    // (im Stromlaufplan stehen sie im selben Strompfad senkrecht über dem Motor)
    const feeder = new Map();
    {
      const ROLE = { mpcb: 0, breaker3: 0, fuse: 0, main3: 1, overload: 2 };
      const groups = [];
      for (const sh of this.linkSheets) for (const mo of sh.parts.filter((q) => ['motor3', 'motor6', 'motor_brake', 'motor'].includes(q.type) && (q.ref || '').trim())) {
        const col = sh.parts.filter((q) => ROLE[q.type] !== undefined && (q.ref || '').trim() && Math.abs(q.x - mo.x) < 12 && q.y < mo.y);
        if (col.length) groups.push({ m: mo.ref.trim(), col });
      }
      groups.sort((a, b) => a.m.localeCompare(b.m, 'de', { numeric: true }));
      groups.forEach((g, gi) => g.col.forEach((q) => { const r = q.ref.trim(); if (!feeder.has(r)) feeder.set(r, 100 + gi * 10 + ROLE[q.type]); }));
    }
    const todo = [], field = [];
    for (const [r, e] of refs) {
      if (have.has(r)) continue;
      const m = pick(r, e);
      if (!m) { field.push(r); continue; }
      const ord = ORDER.indexOf(m[2]) * 1000 + (m[0] === 'cab_main' ? -500 : 0);
      if (m[0] === 'cab_term') {
        // Klemmleiste: Endhalter · Klemmen (PE grün-gelb, N blau) · Abschlussplatte · Endhalter
        todo.push({ ref: '', type: 'cab_holder', face: 'plate', ord, val: '' });
        for (const t of e.terms.slice(0, 60)) {
          const nets = termNets.get(t.id) || [];
          const type = nets.includes('PE') ? 'cab_term_pe' : nets.includes('N') ? 'cab_term_n' : 'cab_term';
          todo.push({ ref: r, type, face: 'plate', ord, val: t.v });
        }
        todo.push({ ref: '', type: 'cab_term_end', face: 'plate', ord, val: '' }, { ref: '', type: 'cab_holder', face: 'plate', ord, val: '' });
        continue;
      }
      todo.push({ ref: r, type: m[0], face: m[1], ord: feeder.has(r) ? feeder.get(r) : ord, val: '' });
    }
    todo.sort((a, b) => a.ord - b.ord || (a.ref && b.ref ? a.ref.localeCompare(b.ref, 'de', { numeric: true }) : 0));
    if (!todo.length) { toast(field.length ? `Alles bestückt · Feldgeräte (außerhalb des Schranks): ${field.slice(0, 8).join(', ')}` : 'Alle Geräte des Stromlaufplans sind schon im Schrank.', { ms: 4500 }); return; }
    const plateIdx = this.faceIndex('plate');
    if (plateIdx >= 0 && plateIdx !== this.idx) this.goSheet(plateIdx);
    const before = this.snapAll();
    let placed = 0; const left = [];
    // --- Montageplatte: Hutschienen von oben nach unten füllen
    const plateSh = plateIdx >= 0 ? this.pages[plateIdx].sch : this.sh;
    const plate = (plateSh.walls || []).find((w) => w.kind === 'plate');
    let rails = (plateSh.walls || []).filter((w) => w.kind === 'rail' && Math.abs(w.pts[1] - w.pts[3]) < 0.01).sort((a, b) => a.pts[1] - b.pts[1]);
    if (!rails.length && plate) {
      // Platte ohne Schienen: Kanäle und Hutschienen im üblichen Raster anlegen
      const [px0, py0, px1, py1] = [Math.min(plate.pts[0], plate.pts[2]), Math.min(plate.pts[1], plate.pts[3]), Math.max(plate.pts[0], plate.pts[2]), Math.max(plate.pts[1], plate.pts[3])];
      const m = 15 * k, step = 160 * k;
      for (let y = py0 + 30 * k; y + 60 * k < py1; y += step) {
        plateSh.walls.push({ id: uid(), kind: 'duct', pts: [px0 + m, y, px1 - m, y], t: 60 * k, k, label: 'Kabelkanal 60' });
        if (y + 85 * k < py1 - 30 * k) plateSh.walls.push({ id: uid(), kind: 'rail', pts: [px0 + m, y + 85 * k, px1 - m, y + 85 * k], t: 35 * k, k, label: 'TS35' });
      }
      rails = plateSh.walls.filter((w) => w.kind === 'rail').sort((a, b) => a.pts[1] - b.pts[1]);
    }
    const cursor = new Map(rails.map((r) => {
      const x0 = Math.min(r.pts[0], r.pts[2]);
      const used = plateSh.parts.filter((p) => getSym(p.type)?.kind === 'cab' && Math.abs(p.y - r.pts[1]) < 0.01).map(partBox);
      return [r.id, Math.max(x0 + 2 * k, ...used.map((b) => b.x1 + 0.5 * k))];
    }));
    let ri = 0, lastGroup = null;
    const doorList = [];
    const groupOf = (t) => (/cab_(main|mpcb|contactor|rcd|mcb|ovl|spd|term_fuse|meter)/.test(t) ? 0 : /^cab_(term|holder)/.test(t) ? 2 : 1);
    const free = new Map([...cursor].map(([id, x]) => [id, x]));
    for (const d of todo) {
      if (d.face !== 'plate') { doorList.push(d); continue; }
      // neue Gerätegruppe (Einspeisung/Schutz → Steuerung → Klemmen) auf die nächste Schiene, wenn Platz ist
      const g = groupOf(d.type);
      if (lastGroup != null && g !== lastGroup && ri < rails.length - 1 && cursor.get(rails[ri].id) > free.get(rails[ri].id) + 0.01) ri++;
      lastGroup = g;
      let ok = false;
      while (ri < rails.length) {
        const r = rails[ri], x1 = Math.max(r.pts[0], r.pts[2]);
        const part = { id: uid(), type: d.type, x: 0, y: r.pts[1], rot: 0, mir: false, ref: d.ref, val: d.val, note: '', k };
        const b = partBox(part), w = b.x1 - b.x0;
        const cx = cursor.get(r.id);
        if (cx + w <= x1 + 0.01) { part.x = cx - b.x0; cursor.set(r.id, cx + w + (/^cab_(term|holder)/.test(d.type) ? 0 : 0.5 * k)); plateSh.parts.push(part); ok = true; if (d.ref) placed++; break; }
        ri++;
      }
      if (!ok && d.ref) left.push(d.ref);
    }
    // --- Tür (außen): Befehls- und Meldegeräte in Reihen
    if (doorList.length) {
      let di = this.faceIndex('door-out');
      if (di < 0) { const cur = this.idx; this.goFace('door-out'); di = this.faceIndex('door-out'); this.goSheet(cur); }
      const dsh = this.pages[di].sch;
      const fw = (dsh.walls || []).find((w) => w.kind === 'plate');
      if (fw) {
        const [fx0, fy0, fx1] = [Math.min(fw.pts[0], fw.pts[2]), Math.min(fw.pts[1], fw.pts[3]), Math.max(fw.pts[0], fw.pts[2])];
        const gap = 50 * k;
        let x = fx0 + 60 * k, y = fy0 + 120 * k + dsh.parts.length * 0;
        for (const d of doorList) {
          if (x > fx1 - 50 * k) { x = fx0 + 60 * k; y += 75 * k; }
          dsh.parts.push({ id: uid(), type: d.type, x, y, rot: 0, mir: false, ref: d.ref, val: '', note: '', k, mount: 'door-out' });
          x += gap + (d.type === 'cab_door_estop' ? 20 * k : 0); placed++;
        }
      } else left.push(...doorList.map((d) => d.ref));
    }
    this.A = null; this.cabWFor = null;
    this.commit(before);
    this.draw();
    toast(`${placed} Geräte bestückt${left.length ? ` · kein Platz mehr für: ${[...new Set(left)].slice(0, 6).join(', ')} (Schiene hinzufügen)` : ''}${field.length ? ` · Feldgeräte: ${field.slice(0, 6).join(', ')}` : ''}`, { ms: 6000 });
  }

  /** BMK neu nummerieren: Reihenfolge Blatt → Spalte (Strompfad) → von oben nach unten; Kontakte folgen ihrer Spule */
  async renumber() {
    const ok = await confirm('BMK neu nummerieren?', `Alle Kennzeichen werden je Kennbuchstabe fortlaufend vergeben (z. B. -K1, -K2 …) – in der Reihenfolge der Strompfade.${this.nb.linkCab ? ' Achtung: Ein verknüpfter Schaltschrank verwendet noch die alten BMK.' : ''} Rückgängig ist möglich.`, 'Neu nummerieren');
    if (!ok) return;
    const order = [];
    this.pages.forEach((pg, si) => pg.sch.parts.forEach((p) => {
      const sym = getSym(p.type); const r = (p.ref || '').trim();
      if (!sym || ['net', 'gnd'].includes(sym.kind) || !/^-?[A-Z]+\d+$/.test(r)) return;
      order.push({ r, si, x: Math.round(p.x / 5), y: p.y, coil: sym.kind === 'coil' || sym.kind === 'plc' || !['no', 'nc', 'co'].includes(sym.kind) });
    }));
    // Spulen/Geräte zuerst bestimmen die Position eines BMK (Kontakte folgen)
    order.sort((a, b) => a.si - b.si || a.x - b.x || a.y - b.y);
    const first = new Map();
    for (const o of order) if (o.coil && !first.has(o.r)) first.set(o.r, o);
    for (const o of order) if (!first.has(o.r)) first.set(o.r, o);
    const byPrefix = new Map();
    for (const [r] of [...first].sort((a, b) => a[1].si - b[1].si || a[1].x - b[1].x || a[1].y - b[1].y)) {
      const m = r.match(/^(-?[A-Z]+)(\d+)$/);
      const list = byPrefix.get(m[1]) || []; list.push(r); byPrefix.set(m[1], list);
    }
    const map = new Map();
    for (const [pre, list] of byPrefix) list.forEach((r, i) => map.set(r, `${pre}${i + 1}`));
    const changed = [...map].filter(([a, b]) => a !== b).length;
    if (!changed) { toast('Die Nummerierung ist schon fortlaufend.'); return; }
    const before = this.snapAll();
    for (const pg of this.pages) for (const p of pg.sch.parts) { const r = (p.ref || '').trim(); if (map.has(r)) p.ref = map.get(r); }
    this.commit(before);
    this.refreshSheet();
    toast(`${changed} BMK neu nummeriert`);
  }

  /** Grundschaltungen aus der Fachkunde als neues Blatt einfügen */
  async circuitDialog() {
    const { CIRCUITS } = await import('./circuits.js');
    const cats = [...new Set(CIRCUITS.map((c) => c.cat))];
    // Vorschau je Vorlage: Schaltung in Kleinformat (Leitungen + Schaltzeichen, ohne Beschriftung)
    const thumb = (c) => {
      const sp = el('span', { class: 'plant-thumb circ-thumb' });
      try {
        const b = c.build(), pen = new SvgPen(); pen.text = () => {};
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
        for (const w of b.wires) { for (let i = 0; i < w.pts.length; i += 2) grow(w.pts[i], w.pts[i + 1]); pen.poly(w.pts, false, null, '#3b6fd6', 0.5); }
        for (const q of b.parts) { const sy = getSym(q.type); if (!sy || sy.kind === 'net') continue; const bx = partBox(q); grow(bx.x0, bx.y0); grow(bx.x1, bx.y1); drawSymbol(pen, q, '#1d1d1f'); }
        if (x0 === Infinity) return sp;
        sp.innerHTML = `<svg viewBox="${x0 - 4} ${y0 - 4} ${x1 - x0 + 8} ${y1 - y0 + 8}" preserveAspectRatio="xMidYMid meet">${pen.out.join('')}</svg>`;
      } catch { /* ohne Vorschau */ }
      return sp;
    };
    const list = el('div', { class: 'circ-list' }, cats.map((cat) => el('div', null, el('div', { class: 'nav-h' }, cat),
      el('div', { class: 'plant-grid' }, ...CIRCUITS.filter((c) => c.cat === cat).map((c) => el('button', { class: 'circ-card plant-card', dataset: { id: c.id } }, thumb(c), el('b', null, c.name), el('span', null, c.desc)))))));
    const id = await dialog({ title: 'Schaltungsvorlage einfügen', wide: true, body: el('div', null, el('p', { class: 'field-hint' }, 'Kommt als neues Blatt in den Plan – fertig verdrahtet und sofort mit ▶ simulierbar. Danach frei änderbar.'), list),
      buttons: [{ label: 'Abbrechen', value: null }], onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.circ-card'); if (b) close(b.dataset.id); }) });
    if (!id) return;
    const c = CIRCUITS.find((q) => q.id === id);
    const b = c.build();
    // BMK, die es im Plan schon gibt, fortlaufend umnummerieren (z. B. -Q2 → -Q5)
    const used = new Set(this.pages.flatMap((pg) => pg.sch.parts.filter((q) => getSym(q.type)?.kind !== 'net').map((q) => (q.ref || '').trim())));
    const map = new Map();
    for (const q of b.parts) {
      const r = (q.ref || '').trim();
      if (!r || getSym(q.type)?.kind === 'net' || map.has(r)) continue;
      if (!used.has(r)) { map.set(r, r); continue; }
      const m = r.match(/^(-?[A-Z]+)(\d+)$/);
      if (!m) { map.set(r, r); continue; }
      let n = 1; while (used.has(m[1] + n) || [...map.values()].includes(m[1] + n)) n++;
      map.set(r, m[1] + n);
    }
    for (const q of b.parts) if (map.has((q.ref || '').trim())) q.ref = map.get(q.ref.trim());
    for (const t of b.texts) t.text = t.text.replace(/-[A-Z]+\d+/g, (r) => map.get(r) || r);
    for (const r of map.values()) used.add(r);
    // Hilfsnetze (keine Versorgungspotentiale) dürfen nicht mit gleichnamigen Netzen anderer Blätter verschmelzen
    const POT = /^(L1|L2|L3|L|N|PE|PEN|\+24V|0V|L\+|M)$/;
    const netsUsed = new Set(this.pages.flatMap((pg) => pg.sch.parts.filter((q) => getSym(q.type)?.kind === 'net').map((q) => (q.ref || '').trim())));
    const nmap = new Map();
    for (const q of b.parts) {
      if (getSym(q.type)?.kind !== 'net') continue;
      const r = (q.ref || '').trim();
      if (POT.test(r) || !netsUsed.has(r)) continue;
      if (!nmap.has(r)) { let k = 2; while (netsUsed.has(`${r}_${k}`)) k++; nmap.set(r, `${r}_${k}`); }
      q.ref = nmap.get(r);
    }    // leeres aktuelles Blatt wiederverwenden, sonst neues Blatt
    if (this.sh.parts.length || this.sh.wires.length || this.sh.texts.length) this.addSheet();
    const before = this.snap();
    this.sh.parts.push(...b.parts); this.sh.wires.push(...b.wires); this.sh.texts.push(...b.texts);
    this.sh.meta.title = c.name;
    this.commit(before);
    this.refreshSheet();
    this.fitContent();
    toast(`${c.name} eingefügt – ▶ oben startet die Simulation`, { ms: 4500 });
  }

  /** Beispielanlagen (Sortierlinie, Drehtisch, Rutsche, Roboterzelle) als neues Blatt einfügen */
  /** Mini-Draufsicht einer Anlage (Bauteile als farbige Flächen, Förderer mit Laufrichtung) – c = { parts } */
  plantThumb(c) {
    {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const rs = c.parts.map((q) => { const sy = getSym(q.type); if (!sy) return null; const sw = (q.rot || 0) % 2 ? sy.ch : sy.cw, shh = (q.rot || 0) % 2 ? sy.cw : sy.ch; const r = { x: q.x - sw / 2, y: q.y - shh / 2, w: sw, h: shh, m: sy.model, f: (sy.ops && sy.ops[0] && sy.ops[0][0] === 'r' && sy.ops[0][5]) || '#c9ccd2', rot: q.rot || 0 }; x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); return r; }).filter(Boolean);
      const pad = 250, vb = `${x0 - pad} ${y0 - pad} ${x1 - x0 + pad * 2} ${y1 - y0 + pad * 2}`;
      const flow = ['conv', 'belt', 'curve'];
      const order = (r) => (flow.includes(r.m) || r.m === 'chute' ? 0 : 1);
      const body = rs.sort((a, b) => order(a) - order(b)).map((r) => {
        const conv = flow.includes(r.m) || r.m === 'chute';
        const fill = conv ? 'var(--thumb-conv, #b9bec6)' : r.m === 'bin' || r.m === 'pallet' ? '#3b6fd6' : r.m === 'rack' ? '#2b5fae' : r.m === 'agv' ? '#f4ecc4' : r.m === 'packer' ? '#c49a6c' : r.m === 'source' ? '#9aa0a8' : ['estop', 'tower', 'fence', 'gate', 'curtain'].includes(r.m) ? '#f2c500' : r.m === 'cabinet' || r.m === 'panel' ? '#7d838c' : '#f08c00';
        let a = '';
        if (conv) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2, L = Math.max(r.w, r.h) * 0.28, d = [[1, 0], [0, 1], [-1, 0], [0, -1]][r.rot % 4]; a = `<path d="M${cx - d[0] * L} ${cy - d[1] * L}L${cx + d[0] * L} ${cy + d[1] * L}" stroke="#5b6370" stroke-width="70" marker-end="url(#ar)"/>`; }
        if (r.m === 'agv') a = `<rect x="${r.x + 40}" y="${r.y + r.h * 0.2}" width="${Math.min(r.w, r.h) * 0.9}" height="${r.h * 0.6}" rx="50" fill="#f28c28"/>`;
        if (r.m === 'rack') a = `<rect x="${r.x + r.w * 0.2}" y="${r.y + r.h * 0.4}" width="${r.w * 0.78}" height="${r.h * 0.2}" fill="#e8edf5"/>`;
        return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="60" fill="${fill}" ${conv ? '' : 'stroke="rgba(0,0,0,.25)" stroke-width="30"'}/>${a}`;
      }).join('');
      const sv = el('span', { class: 'plant-thumb' });
      sv.innerHTML = `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet"><defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L10 5L0 10z" fill="#5b6370"/></marker></defs>${body}</svg>`;
      return sv;
    }
  }

  async plantDialog() {
    const { PLANTS } = await import('./plants.js');
    const thumb = (c) => this.plantThumb(c);
    const sorted = [...PLANTS].sort((a, b) => (b.id === 'full') - (a.id === 'full'));
    const list = el('div', { class: 'circ-list plant-grid' }, sorted.map((c) => el('button', { class: 'circ-card plant-card', dataset: { id: c.id } }, thumb(c), el('b', null, c.name), el('span', null, c.desc))));
    const id = await dialog({ title: 'Beispielanlage einfügen', wide: true, body: el('div', null, el('p', { class: 'field-hint' }, 'Kommt als neues Blatt – fertig angeordnet und in der 3D-Ansicht sofort mit ▶ Simulation startbar. Danach frei änderbar.'), list),
      buttons: [{ label: 'Abbrechen', value: null }], onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.circ-card'); if (b) close(b.dataset.id); }) });
    if (!id) return;
    const c = PLANTS.find((q) => q.id === id), k = this.cabK;
    if (this.sh.parts.length || this.sh.wires.length || this.sh.texts.length) this.addSheet();
    const before = this.snap();
    for (const q of c.parts) this.sh.parts.push({ id: uid(), type: q.type, ref: q.ref, x: q.x * k, y: q.y * k, rot: q.rot || 0, mir: false, k, val: q.val || '', note: '' });
    this.sh.meta.title = c.name;
    this.commit(before);
    this.refreshSheet();
    this.fitContent();
    toast(`${c.name} eingefügt – „3D-Ansicht“ öffnen und ▶ Simulation starten`, { ms: 4500 });
  }

  /** Linien-Assistent: Stationen ankreuzen → verbundene Linie (Zuführung, Förderer, Stationen, Ende) als neues Blatt */
  async plantWizard() {
    const ST = [['pl_drill', 'Bohren', 'M'], ['pl_painter', 'Lackieren', 'M'], ['pl_oven', 'Härten (Ofen)', 'E'], ['pl_welder', 'Schweißen', 'M'], ['pl_camera', 'Kamera prüfen', 'B'], ['pl_scale', 'Wiegen', 'B'], ['pl_labeler', 'Etikettieren', 'M'], ['pl_packer', 'Verpacken', 'M']];
    const ENDS = [['bin', 'Behälter'], ['rack', 'Hochregallager'], ['agv', 'FTS → Behälter'], ['robot', 'Roboter → Palette']];
    const chk = (v, t, on) => el('label', { class: 'wiz-opt' }, el('input', { type: 'checkbox', value: v, checked: !!on }), el('span', null, t));
    const stBox = el('div', { class: 'wiz-grid' }, ST.map(([v, t], i) => { const o = chk(v, t, i === 0 || i === 4); o.append(el('i', { class: 'wiz-n' })); return o; }));
    // Reihenfolge der Stationen = Reihenfolge des Ankreuzens (Nummer am Kästchen)
    let order = ['pl_drill', 'pl_camera'];
    const renum = () => stBox.querySelectorAll('.wiz-opt').forEach((o) => { const v = o.querySelector('input').value, i = order.indexOf(v); o.querySelector('.wiz-n').textContent = i >= 0 ? String(i + 1) : ''; });
    stBox.addEventListener('change', (e) => { const v = e.target.value; order = order.filter((q) => q !== v); if (e.target.checked) order.push(v); renum(); });
    renum();
    const endBox = el('div', { class: 'wiz-grid' }, ENDS.map(([v, t], i) => el('label', { class: 'wiz-opt' }, el('input', { type: 'radio', name: 'wizend', value: v, checked: i === 0 }), el('span', null, t))));
    const formBox = el('div', { class: 'wiz-grid' }, ['Quader', 'Zylinder', 'gemischt'].map((v, i) => el('label', { class: 'wiz-opt' }, el('input', { type: 'radio', name: 'wizform', value: v, checked: i === 0 }), el('span', null, v))));
    const safe = chk('safe', 'Not-Halt und Signalsäule', true), rej = chk('rej', 'Ausschuss über Weiche ausschleusen (bei Kamera/Waage)', true);
    const build = (r) => this.plantWizardParts(r, ST);
    const body = el('div', null, el('p', { class: 'field-hint' }, 'Stationen in der gewünschten Reihenfolge ankreuzen (Nummer = Position in der Linie) – jede bekommt ein eigenes Förderband. Die Linie kommt als neues Blatt und ist sofort simulierbar.'),
      el('b', { class: 'wiz-h' }, 'Stationen'), stBox, el('b', { class: 'wiz-h' }, 'Linienende'), endBox, el('b', { class: 'wiz-h' }, 'Werkstücke'), formBox, el('b', { class: 'wiz-h' }, 'Optionen'), el('div', { class: 'wiz-grid' }, safe, rej));
    const read = () => ({ st: order.filter((v) => stBox.querySelector(`input[value="${v}"]`).checked), end: endBox.querySelector('input:checked').value, safe: safe.querySelector('input').checked, rej: rej.querySelector('input').checked, form: formBox.querySelector('input:checked').value });
    // Live-Vorschau der Linie (Draufsicht) – aktualisiert sich bei jeder Auswahl
    const prev = el('div', { class: 'wiz-prev' });
    const redraw = () => prev.replaceChildren(this.plantThumb({ parts: build(read()) }));
    body.prepend(prev);
    body.addEventListener('change', () => requestAnimationFrame(redraw));
    redraw();
    const res = await dialog({ title: 'Linien-Assistent', body, buttons: [{ label: 'Abbrechen', value: null }, { label: 'Linie erzeugen', primary: true, value: read }] });
    if (!res) return;
    const parts = build(res);
    const k = this.cabK;
    if (this.sh.parts.length || this.sh.wires.length || this.sh.texts.length) this.addSheet();
    const before = this.snap();
    for (const q of parts) this.sh.parts.push({ id: uid(), type: q.type, ref: q.ref, x: q.x * k, y: q.y * k, rot: q.rot, mir: false, k, val: q.val, note: '' });
    this.sh.meta.title = 'Linie: ' + (res.st.map((t) => ST.find((q) => q[0] === t)[1]).join(' → ') || 'Förderstrecke');
    this.commit(before);
    this.refreshSheet();
    this.fitContent();
    toast('Linie erzeugt – „3D-Ansicht“ öffnen und ▶ Simulation starten', { ms: 4500 });
  }

  /** Linien-Assistent: Bauteilliste (Anlagenkoordinaten in mm) aus der Auswahl erzeugen */
  plantWizardParts(res, ST) {
    const Y = 2500, parts = [], L = (type, ref, x, y, rot = 0, val = '') => parts.push({ type, ref, x, y, rot, val });
    const cnt = { M: 10, B: 1, E: 1 };
    L('pl_source', '', 2000, Y, 0, res.form === 'Quader' ? '' : res.form);
    const n = Math.max(1, res.st.length);
    for (let i = 0; i < n; i++) L('pl_conv_roll3', `-M${i + 1}`, 3900 + 3000 * i, Y);
    // letzte Prüfstation (Kamera/Waage) bekommt bei Bedarf eine Weiche mit Abzweigband und Ausschussbehälter dahinter
    const chkI = res.rej ? res.st.reduce((a, t, i) => (t === 'pl_camera' || t === 'pl_scale' ? i : a), -1) : -1;
    let mi = n + 1;
    res.st.forEach((t, i) => {
      const pf = ST.find((q) => q[0] === t)[2], c = 3900 + 3000 * i;
      L(t, `-${pf}${cnt[pf]++}`, i === chkI ? c - 600 : c, Y, 0, t === 'pl_painter' ? 'blau' : '');
      if (i === chkI) { L('pl_diverter', `-M${cnt.M++}`, c + 600, Y); L('pl_conv_roll', `-M${mi++}`, c + 900, Y + 1300, 1); L('pl_bin', '', c + 900, Y + 2900); }
    });
    let end = 2400 + 3000 * n;
    if (res.end === 'agv') { L('pl_agv', '-T1', end + 2080, Y); L('pl_conv_roll', `-M${mi++}`, end + 5080, Y); L('pl_bin', '', end + 6560, Y); }
    else if (res.end === 'robot') {
      // Roboter greift am Bandende und stapelt auf die Palette – Zelle mit Schutzzaun
      L('pl_conv_roll', `-M${mi++}`, end + 1000, Y); end += 2000;
      L('pl_robot', '-R1', end + 700, Y + 1100); L('pl_pallet', '', end + 700, Y + 2700);
      L('pl_fence2', '', end + 2000, Y + 700, 1); L('pl_fence2', '', end + 2000, Y + 2700, 1); L('pl_fence2', '', end + 1000, Y + 3730);
    }
    else { L('pl_conv_roll', `-M${mi++}`, end + 1000, Y); end += 2000; if (res.end === 'rack') L('pl_rack', '-U1', end + 1280, Y); else L('pl_bin', '', end + 500, Y); }
    if (res.safe) { L('pl_estop', '-S2', 2400, Y + 1300); L('pl_tower', '-P1', 3900, Y - 900); }
    return parts;
  }

  /** Anlage → Stromlaufplan: Motoren, Schütze, Not-Halt, Schutztür, Sensoren – als neues, verknüpftes Buch. */
  async plantGenSchematic() {
    this.saveSoon.flush && this.saveSoon.flush();
    const all = this.pages.flatMap((pg) => pg.sch.parts);
    const { plantToSchematic } = await import('./plants.js');
    const sheets = await plantToSchematic(all, getSym);
    const motors = all.filter((p) => ['conv', 'belt', 'curve'].includes(getSym(p.type)?.model) && (p.ref || '').trim()).length;
    if (this.nb.linkSch) {
      const ok = await dialog({ title: 'Stromlaufplan erzeugen', body: el('p', null, 'Diese Anlage ist schon mit einem Stromlaufplan verknüpft. Einen neuen erzeugen und stattdessen verknüpfen? Der alte bleibt erhalten.'), buttons: [{ label: 'Abbrechen', value: false }, { label: 'Neu erzeugen', primary: true, value: true }] });
      if (!ok) return;
    }
    const date = new Date().toLocaleDateString('de-DE');
    const pages = sheets.map((sh, i) => {
      const pg = store.newPage('tmp', { template: 'blank' });
      pg.sch = { size: 'A3', parts: sh.b.parts, wires: sh.b.wires, texts: sh.b.texts, ink: [], walls: [], meta: { title: sh.title, date, rev: '', scale: '' } };
      return pg;
    });
    const nb = await store.createNotebook({ name: `${this.nb.name} – Stromlaufplan`, parent: this.nb.parent || null, color: '#1f2430', mode: 'schematic', format: 'A3', pages });
    this.nb.linkSch = nb.id;
    // passender Schaltschrank-Aufbauplan: Montageplatte 600 × 800 mit Kanälen und Hutschienen, mit dem Stromlaufplan verknüpft
    let cabName = '';
    if (!this.nb.linkCab) {
      const cab = await store.createNotebook({ name: `${this.nb.name} – Schaltschrank`, parent: this.nb.parent || null, color: '#5b6472', mode: 'cabinet', format: 'A3', cabScale: 5 });
      const cd = await store.loadNotebook(cab.id), k = 1 / cd.nb.cabScale, ox = 60, oy = 30;
      const P = (x, y) => [ox + x * k, oy + y * k];
      const wall = (kind, a, b2, real) => ({ id: uid(), kind, pts: [...P(...a), ...P(...b2)], ...(real ? { t: real * k, k, label: kind === 'duct' ? `Kabelkanal ${real}` : `TS${real}` } : { label: 'Montageplatte 600 × 800 mm' }) });
      cd.pages[0].sch.walls = [
        wall('plate', [0, 0], [600, 800]),
        ...[40, 270, 500, 760].map((y) => wall('duct', [20, y], [580, y], 60)),
        ...[40, 560].map((x) => wall('duct', [x, 70], [x, 730], 60)),
        ...[155, 385, 630].map((y) => wall('rail', [85, y], [515, y], 35)),
      ];
      cd.nb.linkSch = nb.id; cd.nb.autoEquipOnOpen = true;
      await store.savePages(cd.nb, cd.pages);
      this.nb.linkCab = cab.id; cabName = cab.name;
    }
    this.saveSoon();
    if (window.fingernote?.library?.refresh) window.fingernote.library.refresh();
    toast(`Stromlaufplan „${nb.name}“ erzeugt (${motors} Motor${motors === 1 ? '' : 'en'}, ${sheets.length} Blätter) und verknüpft${cabName ? ` · Schaltschrank „${cabName}“ wird beim Öffnen automatisch bestückt` : ''} – in 3D mit ${sheets.on} EIN starten`, { ms: 6000 });
  }

  async plantLink(key, mode, title, hint) {
    const items = (await store.listItems()).filter((i) => i.kind === 'notebook' && !i.deleted && i.mode === mode);
    if (!items.length) { toast(mode === 'cabinet' ? 'Lege zuerst einen Schaltschrank-Aufbauplan an.' : 'Lege zuerst einen Stromlaufplan an.', { ms: 4000 }); return; }
    const list = el('div', { class: 'move-list' }, items.map((it) => el('button', { class: `move-item ${it.id === this.nb[key] ? 'on' : ''}`, dataset: { id: it.id } }, el('span', { html: icon(mode === 'cabinet' ? 'cabinet' : 'circuit') }), el('span', null, it.name))));
    const r = await dialog({ title, body: el('div', null, el('p', { class: 'field-hint' }, hint), list),
      buttons: [{ label: 'Abbrechen', value: null }, ...(this.nb[key] ? [{ label: 'Verknüpfung lösen', value: 'none', danger: true }] : [])],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(b.dataset.id); }) });
    if (!r) return;
    this.nb[key] = r === 'none' ? null : r;
    this.saveSoon();
    toast(r === 'none' ? 'Verknüpfung gelöst' : 'Verknüpft');
  }

  /** Schaltschrank in 3D öffnen – mit Rückrufen zum Setzen/Ändern von Geräten direkt in 3D. */
  async openCab3D(extra = {}) {
    const { openCabinet3D } = await import('./cab3d.js');
    const pi = Math.max(0, this.faceIndex('plate'));
    const findPart = (id) => { for (let i = 0; i < this.pages.length; i++) { const p = this.pages[i].sch.parts.find((q) => q.id === id); if (p) return [i, p]; } return [-1, null]; };
    window.fingernoteCab = await openCabinet3D(this.sheets()[pi], this.nb.cabScale || 5, {
      title: `${this.nb.name} – 3D`, wiring: this.cabWiring(pi), sheets: this.sheets(), box: this.cabBox(), face: this.sh.meta.mount || 'plate', ...extra,
      makeSim: this.linkSheets ? async () => { const { Simulator } = await import('./sim.js'); return new Simulator(this.linkSheets, analyze(this.linkSheets)); } : null,
      onPlace: (type, face, sx, sy, u, v) => {
        this.placeType = type; this.placeRot = 0; this.placeMir = false;
        if (face === 'plate') { this.idx = pi; this.placeAt(snap(sx, 0.5), snap(sy, 0.5)); }
        else {
          this.goFace(face);
          const r = (this.sh.walls || []).find((w) => w.kind === 'plate');
          const fx = r ? (r.pts[0] + r.pts[2]) / 2 : 100, fy = r ? (r.pts[1] + r.pts[3]) / 2 : 100;
          this.placeAt(snap(fx + u * this.cabK, 0.5), snap(fy - v * this.cabK, 0.5));
        }
        this.refreshSheet();
        this.saveSoon();
      },
      onEdit: async (id, what, mx, my) => {
        const [i] = findPart(id);
        if (i < 0) return;
        this.idx = i; this.refreshSheet();
        this.clearSel(); this.sel.parts.add(id);
        if (what === 'move') {
          const [, part] = findPart(id); const before = this.snap(); part.x = snap(mx, 0.5); part.y = snap(my, 0.5); this.dock(part);
          this.cabFreeSpot(part);
          this.commit(before);
        }
        else if (what === 'del') this.deleteSel(); else if (what === 'rot') this.rotateSel(); else await this.editProps();
        this.saveSoon();
      },
      onUndo: () => { this.undo(); this.refreshSheet(); this.saveSoon(); },
      reopen: (opt) => this.openCab3D(opt),
    });
  }

  /** Anlage in 3D öffnen – mit Rückrufen zum Setzen/Ändern von Bauteilen und zum Speichern des FUP. */
  async openPlant(extra = {}) {
    const { openPlant3D } = await import('./plant3d.js');
    window.fingernotePlant = await openPlant3D(this.sh, this.nb.cabScale || 50, {
      title: `${this.nb.name} – 3D`, nb: this.nb, editor: this, ...extra,
      onPlace: (type, x, y) => { this.placeType = type; this.placeRot = 0; this.placeMir = false; this.placeAt(snap(x, 0.5), snap(y, 0.5)); this.saveSoon(); },
      onEdit: async (id, what, mx, my) => {
        const part = this.sh.parts.find((p) => p.id === id);
        if (!part) return;
        this.clearSel(); this.sel.parts.add(id);
        if (what === 'val') { const before = this.snap(); part.val = String(mx); this.commit(before); }
        else if (what === 'move') { const before = this.snap(); part.x = snap(mx, 0.5); part.y = snap(my, 0.5); this.plantDock(part); this.commit(before); }
        else if (what === 'dup') {
          // Duplizieren: Förderer setzen die Linie am Ausgang fort, alles andere kommt daneben – dann andocken
          const before = this.snap(), sym = getSym(part.type), k = part.k || this.cabK;
          const cp = { ...JSON.parse(JSON.stringify(part)), id: uid() };
          const m = (part.ref || '').match(/^-?([A-Z]+)\d+$/i);
          cp.ref = m ? this.nextRef(m[1].toUpperCase()) : part.ref ? '' : '';
          const [ax, ay] = xf({ ...part, k }, 0, 0), [bx, by] = xf({ ...part, k }, 1, 0);
          const L = Math.hypot(bx - ax, by - ay) || 1, d = [(bx - ax) / L, (by - ay) / L];
          const flow = ['conv', 'belt'].includes(sym.model);
          const off = flow ? sym.cw * k : sym.ch * k + 200 * this.cabK;
          if (flow) {
            // Ablage (Behälter, Palette, Lager, FTS) am bisherigen Bandende wandert mit ans neue Ende
            const ox = part.x + d[0] * off / 2, oy = part.y + d[1] * off / 2;
            for (const o of this.sh.parts) {
              const om = getSym(o.type)?.model;
              if (!['bin', 'pallet', 'rack', 'agv', 'chute'].includes(om)) continue;
              const vx = o.x - ox, vy = o.y - oy, along = vx * d[0] + vy * d[1], lat = Math.abs(-vx * d[1] + vy * d[0]);
              const os = getSym(o.type), reach = Math.max(os.cw, os.ch) * (o.k || k) / 2 + 600 * this.cabK;
              if (along > 0 && along < reach + 1 && lat < reach) { o.x += d[0] * off; o.y += d[1] * off; }
            }
          }
          if (flow) { cp.x = part.x + d[0] * off; cp.y = part.y + d[1] * off; } else { cp.x = part.x - d[1] * off; cp.y = part.y + d[0] * off; }
          this.sh.parts.push(cp);
          this.plantDock(cp);
          this.commit(before);
        }
        else if (what === 'del') this.deleteSel();
        else if (what === 'rot') this.rotateSel();
        else await this.editProps();
        this.saveSoon();
      },
      onFupSave: (f) => { this.nb.fup = f; this.saveSoon(); toast('FUP gespeichert'); },
      onUndo: () => { this.undo(); this.saveSoon(); },
      reopen: (opt) => this.openPlant(opt),
    });
  }

  /** SPS (LOGO!/S7) im Stromlaufplan mit FUP programmieren – Eingänge I…, Ausgänge Q… */
  async plcProgram(part) {
    const sym = getSym(part.type);
    const { openFupEditor } = await import('./fup.js');
    const names = sym.pins.map((p) => p[2]);
    const signals = names.filter((n) => /^(I|DI|AI)/.test(n)).map((n) => ({ key: 'in:' + n, label: `${n}${part.ref ? ' (' + part.ref + ')' : ''}`, group: 'Eingänge' }));
    const pairs = names.filter((n) => /^Q/.test(n)).every((n) => /\.[12]$/.test(n));
    const actions = names.filter((n) => /^(Q|DQ)/.test(n) && !(pairs && /\.2$/.test(n))).map((n) => ({ key: 'out:' + n, label: `${pairs ? n.replace(/\.1$/, '') : n}${part.ref ? ' (' + part.ref + ')' : ''}`, group: 'Ausgänge' }));
    const r = await openFupEditor({ fup: part.fup, signals, actions, title: `Programm ${part.ref || ''} · ${sym.name}`, live: () => (this.sim && this.sim.plc && this.sim.plc.get(part.id) ? this.sim.plc.get(part.id).rt : null) });
    if (!r) return;
    const before = this.snap();
    part.fup = r;
    this.commit(before);
    if (this.sim) { const S = this.sim.constructor; this.sim = new S(this.sheets(), this.analysis()); this.simChanged(); }
    toast('SPS-Programm gespeichert – in der Simulation (▶) aktiv');
  }

  async fupDialog() {
    const { openFupEditor, plantIO } = await import('./fup.js');
    const io = plantIO(this.sheets().flatMap((s) => s.parts));
    const r = await openFupEditor({ fup: this.nb.fup, signals: io.signals, actions: io.actions, title: `FUP-Steuerung · ${this.nb.name}` });
    if (r) { this.nb.fup = r; this.saveSoon(); toast('FUP gespeichert – in der 3D-Simulation aktiv'); }
  }

  exportWireList() {
    const W = this.cabWiring(this.idx);
    if (!W) { toast('Zuerst einen Stromlaufplan verknüpfen (Mehr → Stromlaufplan verknüpfen)'); return; }
    offerFile(this.csv(this.cabWireMod.wireListRows(W)), `${safeFileName(this.nb.name)} – Leitungsliste.csv`, 'Leitungsliste ist fertig');
  }

  // ------------------------------------------------------------ Simulation
  async startSim() {
    const { Simulator } = await import('./sim.js');
    this.A = null;
    this.clearSel();
    this.sim = new Simulator(this.sheets(), this.analysis());
    this.simLast = performance.now();
    this.simTimer = setInterval(() => {
      if (!this.sim) return;
      const now = performance.now();
      this.sim.step(Math.min(0.5, (now - this.simLast) / 1000));
      this.simLast = now;
      this.traceTick();
      this.simChanged(true);
    }, 100);
    const b = this.root.querySelector('[data-a="simulate"]');
    if (b) { b.innerHTML = icon('stop'); b.classList.add('on'); b.title = 'Simulation beenden'; }
    this.root.classList.add('simulating');
    this.simChanged();
    toast('Simulation: Taster/Schalter antippen (gestrichelter Kreis) – Taster halten = gedrückt');
  }

  // ------------------------------------------------ Zeitverlauf (Impulsdiagramm der letzten 20 s)
  traceTick() {
    const S = this.sim; if (!S) return;
    this.trace = this.trace || { t: 0, h: new Map(), info: new Map() };
    const T = this.trace;
    if (S.t - T.t < 0.25 && T.h.size) return;
    T.t = S.t;
    for (const sg of S.traceSignals()) { const h = T.h.get(sg.key) || []; h.push(sg.on ? 1 : 0); if (h.length > 80) h.shift(); T.h.set(sg.key, h); T.info.set(sg.key, sg); }
    for (const [k, h] of T.h) if (!T.info.has(k)) T.h.delete(k);
    if (this.tracePanel && !this.tracePanel.hidden) this.drawTrace();
  }
  drawTrace() {
    const T = this.trace, P = this.tracePanel; if (!T || !P) return;
    const W = 150, HIST = 80;
    const path = (h) => { const dx = W / HIST, x0 = W - h.length * dx, y = (v) => (v ? 2 : 12); let d = `M${x0.toFixed(1)} ${y(h[0])}`; h.forEach((v, i) => { if (i && v !== h[i - 1]) { const x = (x0 + i * dx).toFixed(1); d += `L${x} ${y(h[i - 1])}L${x} ${y(v)}`; } }); return d + `L${W} ${y(h[h.length - 1])}`; };
    const rows = [...T.info.values()].sort((a, b) => a.kind - b.kind || a.label.localeCompare(b.label, 'de', { numeric: true }));
    P.replaceChildren(el('div', { class: 'p3d-h' }, 'Zeitverlauf', el('small', null, ' · letzte 20 s · oben = 1')),
      ...(rows.length ? rows.map((sg) => { const h = T.h.get(sg.key) || [0]; const on = h[h.length - 1];
        return el('div', { class: `sch-tr k${sg.kind} ${on ? 'on' : ''}`, title: sg.sub }, el('b', null, sg.label), el('em', { html: `<svg viewBox="0 0 ${W} 14" preserveAspectRatio="none" aria-hidden="true"><path d="${path(h)}"/></svg>` }), el('i', null, on ? '1' : '0')); })
        : [el('div', { class: 'muted' }, 'Keine Bauteile mit BMK im Plan.')]));
  }
  toggleTrace() {
    if (!this.tracePanel) { this.tracePanel = el('div', { class: 'sch-trace glass', hidden: true, role: 'status', 'aria-label': 'Zeitverlauf der Simulation' }); this.root.append(this.tracePanel); }
    this.tracePanel.hidden = !this.tracePanel.hidden;
    if (!this.tracePanel.hidden) { this.traceTick(); this.drawTrace(); }
    this.simBar();
  }

  stopSim() {
    clearInterval(this.simTimer);
    this.trace = null; if (this.tracePanel) this.tracePanel.hidden = true;
    this.sim = null; this.simMeasure = false; this.probe = null;
    const b = this.root.querySelector('[data-a="simulate"]');
    if (b) { b.innerHTML = icon('play'); b.classList.remove('on'); b.title = 'Simulation starten'; }
    this.root.classList.remove('simulating');
    this.updateCtx();
    this.draw();
  }

  simChanged(tick) {
    if (!this.sim) return;
    for (const ev of this.sim.events.splice(0)) toast(ev, { ms: 3500 });
    const sum = this.sim.summary().join(', ');
    const key = sum + (this.sim.short ? '!' : '');
    if (!tick || key !== this.simKey) { this.simKey = key; this.simBar(); }
    this.draw();
  }

  simBar() {
    const box = this.ctxInner;
    if (!box || !this.sim) return;
    box.innerHTML = '';
    const on = this.sim.summary();
    box.append(
      el('span', { class: 'sim-dot' }), el('b', { class: 'sim-t' }, 'Simulation'),
      el('span', { class: 'ctx-hint' }, on.length ? 'Ein: ' + on.join(', ') : 'Alles aus – Taster/Schalter antippen'),
      el('span', { class: 'ctx-sep' }),
      el('button', { class: `ctx-btn ${this.simMeasure ? 'on' : ''}`, title: 'Spannung zwischen zwei Punkten messen', onclick: () => { this.simMeasure = !this.simMeasure; this.probe = null; this.simBar(); this.draw(); if (this.simMeasure) toast('Messen: auf zwei Anschlüsse oder Leitungen tippen – die Spannung wird angezeigt', { ms: 3500 }); } }, this.simMeasure ? 'Messen ✓' : 'Messen'),
      el('button', { class: `ctx-btn ${this.tracePanel && !this.tracePanel.hidden ? 'on' : ''}`, title: 'Impulsdiagramm: wann welcher Taster, welche Spule, welcher Verbraucher an war', onclick: () => this.toggleTrace() }, 'Zeitverlauf'),
      el('button', { class: `ctx-btn ${this.sim.fault ? 'on' : ''}`, onclick: (e) => this.faultMenu(e.currentTarget) }, this.sim.fault ? 'Fehlersuche läuft' : 'Fehlersuche'),
      el('button', { class: 'ctx-btn', onclick: () => { const S = this.sim.constructor, f = this.sim.fault; this.sim = new S(this.sheets(), this.analysis()); this.trace = null; if (f) { this.sim.faults.set(f.part.id, f.kind); this.sim.fault = f; this.sim.step(0); } this.simChanged(); } }, 'Zurücksetzen'),
      el('button', { class: 'ctx-btn danger', onclick: () => this.stopSim() }, 'Beenden'));
  }

  faultMenu(anchor) {
    const S = this.sim;
    menu(anchor, [
      { title: 'Fehlersuche (Übung)' },
      { label: 'Zufälligen Fehler einbauen', icon: 'wand', run: () => {
        const f = S.injectRandomFault();
        if (!f) { toast('In diesem Plan gibt es keine Bauteile für eine Fehlersuche.'); return; }
        this.faultTries = 0;
        toast('Ein Fehler ist versteckt eingebaut. Bediene die Schaltung, miss mit „Messen“ – und melde dann das defekte Bauteil.', { ms: 6000 });
        this.simChanged();
      } },
      { label: 'Defektes Bauteil melden …', icon: 'check', disabled: !S.fault, run: () => this.reportFault() },
      { label: 'Auflösung zeigen', icon: 'info', disabled: !S.fault, run: () => { const f = S.fault; this.showFault(f, false); } },
      { label: 'Fehler entfernen', icon: 'x', disabled: !S.fault, run: () => { S.clearFaults(); toast('Fehler entfernt – Schaltung ist wieder in Ordnung'); this.simChanged(); } },
    ]);
  }

  async reportFault() {
    const S = this.sim; if (!S || !S.fault) return;
    const A = this.analysis();
    const cands = [...new Map(S.faultCandidates().map((c) => [c.part.id, c])).values()];
    const where = (part) => { const s = this.pages.findIndex((p) => p.sch.parts.includes(part)); return s >= 0 ? `Blatt ${s + 1}` : ''; };
    const list = el('div', { class: 'move-list' }, cands.map((c) => el('button', { class: 'move-item', dataset: { id: c.part.id } },
      el('b', null, c.part.ref || '–'), el('span', null, ` ${getSym(c.part.type).name}${(A.pinLabels.get(c.part.id) || []).length ? ' ' + A.pinLabels.get(c.part.id).join('-') : ''} · ${where(c.part)}`))));
    const id = await dialog({ title: 'Welches Bauteil ist defekt?', body: el('div', null, el('p', { class: 'field-hint' }, 'Tipp: Messen zeigt, wo die Spannung „verschwindet“. Gleiches Potential = 0 V über einem geschlossenen Kontakt.'), list), buttons: [{ label: 'Abbrechen', value: null }],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(b.dataset.id); }) });
    if (!id) return;
    this.faultTries = (this.faultTries || 0) + 1;
    if (id === S.fault.part.id) this.showFault(S.fault, true);
    else toast(`Leider nicht – ${this.faultTries}. Versuch. Miss weiter!`, { ms: 3500 });
  }

  showFault(f, found) {
    this.sel.parts = new Set([f.part.id]);
    const s = this.pages.findIndex((p) => p.sch.parts.includes(f.part));
    if (s >= 0 && s !== this.idx) this.goSheet(s);
    dialog({ title: found ? `Richtig gefunden${this.faultTries ? ` (${this.faultTries}. Versuch)` : ''}! 🎉` : 'Auflösung', body: el('p', null, f.text),
      buttons: [{ label: 'Neuer Fehler', value: 'new' }, { label: 'Fehler beheben', value: 'fix', primary: true }] }).then((v) => {
      if (!this.sim) return;
      if (v === 'new') { this.sim.injectRandomFault(); this.faultTries = 0; toast('Neuer Fehler eingebaut – viel Erfolg!'); }
      else if (v === 'fix') this.sim.clearFaults();
      this.clearSel(); this.simChanged();
    });
  }

  /** Messpunkt (Netz) an einer Stelle: Anschluss eines Bauteils oder Leitung */
  probeAt(wx, wy) {
    const tol = 12 / this.view.s;
    let best = null, bd = tol;
    for (const part of this.sh.parts) {
      const nets = this.sim.pinNet.get(part.id); if (!nets) continue;
      for (const q of partPins(part)) { const d = Math.hypot(q.x - wx, q.y - wy); if (d < bd && nets[q.i]) { bd = d; best = { net: nets[q.i], x: q.x, y: q.y }; } }
    }
    if (best) return best;
    const hw = this.hitWire(wx, wy, tol);
    if (hw) {
      const p = hw.w.pts;
      for (const part of this.sh.parts) {
        const nets = this.sim.pinNet.get(part.id); if (!nets) continue;
        for (const q of partPins(part)) for (let j = 0; j + 2 < p.length; j += 2) if (nets[q.i] && segDist(q.x, q.y, p[j], p[j + 1], p[j + 2], p[j + 3]) < 0.3) return { net: nets[q.i], x: wx, y: wy };
      }
    }
    return null;
  }

  async action(a, b) {
    switch (a) {
      case 'back': await this.app.closeEditor(); break;
      case 'lib': this.toggleLib(); break;
      case 'closelib': this.toggleLib(false); break;
      case 'rename': { const v = await prompt('Plan umbenennen', this.nb.name, { okLabel: 'Umbenennen' }); if (v) { this.nb.name = v; this.root.querySelector('.ed-title .t').textContent = v; this.saveSoon(); } break; }
      case 'sheets': this.sheetMenu(b); break;
      case 'netlabel': this.startPlace('net'); break;
      case 'rotate': if (this.tool === 'place') { this.placeRot = ((this.placeRot || 0) + 1) % 4; this.draw(); } else this.rotateSel(); break;
      case 'mirror': if (this.tool === 'place') { this.placeMir = !this.placeMir; this.draw(); } else this.mirrorSel(); break;
      case 'delete': this.deleteSel(); break;
      case 'lock': {
        if (!this.selCount()) { toast('Erst Bauteile auswählen, dann sperren'); break; }
        const sel = this.selected();
        this.lockSel(!(sel.parts.some((p) => p.lock) || sel.texts.some((t) => t.lock)));
        break;
      }
      case 'check': this.checkDialog(); break;
      case 'face': this.faceMenu(b); break;
      case 'fup': this.fupDialog(); break;
      case 'simulate': if (this.sim) this.stopSim(); else this.startSim(); break;
      case 'plantex': this.plantDialog(); break;
      case 'plantwiz': this.plantWizard(); break;
      case 'view3d': {
        this.saveSoon && this.saveSoon();
        if (this.kind === 'plant') {
          try { await this.openPlant(); }
          catch (e) { console.error(e); toast('3D-Ansicht konnte nicht geöffnet werden (WebGL?)'); }
          break;
        }
        try {
          const { openCabinet3D } = await import('./cab3d.js');
          await this.openCab3D();
        } catch (e) { console.error(e); toast('3D-Ansicht konnte nicht geöffnet werden (WebGL?)'); }
        break;
      }
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'fit': this.fit(); break;
      case 'export': this.exportMenu(b); break;
      case 'more': this.moreMenu(b); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ Blätter
  refreshSheet() {
    const chip = this.root.querySelector('.chapter-chip');
    chip.querySelector('.dot').style.background = '#6a5cff';
    chip.querySelector('.cn').textContent = `${this.idx + 1}: ${this.sh.meta.title || 'Blatt'}`;
    if (this.kind === 'cabinet') this.updateCtx();
    this.clearSel();
    this.draft = null;
    this.draw();
  }

  goSheet(i) { this.idx = clamp(i, 0, this.pages.length - 1); this.refreshSheet(); this.fit(); }

  sheetMenu(anchor) {
    const items = [{ title: 'Blätter' }];
    this.pages.forEach((p, i) => items.push({ label: `${i + 1}: ${p.sch.meta.title || 'Blatt'}`, icon: 'file', checked: i === this.idx, run: () => this.goSheet(i) }));
    items.push({ sep: true },
      { label: 'Neues Blatt', icon: 'plus', run: () => this.addSheet() },
      ...(this.kind === 'schematic' || this.kind === 'install' ? [{ label: 'Schaltungsvorlage einfügen …', icon: 'book', run: () => this.circuitDialog() }] : []),
      ...(this.kind === 'plant' ? [{ label: 'Beispielanlage einfügen …', icon: 'book', run: () => this.plantDialog() }, { label: 'Linien-Assistent …', icon: 'plus', run: () => this.plantWizard() }, { label: 'Anlage in 3D prüfen …', icon: 'check', run: () => this.openPlant({ check: true }) }] : []),
      ...(this.kind === 'plant' ? [{ label: 'Stromlaufplan aus Anlage erzeugen', icon: 'circuit', run: () => this.plantGenSchematic() }] : []),
      { label: 'Blatt duplizieren', icon: 'duplicate', run: () => this.addSheet(true) },
      { label: 'Schriftfeld bearbeiten …', icon: 'pencil', run: () => this.titleDialog() },
      { label: 'Blatt nach vorne', icon: 'arrowUp', disabled: this.idx === 0, run: () => this.moveSheet(-1) },
      { label: 'Blatt nach hinten', icon: 'arrowDown', disabled: this.idx === this.pages.length - 1, run: () => this.moveSheet(1) },
      { label: 'Blatt löschen', icon: 'trash', danger: true, disabled: this.pages.length < 2, run: () => this.deleteSheet() });
    menu(anchor, items);
  }

  // ------------------------------------------------------------ Schaltschrank: Flächen (Platte, Tür, Wände – innen/außen)
  faceIndex(face) {
    return this.pages.findIndex((p) => (p.sch.meta.mount || 'plate') === face && (face !== 'plate' || !p.sch.meta.mount));
  }

  /** Gehäusemaße (mm) – aus der Montageplatte geschätzt, änderbar. */
  cabBox() {
    if (this.nb.cabBox) return this.nb.cabBox;
    const pl = this.pages.find((p) => !p.sch.meta.mount || p.sch.meta.mount === 'plate');
    const w = pl && (pl.sch.walls || []).find((x) => x.kind === 'plate');
    let W = 600, H = 800;
    if (w) { W = Math.abs(w.pts[2] - w.pts[0]) / this.cabK; H = Math.abs(w.pts[3] - w.pts[1]) / this.cabK; }
    return { w: Math.ceil((W + 50) / 50) * 50, h: Math.ceil((H + 50) / 50) * 50, d: 250 };
  }

  faceDims(face) {
    const b = this.cabBox();
    if (face.startsWith('door')) return [b.w, b.h];
    if (face.startsWith('left') || face.startsWith('right')) return [b.d, b.h];
    return [b.w, b.d];
  }

  faceMenu(anchor) {
    const cur = this.sh.meta.mount || 'plate';
    const has = (f) => this.faceIndex(f) >= 0;
    const B = (f, short) => {
      const b = el('button', { class: `face-tile ${cur === f ? 'on' : ''} ${has(f) ? 'has' : ''}`, type: 'button', title: faceName(f) }, short);
      b.addEventListener('click', () => { closePopover(); this.goFace(f); });
      return b;
    };
    const box = this.cabBox();
    const inp = (v) => el('input', { class: 'inp face-num', type: 'number', min: '100', step: '50', value: String(v) });
    const wI = inp(box.w), hI = inp(box.h), dI = inp(box.d);
    const save = () => { const nb = { w: +wI.value || box.w, h: +hI.value || box.h, d: +dI.value || box.d }; this.nb.cabBox = nb; this.saveSoon(); };
    [wI, hI, dI].forEach((x) => x.addEventListener('change', save));
    popover(anchor, el('div', { class: 'face-pop' },
      el('div', { class: 'pal-title' }, 'Welche Fläche bestücken?'),
      el('div', { class: 'face-net' },
        el('div', { class: 'face-row' }, el('span'), el('div', { class: 'face-pair' }, B('top-out', 'Dach außen'), B('top-in', 'Dach innen')), el('span')),
        el('div', { class: 'face-row' },
          el('div', { class: 'face-pair v' }, B('left-out', 'Links außen'), B('left-in', 'Links innen')),
          B('plate', 'Montage­platte'),
          el('div', { class: 'face-pair v' }, B('right-in', 'Rechts innen'), B('right-out', 'Rechts außen'))),
        el('div', { class: 'face-row' }, el('span'), el('div', { class: 'face-pair' }, B('door-in', 'Tür innen'), B('door-out', 'Tür außen')), el('span')),
        el('div', { class: 'face-row' }, el('span'), el('div', { class: 'face-pair' }, B('bottom-in', 'Boden innen'), B('bottom-out', 'Boden außen')), el('span'))),
      el('div', { class: 'face-legend' }, el('span', { class: 'face-dot' }), 'bereits bestückt'),
      el('div', { class: 'pal-title' }, 'Aufbau auf'),
      el('div', { class: 'face-base' }, ...CAB_BASES.map(([id, name]) => {
        const pg = this.pages[this.faceIndex('plate')], pl = pg && (pg.sch.walls || []).find((w) => w.kind === 'plate');
        return el('button', { class: `chip ${baseOf(pl) === id ? 'on' : ''}`, type: 'button', onclick: () => {
          closePopover();
          if (!pl) { this.plateBase = id; this.setTool('plate'); toast('Unterlage aufziehen: Ecke zu Ecke'); return; }
          const prev = this.idx; this.goSheet(this.faceIndex('plate'));
          const w = this.sh.walls.find((x) => x.id === pl.id); if (w) this.setBase(w, id);
          if (prev !== this.idx) this.draw();
        } }, name);
      })),
      el('div', { class: 'pal-title' }, 'Gehäuse (mm)'),
      el('div', { class: 'face-box' }, el('label', null, 'B', wI), el('label', null, 'H', hI), el('label', null, 'T', dI))));
  }

  goFace(face) {
    let i = this.faceIndex(face);
    if (i < 0) {
      // Blatt für diese Fläche anlegen – mit Umriss in echten Maßen
      const ref = this.pages[this.idx];
      const p = store.newPage(this.nb.id, { template: 'blank', sec: ref.sec });
      p.sch = newSheetData(ref.sch.size, faceName(face));
      p.sch.meta.mount = face;
      p.sch.meta.scale = `1:${Math.round(1 / this.cabK)}`;
      const [W, H] = this.faceDims(face);
      const k = this.cabK, x0 = 22, y0 = 26;
      p.sch.walls = [{ id: uid(), kind: 'plate', face: true, pts: [x0, y0, x0 + W * k, y0 + H * k], label: `${faceName(face)} ${W} × ${H} mm` }];
      if (!this.nb.cabBox) this.nb.cabBox = this.cabBox();
      this.pages.push(p);
      i = this.pages.length - 1;
      this.A = null;
      this.saveSoon();
      toast(`${faceName(face)}: Geräte aus der Bibliothek platzieren – Hutschienen und Kanäle gehen hier auch`, { ms: 4000 });
    }
    this.goSheet(i);
  }

  addSheet(dup) {
    const ref = this.pages[this.idx];
    const p = store.newPage(this.nb.id, { template: 'blank', sec: ref.sec });
    p.sch = dup ? JSON.parse(JSON.stringify(ref.sch)) : newSheetData(ref.sch.size, `Blatt ${this.pages.length + 1}`);
    if (dup) {
      for (const x of [...p.sch.parts, ...p.sch.wires, ...p.sch.texts]) x.id = uid();
      p.sch.meta.title = (p.sch.meta.title || 'Blatt') + ' (Kopie)';
    }
    this.pages.splice(this.idx + 1, 0, p);
    this.A = null;
    this.saveSoon();
    this.goSheet(this.idx + 1);
    toast(`Blatt ${this.idx + 1} angelegt`);
  }

  moveSheet(d) {
    const j = this.idx + d;
    [this.pages[this.idx], this.pages[j]] = [this.pages[j], this.pages[this.idx]];
    this.idx = j; this.A = null; this.saveSoon(); this.refreshSheet();
  }

  async deleteSheet() {
    if (!(await confirm('Blatt löschen?', `„${this.sh.meta.title || 'Blatt'}“ wird gelöscht.`, 'Löschen', true))) return;
    const [p] = this.pages.splice(this.idx, 1);
    this.removed = [...(this.removed || []), p.id];
    this.hist = []; this.redoStack = [];
    this.A = null; this.saveSoon();
    this.goSheet(Math.min(this.idx, this.pages.length - 1));
  }

  /** Positionen in Listenreihenfolge vergeben: 1 Platte, 2 Hutschienen, 3 Kanal, dann 4, 5, 6 … für Geräte ohne Position */
  autoPos() {
    const rows = cabListRows(this.sh, this.nb.cabGroup !== false).filter((r) => !r.wallRow && r.extra == null && !r.head && (r.parts || []).length);
    const used = new Set(cabListRows(this.sh, this.nb.cabGroup !== false).map((r) => String(r.pos || '')).filter(Boolean));
    let n = 4, k = 0;
    const before = this.snap();
    for (const r of rows) {
      if (r.parts.every((p) => p.pos)) continue;
      while (used.has(String(n))) n++;
      for (const p of r.parts) p.pos = String(n);
      used.add(String(n)); n++; k++;
    }
    if (!k) { toast('Alle Geräte haben schon eine Position'); return; }
    this.nb.cabPos = true;
    this.commit(before);
    toast(`${k} Positionen vergeben – im Plan antippen zum Ändern, ziehen zum Verschieben`);
  }

  async editLabel(h) {
    const v = await prompt(h.kind === 'pos' ? 'Positionsnummer' : 'Betriebsmittelkennzeichen (BMK)', h.text, { okLabel: 'Übernehmen', placeholder: h.kind === 'pos' ? 'z. B. 4.22 – leer = keine' : '-Q1' });
    if (v == null) return;
    const before = this.snap();
    if (h.kind === 'pos') { if (h.wall) h.obj.pos = v.trim(); else if (v.trim()) h.obj.pos = v.trim(); else delete h.obj.pos; }
    else h.obj.ref = v.trim();
    this.commit(before);
  }

  /** Geräteliste im Aufbauplan: Antippen öffnet die ganze Liste als große, bearbeitbare Tabelle */
  async editListCell(cell) {
    const M = (this.sh.meta = this.sh.meta || {});
    const group = this.nb.cabGroup !== false;
    const rows = cabListRows(this.sh, group).map((r) => ({ r, v: { pos: String(r.pos ?? ''), ref: String(r.ref ?? ''), qty: String(r.qty ?? ''), name: String(r.name ?? ''), typ: String(r.typ ?? '') }, del: false }));
    const heads = listHeads(M);
    const defTitle = `Geräte – ${faceName(M.mount)}${group ? ' (zusammengefasst)' : ''}`;
    const titleIn = el('input', { class: 'inp', type: 'text', value: M.listTitle || defTitle });
    const headIns = heads.map((h) => el('input', { class: 'inp gl-h', type: 'text', value: h }));
    const table = el('div', { class: 'gl-table' });
    let focusEl = null;
    const fixedQty = (r) => r.extra == null && (r.wallRow || r.strip || r.mass || (r.parts || []).length !== 1);
    const render = () => {
      table.replaceChildren(el('div', { class: 'gl-row gl-head' }, ...headIns, el('span')));
      rows.forEach((x, i) => {
        if (x.del) return;
        const mk = (k) => {
          const ro = (k === 'qty' && fixedQty(x.r)) || (k === 'ref' && x.r.wallRow);
          const n = el('input', { class: `inp gl-c gl-${k}`, type: 'text', value: x.v[k], inputmode: k === 'qty' ? 'numeric' : null, disabled: ro ? true : null, title: ro ? 'Ergibt sich aus den gesetzten Teilen' : null });
          n.addEventListener('input', () => { x.v[k] = n.value; });
          if (cell.row && listKey(cell.row) === listKey(x.r) && ['pos', 'ref', 'qty', 'name', 'typ'][cell.col] === k && !ro && !focusEl) focusEl = n;
          return n;
        };
        const mv = (d) => el('button', { type: 'button', class: 'gl-b', 'aria-label': d < 0 ? 'Nach oben' : 'Nach unten', html: icon(d < 0 ? 'chevronUp' : 'chevronDown'),
          disabled: x.r.wallRow ? true : null,
          onclick: () => { let j = i + d; while (rows[j] && rows[j].del) j += d; if (!rows[j] || rows[j].r.wallRow) return; [rows[i], rows[j]] = [rows[j], rows[i]]; render(); } });
        const objs = x.r.walls || x.r.parts || [];
        if (x.hide == null) x.hide0 = x.hide = objs.length ? objs.every((o) => o.posHide) : false;
        const eye = objs.length ? el('button', { type: 'button', class: `gl-b${x.hide ? ' off' : ''}`, title: x.hide ? 'Position in der Zeichnung ausgeblendet' : 'Position in der Zeichnung sichtbar', 'aria-label': 'Position in der Zeichnung zeigen', html: icon(x.hide ? 'eyeOff' : 'eye'), onclick: () => { x.hide = !x.hide; render(); } }) : null;
        const tools = el('div', { class: 'gl-tools' }, eye, mv(-1), mv(1),
          x.r.extra != null ? el('button', { type: 'button', class: 'gl-b danger', 'aria-label': 'Zeile löschen', html: icon('trash'), onclick: () => { x.del = true; render(); } }) : null);
        table.append(el('div', { class: `gl-row${x.r.head ? ' head' : ''}` }, mk('pos'), mk('ref'), mk('qty'), mk('name'), mk('typ'), tools));
      });
    };
    render();
    const add = el('button', { type: 'button', class: 'btn sm', onclick: () => { rows.push({ r: { extra: -1 }, v: { pos: '', ref: '', qty: '1', name: '', typ: '' }, del: false }); render(); const ins = table.querySelectorAll('.gl-row:last-child .gl-c'); if (ins[3]) ins[3].focus(); } }, '+ Zeile');
    const body = el('div', { class: 'gl' },
      field('Titel', titleIn),
      table,
      el('div', { class: 'gl-foot' }, add, el('span', { class: 'field-hint' }, 'Alles antippen und ändern. Mit den Pfeilen Zeilen verschieben. Änderungen gelten auch für die Bauteile im Plan.')));
    const res = await dialog({ title: 'Geräteliste bearbeiten', wide: true, body,
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }],
      onOpen: () => { const t = cell.kind === 'title' ? titleIn : cell.kind === 'head' ? headIns[cell.col] : focusEl; if (t) { t.focus(); t.select && t.select(); } } });
    if (!res) return;
    const before = this.snap();
    const t = titleIn.value.trim();
    M.listTitle = t && t !== defTitle ? t : undefined;
    const ph = headIns[0].value.trim();
    M.listPosHead = ph && ph !== 'Pos.' ? ph : undefined;
    const hs = headIns.slice(1).map((n, i) => (n.value.trim() && n.value.trim() !== LIST_HEADS[i] ? n.value.trim() : ''));
    M.listHeads = hs.some(Boolean) ? hs : undefined;
    const extra = [], order = [];
    for (const x of rows) {
      if (x.del) continue;
      const r = x.r, v = { pos: x.v.pos.trim(), ref: x.v.ref.trim(), qty: x.v.qty.trim(), name: x.v.name.trim(), typ: x.v.typ.trim() };
      if (r.extra != null) { extra.push(v); order.push('x' + (extra.length - 1)); continue; }
      if (x.hide != null && x.hide !== x.hide0) for (const o of r.walls || r.parts || []) { if (x.hide) o.posHide = true; else delete o.posHide; }
      if (r.wallRow) {
        // Montageplatte / Hutschienen / Kanal: Position, Benennung, Typ
        for (const w of r.walls) {
          if (v.pos !== String(r.pos)) { if (v.pos === (POS_DEF[w.kind] || '')) delete w.pos; else w.pos = v.pos; }
          if (v.name !== String(r.name)) w.desc = v.name || undefined;
          if (v.typ !== String(r.typ)) w.note = v.typ || undefined;
        }
        continue;
      }
      const parts = r.parts || [];
      order.push(listKey(r));
      const strip = String(r.ref).split(':')[0];
      for (const p of parts) {
        const sy = getSym(p.type);
        if (v.ref !== String(r.ref)) p.ref = r.strip ? v.ref.split(':')[0] : v.ref;
        if (v.pos !== String(r.pos || '')) { if (v.pos) p.pos = v.pos; else delete p.pos; }
        if (r.head) continue;
        if (v.name !== String(r.name)) { if (!v.name || v.name === sy.name) delete p.desc; else p.desc = v.name; }
        if (v.typ !== String(r.typ || '')) p.note = v.typ;
        if (!fixedQty(r)) { const n = Math.max(1, Math.round(+v.qty || 1)); if (n > 1) p.qty = n; else delete p.qty; }
      }
      if (r.head && v.name !== String(r.name)) { M.headNames = { ...(M.headNames || {}) }; if (v.name) M.headNames[strip] = v.name; else delete M.headNames[strip]; }
    }
    M.listExtra = extra.length ? extra : undefined;
    M.listOrder = order;
    this.commit(before);
    this.draw();
  }

  async titleDialog() {
    const m = this.nb.schMeta, sm = this.sh.meta;
    const inp = (v, ph) => el('input', { class: 'inp', type: 'text', value: v || '', placeholder: ph || '' });
    const f = { project: inp(m.project), company: inp(m.company), author: inp(m.author), title: inp(sm.title), date: inp(sm.date), rev: inp(sm.rev, 'z. B. A'), scale: inp(sm.scale, this.kind === 'install' ? 'z. B. 1:50' : 'optional') };
    const sizeSel = el('select', { class: 'inp' }, Object.entries(SHEET_SIZES).map(([k, s]) => el('option', { value: k, selected: k === this.sh.size ? true : null }, s.label)));
    const fld = (l, n) => el('div', { class: 'field' }, el('div', { class: 'field-label' }, l), n);
    const r = await dialog({
      title: 'Schriftfeld', wide: true,
      body: el('div', { class: 'form-grid' },
        fld('Projekt (alle Blätter)', f.project), fld('Firma / Schule (alle Blätter)', f.company), fld('Zeichner (alle Blätter)', f.author),
        fld('Blatt / Funktion', f.title), fld('Datum', f.date), fld('Revision', f.rev), fld('Maßstab', f.scale), fld('Blattgröße', sizeSel)),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', value: true, primary: true }],
    });
    if (!r) return;
    const before = this.snap();
    Object.assign(m, { project: f.project.value, company: f.company.value, author: f.author.value });
    Object.assign(sm, { title: f.title.value, date: f.date.value, rev: f.rev.value, scale: f.scale.value });
    this.sh.size = sizeSel.value;
    this.commit(before);
    this.refreshSheet();
    this.fit();
  }

  // ------------------------------------------------------------ Treffer
  hitPart(x, y) {
    const parts = this.sh.parts;
    for (let i = parts.length - 1; i >= 0; i--) {
      const b = partBox(parts[i]);
      if (x >= b.x0 - 1.5 && x <= b.x1 + 1.5 && y >= b.y0 - 1.5 && y <= b.y1 + 1.5) return parts[i];
    }
    return null;
  }
  hitWire(x, y, tol) {
    for (let i = this.sh.wires.length - 1; i >= 0; i--) {
      const w = this.sh.wires[i], p = w.pts;
      for (let j = 0; j + 2 < p.length; j += 2) if (segDist(x, y, p[j], p[j + 1], p[j + 2], p[j + 3]) <= tol) return { w, seg: j / 2 };
    }
    return null;
  }
  hitText(x, y) {
    for (const t of this.sh.texts) {
      const lines = String(t.text).split('\n');
      const w = Math.max(...lines.map((l) => l.length)) * t.size * 0.55;
      if (x >= t.x - 1 && x <= t.x + w + 1 && y >= t.y - t.size && y <= t.y + lines.length * t.size * 1.25) return t;
    }
    return null;
  }
  /** Anschlusspunkt in der Nähe (Pins, Leitungsenden/-ecken). */
  snapTarget(x, y, tol) {
    let best = null, bd = tol;
    for (const part of this.sh.parts) for (const p of partPins(part)) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = [p.x, p.y]; } }
    for (const w of this.sh.wires) for (let i = 0; i < w.pts.length; i += 2) { const d = Math.hypot(w.pts[i] - x, w.pts[i + 1] - y); if (d < bd) { bd = d; best = [w.pts[i], w.pts[i + 1]]; } }
    return best;
  }
  isConnPoint(x, y) {
    if (this.sh.parts.some((p) => partPins(p).some((q) => same(q.x, q.y, x, y)))) return true;
    return this.sh.wires.some((w) => { const p = w.pts; for (let i = 0; i < p.length; i += 2) if (same(p[i], p[i + 1], x, y)) return true; for (let i = 0; i + 2 < p.length; i += 2) if (onSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3])) return true; return false; });
  }

  // ------------------------------------------------------------ Eingabe
  pt(e) { return { id: e.pointerId, sx: e.clientX - this.rect.left, sy: e.clientY - this.rect.top, type: e.pointerType || 'mouse', t: e.timeStamp }; }

  fingerPans() {
    const st = getSettings();
    return st.finger === 'pan' || (st.finger !== 'draw' && st.pencilSeen);
  }

  onDown(e) {
    e.preventDefault();
    closePopover();
    this.rect = this.canvas.getBoundingClientRect();
    const p = this.pt(e);
    try { this.canvas.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    this.pointers.set(p.id, { ...p, x0: p.sx, y0: p.sy });
    if (p.type === 'pen' && !getSettings().pencilSeen) saveSettings({ pencilSeen: true });
    const touches = [...this.pointers.values()].filter((q) => q.type === 'touch');
    if (p.type === 'touch') {
      if (touches.length === 1) this.tap = { t0: p.t, max: 1, moved: false };
      else if (this.tap) this.tap.max = Math.max(this.tap.max, touches.length);
    }
    if (touches.length >= 2) {
      // zwei Finger: bewegen und zoomen (angefangene Aktion verwerfen)
      if (this.drag && this.drag.before) this.restoreDrag();
      if (this.drag && this.drag.kind === 'ink') this.inkDraft = null;
      this.drag = null; this.band = null; this.lassoPts = null;
      if (this.draft && this.draft.dragging) this.draft = null;
      const [a, b] = touches;
      this.pinch = { d: Math.hypot(b.sx - a.sx, b.sy - a.sy) || 1, cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2, v: { ...this.view } };
      this.draw();
      return;
    }
    const [wx, wy] = this.toWorld(p.sx, p.sy);
    const tol = 9 / this.view.s;
    this.down = { ...p, wx, wy, moved: false };
    if (e.button === 1 || e.button === 2) { this.drag = { kind: 'pan', v: { ...this.view } }; return; }
    if (this.sim) {
      if (this.simMeasure) {
        const pr = this.probeAt(wx, wy);
        if (pr) {
          if (!this.probe || this.probe.b) this.probe = { a: pr };
          else { this.probe.b = pr; const m = this.sim.measure(this.probe.a.net, pr.net); this.probe.text = m.text; toast(`Messung ${this.probe.a.net} ↔ ${pr.net}: ${m.text}`, { ms: 4000 }); }
          this.draw(); return;
        }
      }
      // Simulation: Taster drücken / Schalter umlegen, sonst Blatt verschieben
      const part = this.hitPart(wx, wy);
      if (part && this.sim.operable(part)) { this.sim.press(part); this.simPressed = part; this.drag = { kind: 'simpress' }; this.simChanged(); return; }
      if (part && ['motor', 'motor3', 'motor6', 'motor_brake', 'pump', 'fan'].includes(getSym(part.type)?.sim || part.type)) { this.sim.toggleBlock(part); this.simChanged(); return; }
      this.drag = { kind: 'pan', v: { ...this.view } };
      return;
    }
    const finger = p.type === 'touch';
    const T = this.tool;

    // Griffe an Hutschiene / Kanal / Platte: Länge, Breite, Größe ziehen
    if (T === 'select' && this.kind === 'cabinet') {
      const h = this.hitHandle(wx, wy);
      if (h) { this.drag = { kind: 'wend', id: h.w.id, i: h.i, orig: h.w.pts.slice(), t: h.w.t, before: this.snap() }; this.dragInfo = null; return; }
      // Positionsnummer / BMK-Beschriftung: frei verschieben (bleibt mit dem Bauteil verbunden), antippen = Text ändern
      const lh = (this.labelHits || []).find((q) => wx >= q.x0 && wx <= q.x1 && wy >= q.y0 && wy <= q.y1);
      if (lh) { this.drag = { kind: 'label', h: lh, before: this.snap() }; return; }
    }
    // Platzieren: auf ein vorhandenes Bauteil drücken = es verschieben
    if (T === 'place') {
      const part = this.hitPart(wx, wy);
      if (part && !part.lock) { this.clearSel(); this.sel.parts.add(part.id); this.drag = { kind: 'move', before: this.snap(), orig: JSON.parse(JSON.stringify(this.sh)), placeTap: true }; return; }
      this.drag = { kind: 'tap' };
      return;
    }
    if (T === 'text') { this.drag = { kind: 'tap' }; return; }
    if (finger && this.fingerPans() && ['wire', 'wall', 'draw', 'erase', 'lasso', 'plate', 'rail', 'duct'].includes(T)) { this.drag = { kind: 'pan', v: { ...this.view } }; return; }
    if (T === 'wire' || T === 'wall') {
      const s = (T === 'wire' ? this.snapTarget(wx, wy, tol) : this.wallSnap(wx, wy, tol)) || [snap(wx, T === 'wall' ? 2.5 : GRID), snap(wy, T === 'wall' ? 2.5 : GRID)];
      this.drag = { kind: 'wire', start: s, wall: T === 'wall' };
      return;
    }
    if (T === 'plate' || T === 'rail' || T === 'duct') {
      this.drag = { kind: 'shape', shape: T, a: this.cabPt(wx, wy) };
      this.shapeDraft = null;
      return;
    }
    if (T === 'draw') {
      this.inkDraft = { id: uid(), pts: [round1(wx), round1(wy)], ...this.inkStyle() };
      this.drag = { kind: 'ink' };
      this.draw();
      return;
    }
    if (T === 'erase') { this.drag = { kind: 'erase', before: this.snap(), hit: false }; this.eraseAt(wx, wy); return; }
    if (T === 'lasso') {
      const sb = this.selBox();
      if (sb && wx >= sb.x0 && wx <= sb.x1 && wy >= sb.y0 && wy <= sb.y1 && !this.selLocked()) {
        this.drag = { kind: 'move', before: this.snap(), orig: JSON.parse(JSON.stringify(this.sh)) };
        return;
      }
      this.lassoPts = [wx, wy];
      this.drag = { kind: 'lasso' };
      return;
    }
    // Auswählen
    const part = this.hitPart(wx, wy);
    const txt = !part && this.hitText(wx, wy);
    const wire = !part && !txt && this.hitWire(wx, wy, tol * 0.7);
    const ink = !part && !txt && !wire && this.hitInk(wx, wy, tol * 0.7);
    const wall = !part && !txt && !wire && !ink && this.hitWall(wx, wy, tol * 0.7);
    if (part || txt || ink || wall) {
      const it = part || txt || ink || wall;
      const which = part ? 'parts' : txt ? 'texts' : ink ? 'ink' : 'walls';
      if (!this.sel[which].has(it.id)) { if (!e.shiftKey) this.clearSel(); this.sel[which].add(it.id); }
      const dbl = (part || wall) && this.lastTap && this.lastTap.id === it.id && e.timeStamp - this.lastTap.t < 380;
      this.lastTap = part || wall ? { id: it.id, t: e.timeStamp } : null;
      if (this.selLocked()) this.drag = { kind: 'locked', dbl };
      else this.drag = { kind: 'move', before: this.snap(), orig: JSON.parse(JSON.stringify(this.sh)), dbl };
      this.updateCtx(); this.draw();
      return;
    }
    if (wire) {
      if (!this.sel.wires.has(wire.w.id) || this.selCount() > 1) { if (!e.shiftKey) this.clearSel(); this.sel.wires.add(wire.w.id); }
      this.drag = { kind: 'seg', before: this.snap(), wire: wire.w.id, seg: wire.seg, orig: wire.w.pts.slice() };
      this.updateCtx(); this.draw();
      return;
    }
    const cell = (this.listHits || []).find((h) => wx >= h.x0 && wx <= h.x1 && wy >= h.y0 && wy <= h.y1);
    if (cell) { this.drag = { kind: 'pan', v: { ...this.view }, tapClear: true, cell }; return; }
    const tr = titleRect(this.sh);
    const inTitle = wx >= tr.x0 && wx <= tr.x1 && wy >= tr.y0 && wy <= tr.y1;
    if (finger) this.drag = { kind: 'pan', v: { ...this.view }, tapClear: true, title: inTitle };
    else this.drag = { kind: 'band', title: inTitle };
  }

  onMove(e) {
    const p = this.pt(e);
    const q = this.pointers.get(p.id);
    const [wx, wy] = this.toWorld(p.sx, p.sy);
    if (!q) {
      // Schweben (Maus/Pencil)
      if (this.tool === 'place') {
        this.ghostAt = [snap(wx), snap(wy)];
        if (this.scaled() && getSym(this.placeType)?.kind === 'cab') { const g = { type: this.placeType, x: snap(wx, 0.5), y: snap(wy, 0.5), k: this.cabK, rot: this.placeRot || 0 }; this.dock(g); this.ghostAt = [g.x, g.y]; }
        this.draw();
      }
      if (this.tool === 'wire' || this.tool === 'wall') {
        this.hover = this.tool === 'wire' ? this.snapTarget(wx, wy, 9 / this.view.s) : null;
        if (this.draft) this.draft.cursor = this.hover || [snap(wx, this.tool === 'wall' ? 2.5 : GRID), snap(wy, this.tool === 'wall' ? 2.5 : GRID)];
        this.draw();
      }
      return;
    }
    q.sx = p.sx; q.sy = p.sy;
    if (this.tap && Math.hypot(p.sx - q.x0, p.sy - q.y0) > 10) this.tap.moved = true;
    if (this.pinch) {
      const t = [...this.pointers.values()].filter((x) => x.type === 'touch');
      if (t.length < 2) return;
      const [a, b] = t;
      const P = this.pinch, d = Math.hypot(b.sx - a.sx, b.sy - a.sy) || 1;
      const s = clamp(P.v.s * (d / P.d), 0.6, 30);
      const cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
      this.view = { s, x: cx - ((P.cx - P.v.x) * s) / P.v.s, y: cy - ((P.cy - P.v.y) * s) / P.v.s };
      this.draw();
      return;
    }
    const D = this.down;
    if (!D || !this.drag) return;
    const dr = this.drag;
    if (dr.kind === 'ink') {
      const list = (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]).map((ev) => this.toWorld(ev.clientX - this.rect.left, ev.clientY - this.rect.top));
      const pts = this.inkDraft.pts;
      for (const [x, y] of list) if (Math.hypot(x - pts[pts.length - 2], y - pts[pts.length - 1]) > 0.25) pts.push(round1(x), round1(y));
      D.moved = true;
      this.draw();
      return;
    }
    if (dr.kind === 'erase') { this.eraseAt(wx, wy); return; }
    if (dr.kind === 'shape') { this.shapeDraft = this.makeShape(dr.shape, dr.a, this.cabPt(wx, wy)); this.draw(); return; }
    if (!D.moved && Math.hypot(p.sx - D.sx, p.sy - D.sy) > 6) D.moved = true;
    if (!D.moved) return;
    if (dr.kind === 'pan') { this.view.x = dr.v.x + p.sx - D.sx; this.view.y = dr.v.y + p.sy - D.sy; this.draw(); return; }
    if (dr.kind === 'tap' && p.type === 'touch') { dr.kind = 'pan'; dr.v = { ...this.view }; return; }
    if (dr.kind === 'wend') { this.dragHandle(dr, wx, wy); this.draw(); return; }
    if (dr.kind === 'label') { const o = dr.h.o; dr.h.obj[dr.h.key] = [round1(o[0] + wx - D.wx), round1(o[1] + wy - D.wy)]; this.draw(); return; }
    if (dr.kind === 'move') {
      const g = this.scaled() ? 0.5 : GRID;
      this.applyMove(dr.orig, snap(wx - D.wx, g), snap(wy - D.wy, g));
      { const sw = this.selWall(); if (sw) this.snapWallMove(sw); }
      if (this.scaled() && this.sel.parts.size === 1 && !this.sel.walls.size) { const part = this.sh.parts.find((x) => this.sel.parts.has(x.id)); if (part && getSym(part.type)?.kind === 'cab') this.dock(part); }
      this.draw();
      return;
    }
    if (dr.kind === 'seg') { this.applySeg(dr, snap(wx - D.wx), snap(wy - D.wy)); this.draw(); return; }
    if (dr.kind === 'band') { this.band = [D.wx, D.wy, wx, wy]; this.draw(); return; }
    if (dr.kind === 'lasso') { const L = this.lassoPts; if (Math.hypot(wx - L[L.length - 2], wy - L[L.length - 1]) > 0.8) L.push(wx, wy); this.draw(); return; }
    if (dr.kind === 'wire') {
      const g = dr.wall ? 2.5 : GRID;
      const tgt = (dr.wall ? this.wallSnap(wx, wy, 9 / this.view.s) : this.snapTarget(wx, wy, 9 / this.view.s)) || [snap(wx, g), snap(wy, g)];
      this.hover = dr.wall ? null : tgt;
      this.draft = { pts: [...dr.start], cursor: tgt, dragging: true, wall: dr.wall };
      this.draw();
    }
  }

  onUp(e, cancelled) {
    if (this.panCache) requestAnimationFrame(() => this.draw()); // nach der Geste wieder scharf zeichnen
    const p = this.pt(e);
    this.pointers.delete(p.id);
    // Zwei Finger tippen = Rückgängig, drei = Wiederholen (wie beim Schreiben)
    if (p.type === 'touch' && this.tap && ![...this.pointers.values()].some((x) => x.type === 'touch')) {
      const tp = this.tap; this.tap = null;
      if (!tp.moved && !cancelled && p.t - tp.t0 < 380 && tp.max >= 2 && getSettings().tapUndo !== false) {
        this.pinch = null; this.drag = null; this.down = null;
        if (tp.max === 2) { this.undo(); this.flash('Rückgängig'); } else { this.redo(); this.flash('Wiederholen'); }
        return;
      }
    }
    if (this.pinch) { if ([...this.pointers.values()].filter((x) => x.type === 'touch').length < 2) this.pinch = null; this.drag = null; this.down = null; return; }
    if (this.drag && this.drag.kind === 'simpress') { if (this.simPressed && this.sim) this.sim.release(this.simPressed); this.simPressed = null; this.drag = null; this.down = null; this.simChanged(); return; }
    const D = this.down, dr = this.drag;
    this.down = null; this.drag = null;
    if (!D || !dr || cancelled) { this.band = null; this.lassoPts = null; this.inkDraft = null; this.draw(); return; }
    const [wx, wy] = this.toWorld(p.sx, p.sy);
    switch (dr.kind) {
      case 'pan':
        if (dr.tapClear && !D.moved) {
          if (dr.cell) { this.editListCell(dr.cell); break; }
          if (dr.title) { this.titleDialog(); break; }
          this.clearSel(); this.draw();
        }
        break;
      case 'tap':
        if (D.moved) break;
        if (this.tool === 'place') this.placeAt(this.scaled() ? snap(wx, 0.5) : snap(wx), this.scaled() ? snap(wy, 0.5) : snap(wy));
        else if (this.tool === 'text') this.addText(snap(wx, 2.5), snap(wy, 2.5));
        break;
      case 'locked':
        if (D.moved) toast('Gesperrt – zum Verschieben erst entsperren'); else if (dr.dbl) this.editProps();
        break;
      case 'move':
        if (!D.moved) { if (dr.dbl) this.editProps(); break; }
        this.A = null;
        this.commit(dr.before);
        break;
      case 'label': {
        if (D.moved) { this.commit(dr.before); break; }
        this.editLabel(dr.h);
        break;
      }
      case 'wend':
        this.dragInfo = null;
        if (D.moved) this.commit(dr.before);
        this.updateCtx(); this.draw();
        break;
      case 'seg':
        if (!D.moved) break;
        this.sh.wires = this.sh.wires.map((w) => (w.id === dr.wire ? { ...w, pts: simplify(w.pts) } : w));
        this.commit(dr.before);
        break;
      case 'ink': {
        const k = this.inkDraft;
        this.inkDraft = null;
        if (!k) break;
        const before = this.snap();
        this.sh.ink.push(k);
        this.commit(before);
        break;
      }
      case 'erase':
        if (dr.hit) this.commit(dr.before);
        break;
      case 'shape': {
        const sh = this.makeShape(dr.shape, dr.a, this.cabPt(wx, wy));
        this.shapeDraft = null;
        if (sh && (Math.abs(sh.pts[2] - sh.pts[0]) > 3 || Math.abs(sh.pts[3] - sh.pts[1]) > 3)) {
          const before = this.snap();
          this.sh.walls.push(sh);
          this.commit(before);
          if (sh.kind !== 'plate') toast(`${sh.kind === 'duct' ? 'Kabelkanal' : 'Hutschiene'} ${wallMm(sh).len} mm – antippen, dann an den Enden ziehen zum Verlängern`);
        } else this.draw();
        break;
      }
      case 'lasso': {
        const poly = this.lassoPts;
        this.lassoPts = null;
        if (!poly || poly.length < 6) { this.clearSel(); this.draw(); break; }
        if (!e.shiftKey) this.clearSel();
        const inside = (x, y) => pointInPoly(x, y, poly);
        for (const part of this.sh.parts) if (inside(part.x, part.y)) this.sel.parts.add(part.id);
        for (const w of this.sh.wires) { let all = true; for (let i = 0; i < w.pts.length; i += 2) if (!inside(w.pts[i], w.pts[i + 1])) all = false; if (all) this.sel.wires.add(w.id); }
        for (const w of this.sh.walls) { let all = true; for (let i = 0; i < w.pts.length; i += 2) if (!inside(w.pts[i], w.pts[i + 1])) all = false; if (all) this.sel.walls.add(w.id); }
        for (const t of this.sh.texts) if (inside(t.x, t.y)) this.sel.texts.add(t.id);
        for (const k of this.sh.ink) { let n = 0; for (let i = 0; i < k.pts.length; i += 2) if (inside(k.pts[i], k.pts[i + 1])) n++; if (n * 2 >= k.pts.length / 2) this.sel.ink.add(k.id); }
        this.updateCtx(); this.draw();
        break;
      }
      case 'band': {
        if (!D.moved) { if (dr.title) { this.titleDialog(); break; } this.clearSel(); this.draw(); break; }
        const [ax, ay, bx, by] = this.band;
        const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
        const inR = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (!e.shiftKey) this.clearSel();
        for (const part of this.sh.parts) { const b = partBox(part); if (b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1) this.sel.parts.add(part.id); }
        for (const w of this.sh.wires) { let all = true; for (let i = 0; i < w.pts.length; i += 2) if (!inR(w.pts[i], w.pts[i + 1])) all = false; if (all) this.sel.wires.add(w.id); }
        for (const w of this.sh.walls) { let all = true; for (let i = 0; i < w.pts.length; i += 2) if (!inR(w.pts[i], w.pts[i + 1])) all = false; if (all) this.sel.walls.add(w.id); }
        for (const t of this.sh.texts) if (inR(t.x, t.y)) this.sel.texts.add(t.id);
        for (const k of this.sh.ink) { let all = true; for (let i = 0; i < k.pts.length; i += 2) if (!inR(k.pts[i], k.pts[i + 1])) all = false; if (all) this.sel.ink.add(k.id); }
        this.band = null;
        this.updateCtx(); this.draw();
        break;
      }
      case 'wire': {
        const g = dr.wall ? 2.5 : GRID;
        const tgt = (dr.wall ? this.wallSnap(wx, wy, 9 / this.view.s) : this.snapTarget(wx, wy, 9 / this.view.s)) || [snap(wx, g), snap(wy, g)];
        if (D.moved) {
          const pts = simplify([...dr.start, ...lRoute(dr.start[0], dr.start[1], tgt[0], tgt[1], this.vertFirst)]);
          this.draft = null;
          if (pts.length >= 4) (dr.wall ? this.addWall(pts) : this.addWire(pts));
          this.draw();
        } else this.wireTap(tgt, dr.wall);
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------ Aufbauplan
  makeShape(kind, a, b) {
    const k = this.cabK;
    if (kind === 'plate') { const w = { id: uid(), kind, base: this.plateBase || 'plate', k, pts: [a[0], a[1], b[0], b[1]] }; w.label = plateLabel(w, k); return w; }
    const horiz = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
    const real = kind === 'rail' ? (this.railW || 35) : (this.ductW || 60);
    const pts = horiz ? [a[0], a[1], b[0], a[1]] : [a[0], a[1], a[0], b[1]];
    const w = { id: uid(), kind, pts, t: real * k, k };
    if (kind === 'duct' && this.ductH) w.h = this.ductH;
    if (kind === 'rail' && this.railH === 15) w.h = 15;
    // quer zur Laufrichtung bündig an Kanäle/Schienen/Plattenkante andocken
    const E = this.cabEdges(null), tol = 10 / this.view.s, hw = real * k / 2;
    const c0 = horiz ? pts[1] : pts[0];
    let best = null, bd = tol;
    for (const e of horiz ? E.ys : E.xs) for (const c of [e - hw, e + hw]) { const d = Math.abs(c - c0); if (d < bd) { bd = d; best = c; } }
    if (best != null) { if (horiz) { pts[1] = pts[3] = best; } else { pts[0] = pts[2] = best; } }
    w.label = wallLabel(w);
    return w;
  }

  /** Fangkanten (Planeinheiten): Plattenränder, Kanal- und Schienenkanten */
  cabEdges(skipId) {
    const xs = [], ys = [];
    for (const w of this.sh.walls || []) {
      if (w.id === skipId || !['plate', 'rail', 'duct'].includes(w.kind)) continue;
      const b = wallBox(w); xs.push(b.x0, b.x1); ys.push(b.y0, b.y1);
    }
    return { xs, ys };
  }
  cabPlate() { return (this.sh.walls || []).find((w) => w.kind === 'plate'); }
  /** Wert an Kante fangen, sonst auf 5-mm-Raster ab Plattenecke */
  fitVal(v, list, tol, axis) {
    let best = null, bd = tol;
    for (const e of list) { const d = Math.abs(e - v); if (d < bd) { bd = d; best = e; } }
    if (best != null) return best;
    const pl = this.cabPlate(), g = 5 * this.cabK;
    const o = pl ? (axis === 'x' ? Math.min(pl.pts[0], pl.pts[2]) : Math.min(pl.pts[1], pl.pts[3])) : 0;
    return o + Math.round((v - o) / g) * g;
  }
  cabPt(wx, wy, skipId = null) {
    const E = this.cabEdges(skipId), tol = 10 / this.view.s;
    return [this.fitVal(wx, E.xs, tol, 'x'), this.fitVal(wy, E.ys, tol, 'y')];
  }

  /** Ausgewählte einzelne Hutschiene / Kanal / Platte */
  selWall() {
    if (this.kind !== 'cabinet' || this.sim || this.sel.walls.size !== 1 || this.sel.parts.size || this.sel.wires.size || this.sel.texts.size || this.sel.ink.size) return null;
    const w = this.sh.walls.find((x) => this.sel.walls.has(x.id));
    return w && ['plate', 'rail', 'duct'].includes(w.kind) ? w : null;
  }
  wallHandles() {
    const w = this.selWall();
    if (!w) return [];
    const [ax, ay, bx, by] = w.pts;
    if (w.kind === 'plate') return [[ax, ay], [bx, ay], [bx, by], [ax, by]].map(([x, y], i) => ({ w, x, y, i }));
    const hs = [{ w, x: ax, y: ay, i: 0 }, { w, x: bx, y: by, i: 1 }];
    if (w.kind === 'duct') { const m = wallMm(w), t = (w.t || 7) / 2; hs.push({ w, x: m.horiz ? (ax + bx) / 2 : ax + t, y: m.horiz ? ay + t : (ay + by) / 2, i: 2, width: true }); }
    return hs;
  }
  hitHandle(wx, wy) {
    const r = 16 / this.view.s;
    let best = null, bd = r;
    for (const h of this.wallHandles()) { const d = Math.hypot(h.x - wx, h.y - wy); if (d < bd) { bd = d; best = h; } }
    return best;
  }
  dragHandle(dr, wx, wy) {
    const w = this.sh.walls.find((x) => x.id === dr.id);
    if (!w) return;
    const o = dr.orig, k = w.k || this.cabK, tol = 10 / this.view.s;
    const E = this.cabEdges(w.id);
    w.pts = o.slice();
    if (w.kind === 'plate') {
      const ix = dr.i === 0 || dr.i === 3 ? 0 : 2, iy = dr.i < 2 ? 1 : 3;
      w.pts[ix] = this.fitVal(wx, E.xs, tol, 'x'); w.pts[iy] = this.fitVal(wy, E.ys, tol, 'y');
      if (Math.abs(w.pts[2] - w.pts[0]) < 50 * k) w.pts[ix] = o[2 - ix] + Math.sign(o[ix] - o[2 - ix] || 1) * 50 * k;
      if (Math.abs(w.pts[3] - w.pts[1]) < 50 * k) w.pts[iy] = o[4 - iy] + Math.sign(o[iy] - o[4 - iy] || 1) * 50 * k;
      w.label = plateLabel(w, this.cabK);
      this.dragInfo = { x: wx, y: wy, text: `${Math.round(Math.abs(w.pts[2] - w.pts[0]) / k)} × ${Math.round(Math.abs(w.pts[3] - w.pts[1]) / k)} mm` };
      return;
    }
    const m = wallMm({ ...w, pts: o });
    if (dr.i === 2) {
      const axis = m.horiz ? o[1] : o[0];
      let wid = Math.abs((m.horiz ? wy : wx) - axis) * 2 / k;
      const near = DUCT_WIDTHS.find((d) => Math.abs(d - wid) < 3.5);
      wid = near || clamp(Math.round(wid / 5) * 5, 10, 200);
      w.t = wid * k; w.label = wallLabel(w);
      this.dragInfo = { x: wx, y: wy, text: `Breite ${wid} mm` };
      return;
    }
    const j = dr.i * 2, min = 20 * k;
    if (m.horiz) {
      let x = this.fitVal(wx, E.xs, tol, 'x');
      if (Math.abs(x - o[2 - j]) < min) x = o[2 - j] + Math.sign(o[j] - o[2 - j] || 1) * min;
      w.pts[j] = x;
    } else {
      let y = this.fitVal(wy, E.ys, tol, 'y');
      if (Math.abs(y - o[3 - j]) < min) y = o[3 - j] + Math.sign(o[j + 1] - o[3 - j] || 1) * min;
      w.pts[j + 1] = y;
    }
    w.label = wallLabel(w);
    this.dragInfo = { x: wx, y: wy, text: `${wallMm(w).len} mm` };
  }
  /** Verschobene Schiene/Kanal/Platte bündig an Kanten fangen */
  snapWallMove(w) {
    const b = wallBox(w), E = this.cabEdges(w.id), tol = 8 / this.view.s;
    const near = (vals, list) => { let best = 0, bd = tol; for (const v of vals) for (const e of list) { const d = e - v; if (Math.abs(d) < bd) { bd = Math.abs(d); best = d; } } return best; };
    const dx = near([b.x0, b.x1], E.xs), dy = near([b.y0, b.y1], E.ys);
    if (dx || dy) w.pts = w.pts.map((v, i) => v + (i % 2 ? dy : dx));
  }
  /** Abstände zu Nachbarn: freie Strecke links/rechts/oben/unten bis zur nächsten Schiene, zum Kanal oder zum Plattenrand */
  wallGaps(w) {
    const b = wallBox(w), pl = this.cabPlate(), P = pl && pl.id !== w.id ? wallBox(pl) : null;
    const others = (this.sh.walls || []).filter((o) => o.id !== w.id && (o.kind === 'rail' || o.kind === 'duct')).map(wallBox);
    const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 0.01;
    const g = { l: P ? P.x0 : null, r: P ? P.x1 : null, t: P ? P.y0 : null, b: P ? P.y1 : null };
    for (const o of others) {
      if (ov(o.y0, o.y1, b.y0, b.y1)) { if (o.x1 <= b.x0 + 0.01) g.l = g.l == null ? o.x1 : Math.max(g.l, o.x1); if (o.x0 >= b.x1 - 0.01) g.r = g.r == null ? o.x0 : Math.min(g.r, o.x0); }
      if (ov(o.x0, o.x1, b.x0, b.x1)) { if (o.y1 <= b.y0 + 0.01) g.t = g.t == null ? o.y1 : Math.max(g.t, o.y1); if (o.y0 >= b.y1 - 0.01) g.b = g.b == null ? o.y0 : Math.min(g.b, o.y0); }
    }
    return { b, g };
  }

  /** Hilfen über dem Aufbauplan: Lineale an der Platte, Lineal + Abstände an der Auswahl, Griffe */
  paintCabHelp(c) {
    const v = this.view, s = v.s, k = this.cabK, px = 1 / s;
    const font = (n, bold) => { c.font = `${bold ? '700 ' : '600 '}${n * px}px -apple-system, "Segoe UI", Roboto, sans-serif`; };
    const step = (() => { for (const st of [1, 5, 10, 50, 100, 500]) if (st * k * s >= 5) return st; return 1000; })();
    // Lineal entlang einer Strecke: Ursprung (x,y), Richtung (dx,dy), Normale zur Teilung (nx,ny), Länge in mm
    const ruler = (x, y, dx, dy, nx, ny, lenMm, label0 = 0, bg = true) => {
      const W = 15 * px;
      if (bg) { c.fillStyle = 'rgba(255,255,255,.82)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * lenMm * k, y + dy * lenMm * k); c.lineTo(x + dx * lenMm * k + nx * W, y + dy * lenMm * k + ny * W); c.lineTo(x + nx * W, y + ny * W); c.closePath(); c.fill(); }
      c.strokeStyle = '#3a5fbf'; c.lineWidth = px; c.beginPath();
      const lab = [];
      for (let mm = 0; mm <= lenMm + 0.01; mm += step) {
        const big = mm % (step * 10) === 0, mid = mm % (step * 5) === 0;
        const L = (big ? 9 : mid ? 6 : 3.5) * px, X = x + dx * mm * k, Y = y + dy * mm * k;
        c.moveTo(X, Y); c.lineTo(X + nx * L, Y + ny * L);
        if (big) lab.push([X, Y, mm]);
      }
      c.stroke();
      font(9); c.fillStyle = '#3a5fbf'; c.textBaseline = 'middle'; c.textAlign = dx ? 'left' : 'center';
      for (const [X, Y, mm] of lab) { if (lenMm - mm < step * 3 && mm) continue; c.fillText(String(Math.round(mm + label0)), X + nx * 11 * px + (dx ? 2 * px : 0), Y + ny * 11 * px + (dy ? 5 * px : 0)); }
    };
    const pill = (x, y, t, col = '#3a5fbf') => {
      font(11, true); const tw = c.measureText(t).width + 10 * px, th = 16 * px;
      c.fillStyle = col; c.beginPath(); c.roundRect ? c.roundRect(x - tw / 2, y - th / 2, tw, th, 8 * px) : c.rect(x - tw / 2, y - th / 2, tw, th); c.fill();
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y + 0.5 * px);
    };
    const dim = (x0, y0, x1, y1, col = '#e8590c') => {
      const mm = Math.round(Math.hypot(x1 - x0, y1 - y0) / k);
      if (mm < 1) return;
      c.strokeStyle = col; c.lineWidth = px; c.setLineDash([3 * px, 2 * px]); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]);
      const hz = Math.abs(y1 - y0) < 1e-6, e = 4 * px;
      c.beginPath(); if (hz) { c.moveTo(x0, y0 - e); c.lineTo(x0, y0 + e); c.moveTo(x1, y1 - e); c.lineTo(x1, y1 + e); } else { c.moveTo(x0 - e, y0); c.lineTo(x0 + e, y0); c.moveTo(x1 - e, y1); c.lineTo(x1 + e, y1); } c.stroke();
      const Lp = Math.hypot(x1 - x0, y1 - y0) * s;
      if (Lp > 34) pill((x0 + x1) / 2, (y0 + y1) / 2, `${mm}`, col);
      else if (Lp > 4) pill((x0 + x1) / 2 + (hz ? 0 : -22 * px), (y0 + y1) / 2 + (hz ? -14 * px : 0), `${mm}`, col);
    };
    // 1) Lineale an der Platte (oben und links, innen an der Kante)
    if (this.nb.cabRuler !== false) for (const w of (this.sh.walls || []).filter((q) => q.kind === 'plate')) {
      const b = wallBox(w);
      ruler(b.x0, b.y0, 1, 0, 0, 1, (b.x1 - b.x0) / k);
      ruler(b.x0, b.y0, 0, 1, 1, 0, (b.y1 - b.y0) / k);
    }
    // 2) Entwurf beim Ziehen: Lineal + Länge
    const draftW = this.shapeDraft;
    const showRuler = (w, gaps) => {
      if (w.kind === 'plate') {
        const b = wallBox(w);
        pill((b.x0 + b.x1) / 2, b.y1 + 14 * px, `${Math.round((b.x1 - b.x0) / k)} × ${Math.round((b.y1 - b.y0) / k)} mm`);
        return;
      }
      const m = wallMm(w), b = wallBox(w), off = 5 * px;
      if (m.horiz) ruler(b.x0, b.y0 - off, 1, 0, 0, -1, m.len, 0, true);
      else ruler(b.x1 + off, b.y0, 0, 1, 1, 0, m.len, 0, true);
      if (m.horiz) pill((b.x0 + b.x1) / 2, b.y1 + 13 * px, `${m.len} mm · ${wallLabel(w)}`);
      else pill(b.x0 - 13 * px - 40 * px, (b.y0 + b.y1) / 2, `${m.len} mm`);
      if (!gaps) return;
      const { g } = this.wallGaps(w), cy = (b.y0 + b.y1) / 2, cx = (b.x0 + b.x1) / 2;
      if (g.l != null && g.l < b.x0) dim(g.l, cy, b.x0, cy);
      if (g.r != null && g.r > b.x1) dim(b.x1, cy, g.r, cy);
      if (g.t != null && g.t < b.y0) dim(cx, g.t, cx, b.y0);
      if (g.b != null && g.b > b.y1) dim(cx, b.y1, cx, g.b);
    };
    if (draftW) showRuler(draftW, true);
    // 3) Auswahl: Lineal, Abstände, Griffe
    const w = this.selWall();
    if (w) {
      showRuler(w, w.kind !== 'plate');
      for (const h of this.wallHandles()) {
        c.fillStyle = '#fff'; c.strokeStyle = SEL; c.lineWidth = 2 * px;
        c.beginPath();
        if (h.width) { const r = 6 * px; c.rect(h.x - r, h.y - r, 2 * r, 2 * r); } else c.arc(h.x, h.y, 7 * px, 0, 7);
        c.fill(); c.stroke();
        if (!h.width && w.kind !== 'plate') { c.fillStyle = SEL; font(10, true); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('↔', h.x, h.y + 0.5 * px); }
      }
    }
    if (this.dragInfo && this.drag && this.drag.kind === 'wend') pill(this.dragInfo.x, this.dragInfo.y - 24 * px, this.dragInfo.text, '#16161a');
  }

  /** Eine Änderung an Schiene/Kanal/Platte übernehmen */
  setWall(w, fn) {
    const before = this.snap();
    fn(w);
    if (w.kind === 'plate') w.label = plateLabel(w, this.cabK); else w.label = wallLabel(w);
    this.commit(before);
    this.updateCtx();
  }
  /** Bis zum nächsten Hindernis (Kanal, Schiene, Plattenrand) verlängern */
  fitWall(w) {
    const { b, g } = this.wallGaps(w), m = wallMm(w);
    this.setWall(w, (x) => {
      if (m.horiz) { const a = g.l ?? b.x0, e = g.r ?? b.x1; const rev = x.pts[0] > x.pts[2]; x.pts[0] = rev ? e : a; x.pts[2] = rev ? a : e; }
      else { const a = g.t ?? b.y0, e = g.b ?? b.y1; const rev = x.pts[1] > x.pts[3]; x.pts[1] = rev ? e : a; x.pts[3] = rev ? a : e; }
    });
    toast(`Auf ${wallMm(w).len} mm verlängert – bis zum Anschlag`);
  }
  turnWall(w) {
    this.setWall(w, (x) => {
      const [ax, ay, bx, by] = x.pts, cx = (ax + bx) / 2, cy = (ay + by) / 2, h = Math.hypot(bx - ax, by - ay) / 2, horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
      x.pts = horiz ? [cx, cy - h, cx, cy + h] : [cx - h, cy, cx + h, cy];
    });
  }
  dupWall(w) {
    const before = this.snap(), m = wallMm(w);
    const same = (this.sh.walls || []).filter((o) => o.kind === w.kind && o.id !== w.id && wallMm(o).horiz === m.horiz)
      .map((o) => (m.horiz ? o.pts[1] - w.pts[1] : o.pts[0] - w.pts[0])).filter((d) => Math.abs(d) > 0.01);
    const d = same.length ? same.sort((a, b) => Math.abs(a) - Math.abs(b))[0] : (w.t || 7) + (w.kind === 'rail' ? 150 : 100) * (w.k || this.cabK);
    const n = { ...JSON.parse(JSON.stringify(w)), id: uid() };
    n.pts = n.pts.map((v, i) => v + (m.horiz ? (i % 2 ? Math.abs(d) : 0) : (i % 2 ? 0 : Math.abs(d))));
    this.sh.walls.push(n);
    this.clearSel(); this.sel.walls.add(n.id);
    this.commit(before); this.updateCtx();
    toast(`${w.kind === 'rail' ? 'Hutschiene' : 'Kanal'} im Abstand ${Math.round(Math.abs(d) / (w.k || this.cabK))} mm kopiert`);
  }

  /** Kontextleiste für eine ausgewählte Hutschiene / einen Kanal / eine Platte */
  wallCtx(box, w, btn, hint, sep) {
    const m = wallMm(w);
    const chipPop = (anchor, title, vals, cur, unit, onPick, custom) => {
      const row = el('div', { class: 'chip-row' }, vals.map((v) => el('button', { class: `chip ${v === cur ? 'on' : ''}`, type: 'button', onclick: () => { closePopover(); onPick(v); } }, `${String(v).replace('.', ',')}${unit}`)));
      const inp = el('input', { class: 'inp', type: 'number', min: '5', max: '2000', step: '1', placeholder: 'eigene', style: { width: '90px' } });
      const ok = el('button', { class: 'btn primary', type: 'button', onclick: () => { const v = +inp.value; if (v > 0) { closePopover(); onPick(v); } } }, 'OK');
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
      popover(anchor, el('div', { class: 'wall-pop' }, el('div', { class: 'pal-title' }, title), row, custom !== false ? el('div', { class: 'wall-pop-own' }, inp, el('span', { class: 'muted' }, 'mm'), ok) : null));
    };
    if (w.kind === 'plate') {
      const b = wallBox(w);
      box.append(hint(`${w.face ? 'Fläche' : baseName(baseOf(w))} ${Math.round((b.x1 - b.x0) / this.cabK)} × ${Math.round((b.y1 - b.y0) / this.cabK)} mm · Ecken ziehen = Größe`), sep());
      if (!w.face) {
        const ub = btn(`Unterlage: ${baseName(baseOf(w))} ▾`, () => {
          popover(ub, el('div', { class: 'wall-pop' }, el('div', { class: 'pal-title' }, 'Worauf wird aufgebaut?'),
            ...CAB_BASES.map(([id, name, d]) => el('button', { class: `base-opt ${baseOf(w) === id ? 'on' : ''}`, type: 'button', onclick: () => { closePopover(); this.setBase(w, id); } }, el('b', null, name), el('span', null, d)))));
        });
        box.append(ub);
      }
      box.append(btn('Maße …', () => this.wallDialog(w)), btn('Normgröße ▾', (e) => {
        const sizes = [[300, 400], [400, 500], [400, 600], [500, 700], [600, 800], [800, 1000], [800, 1200], [1000, 1200], [1200, 1800]];
        const a = e.currentTarget;
        popover(a, el('div', { class: 'wall-pop' }, el('div', { class: 'pal-title' }, 'Normgröße (B × H mm)'),
          el('div', { class: 'chip-row' }, sizes.map(([W, H]) => el('button', { class: 'chip', type: 'button', onclick: () => { closePopover(); this.setWall(w, (x) => { const k = this.cabK, x0 = Math.min(x.pts[0], x.pts[2]), y0 = Math.min(x.pts[1], x.pts[3]); x.pts = [x0, y0, x0 + W * k, y0 + H * k]; }); } }, `${W} × ${H}`)))));
      }));
    } else {
      const name = w.kind === 'duct' ? 'Kabelkanal' : 'Hutschiene';
      box.append(hint(`${name} ${m.wid}${w.kind === 'duct' ? ` × ${m.h}` : ''} · ${m.len} mm`), sep());
      if (w.kind === 'duct') {
        const bw = btn(`Breite ${m.wid} ▾`, () => chipPop(bw, 'Kanalbreite (mm)', DUCT_WIDTHS, m.wid, '', (v) => { this.ductW = v; this.setWall(w, (x) => { x.t = v * (x.k || this.cabK); }); }));
        const bh = btn(`Höhe ${m.h} ▾`, () => chipPop(bh, 'Kanalhöhe / Tiefe (mm)', DUCT_HEIGHTS, m.h, '', (v) => { this.ductH = v; this.setWall(w, (x) => { x.h = v; }); }));
        box.append(bw, bh);
      } else {
        box.append(btn('TS35', () => this.setWall(w, (x) => { x.t = 35 * (x.k || this.cabK); }), m.wid === 35 ? 'on' : ''),
          btn('TS15', () => this.setWall(w, (x) => { x.t = 15 * (x.k || this.cabK); delete x.h; }), m.wid === 15 ? 'on' : ''),
          ...(m.wid === 35 ? [btn(m.h === 15 ? '15 mm hoch' : '7,5 mm hoch', () => this.setWall(w, (x) => { if (x.h === 15) delete x.h; else x.h = 15; }))] : []));
      }
      box.append(sep(), btn('Maße …', () => this.wallDialog(w)), btn('⇤⇥ Bis Anschlag', () => this.fitWall(w)), btn('Drehen', () => this.turnWall(w)), btn('Kopie daneben', () => this.dupWall(w)));
    }
    box.append(btn('Löschen', () => this.deleteSel(), 'danger'));
  }

  setBase(w, base) {
    this.plateBase = base;
    this.setWall(w, (x) => { x.base = base; x.k = this.cabK; });
    toast(base === 'plate' ? 'Montageplatte im Schaltschrank' : `${baseName(base)} – frei aufgebaut, in 3D ohne Gehäuse`);
  }

  /** Maße exakt eingeben: Länge, Breite, Höhe, Lage ab Plattenecke */
  async wallDialog(w) {
    const k = w.k || this.cabK, K = this.cabK;
    const pl = this.cabPlate(), P = pl && pl.id !== w.id ? wallBox(pl) : null;
    const b = wallBox(w), m = w.kind === 'plate' ? null : wallMm(w);
    const num = (v, min = 1) => el('input', { class: 'inp', type: 'number', min: String(min), step: '1', value: String(Math.round(v * 10) / 10) });
    const fld = (l, n, h) => el('div', { class: 'field' }, el('div', { class: 'field-label' }, l), n, h ? el('div', { class: 'field-hint' }, h) : null);
    let f;
    if (w.kind === 'plate') {
      f = { W: num((b.x1 - b.x0) / K, 50), H: num((b.y1 - b.y0) / K, 50) };
    } else {
      f = { L: num(m.len, 10), B: num(m.wid, 5), ...(w.kind === 'duct' ? { T: num(m.h, 10) } : {}), X: num(P ? (b.x0 - P.x0) / k : 0, -5000), Y: num(P ? (b.y0 - P.y0) / k : 0, -5000) };
    }
    const posW = ['plate', 'rail', 'duct'].includes(w.kind) ? el('input', { class: 'inp', type: 'text', value: wallPos(w), placeholder: 'leer = keine' }) : null;
    let posShowW = !w.posHide;
    const posTgW = posW ? el('label', { class: 'row-toggle' }, el('span', null, 'Positionsnummer in der Zeichnung zeigen'), toggle(posShowW, (v) => { posShowW = v; })) : null;
    const r = await dialog({
      title: w.kind === 'plate' ? `${baseName(baseOf(w))} – Maße` : `${w.kind === 'duct' ? 'Kabelkanal' : 'Hutschiene'} – Maße`,
      body: el('div', null,
        el('div', { class: 'form-grid' }, ...(w.kind === 'plate' ? [fld('Breite (mm)', f.W), fld('Höhe (mm)', f.H)] : [
          fld('Länge (mm)', f.L), fld(w.kind === 'duct' ? 'Breite (mm)' : 'Schienenbreite (mm)', f.B, w.kind === 'rail' ? 'TS35 oder TS15' : 'z. B. 25, 40, 60, 80'),
          ...(f.T ? [fld('Höhe (mm)', f.T, 'Kanaltiefe, z. B. 60')] : []),
          ...(P ? [fld('Abstand von links (mm)', f.X, 'Plattenkante bis Anfang'), fld('Abstand von oben (mm)', f.Y, 'Plattenkante bis Oberkante')] : [])]),
          ...(posW ? [fld('Positionsnummer', posW), posTgW] : []))),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', primary: true, value: 'ok' }],
    });
    if (r !== 'ok') return;
    this.setWall(w, (x) => {
      if (posW) { const pv = posW.value.trim(); if (pv === (POS_DEF[x.kind] || '')) delete x.pos; else x.pos = pv; if (posShowW) delete x.posHide; else x.posHide = true; }
      if (x.kind === 'plate') { const x0 = b.x0, y0 = b.y0; x.pts = [x0, y0, x0 + Math.max(50, +f.W.value) * K, y0 + Math.max(50, +f.H.value) * K]; return; }
      const L = Math.max(10, +f.L.value || m.len) * k, B = Math.max(5, +f.B.value || m.wid) * k;
      x.t = B;
      if (f.T) x.h = Math.max(10, +f.T.value || m.h);
      let x0 = b.x0, y0 = b.y0;
      if (P) { x0 = P.x0 + (+f.X.value || 0) * k; y0 = P.y0 + (+f.Y.value || 0) * k; }
      x.pts = m.horiz ? [x0, y0 + B / 2, x0 + L, y0 + B / 2] : [x0 + B / 2, y0, x0 + B / 2, y0 + L];
    });
  }

  /** Anlagenplan: Förderer, Kurven, Rutschen, Behälter, Zuführungen bündig und in Flussrichtung aneinander andocken. */
  plantDock(part, tryRot = false) {
    const FLOW = new Set(['conv', 'belt', 'chute', 'curve', 'lift']);
    const fam = (p) => getSym(p.type)?.model;
    const f0 = fam(part);
    if (['camera', 'stopper', 'barrier', 'labeler', 'scale', 'diverter', 'painter', 'colorsens', 'oven', 'packer', 'welder'].includes(f0)) { this.plantOver(part, f0); return; }
    if (!FLOW.has(f0) && !['bin', 'pallet', 'rack', 'agv', 'source', 'turntable'].includes(f0)) return;
    // Ein- und Ausgang (Punkt + Flussrichtung) in Plan-Koordinaten
    const geo = (p) => {
      const sym = getSym(p.type), k = p.k || this.cabK, w = sym.cw, h = sym.ch;
      const P = (x, y) => xf({ ...p, k }, x / k * k, y / k * k);
      const dir = (lx, ly) => { const [ax, ay] = xf(p, 0, 0), [bx, by] = xf(p, lx, ly); const L = Math.hypot(bx - ax, by - ay) || 1; return [(bx - ax) / L, (by - ay) / L]; };
      if (fam(p) === 'curve') {
        const rm = (w / 2 + w * 13 / 14) / 2;
        return { inP: P(-w / 2, h / 2 - rm), dIn: dir(1, 0), outP: P(-w / 2 + rm, h / 2), dOut: dir(0, 1), len: w * k, dep: h * k };
      }
      const d = dir(1, 0);
      return { inP: P(-w / 2, 0), dIn: d, outP: P(w / 2, 0), dOut: d, len: w * k, dep: h * k };
    };
    const search = () => {
    const me = geo(part);
    const tol = Math.max(900 * this.cabK, 14 / this.view.s);
    const eq = (a, b) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;
    let best = null;
    const consider = (fromP, toP) => { const dist = Math.hypot(fromP[0] - toP[0], fromP[1] - toP[1]); if (dist < tol && (!best || dist < best.dist)) best = { dist, dx: toP[0] - fromP[0], dy: toP[1] - fromP[1] }; };
    const sides = (p) => { const k = p.k || this.cabK, sym = getSym(p.type), r = sym.cw * k / 2; return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ P: [p.x + dx * r, p.y + dy * r], n: [dx, dy] })); };
    for (const o of this.sh.parts) {
      if (o === part || o.id === part.id) continue;
      // Drehtisch: Förderer docken an jeder Seite an (Eingang zeigt hinein, Ausgang heraus)
      if (fam(o) === 'turntable' && FLOW.has(f0) && f0 !== 'curve') {
        for (const sd of sides(o)) {
          if (eq(me.dIn, sd.n)) consider(me.inP, sd.P);
          if (eq(me.dOut, [-sd.n[0], -sd.n[1]])) consider(me.outP, sd.P);
        }
        continue;
      }
      if (f0 === 'turntable' && FLOW.has(fam(o)) && fam(o) !== 'lift') {
        const g = geo(o);
        for (const sd of sides(part)) {
          if (eq(g.dOut, [-sd.n[0], -sd.n[1]])) consider(sd.P, g.outP);
          if (eq(g.dIn, sd.n)) consider(sd.P, g.inP);
        }
        continue;
      }
      if (f0 === 'turntable') continue;
      if (!FLOW.has(fam(o)) || fam(o) === 'lift') continue;
      const g = geo(o);
      if (FLOW.has(f0)) {
        if (eq(me.dIn, g.dOut)) consider(me.inP, g.outP);   // hinter das andere Band
        if (eq(me.dOut, g.dIn)) consider(me.outP, g.inP);   // vor das andere Band
      } else if (f0 === 'source') {
        const r = Math.max(me.len, me.dep) / 2;
        consider([part.x, part.y], [g.inP[0] - g.dIn[0] * r, g.inP[1] - g.dIn[1] * r]);
      } else {
        const r = (Math.abs(g.dOut[0]) > 0.5 ? me.len : me.dep) / 2 + 80 * this.cabK;
        consider([part.x, part.y], [g.outP[0] + g.dOut[0] * r, g.outP[1] + g.dOut[1] * r]);
      }
    }
    return best;
    };
    let best = search();
    // Frisch gesetzte Förderer drehen sich selbst in Flussrichtung des nächsten offenen Bandendes
    if (!best && tryRot && FLOW.has(f0) && f0 !== 'lift') {
      const r0 = part.rot || 0;
      let pick = null;
      for (let r = 0; r < 4; r++) { part.rot = r; const b = search(); if (b && (!pick || b.dist < pick.b.dist)) pick = { r, b }; }
      part.rot = pick ? pick.r : r0;
      best = pick && pick.b;
    }
    if (best) { part.x += best.dx; part.y += best.dy; }
    return !!best;
  }

  /** Anlagenplan prüfen: offene Bandenden, Sensoren neben dem Band, überlappende Maschinen, fehlende/doppelte BMK. */
  plantIssues() {
    const out = [], model = (p) => getSym(p.type)?.model;
    const FLOW = new Set(['conv', 'belt', 'curve', 'chute']);
    const SOLID = new Set(['conv', 'belt', 'curve', 'chute', 'bin', 'pallet', 'rack', 'agv', 'source', 'turntable', 'machine', 'station', 'robot', 'cabinet', 'panel', 'rctrl', 'lift', 'drill']);
    const ends = (p) => {
      const sym = getSym(p.type), k = p.k || this.cabK, w = sym.cw, h = sym.ch, q = { ...p, k };
      const dir = (lx, ly) => { const [ax, ay] = xf(q, 0, 0), [bx, by] = xf(q, lx, ly); const L = Math.hypot(bx - ax, by - ay) || 1; return [(bx - ax) / L, (by - ay) / L]; };
      if (model(p) === 'curve') { const rm = (w / 2 + w * 13 / 14) / 2; return { inP: xf(q, -w / 2, h / 2 - rm), outP: xf(q, -w / 2 + rm, h / 2), dOut: dir(0, 1) }; }
      return { inP: xf(q, -w / 2, 0), outP: xf(q, w / 2, 0), dOut: dir(1, 0) };
    };
    const inside = (b, x, y, pad = 0) => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad;
    this.pages.forEach((pg, si) => {
      const refs = new Map(); // doppelte BMK je Blatt (jedes Blatt = eigener Hallenbereich)
      const parts = pg.sch.parts.filter((p) => getSym(p.type)?.plant);
      const k = this.cabK, mm = (v) => v * k;
      for (const p of parts) {
        const m = model(p), name = getSym(p.type).name.replace(/\s*\(.*\)$/, ''), who = `${p.ref ? p.ref + ' ' : ''}${name}`;
        const r = (p.ref || '').trim();
        if (r) { if (refs.has(r)) out.push({ s: si, part: p, text: `BMK ${r} doppelt vergeben (${refs.get(r)} und ${name})`, level: 'warn' }); else refs.set(r, name); }
        if (['conv', 'belt', 'curve'].includes(m) && !r && p.type !== 'pl_conv_grav') out.push({ s: si, part: p, text: `${name} ohne BMK (z. B. -M1) – kann nicht mit einem Schütz im Stromlaufplan gekoppelt werden`, level: 'info', fix: 'ref' });
        if (['conv', 'belt', 'curve'].includes(m) && p.type !== 'pl_conv_grav') {
          const e = ends(p), tx = e.outP[0] + e.dOut[0] * mm(200), ty = e.outP[1] + e.dOut[1] * mm(200);
          const ok = parts.some((o) => {
            if (o === p) return false;
            const om = model(o);
            if (FLOW.has(om) && om !== 'chute') { const g = ends(o); return Math.hypot(g.inP[0] - e.outP[0], g.inP[1] - e.outP[1]) < mm(350); }
            if (['chute', 'bin', 'pallet', 'rack', 'agv', 'turntable', 'machine', 'station'].includes(om)) return inside(partBox(o), tx, ty, mm(500));
            if (om === 'robot') return Math.hypot(o.x - e.outP[0], o.y - e.outP[1]) < mm(2000);
            if (om === 'gantry') { const a = xf({ ...o, k: o.k || this.cabK }, -getSym(o.type).cw / 2 + 300, 0); return Math.hypot(a[0] - e.outP[0], a[1] - e.outP[1]) < mm(450); }
            return false;
          });
          if (!ok) out.push({ s: si, part: p, text: `Bandende von ${who} ohne Anschluss – Teile fallen dort herunter (Förderer, Rutsche, Behälter oder Roboter anschließen)`, level: 'warn', fix: 'bin', end: e.outP, dir: e.dOut });
        }
        if (m === 'gantry') {
          const cw = getSym(p.type).cw, q = { ...p, k: p.k || this.cabK }, [ax, ay] = xf(q, -cw / 2 + 300, 0), [bx, by] = xf(q, cw / 2 - 300, 0);
          const over = (x, y) => parts.some((o) => ['conv', 'belt', 'curve'].includes(model(o)) && inside(partBox(o), x, y, mm(60)));
          if (!over(ax, ay)) out.push({ s: si, part: p, text: `${who}: Abholplatz A liegt über keinem Förderer – der Greifer findet keine Teile`, level: 'warn' });
          if (!over(bx, by) && !parts.some((o) => ['bin', 'pallet', 'rack', 'station', 'machine', 'chute'].includes(model(o)) && inside(partBox(o), bx, by, mm(100)))) out.push({ s: si, part: p, text: `${who}: Ablage B liegt über keinem Förderer/Behälter – Teile fallen auf den Boden`, level: 'warn' });
        }
        if (['camera', 'stopper', 'barrier', 'drill', 'labeler', 'scale', 'diverter', 'painter', 'colorsens', 'oven', 'packer', 'welder'].includes(m)) {
          const over = parts.some((o) => ['conv', 'belt', 'curve'].includes(model(o)) && inside(partBox(o), p.x, p.y, mm(m === 'drill' ? 300 : 60)));
          if (!over) out.push({ s: si, part: p, text: `${who} steht nicht über einem Förderer – erkennt/bearbeitet keine Teile (auf das Band ziehen, es rastet mittig ein)`, level: 'warn', fix: m === 'drill' ? null : 'over', fam: m });
        }
      }
      // Überlappungen fester Teile (Förderer, die nur aneinanderstoßen, sind in Ordnung)
      const solid = parts.filter((p) => SOLID.has(model(p)));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        const a = partBox(solid[i]), b = partBox(solid[j]);
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ox <= mm(50) || oy <= mm(50)) continue;
        const area = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
        if (ox * oy < area * 0.08) continue;
        const nm = (p) => `${p.ref ? p.ref + ' ' : ''}${getSym(p.type).name.replace(/\s*\(.*\)$/, '')}`;
        out.push({ s: si, part: solid[j], text: `${nm(solid[i])} und ${nm(solid[j])} überlappen sich`, level: 'warn' });
      }
    });
    return out;
  }

  /** Kamera, Stopper, Lichtschranke: mittig auf die Förderachse setzen und passend zur Förderrichtung drehen. */
  plantOver(part, f0, tolMM = 600) {
    const tol = Math.max(tolMM * this.cabK, 14 / this.view.s);
    let best = null;
    for (const o of this.sh.parts) {
      const sym = getSym(o.type);
      if (o === part || !['conv', 'belt'].includes(sym?.model)) continue;
      const k = o.k || this.cabK, [ax, ay] = xf({ ...o, k }, -sym.cw / 2, 0), [bx, by] = xf({ ...o, k }, sym.cw / 2, 0);
      const len = Math.hypot(bx - ax, by - ay) || 1, d = [(bx - ax) / len, (by - ay) / len];
      const cx = (ax + bx) / 2, cy = (ay + by) / 2, vx = part.x - cx, vy = part.y - cy;
      const along = vx * d[0] + vy * d[1], lat = -vx * d[1] + vy * d[0];
      if (Math.abs(along) > len / 2 || Math.abs(lat) > sym.ch * k / 2 + tol) continue;
      if (!best || Math.abs(lat) < Math.abs(best.lat)) best = { lat, x: cx + d[0] * along, y: cy + d[1] * along, d };
    }
    if (!best) return;
    part.x = best.x; part.y = best.y;
    // Drehung: Kamera/Stopper längs zur Förderrichtung, Lichtschranke quer darüber
    const want = f0 === 'barrier' ? [-best.d[1], best.d[0]] : best.d;
    for (let r = 0; r < 4; r++) {
      const [px, py] = xf({ ...part, rot: r, x: 0, y: 0, k: 1 }, 1, 0);
      if (Math.abs(Math.abs(px * want[0] + py * want[1]) - 1) < 0.01) { part.rot = r; break; }
    }
  }

  /** Schaltschrank: belegte Stelle? → nächste freie Stelle auf derselben Schiene (links oder rechts), sonst Hinweis */
  cabFreeSpot(part) {
    const others = this.sh.parts.filter((q) => q !== part && getSym(q.type)?.kind === 'cab' && (q.mount || getSym(q.type).mount || 'plate') === 'plate');
    const pl = (this.sh.walls || []).find((w) => w.kind === 'plate');
    // Grenzen: die Hutschiene, auf der das Gerät sitzt – sonst die Montageplatte
    const rails = (this.sh.walls || []).filter((w) => w.kind === 'rail' && Math.abs(w.pts[1] - w.pts[3]) < 0.01);
    const rail = rails.find((w) => Math.abs(w.pts[1] - part.y) < 0.6);
    let lim = rail || pl;
    let px0 = lim ? Math.min(lim.pts[0], lim.pts[2]) : -Infinity, px1 = lim ? Math.max(lim.pts[0], lim.pts[2]) : Infinity;
    const free = () => { const b = partBox(part); return b.x0 >= px0 - 0.01 && b.x1 <= px1 + 0.01 && !others.some((q) => { const c = partBox(q); return b.x0 < c.x1 - 0.01 && b.x1 > c.x0 + 0.01 && b.y0 < c.y1 - 0.01 && b.y1 > c.y0 + 0.01; }); };
    const x0 = part.x;
    if (!free()) {
      let ok = false;
      for (let d = 0.5; d < 400 && !ok; d += 0.5) for (const sg of [1, -1]) { part.x = x0 + sg * d; if (free()) { ok = true; break; } }
      // Schiene voll → die anderen Hutschienen der Reihe nach (nächste zuerst) durchsuchen
      if (!ok && rail) {
        const y0 = part.y;
        for (const r of rails.filter((w) => w !== rail).sort((a, b) => Math.abs(a.pts[1] - y0) - Math.abs(b.pts[1] - y0))) {
          part.y = r.pts[1]; px0 = Math.min(r.pts[0], r.pts[2]); px1 = Math.max(r.pts[0], r.pts[2]);
          const mid = Math.max(px0, Math.min(px1, x0));
          for (let d = 0; d < 400 && !ok; d += 0.5) for (const sg of [1, -1]) { part.x = mid + sg * d; if (free()) { ok = true; break; } }
          if (ok) { toast('Schiene voll – Gerät auf die nächste Hutschiene mit freiem Platz gesetzt'); break; }
        }
        if (!ok) part.y = y0;
      }
      if (!ok) { part.x = x0; toast('Kein freier Platz auf den Hutschienen – Gerät überlappt'); }
    }
  }

  /** Gerät auf eine Hutschiene einrasten und an Nachbargeräte andocken. */
  dock(part, fresh = false) {
    if (this.kind === 'plant') { this.plantDock(part, fresh); return; }
    const b0 = partBox(part);
    const h = b0.y1 - b0.y0, w = b0.x1 - b0.x0;
    let best = null, bd = Infinity;
    for (const r of this.sh.walls) {
      if (r.kind !== 'rail' || Math.abs(r.pts[1] - r.pts[3]) > 0.01) continue;
      const x0 = Math.min(r.pts[0], r.pts[2]), x1 = Math.max(r.pts[0], r.pts[2]);
      const d = Math.abs(part.y - r.pts[1]);
      if (part.x >= x0 - w / 2 && part.x <= x1 + w / 2 && d < h / 2 + r.t && d < bd) { bd = d; best = r; }
    }
    if (!best) return;
    part.y = best.pts[1];
    // an Nachbarn auf derselben Schiene andocken, ohne zu überlappen
    const others = this.sh.parts.filter((o) => o !== part && o.id !== part.id && getSym(o.type)?.kind === 'cab' && Math.abs(o.y - part.y) < 0.01).map(partBox);
    const tol = Math.max(1.5, 3 / this.view.s);
    const overlaps = (b) => others.some((ob) => b.x0 < ob.x1 - 0.01 && b.x1 > ob.x0 + 0.01);
    for (let round = 0; round < 4; round++) {
      const b = partBox(part);
      let best = null;
      for (const ob of others) {
        const hit = b.x0 < ob.x1 - 0.01 && b.x1 > ob.x0 + 0.01;
        for (const sh of [ob.x1 - b.x0, ob.x0 - b.x1]) {
          if (!hit && Math.abs(sh) > tol) continue;
          const nb = { ...b, x0: b.x0 + sh, x1: b.x1 + sh };
          if (overlaps(nb)) continue;
          if (!best || Math.abs(sh) < Math.abs(best)) best = sh;
        }
      }
      if (best == null || Math.abs(best) < 0.001) break;
      part.x += best;
    }
  }

  async deviceEditor(existing) {
    const inp = (v, ph, type = 'text') => el('input', { class: 'inp', type, value: v ?? '', placeholder: ph || '' });
    const name = inp(existing?.name, 'z. B. Frequenzumrichter'), w = inp(existing?.cw ?? 45, 'mm', 'number'), h = inp(existing?.ch ?? 90, 'mm', 'number');
    const prefix = inp(existing?.prefix ?? 'A', 'z. B. T, K, A'), val = inp(existing?.val, 'z. B. 24 V / 5 A, Artikelnummer');
    let color = existing?.fill || '#eef0f3';
    const colors = ['#eef0f3', '#d0d4d9', '#3b4048', '#ffffff', '#2f8a46', '#1d4fa0', '#ffd34d', '#e53935', '#c9ccd2', '#009999'];
    const sw = el('div', { class: 'swatch-row' }, colors.map((c) => { const b = el('button', { class: `cover-sw ${c === color ? 'on' : ''}`, type: 'button', style: { background: c } }); b.addEventListener('click', () => { color = c; sw.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }); return b; }));
    const din = toggle(existing ? !!existing.dinT : true, () => {});
    const fld = (l, n, hint) => el('div', { class: 'field' }, el('div', { class: 'field-label' }, l), n, hint ? el('div', { class: 'field-hint' }, hint) : null);
    const buttons = [{ label: 'Abbrechen', value: null }];
    if (existing) buttons.push({ label: 'Löschen', value: 'del', danger: true });
    buttons.push({ label: 'Speichern', primary: true, value: () => (name.value.trim() && +w.value > 0 && +h.value > 0 ? 'save' : (toast('Name, Breite und Höhe angeben'), undefined)) });
    const r = await dialog({
      title: existing ? 'Gerät bearbeiten' : 'Eigenes Gerät', wide: true,
      body: el('div', null, el('p', { class: 'muted' }, 'Maße in Millimetern (Frontansicht). 1 TE = 17,5 mm. Das Gerät wird im Planmaßstab gezeichnet und rastet auf Hutschienen ein.'),
        el('div', { class: 'form-grid' }, fld('Name', name), fld('Kennbuchstabe (BMK)', prefix), fld('Breite (mm)', w), fld('Höhe (mm)', h), fld('Typ / Artikel', val)),
        fld('Farbe', sw), el('label', { class: 'row-toggle' }, el('span', null, 'Anschlussklemmen oben und unten zeichnen'), din)),
      buttons,
    });
    const list = (getSettings().schCustom || []).filter((c) => c.id !== existing?.id);
    if (r === 'del') { saveSettings({ schCustom: list }); unregisterCustom(existing.id); registerCustom(this.nb.schSymbols || []); this.fillLib(''); this.draw(); return; }
    if (r !== 'save') return;
    const def = { ...cab(name.value.trim(), +w.value, +h.value, prefix.value.trim().replace(/^-/, '').toUpperCase() || 'A', { din: din.checked, fill: color, val: val.value.trim() }), id: existing?.id || 'c_' + uid(), fill: color, dinT: din.checked };
    delete def.cat;
    saveSettings({ schCustom: [...list, def] });
    registerCustom([def]);
    if ((this.nb.schSymbols || []).some((c) => c.id === def.id)) this.nb.schSymbols = this.nb.schSymbols.map((c) => (c.id === def.id ? def : c));
    this.fillLib(''); this.saveSoon(); this.draw();
    toast(`„${def.name}“ gespeichert – unter „Eigene Bauteile“`);
  }

  // ------------------------------------------------------------ Freihand, Wände, Sperren
  inkStyle() { const st = getSettings().schInk || {}; return { c: st.c || '#1f5eff', w: st.w || 0.6 }; }
  setInk(patch) { saveSettings({ schInk: { ...this.inkStyle(), ...patch } }); this.updateCtx(); }

  eraseAt(x, y) {
    const r = Math.max(1.5, 12 / this.view.s);
    const before = this.sh.ink.length;
    this.sh.ink = this.sh.ink.filter((k) => {
      for (let i = 0; i < k.pts.length; i += 2) {
        const d = i + 2 < k.pts.length ? segDist(x, y, k.pts[i], k.pts[i + 1], k.pts[i + 2], k.pts[i + 3]) : Math.hypot(x - k.pts[i], y - k.pts[i + 1]);
        if (d <= r + (k.w || 0.5) / 2) return false;
      }
      return true;
    });
    if (this.sh.ink.length !== before) { if (this.drag) this.drag.hit = true; this.draw(); }
    this.eraserAt = [x, y, r];
    this.draw();
  }

  hitInk(x, y, tol) {
    for (let j = this.sh.ink.length - 1; j >= 0; j--) {
      const k = this.sh.ink[j];
      for (let i = 0; i + 2 < k.pts.length; i += 2) if (segDist(x, y, k.pts[i], k.pts[i + 1], k.pts[i + 2], k.pts[i + 3]) <= tol + (k.w || 0.5) / 2) return k;
      if (k.pts.length === 2 && Math.hypot(x - k.pts[0], y - k.pts[1]) <= tol) return k;
    }
    return null;
  }
  hitWall(x, y, tol) {
    for (let j = this.sh.walls.length - 1; j >= 0; j--) {
      const w = this.sh.walls[j];
      if (w.kind === 'plate') {
        const [ax, ay, bx, by] = w.pts;
        const edges = [[ax, ay, bx, ay], [bx, ay, bx, by], [bx, by, ax, by], [ax, by, ax, ay]];
        if (edges.some((e) => segDist(x, y, ...e) <= tol)) return w;
        continue;
      }
      for (let i = 0; i + 2 < w.pts.length; i += 2) if (segDist(x, y, w.pts[i], w.pts[i + 1], w.pts[i + 2], w.pts[i + 3]) <= tol + (w.t || 2.4) / 2) return w;
    }
    return null;
  }
  wallSnap(x, y, tol) {
    let best = null, bd = tol;
    for (const w of this.sh.walls) for (let i = 0; i < w.pts.length; i += 2) { const d = Math.hypot(w.pts[i] - x, w.pts[i + 1] - y); if (d < bd) { bd = d; best = [w.pts[i], w.pts[i + 1]]; } }
    return best;
  }
  addWall(pts) {
    const before = this.snap();
    this.sh.walls.push({ id: uid(), pts, t: this.wallT || 4.8 });
    this.commit(before);
  }

  selLocked() { const s = this.selected(); return s.parts.some((p) => p.lock) || s.texts.some((t) => t.lock); }
  selBox() {
    const s = this.selected();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const p of s.parts) { const b = partBox(p); add(b.x0, b.y0); add(b.x1, b.y1); }
    for (const w of [...s.wires, ...s.ink, ...s.walls]) for (let i = 0; i < w.pts.length; i += 2) add(w.pts[i], w.pts[i + 1]);
    for (const t of s.texts) { add(t.x, t.y - t.size); add(t.x + String(t.text).length * t.size * 0.5, t.y); }
    return x0 === Infinity ? null : { x0: x0 - 2, y0: y0 - 2, x1: x1 + 2, y1: y1 + 2 };
  }
  lockSel(lock) {
    const before = this.snap();
    for (const p of this.sh.parts) if (this.sel.parts.has(p.id)) p.lock = lock;
    for (const t of this.sh.texts) if (this.sel.texts.has(t.id)) t.lock = lock;
    this.commit(before);
    toast(lock ? 'Gesperrt – kann nicht mehr verschoben oder gelöscht werden' : 'Entsperrt');
  }

  flash(t) {
    let f = this.root.querySelector('.flash');
    if (!f) { f = el('div', { class: 'flash' }); this.root.append(f); }
    f.innerHTML = `${icon(t === 'Rückgängig' ? 'undo' : 'redo')}<span>${t}</span>`;
    f.hidden = false; f.classList.remove('show'); void f.offsetWidth; f.classList.add('show');
    clearTimeout(this.flashT); this.flashT = setTimeout(() => { f.hidden = true; }, 750);
  }

  async editWire() {
    const w = this.sh.wires.find((x) => this.sel.wires.has(x.id));
    if (!w) return;
    const n = el('input', { class: 'inp', type: 'number', min: '0', max: '7', value: w.n || '', placeholder: 'z. B. 3' });
    const label = el('input', { class: 'inp', type: 'text', value: w.label || '', placeholder: 'z. B. NYM-J 3×1,5' });
    const fld = (l, x, h) => el('div', { class: 'field' }, el('div', { class: 'field-label' }, l), x, h ? el('div', { class: 'field-hint' }, h) : null);
    const r = await dialog({ title: 'Leitung', body: el('div', { class: 'form-grid' }, fld('Aderzahl (Schrägstriche)', n, 'Im Installationsplan üblich, z. B. 3 für L, N, PE.'), fld('Bezeichnung', label)),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }] });
    if (!r) return;
    const before = this.snap();
    w.n = Math.max(0, Math.min(7, parseInt(n.value, 10) || 0));
    w.label = label.value.trim();
    this.commit(before);
  }

  restoreDrag() { const o = JSON.parse(this.drag.before); this.pages[this.idx].sch = o.sch; this.A = null; }

  onWheel(e) {
    e.preventDefault();
    const sx = e.clientX - this.rect.left, sy = e.clientY - this.rect.top;
    if (e.ctrlKey || e.metaKey) {
      const v = this.view, s = clamp(v.s * Math.exp(-e.deltaY * 0.01), 0.6, 30);
      this.view = { s, x: sx - ((sx - v.x) * s) / v.s, y: sy - ((sy - v.y) * s) / v.s };
    } else { this.view.x -= e.deltaX; this.view.y -= e.deltaY; }
    this.draw();
  }

  onKey(e) {
    if (!this.isOpen) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('.dlg-back')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); this.redo(); return; }
    if (mod && k === 'c') { e.preventDefault(); this.copy(); return; }
    if (mod && k === 'v') { e.preventDefault(); this.paste(); return; }
    if (mod && k === 'd') { e.preventDefault(); this.duplicate(); return; }
    if (mod) return;
    if (k === 'escape') { if (this.draft) { this.draft = null; this.updateCtx(); this.draw(); } else this.setTool('select'); return; }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); this.deleteSel(); return; }
    if (k === 'r') { this.action('rotate'); return; }
    if (k === 'x') { this.action('mirror'); return; }
    if (k === 'w') this.setTool('wire');
    if (k === 'l') this.setTool('lasso');
    if (k === 'p') this.setTool('draw');
    if (k === 'e') this.setTool('erase');
    if (k === 'v') this.setTool('select');
    if (k === 't') this.setTool('text');
    if (k === 'enter' && this.draft) this.finishWire();
    if (k === '0') this.fit();
  }

  // ------------------------------------------------------------ Bearbeiten
  /** Verschieben mit „Gummiband“: angeschlossene Leitungen bleiben verbunden. */
  applyMove(orig, dx, dy) {
    const sel = this.sel;
    const sh = JSON.parse(JSON.stringify(orig));
    const pinMap = new Map(); // alter Pin-Key → neuer Punkt
    for (const part of sh.parts) {
      if (!sel.parts.has(part.id)) continue;
      for (const pin of partPins(part)) pinMap.set(key(pin.x, pin.y), [pin.x + dx, pin.y + dy]);
      part.x += dx; part.y += dy;
    }
    for (const t of sh.texts) if (sel.texts.has(t.id)) { t.x += dx; t.y += dy; }
    for (const k of sh.ink) if (sel.ink.has(k.id)) k.pts = k.pts.map((v, i) => v + (i % 2 ? dy : dx));
    for (const w of sh.walls) if (sel.walls.has(w.id)) w.pts = w.pts.map((v, i) => v + (i % 2 ? dy : dx));
    for (const w of sh.wires) {
      if (sel.wires.has(w.id)) { w.pts = w.pts.map((v, i) => v + (i % 2 ? dy : dx)); continue; }
      const n = w.pts.length;
      const a = pinMap.get(key(w.pts[0], w.pts[1])), b = pinMap.get(key(w.pts[n - 2], w.pts[n - 1]));
      if (a && b) { w.pts = w.pts.map((v, i) => v + (i % 2 ? dy : dx)); continue; }
      if (a) w.pts = moveEnd(w.pts, true, a[0], a[1]);
      if (b) w.pts = moveEnd(w.pts, false, b[0], b[1]);
    }
    this.pages[this.idx].sch = sh;
    this.A = null;
  }

  /** Leitungsabschnitt quer verschieben (Enden bleiben angeschlossen). */
  applySeg(dr, dx, dy) {
    let p = dr.orig.slice();
    const i = dr.seg * 2;
    const horiz = Math.abs(p[i + 1] - p[i + 3]) < 0.01;
    const lastSeg = i + 4 >= p.length;
    const firstSeg = i === 0;
    const mv = (j) => { if (horiz) p[j + 1] += dy; else p[j] += dx; };
    if (lastSeg) p.push(p[p.length - 2], p[p.length - 1]);
    if (firstSeg) { p.unshift(p[0], p[1]); }
    const k = firstSeg ? i + 2 : i;
    mv(k); mv(k + 2);
    const w = this.sh.wires.find((x) => x.id === dr.wire);
    if (w) w.pts = p;
    this.A = null;
  }

  nextRef(prefix) {
    let max = 0;
    const re = new RegExp(`^-?${prefix}(\\d+)$`, 'i');
    for (const sh of this.sheets()) for (const p of sh.parts) { const m = (p.ref || '').match(re); if (m) max = Math.max(max, +m[1]); }
    return `-${prefix}${max + 1}`;
  }

  placeAt(x, y) {
    const sym = getSym(this.placeType);
    const before = this.snap();
    // Klemmen, Endhalter & Co. lassen sich in Massen setzen: n Stück nebeneinander auf die Schiene
    const mass = sym.kind === 'cab' && this.kind === 'cabinet' && (isTerm({ type: this.placeType }, sym) || isMassPart({ type: this.placeType }, sym));
    const n = mass ? Math.max(1, Math.min(200, this.placeN || 1)) : 1;
    let part = null;
    for (let i = 0; i < n; i++) {
      const nx = part ? partBox(part).x1 + (sym.cw * this.cabK) / 2 : x;
      part = this.placeOne(nx, part ? part.y : y, sym, mass);
      if (!part) break;
    }
    this.commit(before);
    if (n > 1) toast(`${n} × ${sym.name} gesetzt`);
    if (sym.kind === 'net' && part) { this.sel.parts = new Set([part.id]); this.editProps(); }
  }

  placeOne(x, y, sym, mass) {
    let ref = '';
    const all = this.sheets().flatMap((x) => x.parts);
    const coilRefs = new Set(all.filter((x) => getSym(x.type)?.kind === 'coil').map((x) => x.ref));
    if (sym.kind === 'net') ref = this.lastNet || 'L1';
    else if (['no', 'nc', 'co'].includes(sym.kind) && !sym.own) ref = this.lastCoil || this.nextRef(sym.prefix);
    else if (sym.kind === 'coil') {
      // Kontakte, die schon vor ihrer Spule gesetzt wurden, bekommen jetzt ihre Spule
      const orphan = all.find((x) => ['no', 'nc', 'co'].includes(getSym(x.type)?.kind) && !getSym(x.type).own && x.ref && /^-?K/i.test(x.ref) && !coilRefs.has(x.ref));
      ref = orphan ? orphan.ref : this.nextRef(sym.prefix);
    } else if (sym.prefix && !mass) ref = this.nextRef(sym.prefix);
    const part = { id: uid(), type: this.placeType, x, y, rot: this.placeRot || 0, mir: !!this.placeMir, ref, val: sym.val || '', note: '' };
    if (sym.kind === 'cab') { part.k = this.cabK; part.x = x; part.y = y; this.dock(part, true); if (this.kind !== 'plant' && (part.mount || sym.mount || 'plate') === 'plate') this.cabFreeSpot(part); }
    if (mass) {
      // Klemme/Endhalter gehört zur Leiste links daneben (Gruppenschild oder Nachbarklemme) – Klemmen sonst neue Leiste
      const left = this.sh.parts.filter((q) => Math.abs(q.y - part.y) < 0.3 && q.x < part.x && (getSym(q.type)?.sign || isTerm(q))).sort((a, b) => b.x - a.x)[0];
      const right = !left && this.sh.parts.filter((q) => Math.abs(q.y - part.y) < 0.3 && q.x > part.x && isTerm(q)).sort((a, b) => a.x - b.x)[0];
      const src = left || right;
      if (src && src.ref) part.ref = src.ref;
      else if (isTerm(part, sym)) part.ref = this.nextRef(sym.prefix || 'X');
    }
    if (sym.custom) {
      const list = (this.nb.schSymbols || []).filter((c) => c.id !== sym.id);
      const { custom, cat, ...def } = sym;
      this.nb.schSymbols = [...list, def];
    }
    if (sym.kind === 'coil') this.lastCoil = ref;
    this.sh.parts.push(part);
    return part;
  }

  wireTap(tgt, wall) {
    if (!this.draft) { this.draft = { pts: [...tgt], cursor: tgt, wall }; this.updateCtx(); this.draw(); return; }
    const pts = this.draft.pts;
    const lx = pts[pts.length - 2], ly = pts[pts.length - 1];
    if (same(lx, ly, tgt[0], tgt[1])) { this.finishWire(); return; }
    pts.push(...lRoute(lx, ly, tgt[0], tgt[1], this.vertFirst));
    if (!this.draft.wall && pts.length >= 4 && this.isConnPoint(tgt[0], tgt[1])) { this.finishWire(); return; }
    this.updateCtx();
    this.draw();
  }

  draftPts() {
    const d = this.draft;
    if (!d) return [];
    const p = d.pts.slice();
    if (d.cursor) p.push(...lRoute(p[p.length - 2], p[p.length - 1], d.cursor[0], d.cursor[1], this.vertFirst));
    return p;
  }

  finishWire() {
    const d = this.draft;
    this.draft = null;
    if (d) { const pts = simplify(d.pts); if (pts.length >= 4) (d.wall ? this.addWall(pts) : this.addWire(pts)); }
    this.updateCtx();
    this.draw();
  }

  addWire(pts) {
    const before = this.snap();
    this.sh.wires.push({ id: uid(), pts });
    this.commit(before);
  }

  async addText(x, y, t) {
    const v = await prompt('Text', t ? t.text : '', { placeholder: 'z. B. Steuerstromkreis 24 V DC', okLabel: 'Setzen' });
    if (!v) return;
    const before = this.snap();
    if (t) t.text = v; else this.sh.texts.push({ id: uid(), x, y, text: v, size: 3.5 });
    this.commit(before);
  }
  editText() { const t = this.sh.texts.find((x) => this.sel.texts.has(x.id)); if (t) this.addText(t.x, t.y, t); }

  rotateSel() {
    if (!this.sel.parts.size) { toast('Bauteil auswählen, um es zu drehen'); return; }
    this.transformSel((p) => { p.rot = ((p.rot || 0) + 1) % 4; });
  }
  mirrorSel() {
    if (!this.sel.parts.size) { toast('Bauteil auswählen, um es zu spiegeln'); return; }
    this.transformSel((p) => { p.mir = !p.mir; });
  }
  transformSel(fn) {
    const before = this.snap();
    const sh = this.sh;
    const pinMap = new Map();
    for (const part of sh.parts) {
      if (!this.sel.parts.has(part.id) || part.lock) continue;
      const old = partPins(part);
      fn(part);
      partPins(part).forEach((np, i) => pinMap.set(key(old[i].x, old[i].y), [np.x, np.y]));
    }
    for (const w of sh.wires) {
      if (this.sel.wires.has(w.id)) continue;
      const n = w.pts.length;
      const a = pinMap.get(key(w.pts[0], w.pts[1])), b = pinMap.get(key(w.pts[n - 2], w.pts[n - 1]));
      if (a) w.pts = moveEnd(w.pts, true, a[0], a[1]);
      if (b) w.pts = moveEnd(w.pts, false, b[0], b[1]);
    }
    this.commit(before);
  }

  deleteSel() {
    if (!this.selCount()) { toast('Nichts ausgewählt'); return; }
    const before = this.snap();
    const s = this.sel;
    const kept = this.sh.parts.filter((p) => s.parts.has(p.id) && p.lock).length + this.sh.texts.filter((t) => s.texts.has(t.id) && t.lock).length;
    this.sh.parts = this.sh.parts.filter((p) => !s.parts.has(p.id) || p.lock);
    this.sh.wires = this.sh.wires.filter((w) => !s.wires.has(w.id));
    this.sh.texts = this.sh.texts.filter((t) => !s.texts.has(t.id) || t.lock);
    this.sh.ink = this.sh.ink.filter((k) => !s.ink.has(k.id));
    this.sh.walls = this.sh.walls.filter((w) => !s.walls.has(w.id));
    if (kept) toast(`${kept} gesperrte${kept === 1 ? 's Element' : ' Elemente'} nicht gelöscht`);
    this.clearSel();
    this.commit(before);
  }

  selected() {
    const s = this.sel, sh = this.sh;
    return { parts: sh.parts.filter((p) => s.parts.has(p.id)), wires: sh.wires.filter((w) => s.wires.has(w.id)), texts: sh.texts.filter((t) => s.texts.has(t.id)), ink: sh.ink.filter((k) => s.ink.has(k.id)), walls: sh.walls.filter((w) => s.walls.has(w.id)) };
  }
  copy() { if (!this.selCount()) return; this.clip = JSON.parse(JSON.stringify(this.selected())); toast('Kopiert'); this.updateCtx(); }
  paste(off = 10) {
    if (!this.clip) return;
    const before = this.snap();
    const c = JSON.parse(JSON.stringify(this.clip));
    this.clearSel();
    for (const p of c.parts) {
      p.id = uid(); p.x += off; p.y += off; p.lock = false;
      const sym = getSym(p.type);
      if (sym.prefix && !['no', 'nc', 'co'].includes(sym.kind) && sym.kind !== 'net') p.ref = this.nextRef(sym.prefix);
      this.sh.parts.push(p); this.sel.parts.add(p.id);
    }
    for (const w of c.wires) { w.id = uid(); w.pts = w.pts.map((v) => v + off); this.sh.wires.push(w); this.sel.wires.add(w.id); }
    for (const t of c.texts) { t.id = uid(); t.x += off; t.y += off; t.lock = false; this.sh.texts.push(t); this.sel.texts.add(t.id); }
    for (const k of c.ink || []) { k.id = uid(); k.pts = k.pts.map((v) => v + off); this.sh.ink.push(k); this.sel.ink.add(k.id); }
    for (const w of c.walls || []) { w.id = uid(); w.pts = w.pts.map((v) => v + off); this.sh.walls.push(w); this.sel.walls.add(w.id); }
    this.commit(before);
  }
  duplicate() { if (!this.selCount()) return; const keep = this.clip; this.copy(); this.paste(10); this.clip = keep; }

  async editProps() {
    const part = this.sh.parts.find((p) => this.sel.parts.has(p.id));
    if (!part) { const w = this.selWall(); if (w) this.wallDialog(w); return; }
    const sym = getSym(part.type);
    const inp = (v, ph) => el('input', { class: 'inp', type: 'text', value: v || '', placeholder: ph || '', autocomplete: 'off', autocapitalize: 'off' });
    const fld = (l, n, h) => el('div', { class: 'field' }, el('div', { class: 'field-label' }, l), n, h ? el('div', { class: 'field-hint' }, h) : null);
    if (sym.kind === 'net') {
      const f = inp(part.ref, 'L1, N, PE, +24V, 0V …');
      const quick = el('div', { class: 'swatch-row' }, ['L1', 'L2', 'L3', 'N', 'PE', '+24V', '0V', '+5V'].map((n) => el('button', { class: 'chip', type: 'button', onclick: () => { f.value = n; } }, n)));
      const r = await dialog({ title: 'Potential', body: el('div', null, fld('Name', f, 'Gleichnamige Potentiale sind verbunden – auch über Blätter hinweg.'), quick), buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }], onOpen: () => setTimeout(() => f.select(), 60) });
      if (r) { const before = this.snap(); part.ref = f.value.trim() || part.ref; this.lastNet = part.ref; this.commit(before); }
      return;
    }
    const ref = inp(part.ref, `-${sym.prefix}1`), val = inp(part.val, 'z. B. 24 V DC, 10 kΩ'), note = inp(part.note, 'z. B. Hersteller, Artikelnummer');
    // Anschluss-/Kontaktnummern (leer = automatisch)
    const auto = this.analysis().pinLabels.get(part.id) || [];
    const pins = partPins(part);
    const pinInputs = pins.map((pin, i) => el('input', { class: 'inp pin-inp', type: 'text', value: (part.pl && part.pl[i]) || '', placeholder: auto[i] || sym.pins[i][2] || String(i + 1), autocomplete: 'off', autocapitalize: 'off' }));
    const pinBox = pins.length ? el('div', { class: 'field' }, el('div', { class: 'field-label' }, 'Anschluss- / Kontaktnummern'),
      el('div', { class: 'pin-row' }, pinInputs.map((x, i) => el('label', { class: 'pin-cell' }, el('small', null, `Anschluss ${i + 1}`), x))),
      el('div', { class: 'field-hint' }, 'Leer lassen = automatisch (z. B. 13-14 nach Reihenfolge). Eigene Nummern haben Vorrang.')) : null;
    const showRef = String(sym.cat).startsWith('Installation') ? el('label', { class: 'row-toggle' }, el('span', null, 'BMK im Plan anzeigen'), toggle(!!part.showRef, (v) => { part._showRef = v; })) : null;
    const hideLab = !String(sym.cat).startsWith('Installation') && sym.kind !== 'cab' ? el('label', { class: 'row-toggle' }, el('span', null, 'BMK/Wert ausblenden (z. B. 2. und 3. Pol einer Sicherungsgruppe)'), toggle(!!part.noLabel, (v) => { part._noLabel = v; })) : null;
    const MOUNTS = [['plate', 'Montageplatte'], ['door', 'Tür (außen)'], ['right', 'Seitenwand rechts'], ['left', 'Seitenwand links'], ['top', 'Dach'], ['bottom', 'Boden']];
    const mountSel = sym.kind === 'cab' ? el('select', { class: 'inp' }, MOUNTS.map(([v, l]) => el('option', { value: v, selected: (part.mount || sym.mount || 'plate') === v ? true : null }, l))) : null;
    const isT = sym.kind === 'cab' && isTerm(part, sym);
    const numI = isT ? inp(part.num || '', 'automatisch') : null;
    const autoN = isT ? termLayout(this.sh.parts).num.get(part.id) : '';
    const posI = sym.kind === 'cab' ? inp(part.pos || '', 'z. B. 4.22') : null;
    let posShow = !part.posHide;
    const posTg = posI ? el('label', { class: 'row-toggle' }, el('span', null, 'Positionsnummer in der Zeichnung zeigen'), toggle(posShow, (v) => { posShow = v; })) : null;
    const r = await dialog({
      title: sym.name, wide: true,
      body: el('div', null, NORM[part.type] ? el('p', { class: 'field-hint' }, `Schaltzeichen nach DIN EN 60617, Nr. ${NORM[part.type]}`) : null, el('div', { class: 'form-grid' },
        fld(sym.sign ? 'Gruppenname (z. B. -X1, -X2)' : isT ? 'Klemmleiste (BMK)' : 'Betriebsmittelkennzeichen (BMK)', ref, ['no', 'nc', 'co'].includes(sym.kind) ? 'Gleiches BMK wie die Spule → Kontaktspiegel und Querverweis entstehen automatisch.' : sym.sign ? 'Steht auf dem Schild. Alle Klemmen rechts davon bis zum nächsten Schild gehören zu diesem Abschnitt und werden ab 1 nummeriert.' : ''),
        ...(posI ? [fld('Positionsnummer', posI, 'Mit Hinweislinie am Gerät und in der Geräteliste. Im Plan frei verschiebbar.'), posTg] : []),
        ...(numI ? [fld('Klemmennummer', numI, `Leer lassen = automatisch (jetzt ${autoN || '–'}). Eine Zahl setzt die Zählung ab hier fort.`)] : []),
        fld(sym.sign ? 'Zusatztext (z. B. 24 V DC, Motoren)' : 'Wert / Typ', val), fld('Bemerkung / Artikel', note), mountSel ? fld('Einbauort (3D)', mountSel, 'Wo das Gerät im 3D-Schrank sitzt – z. B. CEE-Steckdose an der Seitenwand, Taster in der Tür.') : null), pinBox, showRef, hideLab),
      buttons: [{ label: 'Abbrechen', value: null }, ...(sym.kind === 'plc' ? [{ label: 'Programm (FUP) …', value: 'prog' }] : []), ...(sym.kind !== 'cab' && sym.ops ? [{ label: 'Symbol zeichnen …', value: 'sym' }] : []), { label: 'Übernehmen', value: true, primary: true }],
      onOpen: () => setTimeout(() => ref.select(), 60),
    });
    if (r === 'sym') { this.symbolEditor(sym.custom ? sym : { ...sym, custom: false }, part); return; }
    if (r === 'prog') { this.plcProgram(part); return; }
    if (!r) return;
    const before = this.snap();
    let rv = ref.value.trim();
    if (rv && !rv.startsWith('-') && /^[A-Za-z]/.test(rv)) rv = '-' + rv;
    Object.assign(part, { ref: rv, val: val.value.trim(), note: note.value.trim() });
    if (numI) { const nv = numI.value.trim(); if (nv) part.num = nv; else delete part.num; }
    if (posI) { const pv = posI.value.trim(); if (pv) part.pos = pv; else delete part.pos; if (posShow) delete part.posHide; else part.posHide = true; }
    if (sym.sign && rv) {
      // Klemmen des Abschnitts übernehmen den Gruppennamen als BMK
      const sc = termLayout(this.sh.parts).sections.find((x) => x.sign === part);
      if (sc) for (const t of sc.terms) t.ref = rv;
    }
    if (mountSel) { if (mountSel.value === (sym.mount || 'plate')) delete part.mount; else part.mount = mountSel.value; }
    const pl = pinInputs.map((x) => x.value.trim());
    if (pl.some(Boolean)) part.pl = pl; else delete part.pl;
    if (part._showRef !== undefined) { part.showRef = part._showRef; delete part._showRef; }
    if (part._noLabel !== undefined) { if (part._noLabel) part.noLabel = true; else delete part.noLabel; delete part._noLabel; }
    if (sym.kind === 'coil') this.lastCoil = rv;
    this.commit(before);
  }

  // ------------------------------------------------------------ Eigene Bauteile
  /**
   * Bauteil-Editor öffnen. existing: eigenes Bauteil (wird geändert) oder eingebautes (wird als Kopie gespeichert).
   * part: platziertes Bauteil, von dem aus bearbeitet wird (dann kann es direkt ersetzt werden).
   */
  async symbolEditor(existing, part = null) {
    const builtin = existing && !existing.custom;
    const copy = (o) => JSON.parse(JSON.stringify(o));
    const def = existing
      ? { id: builtin ? 'c_' + uid() : existing.id, name: builtin ? existing.name + ' (eigen)' : existing.name, prefix: existing.prefix || '', val: existing.val || '',
        kind: ['no', 'nc', 'co', 'coil'].includes(existing.kind) ? existing.kind : '', pins: copy(existing.pins || []), ops: copy(existing.ops || []) }
      : { id: 'c_' + uid(), name: '', prefix: 'X', val: '', kind: '', pins: [], ops: [] };
    const r = await openSymbolEditor({
      def, title: !existing ? 'Neues Bauteil' : builtin ? 'Bauteil bearbeiten (Kopie)' : 'Bauteil bearbeiten',
      canDelete: !!existing && !builtin, fromBuiltin: builtin ? existing.name : '', fromPart: !!part,
    });
    if (!r) return;
    const list = (getSettings().schCustom || []).filter((c) => c.id !== def.id);
    if (r.action === 'del') {
      saveSettings({ schCustom: list });
      unregisterCustom(def.id);
      registerCustom(this.nb.schSymbols || []);
      this.fillLib(''); this.draw();
      return;
    }
    const nd = r.def;
    if (!nd.kind) delete nd.kind;
    saveSettings({ schCustom: [...list, nd] });
    registerCustom([nd]);
    const before = this.snap();
    let changedPlan = false;
    if ((this.nb.schSymbols || []).some((c) => c.id === nd.id)) { this.nb.schSymbols = this.nb.schSymbols.map((c) => (c.id === nd.id ? nd : c)); changedPlan = true; }
    if (part && part.type !== nd.id) {
      // platziertes Bauteil (und auf Wunsch alle gleichen) durch das neue Symbol ersetzen
      const old = part.type;
      const targets = r.applyAll ? this.sheets().flatMap((x) => x.parts).filter((p) => p.type === old) : [part];
      for (const p of targets) { p.type = nd.id; if (p.pl && p.pl.length !== nd.pins.length) delete p.pl; }
      this.nb.schSymbols = [...(this.nb.schSymbols || []).filter((c) => c.id !== nd.id), nd];
      changedPlan = true;
    }
    this.A = null;
    this.fillLib('');
    if (changedPlan) this.commit(before); else { this.saveSoon(); this.draw(); }
    toast(`„${nd.name}“ gespeichert – unter „Eigene Bauteile“`);
  }

  // ------------------------------------------------------------ Prüfen
  /** Schaltschrank-Prüfung: Überlappung, Hutschiene, Montageplatte, Kanalfüllung, Platzreserve, fehlende BMK. */
  cabIssues() {
    const out = [];
    const fmt = (v) => Math.round(v).toLocaleString('de-DE');
    this.pages.forEach((pg, s) => {
      const sh = pg.sch;
      if (sh.meta && sh.meta.mount && sh.meta.mount !== 'plate') return;
      const walls = sh.walls || [];
      const plate = walls.find((w) => w.kind === 'plate');
      const rails = walls.filter((w) => w.kind === 'rail');
      const devs = sh.parts.map((p) => ({ p, sym: getSym(p.type) })).filter((x) => x.sym && x.sym.kind === 'cab' && (x.sym.mount || 'plate') === 'plate')
        .map((x) => ({ ...x, b: partBox(x.p) }));
      // 1) Überlappungen
      for (let i = 0; i < devs.length; i++) for (let j = i + 1; j < devs.length; j++) {
        if (devs[i].sym.overlay || devs[j].sym.overlay) continue;
        const a = devs[i].b, c = devs[j].b;
        const ox = Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0), oy = Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0);
        if (ox > 0.6 && oy > 0.6) out.push({ s, part: devs[j].p, level: 'err', fix: devs[j].sym.din && rails.length ? 'rail' : null, text: `${devs[i].p.ref || devs[i].sym.name} und ${devs[j].p.ref || devs[j].sym.name} überlappen sich` });
      }
      for (const d of devs) {
        // 2) außerhalb der Montageplatte
        if (plate) {
          const px0 = Math.min(plate.pts[0], plate.pts[2]), px1 = Math.max(plate.pts[0], plate.pts[2]), py0 = Math.min(plate.pts[1], plate.pts[3]), py1 = Math.max(plate.pts[1], plate.pts[3]);
          if (d.b.x0 < px0 - 0.5 || d.b.x1 > px1 + 0.5 || d.b.y0 < py0 - 0.5 || d.b.y1 > py1 + 0.5) out.push({ s, part: d.p, level: 'err', text: `${d.p.ref || d.sym.name} ragt über die Montageplatte hinaus` });
        }
        // 3) Reiheneinbaugerät ohne Hutschiene
        if (d.sym.din && rails.length && !/^cab_(gland|fan|cee|socket|door)/.test(d.p.type)) {
          const on = rails.some((r) => { const y = (r.pts[1] + r.pts[3]) / 2; const x0 = Math.min(r.pts[0], r.pts[2]), x1 = Math.max(r.pts[0], r.pts[2]); return Math.abs(r.pts[1] - r.pts[3]) < 1 && d.p.y >= y - 4 && d.p.y <= y + 4 && d.p.x >= x0 && d.p.x <= x1; });
          if (!on) out.push({ s, part: d.p, level: 'warn', fix: 'rail', text: `${d.p.ref || d.sym.name} sitzt nicht auf einer Hutschiene` });
        }
        // 4) fehlendes BMK
        if (!(d.p.ref || '').trim() && !/^cab_(term|gland)/.test(d.p.type) && !d.sym.overlay && !d.sym.noRef && !/Zubehör|Schilder|Abschluss|Endhalter|Brücken|Beschriftung|Kabelverschraub|Schienen|Erden/.test(d.sym.sub || '')) out.push({ s, part: d.p, level: 'info', text: `${d.sym.name}: kein Betriebsmittelkennzeichen (BMK)` });
      }
      // 6) Platzreserve je Hutschiene (Empfehlung: mind. 20 % frei)
      for (const r of rails) {
        if (Math.abs(r.pts[1] - r.pts[3]) >= 1) continue;
        const y = r.pts[1], x0 = Math.min(r.pts[0], r.pts[2]), x1 = Math.max(r.pts[0], r.pts[2]);
        const used = devs.filter((d) => Math.abs(d.p.y - y) <= 4 && d.p.x >= x0 && d.p.x <= x1).reduce((sum, d) => sum + (d.b.x1 - d.b.x0), 0);
        const pct = used / (x1 - x0 || 1);
        if (pct > 0.8) out.push({ s, at: [(x0 + x1) / 2, y], level: pct > 0.98 ? 'err' : 'warn', text: `${r.label || 'Hutschiene'} zu ${fmt(pct * 100)} % belegt – Platzreserve für Erweiterungen einplanen (≈ 20 %)` });
      }
      // 7) Kabelkanal-Füllung (Faustregel: höchstens ca. 70 %, damit der Deckel schließt und nachverdrahtet werden kann)
      const W = this.cabWiring(s);
      if (W && W.fill) for (const w of walls.filter((x) => x.kind === 'duct')) {
        const f = W.fill.get(w.id);
        if (f && f.pct > 70) out.push({ s, at: [(w.pts[0] + w.pts[2]) / 2, (w.pts[1] + w.pts[3]) / 2], level: f.pct > 100 ? 'err' : 'warn', text: `${w.label || 'Kabelkanal'} zu ${f.pct} % gefüllt (${f.n} Leitungen) – größeren Kanal oder zweiten Weg vorsehen` });
      }
    });
    return out;
  }

  /** Gerät auf die nächstgelegene waagrechte Hutschiene setzen (für „Beheben“ in der Prüfung). */
  fixToRail(s, part) {
    const prev = this.idx;
    this.idx = s;
    try {
      let best = null, bd = Infinity;
      for (const r of this.sh.walls || []) {
        if (r.kind !== 'rail' || Math.abs(r.pts[1] - r.pts[3]) > 0.01) continue;
        const x0 = Math.min(r.pts[0], r.pts[2]), x1 = Math.max(r.pts[0], r.pts[2]);
        const cx = Math.max(x0, Math.min(x1, part.x));
        const d = Math.hypot(cx - part.x, r.pts[1] - part.y);
        if (d < bd) { bd = d; best = { y: r.pts[1], x: cx, x0, x1 }; }
      }
      if (!best) return false;
      const w = partBox(part).x1 - partBox(part).x0;
      part.y = best.y;
      part.x = Math.max(best.x0 + w / 2, Math.min(best.x1 - w / 2, best.x));
      this.dock(part);
      return true;
    } finally { this.idx = prev; }
  }

  checkDialog() {
    const A0 = analyze(this.sheets());
    const A = this.kind === 'cabinet' ? { ...A0, issues: [...this.cabIssues(), ...A0.issues] } : this.kind === 'plant' ? { ...A0, issues: [...this.plantIssues(), ...A0.issues.filter((it) => !(it.part && getSym(it.part.type)?.plant))] } : A0;
    const list = el('div', { class: 'issue-list' });
    if (!A.issues.length) list.append(el('div', { class: 'issue ok' }, el('span', { html: icon('check') }), el('span', null, this.kind === 'cabinet' ? 'Keine Probleme gefunden – nichts überlappt, Geräte auf Hutschienen, Kanäle mit Reserve.' : this.kind === 'plant' ? 'Keine Probleme gefunden – alle Bänder angeschlossen, Sensoren über den Förderern, nichts überlappt.' : 'Keine Probleme gefunden – alle Anschlüsse verbunden, keine doppelten BMK.')));
    A.issues.slice(0, 80).forEach((it) => {
      const b = el('button', { class: 'issue' + (it.level ? ' ' + it.level : '') }, el('span', { class: 'issue-dot' }), el('span', null, `Blatt ${it.s + 1}: ${it.text}`));
      b.addEventListener('click', () => {
        closeDlg && closeDlg(null);
        this.idx = it.s; this.refreshSheet();
        const [x, y] = it.part ? [it.part.x, it.part.y] : it.at;
        if (it.part) this.sel.parts.add(it.part.id);
        this.view = { s: Math.max(this.view.s, 5), x: 0, y: 0 };
        this.view.x = this.W / 2 - x * this.view.s; this.view.y = this.H / 2 - y * this.view.s;
        this.flashAt = { x, y, t: performance.now() };
        this.updateCtx(); this.draw();
      });
      list.append(b);
    });
    let closeDlg;
    const bins = A.issues.filter((it) => it.fix === 'bin');
    if (bins.length) {
      list.prepend(el('button', { class: 'btn sm primary issue-fix', onclick: () => {
        const before = this.snapAll();
        const bs = getSym('pl_bin'), off = (Math.max(bs.cw, bs.ch) / 2 + 60) * this.cabK;
        for (const it of bins) {
          const sh = this.pages[it.s].sch;
          sh.parts.push({ id: uid(), type: 'pl_bin', ref: '', x: it.end[0] + it.dir[0] * off, y: it.end[1] + it.dir[1] * off, rot: 0, mir: false, k: this.cabK, val: '', note: '' });
        }
        this.A = null;
        this.commit(before); this.refreshSheet();
        closeDlg && closeDlg(null);
        toast(`${bins.length} Behälter an offene Bandenden gesetzt – Rückgängig mit ↶`);
        setTimeout(() => this.checkDialog(), 250);
      } }, `Beheben: ${bins.length} Behälter an offene Bandenden setzen`));
    }
    const norefs = A.issues.filter((it) => it.fix === 'ref');
    if (norefs.length) {
      list.prepend(el('button', { class: 'btn sm primary issue-fix', onclick: () => {
        const before = this.snapAll();
        const used = new Set(this.pages.flatMap((pg) => pg.sch.parts.map((q) => (q.ref || '').trim())));
        let n = 1;
        for (const it of norefs) { while (used.has(`-M${n}`)) n++; it.part.ref = `-M${n}`; used.add(`-M${n}`); }
        this.A = null;
        this.commit(before); this.refreshSheet();
        closeDlg && closeDlg(null);
        toast(`${norefs.length} Förderer mit BMK versehen – Rückgängig mit ↶`);
        setTimeout(() => this.checkDialog(), 250);
      } }, `Beheben: ${norefs.length} Förderer ohne BMK durchnummerieren (-M…)`));
    }
    const overs = A.issues.filter((it) => it.fix === 'over');
    if (overs.length) {
      list.prepend(el('button', { class: 'btn sm primary issue-fix', onclick: () => {
        const before = this.snapAll(), idx0 = this.idx;
        let n = 0;
        for (const it of overs) { this.idx = it.s; const x0 = it.part.x, y0 = it.part.y; this.plantOver(it.part, it.fam, 3000); if (it.part.x !== x0 || it.part.y !== y0) n++; }
        this.idx = idx0; this.A = null;
        this.commit(before); this.refreshSheet();
        closeDlg && closeDlg(null);
        toast(n ? `${n} Bauteil${n === 1 ? '' : 'e'} auf den nächsten Förderer gesetzt – Rückgängig mit ↶` : 'Kein Förderer in der Nähe (bis 3 m) gefunden');
        setTimeout(() => this.checkDialog(), 250);
      } }, `Beheben: ${overs.length} Bauteil${overs.length === 1 ? '' : 'e'} auf den nächsten Förderer setzen`));
    }
    const fixable = A.issues.filter((it) => it.fix === 'rail');
    if (fixable.length) {
      list.prepend(el('button', { class: 'btn sm primary issue-fix', onclick: () => {
        const before = this.snapAll();
        let n = 0;
        for (const it of fixable) if (this.fixToRail(it.s, it.part)) n++;
        this.A = null; this.cabWFor = null;
        this.commit(before);
        closeDlg && closeDlg(null);
        toast(`${n} Gerät${n === 1 ? '' : 'e'} eingerastet und ausgerichtet – Rückgängig mit ↶`);
        setTimeout(() => this.checkDialog(), 250);
      } }, `Beheben: ${fixable.length} Gerät${fixable.length === 1 ? '' : 'e'} auf Hutschiene einrasten & ausrichten`));
    }
    dialog({
      title: A.issues.length ? `Prüfung: ${A.issues.length} Hinweis${A.issues.length === 1 ? '' : 'e'}` : 'Prüfung bestanden',
      wide: true,
      body: el('div', null, el('p', { class: 'muted' }, `${this.kind === 'plant' ? '' : A.nets.length + ' Netze · '}${this.sheets().reduce((s, x) => s + x.parts.length, 0)} Bauteile · ${this.pages.length} Blatt/Blätter`), list),
      buttons: [{ label: 'Schließen', value: true, primary: true }],
      onOpen: (box, c) => { closeDlg = c; },
    });
  }

  // ------------------------------------------------------------ Export
  exportMenu(anchor) {
    menu(anchor, [
      { title: 'Exportieren' },
      { label: 'PDF – alle Blätter', icon: 'pdf', run: () => this.exportPdf() },
      ...(this.kind === 'schematic' ? [{ label: 'PDF – alle Blätter + Legende', icon: 'pdf', run: () => this.exportPdf(true) },
        { label: 'PDF – Gesamtdoku (Deckblatt, Inhalt, Blätter, Klemmenplan, Legende)', icon: 'pdf', run: () => this.exportPdf(true, true) }] : []),
      { label: 'SVG – dieses Blatt (Vektor)', icon: 'image', run: () => this.exportSvg() },
      { label: 'PNG – dieses Blatt', icon: 'image', run: () => this.exportPng() },
      { sep: true },
      { label: 'Schaltzeichen-Legende (SVG)', icon: 'book', run: () => this.exportLegend() },
      { label: 'Stückliste (CSV)', icon: 'list', run: () => this.exportBom() },
      { label: 'Netzliste (CSV)', icon: 'network', run: () => this.exportNets() },
      { label: 'Klemmenplan (PDF)', icon: 'pdf', run: () => this.exportTerminalPlan() },
      { label: 'Klemmenplan (CSV)', icon: 'list', run: () => this.exportTerminals() },
      ...(this.kind === 'cabinet' ? [{ label: 'Leitungsliste mit Längen (CSV)', icon: 'list', run: () => this.exportWireList() }] : []),
      ...(this.kind === 'install' ? [{ label: 'Material & Leitungslängen …', icon: 'list', run: () => this.installMaterial() }] : []),
    ]);
  }

  async exportPdf(withLegend = false, withTerminals = false) {
    await this.save();
    const prog = progress('PDF wird erstellt');
    try {
      const imgs = [];
      const c = document.createElement('canvas');
      const terms = withTerminals ? this.terminalPlanSvgs() : [];
      const leg = withLegend && this.legendSvg();
      if (withTerminals) for (const svg of this.coverAndTocSvgs(terms.length, !!leg)) imgs.push(await svgPage(svg));
      for (let i = 0; i < this.pages.length; i++) {
        prog.set(i / this.pages.length, `Blatt ${i + 1} von ${this.pages.length}`);
        const S = SHEET_SIZES[this.pages[i].sch.size] || SHEET_SIZES.A4;
        const k = Math.min(10, Math.sqrt(14e6 / (S.w * S.h)));
        this.renderTo(c, i, k);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
        imgs.push({ bytes: new Uint8Array(await blob.arrayBuffer()), pxW: c.width, pxH: c.height, ptW: S.w * 2.8346, ptH: S.h * 2.8346 });
      }
      for (const svg of terms) imgs.push(await svgPage(svg));
      if (leg) {
        // Legende (A4 hoch) als letzte Seite
        imgs.push(await svgPage(leg));
      }
      c.width = c.height = 0;
      prog.close();
      await offerFile(buildPdf(imgs, this.nb.name), `${safeFileName(this.nb.name)}.pdf`, 'PDF ist fertig');
    } catch (e) { console.error(e); prog.close(); toast('Export fehlgeschlagen.'); }
  }

  /** Deckblatt + Inhaltsverzeichnis für die Gesamtdoku (A4 hoch) */
  coverAndTocSvgs(nTerm, hasLeg) {
    const M = this.nb.schMeta || {};
    const sheets = this.sheets();
    const date = new Date().toLocaleDateString('de-DE');
    const W = 210, H = 297, GREY = '#6c6c75';
    // Deckblatt
    const c = new SvgPen();
    c.poly([15, 15, W - 15, 15, W - 15, H - 15, 15, H - 15], true, null, FRAME, 0.5);
    c.text(25, 110, this.nb.name, 11, 'left', INK, 'alphabetic', true);
    if (M.project && M.project !== this.nb.name) c.text(25, 122, M.project, 6, 'left', INK);
    c.text(25, 134, 'Elektrotechnische Dokumentation', 5, 'left', GREY);
    c.line(25, 142, W - 25, 142, FRAME);
    const rows = [['Firma / Schule', M.company], ['Zeichner', M.author], ['Datum', date], ['Blätter', String(sheets.length)]].filter((r) => r[1]);
    rows.forEach(([k, v], i) => { c.text(25, 154 + i * 10, k, 3.4, 'left', GREY); c.text(75, 154 + i * 10, v, 3.8, 'left', INK); });
    c.text(25, H - 24, 'Schaltzeichen nach DIN EN 60617 · Kennbuchstaben nach DIN EN 81346-2', 2.8, 'left', GREY);
    // Inhaltsverzeichnis
    const t = new SvgPen();
    t.text(20, 28, 'Inhaltsverzeichnis', 8, 'left', INK, 'alphabetic', true);
    t.text(20, 36, this.nb.name, 4, 'left', GREY);
    const list = [['', 'Deckblatt', 1], ['', 'Inhaltsverzeichnis', 2]];
    sheets.forEach((sh, i) => list.push([`Blatt ${i + 1}`, sh.meta.title || 'Blatt', 3 + i]));
    let pg = 3 + sheets.length;
    if (nTerm) { list.push(['', 'Klemmenplan', pg]); pg += nTerm; }
    if (hasLeg) list.push(['', 'Schaltzeichen-Legende', pg]);
    t.text(20, 50, 'Blatt', 3, 'left', GREY); t.text(45, 50, 'Inhalt', 3, 'left', GREY); t.text(W - 20, 50, 'Seite', 3, 'right', GREY);
    t.line(20, 52.5, W - 20, 52.5, FRAME);
    list.slice(0, 40).forEach(([no, name, p], i) => {
      const y = 60 + i * 5.8;
      t.text(20, y, no, 3.4, 'left', INK); t.text(45, y, name, 3.4, 'left', INK); t.text(W - 20, y, String(p), 3.4, 'right', INK);
      t.line(20, y + 1.8, W - 20, y + 1.8, '#e4e4ea');
    });
    return [c.svg(W, H), t.svg(W, H)];
  }

  exportSvg() {
    const S = SHEET_SIZES[this.sh.size] || SHEET_SIZES.A4;
    const pen = new SvgPen();
    renderSheet(pen, this.sheets(), this.idx, this.analysis(), this.nb.schMeta, this.sheetOpt(this.idx));
    if (this.kind === 'cabinet' && this.nb.cabWires !== false) { const W = this.cabWiring(this.idx); if (W) drawCabWires(pen, W, { mono: this.nb.cabMono }); }
    offerFile(new Blob([pen.svg(S.w, S.h)], { type: 'image/svg+xml' }), `${safeFileName(this.nb.name)} – Blatt ${this.idx + 1}.svg`, 'SVG ist fertig');
  }

  /** Legende: alle im Plan verwendeten Schaltzeichen mit Benennung, Kennbuchstabe und Normnummer (SVG, A4 hoch) */
  exportLegend() {
    const svg = this.legendSvg();
    if (!svg) { toast('Noch keine Schaltzeichen im Plan'); return; }
    offerFile(new Blob([svg], { type: 'image/svg+xml' }), `${safeFileName(this.nb.name)} – Legende.svg`, 'Legende ist fertig');
  }

  legendSvg() {
    const used = new Map();
    for (const sh of this.sheets()) for (const p of sh.parts) {
      const sym = getSym(p.type);
      if (!sym || ['net', 'gnd'].includes(sym.kind) || !sym.ops) continue;
      if (!used.has(p.type)) used.set(p.type, { sym, refs: new Set() });
      if (p.ref) used.get(p.type).refs.add(p.ref.trim());
    }
    if (!used.size) return null;
    const pen = new SvgPen();
    const W = 210, rowH = 22, x0 = 12, top = 24;
    const list = [...used].sort((a, b) => a[1].sym.name.localeCompare(b[1].sym.name, 'de'));
    const perPage = Math.floor((297 - top - 12) / rowH);
    const rows = list.slice(0, perPage * 2);
    pen.text(x0, 14, `Schaltzeichen-Legende – ${this.nb.name}`, 5, 'left', INK, 'alphabetic', true);
    pen.text(x0, 19.5, 'Schaltzeichen nach DIN EN 60617 · Kennbuchstaben nach DIN EN 81346-2', 2.6, 'left', '#55555f');
    rows.forEach(([type, u], i) => {
      const col = Math.floor(i / perPage), r = i % perPage;
      const cx = x0 + col * 96, cy = top + r * rowH;
      pen.poly([cx, cy, cx + 92, cy, cx + 92, cy + rowH - 2, cx, cy + rowH - 2], true, null, '#d4d4dc', 0.2);
      const b = partBox({ type, x: 0, y: 0 });
      const k = Math.min(1, 16 / Math.max(1, b.x1 - b.x0), 16 / Math.max(1, b.y1 - b.y0));
      drawSymbol(pen, { type, x: cx + 12 - ((b.x0 + b.x1) / 2) * k, y: cy + (rowH - 2) / 2 - ((b.y0 + b.y1) / 2) * k, rot: 0, k }, INK);
      pen.text(cx + 25, cy + 6.5, u.sym.name.slice(0, 40), 3, 'left', INK, 'alphabetic', true);
      pen.text(cx + 25, cy + 11.5, `Kennbuchstabe -${u.sym.prefix || '?'}${NORM[type] ? ` · DIN EN 60617 Nr. ${NORM[type]}` : ''}`, 2.4, 'left', '#55555f');
      const refs = [...u.refs].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
      if (refs.length) pen.text(cx + 25, cy + 16, `im Plan: ${refs.slice(0, 8).join(', ')}${refs.length > 8 ? ' …' : ''}`, 2.4, 'left', '#55555f');
    });
    if (list.length > rows.length) pen.text(x0, 292, `… und ${list.length - rows.length} weitere`, 2.6, 'left', '#55555f');
    return pen.svg(W, 297);
  }

  async exportPng() {
    const c = this.renderTo(document.createElement('canvas'), this.idx, 8);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    offerFile(blob, `${safeFileName(this.nb.name)} – Blatt ${this.idx + 1}.png`, 'Bild ist fertig');
  }

  csv(rows) {
    const esc = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return new Blob(['﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  }

  /** Installationsplan: Geräte zählen, Leitungslängen je Typ aus dem Maßstab (+10 % Zuschlag) */
  /** Schaltschrank: überschlägige Erwärmung nach IEC/TR 60890 (Verlustleistung, wirksame Oberfläche, ΔT) */
  async heatDialog() {
    const LOSS = { cab_mcb1: 2, cab_mcb3: 6, cab_rcd2: 1.5, cab_rcd4: 3, cab_rcbo: 2.5, cab_main: 3, cab_spd: 0.5, cab_contactor: 3, cab_aux: 1.5, cab_mpcb: 6, cab_ovl: 3,
      cab_timer: 1.5, cab_coupler: 0.5, cab_coupler_pi: 0.5, cab_impulse: 1, cab_stair: 1, cab_psu: 12, cab_bell: 2, cab_meter: 2, cab_logo: 3, cab_logo_dm: 2, cab_1214: 12,
      cab_1212: 9, cab_sm1200: 2, cab_1511: 6, cab_sm1500: 2, cab_pm1500: 8, cab_et200: 3, cab_safety: 3, cab_smps: 30, cab_smps_s: 10, cab_switch: 5, cab_rpi: 5,
      cab_board: 10, cab_relay8: 3, cab_io_rem: 2, cab_term: 0.2, cab_term_n: 0.2, cab_term_pe: 0, cab_term_2: 0.3, cab_term_fuse: 0.5, cab_door_lamp: 0.5 };
    const groups = new Map();
    for (const pg of this.pages) for (const p of pg.sch.parts) {
      const sym = getSym(p.type); if (!sym || sym.kind !== 'cab' || !/^cab_/.test(p.type)) continue;
      if (/^cab_(duct|rail|term_end|holder|door_label|wall|plate)/.test(p.type)) continue;
      const g = groups.get(p.type) || { name: sym.name, n: 0, w: (this.nb.heatLoss || {})[p.type] ?? LOSS[p.type] ?? 1 };
      g.n++; groups.set(p.type, g);
    }
    if (!groups.size) { toast('Noch keine Geräte im Schaltschrank'); return; }
    const b = this.cabBox();
    const num = (v, step = 1) => el('input', { class: 'inp', type: 'number', min: '0', step: String(step), value: String(v) });
    const Wi = num(b.w, 50), Hi = num(b.h, 50), Di = num(b.d, 50), Ta = num(this.nb.heatTa ?? 35), Tm = num(this.nb.heatTmax ?? 40);
    const mount = el('select', { class: 'inp' }, el('option', { value: 'wall' }, 'Wandmontage (Rückwand verdeckt)'), el('option', { value: 'free' }, 'freistehend, Einzelgehäuse'), el('option', { value: 'row' }, 'Reihe, Mittelgehäuse'));
    mount.value = this.nb.heatMount || 'wall';
    const rows = [...groups].sort((a, c) => c[1].n * c[1].w - a[1].n * a[1].w).map(([type, g]) => {
      const inp = num(g.w, 0.5); inp.style.width = '5.5em';
      inp.addEventListener('input', calc);
      return { type, g, inp };
    });
    const table = el('table', { class: 'mat-tbl' }, el('tr', null, el('th', null, 'Gerät'), el('th', null, 'Anz.'), el('th', null, 'W je Gerät')),
      ...rows.map((r) => el('tr', null, el('td', null, r.g.name), el('td', null, String(r.g.n)), el('td', null, r.inp))));
    const out = el('div', { class: 'calc-res' });
    function calc() {
      const W = (+Wi.value || 0) / 1000, H = (+Hi.value || 0) / 1000, D = (+Di.value || 0) / 1000;
      // wirksame Oberfläche nach IEC/TR 60890 bzw. VDE 0660-507 (Faktoren 1,8 für freie Seitenflächen, 1,4 für Dach)
      const A = mount.value === 'free' ? 1.8 * H * (W + D) + 1.4 * W * D : mount.value === 'row' ? 1.8 * W * H + 1.4 * W * D + D * H : 1.4 * W * (H + D) + 1.8 * D * H;
      const P = rows.reduce((s, r) => s + r.g.n * (+r.inp.value || 0), 0);
      const k = 5.5; // Stahlblech, W/(m²·K)
      const dT = A > 0 ? P / (k * A) : 0, Ti = (+Ta.value || 0) + dT, Tmax = +Tm.value || 0;
      const need = P - k * A * (Tmax - (+Ta.value || 0));
      const f = (v, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
      out.replaceChildren(
        el('div', { class: 'calc-r' }, el('span', null, 'Verlustleistung gesamt'), el('b', null, `${f(P)} W`)),
        el('div', { class: 'calc-r' }, el('span', null, 'wirksame Oberfläche A'), el('b', null, `${f(A, 2)} m²`)),
        el('div', { class: 'calc-r' }, el('span', null, 'Temperaturerhöhung ΔT = P / (k · A)'), el('b', null, `${f(dT)} K`)),
        el('div', { class: 'calc-r' }, el('span', null, 'Innentemperatur (oben, überschlägig)'), el('b', { style: `color:${Ti > Tmax ? '#d62828' : '#139a52'}` }, `${f(Ti)} °C ${Ti > Tmax ? '✗ zu warm' : '✓'}`)),
        need > 0 ? el('div', { class: 'calc-r' }, el('span', null, 'nötige Kühlleistung (Lüfter/Klimagerät)'), el('b', { style: 'color:#d62828' }, `≈ ${f(need, 0)} W`)) : el('div', { class: 'calc-r' }, el('span', null, 'Kühlung'), el('b', null, 'nicht nötig')));
    }
    for (const i of [Wi, Hi, Di, Ta, Tm]) i.addEventListener('input', calc);
    mount.addEventListener('change', calc);
    calc();
    const body = el('div', null,
      el('div', { class: 'form-grid' }, field('Breite (mm)', Wi), field('Höhe (mm)', Hi), field('Tiefe (mm)', Di), field('Aufstellung', mount), field('Umgebung (°C)', Ta), field('max. innen (°C)', Tm)),
      out, el('p', { class: 'field-hint' }, 'Verlustleistungen sind typische Richtwerte – genaue Werte aus den Herstellerdatenblättern eintragen. Stahlblechgehäuse, k = 5,5 W/(m²·K). Überschlag nach IEC/TR 60890, ersetzt keinen Nachweis nach DIN EN 61439.'),
      el('div', { class: 'mat-wrap' }, table));
    const ok = await dialog({ title: 'Erwärmung im Schaltschrank', wide: true, body, buttons: [{ label: 'Schließen', value: null }, { label: 'Werte merken', value: true, primary: true }] });
    if (ok) {
      this.nb.heatTa = +Ta.value; this.nb.heatTmax = +Tm.value; this.nb.heatMount = mount.value;
      this.nb.heatLoss = Object.fromEntries(rows.map((r) => [r.type, +r.inp.value || 0]));
      this.saveSoon(); toast('Gespeichert');
    }
  }

  async installMaterial() {
    const devs = new Map(), cables = new Map();
    let noScale = false;
    this.sheets().forEach((sh) => {
      const m = String(sh.meta && sh.meta.scale || '').match(/1\s*:\s*(\d+)/);
      const sc = m ? +m[1] : 50;
      if (!m) noScale = true;
      for (const p of sh.parts) {
        const sym = getSym(p.type); if (!sym || ['net', 'gnd'].includes(sym.kind) || /^r_/.test(p.type)) continue;
        const k = sym.name + (p.val ? ` (${p.val})` : '');
        devs.set(k, (devs.get(k) || 0) + 1);
      }
      for (const w of sh.wires) {
        let L = 0; for (let i = 0; i + 3 < w.pts.length; i += 2) L += Math.hypot(w.pts[i + 2] - w.pts[i], w.pts[i + 3] - w.pts[i + 1]);
        const k = w.label || (w.n ? `Leitung ${w.n}-adrig (ohne Bezeichnung)` : 'Leitung (ohne Bezeichnung)');
        cables.set(k, (cables.get(k) || 0) + (L * sc) / 1000);
      }
    });
    const rows = [['Art', 'Benennung', 'Menge', 'Einheit']];
    [...devs].sort((a, b) => a[0].localeCompare(b[0], 'de')).forEach(([k, n]) => rows.push(['Gerät', k, n, 'Stk']));
    [...cables].sort((a, b) => a[0].localeCompare(b[0], 'de')).forEach(([k, m]) => rows.push(['Leitung', k, Math.ceil(m * 1.1), 'm (inkl. 10 % Zuschlag)']));
    if (rows.length === 1) { toast('Noch keine Geräte oder Leitungen im Plan'); return; }
    const tbl = el('table', { class: 'mat-tbl' }, el('tr', null, ...rows[0].map((h) => el('th', null, h))), ...rows.slice(1).map((r) => el('tr', null, ...r.map((c) => el('td', null, String(c))))));
    const v = await dialog({ title: 'Material & Leitungslängen', wide: true, body: el('div', null,
      el('p', { class: 'field-hint' }, `Leitungslängen aus der Zeichnung über den Maßstab im Schriftfeld${noScale ? ' (nicht angegeben – 1:50 angenommen)' : ''}; Höhenwechsel/Steigleitungen bitte ergänzen.`), el('div', { class: 'mat-wrap' }, tbl)),
      buttons: [{ label: 'Als CSV sichern', value: 'csv' }, { label: 'Schließen', value: null, primary: true }] });
    if (v === 'csv') offerFile(this.csv(rows), `${safeFileName(this.nb.name)} – Materialliste.csv`, 'Materialliste ist fertig');
  }

  exportBom() {
    const groups = new Map();
    this.sheets().forEach((sh, s) => sh.parts.forEach((p) => {
      const sym = getSym(p.type);
      if (!sym || ['net', 'gnd'].includes(sym.kind) || (['no', 'nc', 'co'].includes(sym.kind) && !sym.own)) return;
      const k = `${p.type}|${p.val}|${p.note}`;
      if (!groups.has(k)) groups.set(k, { sym, val: p.val, note: p.note, refs: [] });
      groups.get(k).refs.push(p.ref || '?');
    }));
    const rows = [['Pos.', 'Menge', 'BMK', 'Benennung', 'Wert / Typ', 'Bemerkung / Artikel']];
    [...groups.values()].sort((a, b) => a.refs[0].localeCompare(b.refs[0], 'de', { numeric: true })).forEach((g, i) =>
      rows.push([i + 1, g.refs.length, [...new Set(g.refs)].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).join(', '), g.sym.name, g.val, g.note]));
    offerFile(this.csv(rows), `${safeFileName(this.nb.name)} – Stückliste.csv`, 'Stückliste ist fertig');
  }

  exportNets() {
    const A = analyze(this.sheets());
    const rows = [['Netz', 'Anschlüsse', 'Anzahl']];
    for (const n of A.nets) {
      rows.push([n.name, n.pins.map((q) => `${q.part.ref || getSym(q.part.type).name}:${A.pinLabels.get(q.part.id)?.[q.pin.i] || q.pin.name || q.pin.i + 1}`).join(', '), n.pins.length]);
    }
    offerFile(this.csv(rows), `${safeFileName(this.nb.name)} – Netzliste.csv`, 'Netzliste ist fertig');
  }

  exportDrill() {
    const rows = [['Fläche', 'BMK', 'Gerät', 'X (mm)', 'Y (mm)', 'Bohrung / Ausschnitt']];
    for (const pg of this.pages) {
      const sh = pg.sch, m = sh.meta && sh.meta.mount;
      if (!m || m === 'plate') continue;
      const w = (sh.walls || []).find((q) => q.kind === 'plate'); if (!w) continue;
      const x0 = Math.min(w.pts[0], w.pts[2]), y0 = Math.min(w.pts[1], w.pts[3]);
      for (const p of sh.parts) { const h = holeOf(p.type); if (h) rows.push([faceName(m), p.ref || '', getSym(p.type)?.name || p.type, Math.round((p.x - x0) / this.cabK), Math.round((p.y - y0) / this.cabK), h.txt]); }
    }
    if (rows.length === 1) { toast('Keine Geräte auf Tür oder Wänden'); return; }
    offerFile(this.csv(rows), `${safeFileName(this.nb.name)} – Bohrliste.csv`, 'Bohrliste ist fertig');
  }

  exportTerminals() {
    const A = analyze(this.sheets());
    const pinNet = new Map();
    for (const n of A.nets) for (const q of n.pins) pinNet.set(`${q.part.id}:${q.pin.i}`, n.name);
    const tgt = (p, i) => {
      const n = A.nets.find((q) => q.pins.some((x) => x.part.id === p.id && x.pin.i === i)); if (!n) return '';
      return n.pins.filter((x) => x.part.id !== p.id).map((x) => `${(x.part.ref || '').trim() || getSym(x.part.type)?.name || '?'}:${(A.pinLabels.get(x.part.id) || [])[x.pin.i] || x.pin.name || x.pin.i + 1}`).join(', ');
    };
    const rows = [['Klemmleiste', 'Klemme', 'Ziel innen (1)', 'Ziel außen (2)', 'Potential oben/1', 'Potential unten/2', 'Blatt', 'Bemerkung']];
    this.sheets().forEach((sh, s) => sh.parts.filter((p) => p.type === 'terminal').forEach((p) => rows.push([p.ref, p.val || '', tgt(p, 0), tgt(p, 1), pinNet.get(`${p.id}:0`) || '', pinNet.get(`${p.id}:1`) || '', s + 1, p.note])));
    if (rows.length === 1) { toast('Keine Klemmen im Plan'); return; }
    offerFile(this.csv(rows), `${safeFileName(this.nb.name)} – Klemmenplan.csv`, 'Klemmenplan ist fertig');
  }

  /** Klemmenplan (grafisch): je Klemmleiste eine Tabelle mit Zielen innen/außen und Potential, A4 hoch, mehrseitig */
  terminalPlanSvgs() {
    const A = analyze(this.sheets());
    const netOf = new Map();
    for (const n of A.nets) for (const q of n.pins) netOf.set(`${q.part.id}:${q.pin.i}`, n);
    const strips = new Map();
    this.sheets().forEach((sh, s) => sh.parts.filter((p) => p.type === 'terminal').forEach((p) => {
      const r = (p.ref || '-X?').trim();
      if (!strips.has(r)) strips.set(r, []);
      strips.get(r).push({ p, s });
    }));
    if (!strips.size) return [];
    const lab = (q) => {
      const pl = A.pinLabels.get(q.part.id) || [];
      const pn = pl[q.pin.i] || q.pin.name || String(q.pin.i + 1);
      const r = (q.part.ref || '').trim() || getSym(q.part.type)?.name || '?';
      return q.part.type === 'terminal' ? `${r}:${q.part.val || pn}` : `${r}:${pn}`;
    };
    const targets = (p, i) => {
      const n = netOf.get(`${p.id}:${i}`); if (!n) return { t: '', net: '' };
      const l = n.pins.filter((q) => q.part.id !== p.id).map(lab);
      return { t: l.slice(0, 3).join(', ') + (l.length > 3 ? ' …' : ''), net: n.name };
    };
    const pages = [];
    const W = 210, H = 297, x0 = 12, rowH = 6.5, bottom = H - 14;
    const cols = [x0, x0 + 66, x0 + 92, x0 + 158, W - 12]; // intern | Klemme | extern | Potential
    let pen = null, y = 0;
    const newPage = () => {
      if (pen) pages.push(pen.svg(W, H));
      pen = new SvgPen();
      pen.text(x0, 14, `Klemmenplan – ${this.nb.name}`, 5, 'left', INK, 'alphabetic', true);
      pen.text(x0, 19.5, `Stand ${new Date().toLocaleDateString('de-DE')} · Ziele mit Anschlussbezeichnung (BMK:Anschluss)`, 2.6, 'left', '#55555f');
      y = 26;
    };
    const head = (name, cont) => {
      if (y + rowH * 3 > bottom) newPage();
      pen.text(x0, y + 4.5, `Klemmleiste ${name}${cont ? ' (Fortsetzung)' : ''}`, 3.6, 'left', INK, 'alphabetic', true);
      y += 7;
      const hh = ['Ziel innen (Anschluss 1)', 'Klemme', 'Ziel außen (Anschluss 2)', 'Potential'];
      pen.poly([cols[0], y, cols[4], y, cols[4], y + rowH, cols[0], y + rowH], true, '#eef0f4', '#9a9aa6', 0.2);
      hh.forEach((t, i) => pen.text(i === 1 ? (cols[1] + cols[2]) / 2 : cols[i] + 1.5, y + 4.3, t, 2.5, i === 1 ? 'center' : 'left', INK, 'alphabetic', true));
      y += rowH;
    };
    newPage();
    const sorted = [...strips].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }));
    for (const [name, list] of sorted) {
      list.sort((a, b) => String(a.p.val || '').localeCompare(String(b.p.val || ''), 'de', { numeric: true }));
      head(name, false);
      list.forEach(({ p, s }, i) => {
        if (y + rowH > bottom) { newPage(); head(name, true); }
        const a = targets(p, 0), b = targets(p, 1);
        pen.poly([cols[0], y, cols[4], y, cols[4], y + rowH, cols[0], y + rowH], true, i % 2 ? '#fafafc' : null, '#c8c8d2', 0.2);
        for (const cx of cols.slice(1, 4)) pen.line(cx, y, cx, y + rowH, '#c8c8d2', false, 0.2);
        // Klemme als kleines Schaltzeichen mit durchgehender Verbindung
        const mx = (cols[1] + cols[2]) / 2, my = y + rowH / 2;
        pen.line(mx - 4.5, my, mx - 1.2, my, INK); pen.line(mx + 1.2, my, mx + 4.5, my, INK);
        pen.circle(mx, my, 1.2, null, INK);
        pen.text(cols[1] + 1.5, my + 1, String(p.val || i + 1), 2.6, 'left', INK, 'alphabetic', true);
        pen.text(cols[2] - 1.2, my + 0.8, `Bl. ${s + 1}`, 1.9, 'right', '#77777f');
        pen.text(cols[0] + 1.5, my + 1, a.t || '–', 2.4, 'left', a.t ? INK : '#99999f');
        pen.text(cols[2] + 1.5, my + 1, b.t || '–', 2.4, 'left', b.t ? INK : '#99999f');
        const pot = a.t || b.t ? a.net || b.net : '';
        pen.text(cols[3] + 1.5, my + 1, pot && !/^N\d+$/.test(pot) ? pot : (pot ? `(${pot})` : ''), 2.4, 'left', '#2a5bd7');
        y += rowH;
      });
      y += 5;
    }
    pages.push(pen.svg(W, H));
    return pages;
  }

  async exportTerminalPlan() {
    const svgs = this.terminalPlanSvgs();
    if (!svgs.length) { toast('Keine Klemmen im Plan'); return; }
    const prog = progress('Klemmenplan wird erstellt');
    try {
      const imgs = [];
      for (const svg of svgs) imgs.push(await svgPage(svg));
      prog.close();
      await offerFile(buildPdf(imgs, `${this.nb.name} – Klemmenplan`), `${safeFileName(this.nb.name)} – Klemmenplan.pdf`, 'Klemmenplan ist fertig');
    } catch (e) { console.error(e); prog.close(); toast('Export fehlgeschlagen.'); }
  }

  moreMenu(anchor) {
    const cab = this.kind === 'cabinet';
    const plant = this.kind === 'plant';
    menu(anchor, [
      { label: 'Exportieren / Teilen …', icon: 'share', run: () => this.exportMenu(anchor) },
      { label: 'Ganzes Blatt zeigen', icon: 'fit', run: () => this.fit() },
      ...(cab ? [{ label: this.nb.cabRuler === false ? 'Lineale an der Platte einblenden' : 'Lineale an der Platte ausblenden', icon: 'ruler', run: () => { this.nb.cabRuler = this.nb.cabRuler === false; this.saveSoon(); this.draw(); } }] : []),
      { sep: true },
      ...(plant ? [
        { title: 'Anlage' },
        { label: this.nb.linkSch ? 'Stromlaufplan: verknüpft – ändern …' : 'Stromlaufplan für Simulation verknüpfen …', icon: 'circuit', run: () => this.plantLink('linkSch', 'schematic', 'Stromlaufplan verknüpfen', 'Motoren (-M…) laufen, wenn ihr Schütz im Stromlaufplan anzieht. Lichtschranken/Sensoren (-B…) melden sich im Stromlaufplan. Taster bedienst du in der 3D-Simulation.') },
        { label: this.nb.linkCab ? 'Schaltschrank: verknüpft – ändern …' : 'Schaltschrank-Aufbauplan verknüpfen …', icon: 'cabinet', run: () => this.plantLink('linkCab', 'cabinet', 'Schaltschrank verknüpfen', 'In der 3D-Ansicht öffnet „Schrank“ den verknüpften Schaltschrank mit Innenleben.') },
        { label: '3D-Ansicht & Simulation', icon: 'cube', run: () => this.action('view3d') },
        { label: 'FUP-Steuerung (Funktionsplan) …', icon: 'network', run: () => this.fupDialog() },
        { sep: true }] : []),
      ...(cab ? [
        { title: 'Schaltschrank' },
        { label: this.linkName ? `Verknüpft: ${this.linkName}` : 'Stromlaufplan verknüpfen …', icon: 'circuit', run: () => this.linkDialog() },
        { label: 'Geräte aus Stromlaufplan bestücken', icon: 'wand', run: () => this.autoEquip() },
        { label: this.nb.cabWires === false ? 'Leitungen einblenden' : 'Leitungen ausblenden', icon: 'wire', run: () => { this.nb.cabWires = this.nb.cabWires === false; this.saveSoon(); this.draw(); } },
        { label: this.nb.cabMono ? 'Leitungen in Aderfarben' : 'Leitungen einfarbig rot', icon: 'wire', run: () => { this.nb.cabMono = !this.nb.cabMono; this.saveSoon(); this.draw(); } },
        ...(this.nb.cabList === false ? [] : [{ label: 'Geräteliste bearbeiten …', icon: 'pencil', run: () => this.editListCell({ kind: 'title' }) }]),
        { label: 'Positionsnummern vergeben (4, 5, 6 …)', icon: 'list', run: () => this.autoPos() },
        { label: this.nb.cabPos === false ? 'Positionsnummern im Plan zeigen' : 'Positionsnummern im Plan ausblenden', icon: 'tag', run: () => { this.nb.cabPos = this.nb.cabPos === false; this.saveSoon(); this.draw(); } },
        { label: this.nb.cabRefTop === false ? 'BMK über den Geräten' : 'BMK im Gerät (statt darüber)', icon: 'text', run: () => { this.nb.cabRefTop = this.nb.cabRefTop === false; this.saveSoon(); this.draw(); } },
        { label: this.nb.cabList === false ? 'Geräteliste einblenden' : 'Geräteliste ausblenden', icon: 'list', run: () => { this.nb.cabList = this.nb.cabList === false; this.saveSoon(); this.draw(); } },
        { label: this.nb.cabGroup === false ? 'Geräteliste: Klemmen & Endhalter zusammenfassen' : 'Geräteliste: jedes Teil einzeln auflisten', icon: 'list', run: () => { this.nb.cabGroup = this.nb.cabGroup === false; this.saveSoon(); this.draw(); toast(this.nb.cabGroup === false ? 'Geräteliste: jedes Teil einzeln' : 'Geräteliste: gleiche Klemmen und Endhalter zusammengefasst'); } },
        { label: this.nb.cabDrill ? 'Bohrplan ausblenden' : 'Bohrplan einblenden (Tür/Wände)', icon: 'ruler', run: () => { this.nb.cabDrill = !this.nb.cabDrill; this.saveSoon(); this.draw(); if (this.nb.cabDrill && !(this.sh.meta.mount && this.sh.meta.mount !== 'plate')) toast('Der Bohrplan erscheint auf Tür und Wänden – oben über „Montageplatte ▾“ wechseln.', { ms: 4000 }); } },
        { label: 'Bohrliste exportieren (CSV)', icon: 'download', run: () => this.exportDrill() },
        { label: 'Erwärmung berechnen …', icon: 'wand', run: () => this.heatDialog() },
        { label: '3D-Ansicht', icon: 'cube', run: () => this.action('view3d') },
        { sep: true }] : []),
      { label: 'Schriftfeld bearbeiten …', icon: 'pencil', run: () => this.titleDialog() },
      { label: 'Neues Blatt', icon: 'plus', run: () => this.addSheet() },
      ...(this.kind === 'schematic' || this.kind === 'install' ? [{ label: 'Schaltungsvorlage einfügen …', icon: 'book', run: () => this.circuitDialog() }] : []),
      ...(this.kind === 'plant' ? [{ label: 'Beispielanlage einfügen …', icon: 'book', run: () => this.plantDialog() }, { label: 'Linien-Assistent …', icon: 'plus', run: () => this.plantWizard() }, { label: 'Anlage in 3D prüfen …', icon: 'check', run: () => this.openPlant({ check: true }) }] : []),
      ...(this.kind === 'plant' ? [{ label: 'Stromlaufplan aus Anlage erzeugen', icon: 'circuit', run: () => this.plantGenSchematic() }] : []),
      ...(this.kind === 'schematic' ? [{ label: 'BMK neu nummerieren …', icon: 'sort', run: () => this.renumber() }] : []),
      ...(this.kind === 'schematic' ? [{ label: this.nb.netNums ? 'Verbindungsnummern ausblenden' : 'Verbindungsnummern anzeigen', icon: 'wire', run: () => { this.nb.netNums = !this.nb.netNums; this.saveSoon(); this.draw(); } }] : []),
      { label: 'Plan prüfen', icon: 'checkCircle', run: () => this.checkDialog() },
      { label: 'Elektro-Rechner …', icon: 'wand', run: async () => { const { openCalculator } = await import('./calc.js'); openCalculator(); } },
      { label: 'Schaltzeichen-Training …', icon: 'star', run: async () => { const { openQuiz } = await import('./quiz.js'); openQuiz(); } },
      { sep: true },
      { label: 'Alles auswählen', icon: 'grid', run: () => { this.sh.parts.forEach((p) => this.sel.parts.add(p.id)); this.sh.wires.forEach((w) => this.sel.wires.add(w.id)); this.sh.texts.forEach((t) => this.sel.texts.add(t.id)); this.updateCtx(); this.draw(); } },
      { label: 'Hilfe', icon: 'info', run: () => schematicHelp() },
    ]);
  }
}

/** SVG-Seite (A4 hoch) → JPEG-Seite für buildPdf */
async function svgPage(svg, wMm = 210, hMm = 297) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.round(wMm * 7.876); c.height = Math.round(hMm * 7.876);
    const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    const out = { bytes: new Uint8Array(await blob.arrayBuffer()), pxW: c.width, pxH: c.height, ptW: wMm * 2.8346, ptH: hMm * 2.8346 };
    c.width = c.height = 0;
    return out;
  } finally { URL.revokeObjectURL(url); }
}

export function schematicHelp() {
  const rows = [
    ['Bauteile', 'Links „Bauteile“ öffnen, Symbol antippen, dann auf das Blatt tippen (mehrfach möglich)'],
    ['Verdrahten (W)', 'Startpunkt antippen, Ecken antippen – auf einem Anschluss endet die Leitung. Oder mit dem Stift von Anschluss zu Anschluss ziehen.'],
    ['Verschieben', 'Bauteil ziehen – angeschlossene Leitungen bleiben verbunden'],
    ['Leitung anpassen', 'Einen Leitungsabschnitt quer ziehen'],
    ['Mehrere auswählen', 'Mit Stift/Maus einen Rahmen ziehen'],
    ['Eigenschaften', 'Bauteil doppelt antippen: BMK, Wert, Bemerkung'],
    ['Kontaktspiegel', 'Kontakte mit gleichem BMK wie die Spule (z. B. -K1) bekommen automatisch Nummern (13-14, 21-22) und Querverweise (/Blatt.Spalte)'],
    ['Potentiale', 'L1, N, PE, +24V … setzen – gleichnamige Potentiale sind verbunden, auch über Blätter'],
    ['Verbindungspunkte', 'Entstehen nur an Enden und T-Abzweigen – Kreuzungen bleiben unverbunden'],
    ['Im Platzier-Modus', 'Auf ein vorhandenes Bauteil drücken und ziehen = verschieben'],
    ['Schloss', 'Auswählen → „Sperren“: Bauteil lässt sich nicht mehr verschieben, drehen oder löschen'],
    ['Lasso', 'Einkreisen, dann in den Rahmen tippen und ziehen'],
    ['Stift & Radierer', 'Frei in den Plan zeichnen und notieren – Radierer entfernt nur Freihand-Striche'],
    ['Kontaktnummern', 'Eigenschaften → Anschluss-/Kontaktnummern überschreiben (leer = automatisch)'],
    ['Schriftfeld', 'Unten rechts antippen zum Bearbeiten'],
    ['Eigene Bauteile', 'Bauteile → „Neues Bauteil“: zeichnen, Anschlüsse setzen, speichern'],
    ['Installationsplan', 'Wand-Werkzeug, Installationssymbole, Leitung auswählen → „Leitung …“ für Aderzahl'],
    ['Zwei Finger', 'Ziehen/spreizen = bewegen & zoomen · tippen = Rückgängig · drei Finger tippen = Wiederholen'],
    ['Tastatur', 'R drehen · X spiegeln · W verdrahten · L Lasso · P Stift · E Radierer · V auswählen · Entf löschen · ⌘Z/⌘C/⌘V/⌘D'],
  ];
  dialog({ title: 'Stromlaufplan – Hilfe', wide: true, body: el('div', { class: 'help-list' }, rows.map(([a, b]) => el('div', { class: 'help-row' }, el('span', { class: 'help-k' }, a), el('span', null, b)))), buttons: [{ label: 'Alles klar', value: true, primary: true }] });
}

function symbolPreview(type) {
  const c = document.createElement('canvas');
  const d = Math.min(window.devicePixelRatio || 1, 2), size = 58;
  c.width = c.height = size * d;
  c.style.width = c.style.height = size + 'px';
  const ctx = c.getContext('2d');
  const part = { type, x: 0, y: 0, rot: 0, ref: getSym(type).kind === 'net' ? 'L1' : '' };
  const b = partBox(part);
  const k = Math.min((size - 6) / Math.max(1, b.x1 - b.x0), (size - 6) / Math.max(1, b.y1 - b.y0), 3.2) * d;
  ctx.setTransform(k, 0, 0, k, (size * d) / 2 - ((b.x0 + b.x1) / 2) * k, (size * d) / 2 - ((b.y0 + b.y1) / 2) * k);
  const pen = new CanvasPen(ctx, 1.7 * d / k);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#16161a';
  drawSymbol(pen, part, color);
  if (getSym(type).kind === 'net') pen.text(1.6, -1, 'L1', 3, 'left', color, 'alphabetic', true);
  return c;
}
