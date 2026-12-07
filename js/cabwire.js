// Verdrahtung im Schaltschrank-Aufbauplan („Leitungen → Knoten“):
// Verbindungen kommen aus einem verknüpften Stromlaufplan (gleiche BMK), werden über die Kabelkanäle
// geführt (kürzester Weg im Kanalnetz) und ergeben Kanalbelegung, Leitungslängen und eine Leitungsliste.
import { getSym, partBox } from './schem-symbols.js';
import { analyze } from './schematic.js';

const normRef = (r) => String(r || '').trim().replace(/^[-=+]/, '').toUpperCase();

/** Aderfarben nach DIN EN 60204-1 */
export const WIRE_COLORS = {
  main: { c: '#1d1d1f', name: 'schwarz', mm2: 2.5 },
  acctl: { c: '#d62828', name: 'rot', mm2: 1.0 },
  dcctl: { c: '#1d3fa0', name: 'dunkelblau', mm2: 0.75 },
  n: { c: '#4aa3ff', name: 'hellblau', mm2: 1.5 },
  pe: { c: '#2e9e3e', name: 'grün-gelb', mm2: 2.5, stripe: '#e6c619' },
};

function classify(net, pins) {
  const n = String(net || '').toUpperCase();
  if (n === 'PE') return 'pe';
  if (n === 'N') return 'n';
  if (/^(L1|L2|L3|L)$/.test(n)) return 'main';
  if (/^(\+?24V|L\+|0V|M|\+|-)$/.test(n)) return 'dcctl';
  const types = pins.map((q) => q.part.type);
  if (types.some((t) => ['motor3', 'main3', 'mpcb', 'main', 'motor'].includes(t))) return 'main';
  if (pins.some((q) => /DC|24/i.test(q.part.val || '') || getSym(q.part.type)?.kind === 'plc')) return 'dcctl';
  return 'acctl';
}

/** Kanalnetz: Knoten an Kanalenden und -kreuzungen. */
function ductGraph(walls) {
  const ducts = walls.filter((w) => w.kind === 'duct').map((w) => {
    const [ax, ay, bx, by] = w.pts;
    const h = Math.abs(ay - by) <= Math.abs(ax - bx);
    return h ? { w, h, c: ay, a: Math.min(ax, bx), b: Math.max(ax, bx), t: w.t || 8 } : { w, h, c: ax, a: Math.min(ay, by), b: Math.max(ay, by), t: w.t || 8 };
  });
  const nodes = []; // {x, y, d: ductIndex, s: Position entlang}
  const edges = new Map(); // id -> [[id, len, ductIndex]]
  const add = (x, y, d, s) => { nodes.push({ x, y, d, s }); return nodes.length - 1; };
  const link = (a, b, len, d) => {
    if (!edges.has(a)) edges.set(a, []);
    if (!edges.has(b)) edges.set(b, []);
    edges.get(a).push([b, len, d]); edges.get(b).push([a, len, d]);
  };
  const onDuct = ducts.map(() => []);
  ducts.forEach((u, i) => {
    onDuct[i].push(add(u.h ? u.a : u.c, u.h ? u.c : u.a, i, u.a), add(u.h ? u.b : u.c, u.h ? u.c : u.b, i, u.b));
  });
  // Kreuzungen/Stöße zwischen waagerechten und senkrechten Kanälen
  ducts.forEach((u, i) => ducts.forEach((v, j) => {
    if (j <= i || u.h === v.h) return;
    const H = u.h ? u : v, V = u.h ? v : u, hi = u.h ? i : j, vi = u.h ? j : i;
    const tol = Math.max(H.t, V.t) * 0.75 + 1;
    if (V.c < H.a - tol || V.c > H.b + tol || H.c < V.a - tol || H.c > V.b + tol) return;
    const xs = Math.min(H.b, Math.max(H.a, V.c)), ys = Math.min(V.b, Math.max(V.a, H.c));
    const n1 = add(xs, H.c, hi, xs), n2 = add(V.c, ys, vi, ys);
    onDuct[hi].push(n1); onDuct[vi].push(n2);
    link(n1, n2, Math.hypot(xs - V.c, H.c - ys), -1);
  }));
  // Parallel verlaufende Kanäle, deren Enden sich berühren (Stoß)
  ducts.forEach((u, i) => ducts.forEach((v, j) => {
    if (j <= i || u.h !== v.h || Math.abs(u.c - v.c) > Math.max(u.t, v.t) * 0.6) return;
    for (const [pa, pb] of [[u.b, v.a], [v.b, u.a]]) if (Math.abs(pa - pb) < Math.max(u.t, v.t)) {
      const a = onDuct[i].find((n) => Math.abs(nodes[n].s - (pa === u.b ? u.b : u.a)) < 0.01);
      const b = onDuct[j].find((n) => Math.abs(nodes[n].s - (pa === u.b ? v.a : v.b)) < 0.01);
      if (a != null && b != null) link(a, b, Math.abs(pa - pb), -1);
    }
  }));
  return { ducts, nodes, edges, onDuct, link, add };
}

