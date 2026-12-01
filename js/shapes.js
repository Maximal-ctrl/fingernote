// Formerkennung: „Zeichnen und halten“ macht aus einer Skizze eine saubere Form.
import { distToSeg } from './ink.js';

function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const a = pts[0], b = pts[pts.length - 1];
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const l = rdp(pts.slice(0, idx + 1), eps);
    const r = rdp(pts.slice(idx), eps);
    return l.slice(0, -1).concat(r);
  }
  return [a, b];
}

function angleAt(p, a, b) {
  const v1x = a[0] - p[0], v1y = a[1] - p[1], v2x = b[0] - p[0], v2y = b[1] - p[1];
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180 / Math.PI;
}

const flat = (list) => {
  const out = [];
  for (const [x, y] of list) out.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, 0.5);
  return out;
};

/** Nimmt Punkte [x,y,p,...] und liefert eine Form {kind, pts} oder null. */
export function recognize(raw, { lineOnly = false, lineRect = false } = {}) {
  const pts = [];
  for (let i = 0; i < raw.length; i += 3) pts.push([raw[i], raw[i + 1]]);
  if (pts.length < 2) return null;
  let L = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    if (i) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]);
    y0 = Math.min(y0, pts[i][1]); y1 = Math.max(y1, pts[i][1]);
  }
  const D = Math.hypot(x1 - x0, y1 - y0);
  if (L < 12 || D < 8) return null;
  const s = pts[0], e = pts[pts.length - 1];
  const d = Math.hypot(e[0] - s[0], e[1] - s[1]);
  if (lineRect) return straighten(pts, L, D, d);

  // Gerade Linie
  if (lineOnly || d / L > 0.86) {
    let a = s, b = e;
    // fast waagerecht/senkrecht einrasten
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
    const snap = Math.round(ang / 90) * 90;
    if (Math.abs(ang - snap) < 4) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const r = snap * Math.PI / 180;
      b = [a[0] + Math.cos(r) * len, a[1] + Math.sin(r) * len];
    }
    return { kind: 'line', pts: flat([a, b]) };
  }

  const closed = d < Math.max(0.22 * L, 0.18 * D);
  if (lineRect && !closed) return null; // beim Halten: nur gerade Linien und Vierecke
  if (!closed) {
    // Offene Polylinie (z. B. Winkel, Pfeilspitze)
    const poly = rdp(pts, 0.06 * D);
    if (poly.length >= 3 && poly.length <= 5) return { kind: 'polyline', pts: flat(poly) };
    return null;
  }

  // Ellipse über Hauptachsen (PCA)
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; }
  cx /= pts.length; cy /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(-theta), sn = Math.sin(-theta);
  let rx0 = Infinity, rx1 = -Infinity, ry0 = Infinity, ry1 = -Infinity;
  const rot = pts.map((p) => {
    const dx = p[0] - cx, dy = p[1] - cy;
    const X = dx * c - dy * sn, Y = dx * sn + dy * c;
    rx0 = Math.min(rx0, X); rx1 = Math.max(rx1, X); ry0 = Math.min(ry0, Y); ry1 = Math.max(ry1, Y);
    return [X, Y];
  });
  const ex = (rx0 + rx1) / 2, ey = (ry0 + ry1) / 2;
  let rx = (rx1 - rx0) / 2, ry = (ry1 - ry0) / 2;
  let err = 0;
  for (const [X, Y] of rot) err += Math.abs(Math.hypot((X - ex) / (rx || 1), (Y - ey) / (ry || 1)) - 1);
  err /= rot.length;

  // Vieleck
  let poly = rdp(pts, 0.075 * D);
  if (poly.length > 2 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) < 0.25 * D) poly.pop();
  // Startpunkt liegt oft mitten auf einer Kante
  if (poly.length > 3 && angleAt(poly[0], poly[poly.length - 1], poly[1]) > 150) poly.shift();
  const nV = poly.length;
  const sharpCorners = nV >= 3 && nV <= 6 && poly.every((p, i) => angleAt(p, poly[(i - 1 + nV) % nV], poly[(i + 1) % nV]) < 140);

  if (lineRect) {
    if (!(nV === 4 && poly.every((p, i) => angleAt(p, poly[(i - 1 + 4) % 4], poly[(i + 1) % 4]) < 140))) return null;
  }
  if (sharpCorners && (err > 0.075 || nV === 3)) {
    if (nV === 4) {
      // Rechteck, wenn Kanten fast achsparallel sind
      const axis = poly.every((p, i) => {
        const q = poly[(i + 1) % 4];
        const a = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI) % 90;
        return a < 14 || a > 76;
      });
      if (axis) {
        const xs = poly.map((p) => p[0]).sort((a, b) => a - b), ys = poly.map((p) => p[1]).sort((a, b) => a - b);
        const l = (xs[0] + xs[1]) / 2, r = (xs[2] + xs[3]) / 2, t = (ys[0] + ys[1]) / 2, b = (ys[2] + ys[3]) / 2;
        return { kind: 'rect', pts: flat([[l, t], [r, t], [r, b], [l, b], [l, t]]) };
      }
    }
    return { kind: 'polygon', pts: flat([...poly, poly[0]]) };
  }
  if (err < 0.16) {
    if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.16) { rx = ry = (rx + ry) / 2; }
    const out = [];
    const ct = Math.cos(theta), st = Math.sin(theta);
    const N = 72;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const X = ex + Math.cos(a) * rx, Y = ey + Math.sin(a) * ry;
      out.push([cx + X * ct - Y * st, cy + X * st + Y * ct]);
    }
    return { kind: rx === ry ? 'circle' : 'ellipse', pts: flat(out) };
  }
  return null;
}

