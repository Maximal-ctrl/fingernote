// „Meine Welt“: alle Ordner und Bücher als Netzwerk rund um dich.
// Ziehen = bewegen, zwei Finger / Mausrad = zoomen, Antippen = öffnen.
import { el, clamp, relTime } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  for (const c of kids) if (c) n.append(c);
  return n;
};
const RING = 200;

const ICON = {
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  pages: 'M7 3h11a2 2 0 012 2v12a2 2 0 01-2 2H7zM4 7v12a2 2 0 002 2h10',
  schematic: 'M3 12h4l2-5 3 10 2-5h7',
  grafcet: 'M9 3h6v5H9zM12 8v3M8 11h8M12 11v3M9 14h6v5H9z',
  install: 'M4 4h16v16H4zM4 12h7v8M14 4v5',
  cabinet: 'M5 3h14v18H5zM5 9h14M5 15h14',
  plant: 'M3 18h18M5 18v-5h5v5M14 18V8l3-3 3 3v10',
  canvas: 'M4 6a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2zM7 15c2-4 4 1 6-2s3-4 4-3',
};

export class World {
  constructor(handlers) {
    this.h = handlers; // { open(item), select(item|null, x, y), add(anchorEl) }
    this.el = el('div', { class: 'world' });
    this.view = null;
    this.bindGestures();
    // Größe ändert sich (z. B. Rückkehr aus dem Editor, Drehen des Geräts) → neu einpassen, solange nicht von Hand verschoben
    if (window.ResizeObserver) new ResizeObserver(() => { const r = this.el.getBoundingClientRect(); if (r.width && !this.userMoved && this.layer) this.fit(); }).observe(this.el);
  }

