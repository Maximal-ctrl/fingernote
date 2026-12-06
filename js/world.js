// „Meine Welt“: alle Ordner und Bücher als Netzwerk rund um dich.
// Ziehen = bewegen, zwei Finger / Mausrad = zoomen, Antippen = öffnen.
import { el, clamp } from './util.js';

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
  }

  /** items: nicht gelöschte Ordner/Bücher, me: {name, color} */
  render(items, me) {
    const byParent = new Map();
    for (const it of items) {
      const k = it.parent || null;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(it);
    }
    for (const list of byParent.values()) list.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'de') : a.kind === 'folder' ? -1 : 1));
    // Gewicht = Anzahl Blätter im Teilbaum
    const weight = new Map();
    const w = (id) => {
      const kids = byParent.get(id) || [];
      const v = kids.length ? kids.reduce((s, k) => s + w(k.id), 0) : 1;
      weight.set(id, v);
      return v;
    };
    w(null);
    const nodes = [];
    const edges = [];
    let maxDepth = 0;
    // Ringabstände: genug Platz, damit Knoten einer Ebene sich nicht überlappen
    const perDepth = [];
    const count = (id, d) => { for (const k of byParent.get(id) || []) { perDepth[d] = (perDepth[d] || 0) + 1; count(k.id, d + 1); } };
    count(null, 1);
    const ring = [0];
    for (let d = 1; d < perDepth.length; d++) ring[d] = Math.max(ring[d - 1] + (d === 1 ? 170 : 150), (perDepth[d] * 128) / (2 * Math.PI));
    const place = (parentId, depth, a0, a1, px, py) => {
      const kids = byParent.get(parentId) || [];
      const total = kids.reduce((s, k) => s + weight.get(k.id), 0) || 1;
      let a = a0;
      for (const k of kids) {
        const span = ((a1 - a0) * weight.get(k.id)) / total;
        const mid = a + span / 2;
        const r = ring[depth];
        const x = Math.cos(mid) * r, y = Math.sin(mid) * r;
        nodes.push({ it: k, x, y, depth, kids: (byParent.get(k.id) || []).length });
        edges.push({ x0: px, y0: py, x1: x, y1: y, color: k.color, depth });
        maxDepth = Math.max(maxDepth, depth);
        // Kinder eng hinter dem Ordner bündeln (nur so viel Winkel wie nötig), statt über den ganzen Sektor zu streuen
        const nk = weight.get(k.id);
        const rNext = ring[depth + 1] || ring[depth] + 150;
        const need = Math.max(0.35, (nk * 118) / rNext);
        const cs = Math.min(span, need);
        place(k.id, depth + 1, mid - cs / 2, mid + cs / 2, x, y);
        a += span;
      }
    };
    place(null, 1, -Math.PI / 2, Math.PI * 1.5, 0, 0);

    const svg = sv('svg', { class: 'world-svg' + (this.view ? '' : ' enter'), width: '100%', height: '100%' });
    const defs = sv('defs');
    const g = sv('linearGradient', { id: 'wroot', x1: '0', y1: '1', x2: '1', y2: '0' },
      sv('stop', { offset: '0', 'stop-color': '#5b8cff' }), sv('stop', { offset: '.55', 'stop-color': '#8b5cf6' }), sv('stop', { offset: '1', 'stop-color': '#ff6fb1' }));
    const glow = sv('radialGradient', { id: 'wglow' }, sv('stop', { offset: '0', 'stop-color': '#8b5cf6', 'stop-opacity': '.3' }), sv('stop', { offset: '1', 'stop-color': '#8b5cf6', 'stop-opacity': '0' }));
    // Glanzlicht für Kugeln („Glas“)
    const shine = sv('linearGradient', { id: 'wshine', x1: '0', y1: '0', x2: '0', y2: '1' },
      sv('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '.42' }), sv('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
    const shade = sv('radialGradient', { id: 'wshade', cx: '.5', cy: '.25', r: '.8' },
      sv('stop', { offset: '.55', 'stop-color': '#000', 'stop-opacity': '0' }), sv('stop', { offset: '1', 'stop-color': '#000', 'stop-opacity': '.18' }));
    defs.append(g, glow, shine, shade);
    svg.append(defs);
    const layer = sv('g', { class: 'world-layer' });
    svg.append(layer);
    // Umlaufbahnen
    for (let d = 1; d <= maxDepth; d++) layer.append(sv('circle', { cx: 0, cy: 0, r: ring[d], class: 'orbit' }));
    layer.append(sv('circle', { cx: 0, cy: 0, r: 170, fill: 'url(#wglow)' }));
    // Verbindungen
    for (const e of edges) {
      const mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
      const bend = 0.12;
      const cx = mx - (e.y1 - e.y0) * bend, cy = my + (e.x1 - e.x0) * bend;
      layer.append(sv('path', { d: `M${e.x0} ${e.y0}Q${cx} ${cy} ${e.x1} ${e.y1}`, class: 'link', stroke: e.color || '#888', style: `--i:${e.depth}` }));
    }
    // Mitte: du
    const root = sv('g', { class: 'wnode root', 'data-root': '1', transform: 'translate(0 0)', tabindex: '0', role: 'button', 'aria-label': 'Meine Welt – Neu' },
      sv('g', { class: 'wn-in' },
        sv('circle', { r: 64, class: 'root-pulse' }),
        sv('circle', { r: 50, fill: 'url(#wroot)', class: 'root-ball' }),
        sv('ellipse', { cx: 0, cy: -29, rx: 26, ry: 12, fill: 'url(#wshine)', 'pointer-events': 'none' }),
        sv('text', { class: 'root-initial', y: 2, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, document.createTextNode(initials(me.name))),
        pill('Meine Welt', 80, true)));
    layer.append(root);
    // Knoten
    let i = 0;
    for (const n of nodes) {
      const it = n.it;
      const folder = it.kind === 'folder';
      const c = it.color || (folder ? '#64748b' : '#6a5cff');
      const grp = sv('g', { class: `wnode ${folder ? 'folder' : 'book'}`, 'data-id': it.id, transform: `translate(${n.x} ${n.y})`, tabindex: '0', role: 'button', 'aria-label': `${folder ? 'Ordner' : 'Buch'} ${it.name}` });
      const inner = sv('g', { class: 'wn-in', style: `--c:${c};--i:${i++}` });
      if (folder) {
        inner.append(sv('rect', { x: -32, y: -32, width: 64, height: 64, rx: 21, class: 'nbg' }));
        inner.append(sv('rect', { x: -32, y: -32, width: 64, height: 64, rx: 21, class: 'nring' }));
      } else {
        inner.append(sv('circle', { r: 32, class: 'nbg' }));
        inner.append(sv('circle', { r: 32, fill: 'url(#wshade)', 'pointer-events': 'none' }));
        inner.append(sv('ellipse', { cx: 0, cy: -15, rx: 17, ry: 9, fill: 'url(#wshine)', 'pointer-events': 'none' }));
      }
      inner.append(sv('g', { transform: 'translate(-13 -13) scale(1.08)', class: 'nicon' }, sv('path', { d: folder ? ICON.folder : it.mode === 'canvas' ? ICON.canvas : it.mode === 'schematic' ? ICON.schematic : it.mode === 'install' ? ICON.install : it.mode === 'cabinet' ? ICON.cabinet : it.mode === 'plant' ? ICON.plant : ICON.pages })));
      if (folder && n.kids) inner.append(sv('g', { class: 'nbadge', transform: 'translate(25 -25)' }, sv('circle', { r: 11 }), sv('text', { y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, document.createTextNode(String(n.kids)))));
      if (it.fav) inner.append(sv('path', { class: 'nfav', transform: `translate(${folder ? -26 : -23} -26) scale(.62)`, d: 'M12 2l3 6.3 6.9.9-5 4.8 1.2 6.8L12 17.6 5.9 20.8 7.1 14l-5-4.8 6.9-.9z' }));
      inner.append(pill(short(it.name), 58));
      grp.append(inner);
      layer.append(grp);
    }
    if (!items.length) {
      layer.append(sv('text', { class: 'wlabel hint', y: 140, 'text-anchor': 'middle' }, document.createTextNode('Tippe auf „+ Neu“, um dein erstes Buch oder einen Ordner zu erstellen')));
    }
    this.el.replaceChildren(svg);
    this.svg = svg;
    this.layer = layer;
    // Ausdehnung aus den echten Positionen (plus Platz für Beschriftungen)
    let x0 = -90, x1 = 90, y0 = -80, y1 = 110;
    for (const n of nodes) { x0 = Math.min(x0, n.x - 80); x1 = Math.max(x1, n.x + 80); y0 = Math.min(y0, n.y - 50); y1 = Math.max(y1, n.y + 85); }
    this.box = { x0, x1, y0, y1 };
    // Neu einpassen beim ersten Mal und wenn Bücher/Ordner dazukommen oder wegfallen
    const n = nodes.length;
    if (!this.view || n !== this.count) requestAnimationFrame(() => this.fit());
    else this.apply();
    this.count = n;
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
    let best = null;
    for (const a of areas) {
      const k = clamp(Math.min((a.w - 40) / (b.x1 - b.x0), (a.h - 110) / (b.y1 - b.y0)), 0.3, 1);
      if (!best || k > best.k) best = { a, k };
    }
    const { a, k } = best;
    this.view = { x: a.x + a.w / 2 - ((b.x0 + b.x1) / 2) * k, y: a.y + (a.h - 70) / 2 - ((b.y0 + b.y1) / 2) * k + 6, k };
    this.apply();
  }

  apply() {
    if (!this.layer || !this.view) return;
    const v = this.view;
    this.layer.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`);
  }

  zoomAt(x, y, f) {
    const v = this.view;
    const k = clamp(v.k * f, 0.15, 3);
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
        const k = clamp(pinch.k * (d / pinch.d), 0.15, 3);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        this.view.k = k;
        this.view.x = cx - ((pinch.cx - pinch.vx) * k) / pinch.k;
        this.view.y = cy - ((pinch.cy - pinch.vy) * k) / pinch.k;
        this.apply();
      } else if (start) {
        const dx = p.x - start.x, dy = p.y - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 6) return;
        start.moved = true;
        this.view.x = start.vx + dx;
        this.view.y = start.vy + dy;
        this.apply();
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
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
function short(s) { return s.length > 20 ? s.slice(0, 19) + '…' : s; }
// Beschriftung als kleine Glas-Pille (Breite grob aus der Zeichenzahl geschätzt)
function pill(txt, y, strong) {
  const w = Math.max(44, txt.length * (strong ? 8.6 : 7.9) + 24);
  return sv('g', { class: 'wpill' + (strong ? ' strong' : ''), transform: `translate(0 ${y})` },
    sv('rect', { x: -w / 2, y: -13, width: w, height: 26, rx: 13 }),
    sv('text', { y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, document.createTextNode(txt)));
}
