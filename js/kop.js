// KOP (Kontaktplan, IEC 61131-3 LD) aus einem FUP-Programm erzeugen – zum Lesen und Lernen.
// UND → Reihenschaltung, ODER → Parallelschaltung, negierter Eingang → Öffner, Zeiten/Zähler/Speicher → Box mit eigenem Netzwerk.
const SVGNS = 'http://www.w3.org/2000/svg';
const CW = 64, RH = 46; // Zellbreite/-höhe

export function fupToKOP(fup, signals = [], actions = [], BLOCKS = {}) {
  const lbl = (list, k) => (list.find((s) => s.key === k) || {}).label || k || '?';
  const blocks = new Map(fup.blocks.map((b) => [b.id, b]));
  const inputs = (b) => { const a = []; for (const l of fup.links) if (l.to === b.id) a[l.port] = l.from; return a; };
  const nIns = (b) => (BLOCKS[b.type] && BLOCKS[b.type].var ? b.p.n || 2 : (BLOCKS[b.type] || {}).ins || 0);
  const name = new Map(); let k = 0;
  for (const b of fup.blocks) if (!['in', 'out', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'const1', 'mget', 'mset', 'cmt'].includes(b.type)) name.set(b.id, `${b.type.toUpperCase()}_${++k}`);
  const C = (text, neg = false) => ({ t: 'c', text, neg });
  const NOT = (e) => (e.t === 'c' ? { ...e, neg: !e.neg } : { t: 'not', e });
  function expr(id, depth = 0) {
    const b = blocks.get(id);
    if (!b || depth > 40) return { t: 'open' };
    const ins = inputs(b);
    const sub = (i, dflt) => (ins[i] ? expr(ins[i], depth + 1) : dflt);
    switch (b.type) {
      case 'in': return C(lbl(signals, b.p.sig), !!b.p.neg);
      case 'mget': return C(String(b.p.m || 'M').toUpperCase());
      case 'const1': return { t: 'true' };
      case 'not': return NOT(sub(0, { t: 'open' }));
      case 'and': case 'nand': { const s = { t: 'ser', l: [...Array(nIns(b))].map((_, i) => sub(i, { t: 'true' })) }; return b.type === 'nand' ? NOT(s) : s; }
      case 'or': case 'nor': { const s = { t: 'par', l: [...Array(nIns(b))].map((_, i) => sub(i, { t: 'open' })) }; return b.type === 'nor' ? NOT(s) : s; }
      case 'xor': { const a = sub(0, { t: 'open' }), c = sub(1, { t: 'open' }); return { t: 'par', l: [{ t: 'ser', l: [a, NOT(c)] }, { t: 'ser', l: [NOT(a), c] }] }; }
      default: return C(`${name.get(b.id) || b.type}.Q`);
    }
  }
  // Netzwerke: Ausgänge, Merker, Bausteine mit Gedächtnis
  const nets = [];
  for (const b of fup.blocks) {
    const ins = inputs(b);
    if (b.type === 'out') nets.push({ e: ins[0] ? expr(ins[0]) : { t: 'open' }, coil: lbl(actions, b.p.act) });
    else if (b.type === 'mset') nets.push({ e: ins[0] ? expr(ins[0]) : { t: 'open' }, coil: String(b.p.m || 'M').toUpperCase(), marker: true });
    else if (b.type === 'cmt') nets.push({ comment: b.p.text || '' });
    else if (name.has(b.id)) {
      const def = BLOCKS[b.type] || {};
      const n = Math.max(1, nIns(b));
      const param = def.param === 't' ? `PT = ${String(b.p.t).replace('.', ',')} s` : def.param === 'n' ? `PV = ${b.p.n}` : '';
      nets.push({ box: { name: name.get(b.id), type: b.type.toUpperCase(), param, pins: [...Array(n)].map((_, i) => (def.labels ? def.labels[i] : i === 0 ? 'IN' : `IN${i + 1}`)) },
        rows: [...Array(n)].map((_, i) => (ins[i] ? expr(ins[i]) : { t: 'open' })), noIn: n === 0 || (def.ins === 0) });
    }
  }
  // Layout eines Ausdrucks: Breite/Höhe in Zellen
  const size = (e) => {
    if (e.t === 'ser') { const s = e.l.map(size); return { w: s.reduce((a, q) => a + q.w, 0) || 1, h: Math.max(1, ...s.map((q) => q.h)) }; }
    if (e.t === 'par') { const s = e.l.map(size); return { w: Math.max(1, ...s.map((q) => q.w)), h: s.reduce((a, q) => a + q.h, 0) || 1 }; }
    if (e.t === 'not') { const s = size(e.e); return { w: s.w + 1, h: s.h }; }
    return { w: 1, h: 1 };
  };
  const parts = [];
  const line = (x1, y1, x2, y2) => parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  const text = (x, y, t, o = {}) => parts.push(`<text x="${x}" y="${y}" font-size="${o.s || 11}" text-anchor="${o.a || 'middle'}" fill="${o.c || 'currentColor'}" stroke="none"${o.b ? ' font-weight="600"' : ''}>${String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</text>`);
  // zeichnet e ab (x, y) (Mitte der ersten Zeile), Breite W Zellen – liefert nichts, verbindet links bei x und rechts bei x+W*CW
  function draw(e, x, y, W) {
    const s = size(e);
    if (e.t === 'ser') {
      let cx = x;
      e.l.forEach((q, i) => { const qs = size(q); const w = i === e.l.length - 1 ? (x + W * CW - cx) / CW : qs.w; draw(q, cx, y, w); cx += w * CW; });
      return;
    }
    if (e.t === 'par') {
      let cy = y;
      const yl = [];
      for (const q of e.l) { draw(q, x, cy, W); yl.push(cy); cy += size(q).h * RH; }
      line(x, y, x, yl[yl.length - 1]); line(x + W * CW, y, x + W * CW, yl[yl.length - 1]);
      return;
    }
    if (e.t === 'not') {
      draw(e.e, x, y, W - 1);
      const bx = x + (W - 1) * CW;
      line(bx, y, bx + 14, y); parts.push(`<rect x="${bx + 14}" y="${y - 10}" width="${CW - 28}" height="20" rx="3"/>`); text(bx + CW / 2, y + 4, 'NOT', { s: 9, b: true }); line(bx + CW - 14, y, bx + CW, y);
      return;
    }
    const cx = x + CW / 2;
    // Leitung bis zum Element und danach bis zum Ende der Breite
    line(x, y, cx - 9, y); line(cx + 9, y, x + W * CW, y);
    if (e.t === 'true') { line(cx - 9, y, cx + 9, y); return; }
    if (e.t === 'open') { text(cx, y + 4, '???', { s: 10, c: '#e5383b' }); return; }
    // Kontakt: | | oder |/|
    line(cx - 9, y - 11, cx - 9, y + 11); line(cx + 9, y - 11, cx + 9, y + 11);
    if (e.neg) line(cx - 7, y + 10, cx + 7, y - 10);
    text(cx, y - 16, e.text.length > 16 ? e.text.slice(0, 15) + '…' : e.text, { s: 10 });
    void s;
  }
  let y = 24, maxW = 0;
  const out = [];
  nets.forEach((n, ni) => {
    if (n.comment) { text(16, y + 4, `// ${n.comment}`, { a: 'start', s: 11, c: '#7a7f8a' }); y += 26; return; }
    text(16, y - 6, `Netzwerk ${ni + 1}`, { a: 'start', s: 10, c: '#7a7f8a', b: true });
    y += 22;
    const x0 = 20;
    if (n.box) {
      const rows = n.rows.length ? n.rows : [{ t: 'true' }];
      const ws = Math.max(1, ...rows.map((r) => size(r).w));
      let ry = y + 6;
      const pinY = [];
      for (const r of rows) { draw(r, x0, ry, ws); pinY.push(ry); ry += size(r).h * RH; }
      const bx = x0 + ws * CW + 20, bw = 120, by = y - 14, bh = Math.max(ry - y - 6, 52);
      for (const py of pinY) line(x0 + ws * CW, py, bx, py);
      parts.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="4" fill="none"/>`);
      text(bx + bw / 2, by - 4, n.box.name, { s: 10, b: true });
      text(bx + bw / 2, by + 16, n.box.type, { s: 12, b: true });
      n.box.pins.forEach((p, i) => text(bx + 6, pinY[i] + 4, p, { a: 'start', s: 9 }));
      if (n.box.param) text(bx + bw / 2, by + bh - 8, n.box.param, { s: 9 });
      text(bx + bw - 6, by + 30, 'Q', { a: 'end', s: 9 });
      for (const py of pinY) line(8, py, x0, py);
      maxW = Math.max(maxW, bx + bw + 20);
      y = by + bh + 34;
      return;
    }
    const s = size(n.e);
    draw(n.e, x0, y + 6, s.w);
    const cx = x0 + s.w * CW + 60;
    line(x0 + s.w * CW, y + 6, cx - 12, y + 6);
    parts.push(`<path d="M${cx - 8} ${y - 6} q-8 12 0 24 M${cx + 8} ${y - 6} q8 12 0 24" fill="none"/>`);
    text(cx, y - 12, n.coil.length > 22 ? n.coil.slice(0, 21) + '…' : n.coil, { s: 10, b: true });
    if (n.marker) text(cx, y + 34, 'Merker', { s: 8, c: '#7a7f8a' });
    line(8, y + 6, x0, y + 6);
    maxW = Math.max(maxW, cx + 90);
    y += s.h * RH + 26;
  });
  if (!nets.length) text(160, 40, 'Kein Programm – erst Bausteine einfügen.', { s: 12, c: '#7a7f8a' });
  const W = Math.max(maxW, 360), H = Math.max(y, 80);
  out.push(`<svg xmlns="${SVGNS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" font-family="system-ui,-apple-system,Segoe UI,sans-serif">`,
    `<line x1="8" y1="10" x2="8" y2="${H - 6}" stroke-width="3"/>`, ...parts, '</svg>');
  return out.join('');
}