  /** items: nicht gelöschte Ordner/Bücher, me: {name, color}
   *  Darstellung: aufgeräumter Baum von links nach rechts (wie eine Mindmap) mit ruhigen Glas-Karten. */
  render(items, me) {
    const byParent = new Map();
    for (const it of items) {
      const k = it.parent || null;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(it);
    }
    for (const list of byParent.values()) list.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'de') : a.kind === 'folder' ? -1 : 1));
    const CW = 232, CH = 58, COL = 286, ROW = 70;
    // schmaler Bildschirm (Handy): eingerückte Liste untereinander statt Baum nach rechts
    const narrow = (this.el.getBoundingClientRect().width || innerWidth) < 600;
    this.narrow = narrow;
    const IND = 30;
    const nodes = [];
    const edges = [];
    let row = 0;
    const place = (it, depth) => {
      const kids = byParent.get(it ? it.id : null) || [];
      const mine = [];
      let n;
      if (narrow) {
        // Zeile für sich, dann die Kinder darunter (eingerückt)
        n = { it, x: depth * IND, y: row * 70 + (it ? 12 : 0), depth, kids: kids.length };
        row++;
        for (const k of kids) mine.push(place(k, depth + 1));
      } else {
        // Blätter bekommen fortlaufende Zeilen, Ordner sitzen mittig vor ihren Kindern
        let y;
        if (kids.length) {
          for (const k of kids) mine.push(place(k, depth + 1));
          y = (mine[0].y + mine[mine.length - 1].y) / 2;
        } else { y = row * ROW; row++; }
        n = { it, x: depth * COL, y, depth, kids: kids.length };
      }
      for (const m of mine) edges.push({ a: n, b: m });
      if (it) nodes.push(n);
      return n;
    };
    const rootN = place(null, 0);
    if (!items.length) rootN.y = 0;

    const svg = sv('svg', { class: 'world-svg' + (this.view ? '' : ' enter'), width: '100%', height: '100%' });
    const layer = sv('g', { class: 'world-layer' });
    svg.append(layer);
    // Verbindungen: feine, neutrale Kurven von rechter Kartenkante zur linken Kante des Kindes
    const links = sv('g', { class: 'wlinks' });
    for (const e of edges) {
      // Linien aus einem farbigen Ordner tragen dessen Farbe ganz dezent
      const tint = e.a.it && e.a.it.kind === 'folder' && e.a.it.color ? `--lc:${e.a.it.color};` : '';
      if (narrow) {
        // Ellbogen: vom Symbol des Elternteils senkrecht nach unten, mit runder Ecke zum Kind
        const x0 = e.a.x + (e.a.it ? 28 : 34), y0 = e.a.y + (e.a.it ? CH / 2 : 34), x1 = e.b.x, y1 = e.b.y, r = 10;
        links.append(sv('path', { d: `M${x0} ${y0}V${y1 - r}Q${x0} ${y1} ${x0 + r} ${y1}H${x1}`, class: 'wlink' + (tint ? ' tint' : ''), style: tint }));
        continue;
      }
      const x0 = e.a.x + (e.a.it ? CW : 236) - 2, y0 = e.a.y, x1 = e.b.x, y1 = e.b.y;
      const mx = (x0 + x1) / 2;
      links.append(sv('path', { d: `M${x0} ${y0}C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`, class: 'wlink' + (tint ? ' tint' : ''), style: `${tint}--i:${e.b.depth}` }));
    }
    layer.append(links);
    // Verknüpfte Pläne (Anlage ↔ Stromlaufplan ↔ Schaltschrank): gestrichelte Bögen rechts an den Karten
    if (!narrow) {
      const at = new Map(nodes.map((n) => [n.it.id, n]));
      const xl = sv('g', { class: 'wxlinks' });
      const seen = new Set();
      for (const n of nodes) for (const k of ['linkSch', 'linkCab']) {
        const m = n.it[k] && at.get(n.it[k]); if (!m || m === n) continue;
        const key = [n.it.id, m.it.id].sort().join('|'); if (seen.has(key)) continue; seen.add(key);
        const xa = n.x + CW, xb = m.x + CW, bulge = 46 + Math.min(80, Math.abs(m.y - n.y) * 0.25), xm = Math.max(xa, xb) + bulge;
        xl.append(sv('path', { d: `M${xa} ${n.y}C${xm} ${n.y} ${xm} ${m.y} ${xb} ${m.y}`, class: 'wxlink' }));
        for (const q of [n, m]) xl.append(sv('circle', { cx: q.x + CW, cy: q.y, r: 3.5, class: 'wxdot' }));
      }
      layer.append(xl);
    }
    // Wurzel: du
    const books = items.filter((i) => i.kind === 'notebook').length;
    const root = sv('g', { class: 'wnode root', 'data-root': '1', transform: `translate(0 ${rootN.y})`, tabindex: '0', role: 'button', 'aria-label': 'Meine Welt – Neu' },
      sv('g', { class: 'wn-in', style: '--i:0' },
        sv('rect', { x: 0, y: -34, width: 236, height: 68, rx: 22, class: 'wcard' }),
        sv('circle', { cx: 34, cy: 0, r: 20, class: 'wavatar', style: `--c:${me.color || '#6a5cff'}` }),
        txt(initials(me.name), 34, 1, 'wavatar-t', 'middle'),
        txt('Meine Welt', 66, -8, 'wname strong'),
        txt(`${books} ${books === 1 ? 'Buch' : 'Bücher'} · tippen für Neu`, 66, 12, 'wmeta')));
    layer.append(root);
    // Karten
    let i = 1;
    for (const n of nodes) {
      const it = n.it;
      const folder = it.kind === 'folder';
      const c = it.color || (folder ? '#8a8f98' : '#6a5cff');
      const grp = sv('g', { class: `wnode ${folder ? 'folder' : 'book'}`, 'data-id': it.id, transform: `translate(${n.x} ${n.y})`, tabindex: '0', role: 'button', 'aria-label': `${folder ? 'Ordner' : 'Buch'} ${it.name}` });
      const inner = sv('g', { class: 'wn-in', style: `--c:${c};--i:${Math.min(i++, 40)}` });
      inner.append(sv('rect', { x: 0, y: -CH / 2, width: CW, height: CH, rx: 18, class: 'wcard' }));
      if (folder) {
        inner.append(sv('rect', { x: 10, y: -19, width: 38, height: 38, rx: 11, class: 'wtile' }));
        inner.append(sv('g', { transform: 'translate(17.5 -11.5) scale(.96)', class: 'wicon' }, sv('path', { d: ICON.folder })));
      } else {
        // kleines Buch: Farbe nur als Umschlag, Symbol hell darauf
        inner.append(sv('rect', { x: 12, y: -21, width: 32, height: 42, rx: 6, class: 'wbook' }));
        inner.append(sv('rect', { x: 12, y: -21, width: 6, height: 42, rx: 3, class: 'wspine' }));
        inner.append(sv('g', { transform: 'translate(21 -8) scale(.68)', class: 'wicon on' }, sv('path', { d: ICON[it.mode] || ICON.pages })));
      }
      inner.append(txt(short(it.name), 60, -8, 'wname'));
      inner.append(txt(meta(it, n.kids), 60, 12, 'wmeta'));
      if (it.fav) inner.append(sv('path', { class: 'nfav', transform: `translate(${CW - 26} -21) scale(.6)`, d: 'M12 2l3 6.3 6.9.9-5 4.8 1.2 6.8L12 17.6 5.9 20.8 7.1 14l-5-4.8 6.9-.9z' }));
      if (folder && n.kids) inner.append(sv('path', { class: 'wchev', d: `M${CW - 18} -5l5 5-5 5` }));
      grp.append(inner);
      layer.append(grp);
    }
    if (!items.length) layer.append(txt('Tippe auf „+ Neu“, um dein erstes Buch oder einen Ordner zu erstellen', 118, 70, 'wmeta hint', 'middle'));
    this.el.replaceChildren(svg);
    this.svg = svg;
    this.layer = layer;
    let x0 = -20, x1 = 256, y0 = rootN.y - 50, y1 = rootN.y + 50;
    for (const n of nodes) { x1 = Math.max(x1, n.x + CW + 20); y0 = Math.min(y0, n.y - 40); y1 = Math.max(y1, n.y + 40); }
    this.box = { x0, x1, y0, y1 };
    const cnt = nodes.length;
    if (cnt !== this.count) this.userMoved = false;
    if (!this.view || !this.userMoved) requestAnimationFrame(() => this.fit());
    else this.apply();
    this.count = cnt;
  }

  fit() {
    const r = this.el.getBoundingClientRect();
    if (!r.width) return;
    const b = this.box || { x0: -200, x1: 200, y0: -200, y1: 200 };
    // freie Fläche: die Begrüßungskarte („Weiter, wo du warst“) nicht überdecken – darunter oder rechts daneben
    const areas = [{ x: 0, y: 0, w: r.width, h: r.height }];
    const card = this.el.parentElement && this.el.parentElement.querySelector('.resume');
    if (card) {
      const cr = card.getBoundingClientRect();
      const below = cr.bottom - r.top + 4, right = cr.right - r.left + 4;
      areas.length = 0;
      if (below < r.height * 0.6) areas.push({ x: 0, y: below, w: r.width, h: r.height - below });
      if (right < r.width * 0.6) areas.push({ x: right, y: 0, w: r.width - right, h: r.height });
      if (!areas.length) areas.push({ x: 0, y: 0, w: r.width, h: r.height });
    }
    if (this.narrow) {
      // Liste: volle Breite nutzen, oben beginnen, nach unten ziehen zum Scrollen
      const a = areas.reduce((m, x) => (x.w * x.h > m.w * m.h ? x : m));
      const k = clamp((a.w - 28) / (b.x1 - b.x0), 0.6, 1);
      this.view = { x: a.x + 14 - b.x0 * k, y: a.y + 14 - b.y0 * k, k };
      this.apply();
      return;
    }
    let best = null;
    for (const a of areas) {
      const k = clamp(Math.min((a.w - 40) / (b.x1 - b.x0), (a.h - 100) / (b.y1 - b.y0)), a.w < 600 ? 0.62 : 0.4, 1.05);
      if (!best || k > best.k) best = { a, k };
    }
    const { a, k } = best;
    // passt alles hinein → mittig; sonst oben links beginnen (Wurzel sichtbar), Rest per Ziehen
    const fitsW = (b.x1 - b.x0) * k <= a.w - 30, fitsH = (b.y1 - b.y0) * k <= a.h - 90;
    this.view = { x: fitsW ? a.x + a.w / 2 - ((b.x0 + b.x1) / 2) * k : a.x + 24 - b.x0 * k, y: fitsH ? a.y + (a.h - 70) / 2 - ((b.y0 + b.y1) / 2) * k : a.y + 20 - b.y0 * k, k };
    this.apply();
  }

  /** Grenzen: nicht weiter herauszoomen als nötig (ganzer Baum sichtbar) und den Baum nie ganz aus dem Bild schieben */
  limits() {
    const r = this.el.getBoundingClientRect(), b = this.box || { x0: -200, x1: 200, y0: -200, y1: 200 };
    const W = r.width || innerWidth, H = r.height || innerHeight;
    const fitK = Math.min(W / Math.max(1, b.x1 - b.x0), H / Math.max(1, b.y1 - b.y0));
    return { W, H, b, kMin: Math.max(0.1, Math.min(0.45, fitK * 0.45)), kMax: 3 };
  }
  clampView() {
    const v = this.view;
    if (!v) return;
    const { W, H, b, kMin, kMax } = this.limits();
    const k = clamp(v.k, kMin, kMax);
    if (k !== v.k) { const cx = W / 2, cy = H / 2; v.x = cx - ((cx - v.x) * k) / v.k; v.y = cy - ((cy - v.y) * k) / v.k; v.k = k; }
    // mindestens 120 px des Baums bleiben sichtbar
    const m = Math.min(120, W / 3, H / 3);
    const sx0 = v.x + b.x0 * v.k, sx1 = v.x + b.x1 * v.k, sy0 = v.y + b.y0 * v.k, sy1 = v.y + b.y1 * v.k;
    if (sx1 < m) v.x += m - sx1; else if (sx0 > W - m) v.x -= sx0 - (W - m);
    if (sy1 < m) v.y += m - sy1; else if (sy0 > H - m) v.y -= sy0 - (H - m);
  }
  apply() {
    if (!this.layer || !this.view) return;
    this.clampView();
    // höchstens einmal pro Bild neu setzen (iPad: viele Zeigerereignisse pro Frame)
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const v = this.view;
      if (this.layer && v) this.layer.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`);
    });
  }

  zoomAt(x, y, f) {
    this.userMoved = true;
    const v = this.view;
    const { kMin, kMax } = this.limits();
    const k = clamp(v.k * f, kMin, kMax);
    v.x = x - ((x - v.x) * k) / v.k;
    v.y = y - ((y - v.y) * k) / v.k;
    v.k = k;
    this.apply();
  }

  bindGestures() {
    const pts = new Map();
    let start = null, pinch = null;
    const pos = (e) => { const r = this.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    this.el.addEventListener('pointerdown', (e) => {
      if (!this.view) return;
      try { this.el.setPointerCapture(e.pointerId); } catch (x) { /* */ }
      pts.set(e.pointerId, pos(e));
      this.el.classList.add('moving');
      if (pts.size === 1) start = { ...pos(e), vx: this.view.x, vy: this.view.y, moved: false, target: e.target, t: e.timeStamp };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, k: this.view.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: this.view.x, vy: this.view.y };
        if (start) start.moved = true;
      }
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pos(e);
      pts.set(e.pointerId, p);
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const { kMin, kMax } = this.limits();
        const k = clamp(pinch.k * (d / pinch.d), kMin, kMax);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        this.view.k = k;
        this.view.x = cx - ((pinch.cx - pinch.vx) * k) / pinch.k;
        this.view.y = cy - ((pinch.cy - pinch.vy) * k) / pinch.k;
        this.userMoved = true;
        this.apply();
      } else if (start) {
        const dx = p.x - start.x, dy = p.y - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 6) return;
        start.moved = true;
        this.view.x = start.vx + dx;
        this.view.y = start.vy + dy;
        this.userMoved = true;
        this.apply();
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pinch && pts.size < 2) {
        pinch = null;
        // ein Finger bleibt liegen: von hier aus weiter verschieben – sonst springt die Ansicht auf den Stand vor dem Zoomen zurück
        if (pts.size === 1 && start) { const q = [...pts.values()][0]; Object.assign(start, { x: q.x, y: q.y, vx: this.view.x, vy: this.view.y, moved: true }); }
      }
      if (pts.size === 0) this.el.classList.remove('moving');
      if (pts.size === 0 && start) {
        if (!start.moved && e.type === 'pointerup') {
          const node = start.target.closest && start.target.closest('.wnode');
          if (node && node.dataset.id) this.h.open(node.dataset.id, node);
          else if (node && node.dataset.root) this.h.root(node);
        }
        start = null;
      }
    };
    this.el.addEventListener('pointerup', up);
    this.el.addEventListener('pointercancel', up);
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e);
      if (e.ctrlKey || e.metaKey) this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.01));
      else { this.view.x -= e.deltaX; this.view.y -= e.deltaY; this.apply(); }
    }, { passive: false });
    this.el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    // Tastatur: Enter/Leertaste öffnet den fokussierten Knoten
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const node = e.target.closest && e.target.closest('.wnode');
      if (!node) return;
      e.preventDefault();
      if (node.dataset.id) this.h.open(node.dataset.id, node);
      else if (node.dataset.root) this.h.root(node);
    });
  }
}

function initials(n) { return (n || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(); }
function short(s) { return s.length > 21 ? s.slice(0, 20) + '…' : s; }
const MODE = { canvas: 'Leinwand', schematic: 'Stromlaufplan', install: 'Installationsplan', cabinet: 'Aufbauplan', plant: 'Anlage', grafcet: 'GRAFCET' };
function meta(it, kids) {
  if (it.kind === 'folder') return kids ? `${kids} ${kids === 1 ? 'Eintrag' : 'Einträge'}` : 'leer';
  return `${MODE[it.mode] || 'Notizbuch'} · ${relTime(it.updated)}`;
}
function txt(t, x, y, cls, anchor) { return sv('text', { x, y, class: cls, 'text-anchor': anchor || 'start', 'dominant-baseline': 'middle' }, document.createTextNode(t)); }
// Beschriftung als kleine Glas-Pille (Breite grob aus der Zeichenzahl geschätzt)
function pill(txt, y, strong) {
  const w = Math.max(44, txt.length * (strong ? 8.6 : 7.9) + 24);
  return sv('g', { class: 'wpill' + (strong ? ' strong' : ''), transform: `translate(0 ${y})` },
    sv('rect', { x: -w / 2, y: -13, width: w, height: 26, rx: 13 }),
    sv('text', { y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, document.createTextNode(txt)));
}