/** Formen aus dem Formen-Werkzeug: von Punkt a nach b aufziehen (Begrenzungsrahmen). */
export const SHAPE_KINDS = [
  ['auto', 'Erkennen'], ['line', 'Linie'], ['arrow', 'Pfeil'], ['rect', 'Rechteck'], ['circle', 'Kreis'], ['ellipse', 'Ellipse'],
  ['triangle', 'Dreieck'], ['rtriangle', 'Rechtwinkl. Dreieck'], ['diamond', 'Raute'], ['pentagon', 'Fünfeck'], ['hexagon', 'Sechseck'], ['star', 'Stern'],
];
export function shapeFromBox(kind, a, b) {
  const [ax, ay] = a, [bx, by] = b;
  const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0;
  const reg = (n, rot = -90, inner = 0) => {
    const out = [];
    const N = inner ? n * 2 : n;
    for (let i = 0; i <= N; i++) {
      const ang = ((rot + (360 / N) * i) * Math.PI) / 180;
      const r = inner && i % 2 ? inner : 1;
      out.push([cx + Math.cos(ang) * (w / 2) * r, cy + Math.sin(ang) * (h / 2) * r]);
    }
    return out;
  };
  switch (kind) {
    case 'line': return flat([a, b]);
    case 'arrow': {
      const L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L, hl = Math.min(28, L * 0.3);
      const l = [bx - ux * hl - uy * hl * 0.55, by - uy * hl + ux * hl * 0.55], r = [bx - ux * hl + uy * hl * 0.55, by - uy * hl - ux * hl * 0.55];
      return flat([a, b, l, b, r]);
    }
    case 'rect': return flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
    case 'circle': { const r = Math.max(w, h) / 2; const out = []; for (let i = 0; i <= 72; i++) { const t = (i / 72) * Math.PI * 2; out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } return flat(out); }
    case 'ellipse': { const out = []; for (let i = 0; i <= 72; i++) { const t = (i / 72) * Math.PI * 2; out.push([cx + Math.cos(t) * w / 2, cy + Math.sin(t) * h / 2]); } return flat(out); }
    case 'triangle': return flat([[cx, y0], [x1, y1], [x0, y1], [cx, y0]]);
    case 'rtriangle': return flat([[x0, y0], [x1, y1], [x0, y1], [x0, y0]]);
    case 'diamond': return flat([[cx, y0], [x1, cy], [cx, y1], [x0, cy], [cx, y0]]);
    case 'pentagon': return flat(reg(5));
    case 'hexagon': return flat(reg(6, 0));
    case 'star': return flat(reg(5, -90, 0.42));
    default: return null;
  }
}

/** Winkel auf 0/45/90° einrasten, wenn nah dran. */
function snapSeg(a, b, tol = 7) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  const sn = Math.round(ang / 45) * 45;
  if (Math.abs(ang - sn) > tol) return b;
  const r = sn * Math.PI / 180;
  return [a[0] + Math.cos(r) * len, a[1] + Math.sin(r) * len];
}

/**
 * „Zeichnen & halten“ wie bei GoodNotes: welliger Strich → gerade Linie, Strich mit Knicken → gerader
 * Linienzug, geschlossenes Viereck → Rechteck/Viereck. Andere Formen nur über das Formen-Werkzeug.
 */