function dijkstra(G, from, to) {
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  const q = [[0, from]];
  while (q.length) {
    q.sort((a, b) => a[0] - b[0]);
    const [d, n] = q.shift();
    if (done.has(n)) continue;
    done.add(n);
    if (n === to) break;
    for (const [m, len] of G.edges.get(n) || []) {
      const nd = d + len;
      if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, n); q.push([nd, m]); }
    }
  }
  if (!dist.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}

/**
 * Verdrahtung berechnen.
 * cabSheet: Blatt des Aufbauplans, schSheets: Blätter des verknüpften Stromlaufplans, k: Blatt-mm je echtem mm.
 */
export function computeWiring(cabSheet, schSheets, k) {
  const devices = new Map(); // normRef -> part
  for (const p of cabSheet.parts) if (getSym(p.type)?.kind === 'cab' && p.ref) devices.set(normRef(p.ref), p);
  const A = analyze(schSheets);
  const missing = new Set();
  const conns = [];
  for (const net of A.nets) {
    const ends = [];
    const seen = new Set();
    for (const q of net.pins) {
      const r = normRef(q.part.ref);
      if (!r) continue;
      const dev = devices.get(r);
      if (!dev) { if (getSym(q.part.type)?.kind !== 'net') missing.add(q.part.ref); continue; }
      const key = r + ':' + (q.pin.name || q.pin.i);
      if (seen.has(key)) continue;
      seen.add(key);
      ends.push({ dev, ref: dev.ref, pin: q.pin.name || String(q.pin.i + 1) });
    }
    if (ends.length < 2) continue;
    // Brücken am selben Gerät (z. B. 13 und A1 an -K1) zählen als eine Leitung zwischen Geräten
    ends.sort((a, b) => a.dev.y - b.dev.y || a.dev.x - b.dev.x);
    const cls = classify(net.name, net.pins);
    for (let i = 0; i + 1 < ends.length; i++) {
      if (ends[i].dev === ends[i + 1].dev) continue;
      conns.push({ net: net.name, a: ends[i], b: ends[i + 1], cls });
    }
  }
  // Austrittspunkte je Geräteseite verteilen
  const G = ductGraph(cabSheet.walls || []);
  const entryFor = (dev, toward) => {
    const b = partBox(dev);
    let best = null;
    G.ducts.forEach((u, i) => {
      let d, side, x, y;
      if (u.h) {
        x = Math.min(u.b, Math.max(u.a, (b.x0 + b.x1) / 2));
        if (u.c <= b.y0) { d = b.y0 - u.c; side = 'top'; } else if (u.c >= b.y1) { d = u.c - b.y1; side = 'bottom'; } else return;
        y = u.c;
      } else {
        y = Math.min(u.b, Math.max(u.a, (b.y0 + b.y1) / 2));
        if (u.c <= b.x0) { d = b.x0 - u.c; side = 'left'; } else if (u.c >= b.x1) { d = u.c - b.x1; side = 'right'; } else return;
        x = u.c;
        d = d * 2.5 + 4; // waagerechte Kanäle bevorzugen
      }
      // Richtung zum Ziel leicht bevorzugen
      if (toward) { const ty = toward[1]; if ((side === 'top' && ty < b.y0) || (side === 'bottom' && ty > b.y1)) d *= 0.8; }
      if (!best || d < best.d) best = { d, side, x, y, duct: i };
    });
    return best;
  };
  const sideUse = new Map(); // dev.id+side -> count
  const wires = [];
  const load = new Map(); // duct wall id -> Anzahl
  let n = 0;
  for (const c of conns) {
    const ba = partBox(c.a.dev), bb = partBox(c.b.dev);
    const ca = [(ba.x0 + ba.x1) / 2, (ba.y0 + ba.y1) / 2], cb = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    const ea = entryFor(c.a.dev, cb), eb = entryFor(c.b.dev, ca);
    const exitPt = (dev, b, e) => {
      const key = dev.id + e.side;
      const i = sideUse.get(key) || 0;
      sideUse.set(key, i + 1);
      const w = b.x1 - b.x0, h = b.y1 - b.y0;
      const f = ((i * 0.37) % 1) * 0.8 + 0.1; // über die Breite verteilen
      if (e.side === 'top') return [b.x0 + w * f, b.y0];
      if (e.side === 'bottom') return [b.x0 + w * f, b.y1];
      if (e.side === 'left') return [b.x0, b.y0 + h * f];
      return [b.x1, b.y0 + h * f];
    };
    let pts;
    if (ea && eb && G.ducts.length) {
      const pa = exitPt(c.a.dev, ba, ea), pb = exitPt(c.b.dev, bb, eb);
      const ua = G.ducts[ea.duct], ub = G.ducts[eb.duct];
      const ia = [ua.h ? pa[0] : ua.c, ua.h ? ua.c : pa[1]], ib = [ub.h ? pb[0] : ub.c, ub.h ? ub.c : pb[1]];
      const clampOn = (u, p) => (u.h ? [Math.min(u.b, Math.max(u.a, p[0])), p[1]] : [p[0], Math.min(u.b, Math.max(u.a, p[1]))]);
      const qa = clampOn(ua, ia), qb = clampOn(ub, ib);
      // temporäre Knoten auf den Kanälen einfügen
      const tmpA = G.add(qa[0], qa[1], ea.duct, ua.h ? qa[0] : qa[1]);
      const tmpB = G.add(qb[0], qb[1], eb.duct, ub.h ? qb[0] : qb[1]);
      const attach = (tmp, di) => {
        const s = G.nodes[tmp].s;
        const list = G.onDuct[di].filter((m) => m !== tmp);
        let lo = null, hi = null;
        for (const m of list) { const ms = G.nodes[m].s; if (ms <= s && (lo == null || ms > G.nodes[lo].s)) lo = m; if (ms >= s && (hi == null || ms < G.nodes[hi].s)) hi = m; }
        const added = [];
        if (lo != null) { G.link(tmp, lo, s - G.nodes[lo].s, di); added.push(lo); }
        if (hi != null) { G.link(tmp, hi, G.nodes[hi].s - s, di); added.push(hi); }
        return added;
      };
      // Kanäle intern verketten (Knoten entlang eines Kanals)
      if (!G.chained) {
        G.onDuct.forEach((list, di) => {
          const sorted = [...list].sort((a, b) => G.nodes[a].s - G.nodes[b].s);
          for (let i = 0; i + 1 < sorted.length; i++) G.link(sorted[i], sorted[i + 1], G.nodes[sorted[i + 1]].s - G.nodes[sorted[i]].s, di);
        });
        G.chained = true;
      }
      attach(tmpA, ea.duct); attach(tmpB, eb.duct);
      if (ea.duct === eb.duct) G.link(tmpA, tmpB, Math.abs(G.nodes[tmpA].s - G.nodes[tmpB].s), ea.duct);
      const path = dijkstra(G, tmpA, tmpB);
      if (path) {
        const lane = ((n % 9) - 4) * 0.35;
        pts = [...pa];
        let lastD = null;
        for (const id of path) {
          const nd = G.nodes[id];
          const u = G.ducts[nd.d];
          const off = u ? Math.max(-u.t * 0.4, Math.min(u.t * 0.4, lane)) : 0;
          pts.push(u && u.h ? nd.x : nd.x + off, u && u.h ? nd.y + off : nd.y);
          if (nd.d >= 0 && nd.d !== lastD) { const wid = G.ducts[nd.d].w.id; load.set(wid, (load.get(wid) || 0) + 1); lastD = nd.d; }
        }
        pts.push(...pb);
      }
    }
    if (!pts) {
      // ohne Kanal: rechtwinklig direkt
      const pa = [ca[0], ba.y0], pb = [cb[0], bb.y0];
      const ym = Math.min(pa[1], pb[1]) - 6;
      pts = [pa[0], pa[1], pa[0], ym, pb[0], ym, pb[0], pb[1]];
    }
    let len = 0;
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    const col = WIRE_COLORS[c.cls];
    wires.push({ id: 'w' + (++n), net: c.net, from: `${c.a.ref}:${c.a.pin}`, to: `${c.b.ref}:${c.b.pin}`, cls: c.cls, color: col.c, colorName: col.name, mm2: col.mm2, pts, len: Math.round(len / k + 150) });
  }
  // Belegung in % (Aderquerschnitt mit Isolierung ≈ (1,6 × √mm²)² bis 3 mm Ø)
  const fill = new Map();
  for (const u of G.ducts) {
    const cnt = load.get(u.w.id) || 0;
    const widthMm = u.t / k, depthMm = u.w.h || (widthMm <= 30 ? 40 : 60);
    const area = cnt * 7.5; // ca. 7,5 mm² je Leitung (H07V-K 1,5 mm²)
    fill.set(u.w.id, { n: cnt, pct: Math.round((area / (widthMm * depthMm)) * 100) });
  }
  return { wires, fill, missing: [...missing].filter(Boolean), conns: conns.length };
}

/** Leitungsliste als CSV-Zeilen. */
export function wireListRows(W) {
  return [['Nr.', 'Potential/Netz', 'Von', 'Nach', 'Farbe', 'Querschnitt mm²', 'Länge mm'],
    ...W.wires.map((w, i) => [i + 1, w.net, w.from, w.to, w.colorName, String(w.mm2).replace('.', ','), w.len])];
}