function straighten(pts, L, D, d) {
  const closed = pts.length > 8 && d < Math.max(0.15 * L, 0.12 * D) && L > 2.5 * D * 0.8;
  // Haken/Kringel an den Enden abschneiden (kurzes Ende, das stark abknickt)
  const trimEnds = (list) => {
    let out = list;
    for (let pass = 0; pass < 2; pass++) {
      if (out.length < 3) break;
      const segL = (i) => Math.hypot(out[i + 1][0] - out[i][0], out[i + 1][1] - out[i][1]);
      if (segL(out.length - 2) < 0.08 * L) out = out.slice(0, -1);
      if (out.length >= 3 && segL(0) < 0.08 * L) out = out.slice(1);
    }
    return out;
  };
  if (closed) {
    let poly = rdp(pts, Math.max(5, 0.08 * D));
    if (poly.length > 2 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) < 0.25 * D) poly.pop();
    if (poly.length > 4 && angleAt(poly[0], poly[poly.length - 1], poly[1]) > 150) poly.shift();
    if (poly.length !== 4) return null;
    const axis = poly.every((p, i) => {
      const q = poly[(i + 1) % 4];
      const a = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI) % 90;
      return a < 14 || a > 76;
    });
    if (axis) {
      const xs = poly.map((p) => p[0]).sort((a, b) => a - b), ys = poly.map((p) => p[1]).sort((a, b) => a - b);
      const l = (xs[0] + xs[1]) / 2, r = (xs[2] + xs[3]) / 2, t = (ys[0] + ys[1]) / 2, b = (ys[2] + ys[3]) / 2;
      return { kind: 'rect', pts: flat([[l, t], [r, t], [r, b], [l, b], [l, t]]) };
    }
    return { kind: 'polygon', pts: flat([...poly, poly[0]]) };
  }
  // 1) Gerade Linie: alle Punkte nah an der Verbindung Anfang–Ende (Wellen und Haken erlaubt)
  {
    const tr = trimEnds(pts.length > 6 ? [pts[0], ...pts.slice(1, -1), pts[pts.length - 1]] : pts);
    const a = pts[0], z = tr[tr.length - 1];
    const dd = Math.hypot(z[0] - a[0], z[1] - a[1]);
    let dev = 0;
    for (const p of pts) dev = Math.max(dev, distToSeg(p[0], p[1], a[0], a[1], z[0], z[1]));
    // Haken am Ende ignorieren: Abweichung nur bis 92 % der Strichlänge prüfen
    let acc = 0, dev2 = 0;
    for (let i = 1; i < pts.length; i++) {
      acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (acc > 0.92 * L) break;
      dev2 = Math.max(dev2, distToSeg(pts[i][0], pts[i][1], a[0], a[1], z[0], z[1]));
    }
    if (dd > 0.6 * D && Math.min(dev, dev2 * 1.0) <= Math.max(6, 0.11 * dd)) {
      // Endpunkt: Ende ohne Haken (Projektion des am weitesten entfernten Punkts in Zeichenrichtung)
      let far = z, fd = 0;
      const ux = (z[0] - a[0]) / (dd || 1), uy = (z[1] - a[1]) / (dd || 1);
      for (const p of pts) { const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; if (t > fd) { fd = t; far = [a[0] + ux * t, a[1] + uy * t]; } }
      return { kind: 'line', pts: flat([a, snapSeg(a, far, 5)]) };
    }
  }
  // 2) Linienzug mit echten Knicken
  let poly = trimEnds(rdp(pts, Math.max(4, 0.035 * L)));
  for (let i = 1; i < poly.length - 1;) {
    if (angleAt(poly[i], poly[i - 1], poly[i + 1]) > 158) poly.splice(i, 1); else i++;
  }
  if (poly.length < 3 || poly.length > 9) return null;
  for (let i = 1; i < poly.length; i++) if (Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]) < 0.07 * L) return null;
  // Knick oder Bogen? Bei einem Knick dreht sich die Richtung auf kurzer Strecke um fast den ganzen Winkel.
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const at = (sv) => { let i = 1; while (i < pts.length - 1 && cum[i] < sv) i++; return pts[i]; };
  const near = (q) => { let bi = 0, bd = Infinity; pts.forEach((p, i) => { const dq = Math.hypot(p[0] - q[0], p[1] - q[1]); if (dq < bd) { bd = dq; bi = i; } }); return bi; };
  const w = Math.max(6, 0.04 * L);
  for (let i = 1; i < poly.length - 1; i++) {
    const turn = 180 - angleAt(poly[i], poly[i - 1], poly[i + 1]);
    const ci = cum[near(poly[i])];
    const p0 = at(ci - 2 * w), p1 = at(ci - w * 0.3), p2 = at(ci + w * 0.3), p3 = at(ci + 2 * w);
    const local = Math.abs(((Math.atan2(p3[1] - p2[1], p3[0] - p2[0]) - Math.atan2(p1[1] - p0[1], p1[0] - p0[0])) * 180 / Math.PI + 540) % 360 - 180);
    if (local < 0.55 * turn) return null; // Bogen (z. B. Schrift) – nicht begradigen
  }
  // jedes Stück gerade, Winkel auf 0/45/90° einrasten
  const out = [poly[0]];
  for (let i = 1; i < poly.length; i++) out.push(snapSeg(out[i - 1], poly[i]));
  return { kind: 'polyline', pts: flat(out) };
}
