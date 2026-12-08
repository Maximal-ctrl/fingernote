// GRAFCET nach DIN EN 60848 – Kern: Ausdrücke, Struktur, Ablauflogik, Simulation, Zeichnung, Prüfung, ST-Code.
//
// Datenformat (pro Blatt = Teil-GRAFCET, gespeichert in page.gc):
//   { name: 'G1', title: '', seq: [Element …] }
// Element:
//   Schritt     { t:'S', id, n:'1', init:false, c:'Kommentar', acts:[Aktion …] }
//   Transition  { t:'T', id, cond:'S1 * B1', c:'Kommentar' }
//   ODER        { t:'OR',  id, br:[[T,S,…,T], …] }   Alternativverzweigung – jeder Zweig beginnt und endet mit einer Transition
//   UND         { t:'AND', id, br:[[S,T,…,S], …] }   Parallelverzweigung – jeder Zweig beginnt und endet mit einem Schritt
//   Sprung      { t:'J', id, to:'<Schritt-id>' }      beendet eine Folge nach einer Transition
// Aktion { id, k, v, cond, ev, c }
//   k: 'N' kontinuierlich (v = Variable, cond = Zuweisungsbedingung)
//      'A' speichernd bei Aktivierung (v = 'Y1:=1')
//      'D' speichernd bei Deaktivierung
//      'E' speichernd bei Ereignis (ev = Ereignis, z. B. ↑B1)
//      'F' Zwangssteuerung (v = 'G2{INIT}', 'G2{}', 'G2{*}', 'G2{3,4}')
//      'T' beschreibende Aktion (nur Text)
// Zuordnungstabelle (nb.gcVars): [{ id, name, addr, kind:'in'|'out'|'mem'|'cnt', dt:'BOOL'|'INT', btn, nc, c }]

import { uid } from './util.js';

// ================================================================ Ausdrücke
const TIME_RE = /^(\d+(?:[.,]\d+)?)\s*(ms|s|min|h)(?![A-Za-z0-9_])/;
const ID_RE = /^-?[A-Za-z0-9_ÄÖÜäöüß%][A-Za-z0-9_.ÄÖÜäöüß%]*/;
const WORDS = { und: '*', and: '*', oder: '+', or: '+', nicht: '!', not: '!' };

function tokenize(src) {
  const out = [];
  let s = String(src || '');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const rest = s.slice(i);
    const prev = out[out.length - 1];
    const operandPos = !prev || ['op', '(', '['].includes(prev.k);
    let m;
    if ((m = rest.match(/^(:=|<=|>=|<>|!=|≤|≥|≠|=|<|>)/))) { out.push({ k: 'cmp', v: { '<=': '≤', '>=': '≥', '<>': '≠', '!=': '≠' }[m[1]] || m[1] }); i += m[1].length; continue; }
    if ((m = rest.match(TIME_RE)) && /^\s*\//.test(rest.slice(m[0].length)) || (m && prev && prev.k === 'op' && prev.v === '/')) {
      const n = parseFloat(m[1].replace(',', '.'));
      const sec = n * ({ ms: 0.001, s: 1, min: 60, h: 3600 }[m[2]]);
      out.push({ k: 'time', v: sec, txt: m[1] + m[2] }); i += m[0].length; continue;
    }
    if (c === '(' || c === ')' || c === '[' || c === ']') { out.push({ k: c === '(' || c === ')' ? c : c, v: c }); i++; continue; }
    if ('*·&∧'.includes(c)) { out.push({ k: 'op', v: '*' }); i++; continue; }
    if ('+|∨'.includes(c)) { out.push({ k: 'op', v: '+' }); i++; continue; }
    if ('!¬'.includes(c)) { out.push({ k: 'op', v: '!' }); i++; continue; }
    if ('↑^'.includes(c)) { out.push({ k: 'op', v: '↑' }); i++; continue; }
    if (c === '↓') { out.push({ k: 'op', v: '↓' }); i++; continue; }
    if (c === '/') { out.push({ k: 'op', v: '/' }); i++; continue; }
    if (c === '-' && !(operandPos && /^-[A-Za-zÄÖÜäöü]/.test(rest))) { out.push({ k: 'op', v: '-' }); i++; continue; }
    if ((m = rest.match(ID_RE))) {
      const w = m[0];
      const lw = w.toLowerCase();
      if (WORDS[lw] && !/[0-9]/.test(w)) { out.push({ k: 'op', v: WORDS[lw] }); i += w.length; continue; }
      if (/^\d+(\.\d+)?$/.test(w)) out.push({ k: 'num', v: parseFloat(w) });
      else if (/^\d+,\d+$/.test(w)) out.push({ k: 'num', v: parseFloat(w.replace(',', '.')) });
      else out.push({ k: 'id', v: w });
      i += w.length; continue;
    }
    throw new Error(`Unbekanntes Zeichen „${c}“`);
  }
  return out;
}

const cache = new Map();
/** Boolescher Ausdruck → Baum (zwischengespeichert). Wirft bei Syntaxfehlern. */
export function parseCond(src) {
  const key = String(src || '').trim().replace(/^=\s*1$/, '1');
  if (cache.has(key)) { const r = cache.get(key); if (r instanceof Error) throw r; return r; }
  let res;
  try {
    if (!key) throw new Error('Bedingung fehlt');
    const toks = tokenize(key);
    let p = 0;
    const peek = () => toks[p];
    const eat = (k, v) => { const t = toks[p]; if (t && t.k === k && (v === undefined || t.v === v)) { p++; return t; } return null; };
    const need = (k, v, msg) => { const t = eat(k, v); if (!t) throw new Error(msg); return t; };
    const orE = () => { const a = [andE()]; while (eat('op', '+')) a.push(andE()); return a.length > 1 ? { op: 'or', a } : a[0]; };
    const andE = () => { const a = [unE()]; while (eat('op', '*')) a.push(unE()); return a.length > 1 ? { op: 'and', a } : a[0]; };
    const unE = () => {
      if (eat('op', '!')) return { op: 'not', a: unE() };
      if (eat('op', '↑')) return { op: 're', a: unE() };
      if (eat('op', '↓')) return { op: 'fe', a: unE() };
      const t = peek();
      if (t && t.k === 'time') {
        p++; need('op', '/', 'Nach der Zeit fehlt „/“ (z. B. 5s/X2)');
        const a = atom();
        if (peek() && peek().k === 'op' && peek().v === '/' && toks[p + 1] && toks[p + 1].k === 'time') { p++; const t2 = toks[p++]; return { op: 'tt', t1: t.v, t1s: t.txt, t2: t2.v, t2s: t2.txt, a }; }
        return { op: 'ton', t: t.v, ts: t.txt, a };
      }
      const a = atom();
      if (peek() && peek().k === 'op' && peek().v === '/' && toks[p + 1] && toks[p + 1].k === 'time') { p++; const t2 = toks[p++]; return { op: 'tof', t: t2.v, ts: t2.txt, a }; }
      return a;
    };
    const val = () => {
      const t = toks[p];
      if (!t) throw new Error('Ausdruck unvollständig');
      if (t.k === 'num') { p++; return { op: 'num', v: t.v }; }
      if (t.k === 'id') { p++; return { op: 'var', n: t.v }; }
      throw new Error(`Unerwartet: „${t.txt || t.v}“`);
    };
    const atom = () => {
      if (eat('(')) { const e = orE(); need(')', undefined, 'Klammer „)“ fehlt'); return e; }
      if (eat('[')) { const e = orE(); need(']', undefined, 'Klammer „]“ fehlt'); return e.op === 'cmp' ? { ...e, br: true } : e; }
      const l = val();
      const c = eat('cmp');
      if (c) { if (c.v === ':=') throw new Error('„:=“ gehört in eine speichernde Aktion, nicht in eine Bedingung'); return { op: 'cmp', o: c.v, l, r: val() }; }
      return l;
    };
    const e = orE();
    if (p < toks.length) { const t = toks[p]; throw new Error(`Unerwartet: „${t.txt || t.v}“`); }
    res = e;
  } catch (err) { res = err instanceof Error ? err : new Error(String(err)); }
  if (cache.size > 2000) cache.clear();
  cache.set(key, res);
  if (res instanceof Error) throw res;
  return res;
}
export function tryCond(src) { try { return { ast: parseCond(src) }; } catch (e) { return { err: e.message }; } }

/** Zuweisung „Y1:=1“ / „C1:=C1+1“ → { lhs, rhs } */
export function parseAssign(src) {
  const s = String(src || '').trim();
  const m = s.match(/^(-?[A-Za-z0-9_ÄÖÜäöüß%][A-Za-z0-9_.ÄÖÜäöüß%]*)\s*:=\s*(.+)$/);
  if (!m) throw new Error('Form: Variable := Wert (z. B. Y1:=1 oder C1:=C1+1)');
  const toks = tokenize(m[2]);
  let p = 0;
  const expr = () => { let a = term(); for (;;) { const t = toks[p]; if (t && t.k === 'op' && (t.v === '+' || t.v === '-')) { p++; a = { op: t.v, a, b: term() }; } else return a; } };
  const term = () => { let a = fac(); for (;;) { const t = toks[p]; if (t && t.k === 'op' && (t.v === '*' || t.v === '/')) { p++; a = { op: t.v === '*' ? 'mul' : 'div', a, b: fac() }; } else return a; } };
  const fac = () => {
    const t = toks[p];
    if (!t) throw new Error('Wert fehlt');
    if (t.k === 'op' && t.v === '-') { p++; return { op: 'neg', a: fac() }; }
    if (t.k === 'op' && t.v === '!') { p++; return { op: 'not', a: fac() }; }
    if (t.k === '(') { p++; const e = expr(); if (!toks[p] || toks[p].k !== ')') throw new Error('Klammer „)“ fehlt'); p++; return e; }
    if (t.k === 'num') { p++; return { op: 'num', v: t.v }; }
    if (t.k === 'id') { p++; return { op: 'var', n: t.v }; }
    throw new Error(`Unerwartet: „${t.v}“`);
  };
  const rhs = expr();
  if (p < toks.length) throw new Error(`Unerwartet: „${toks[p].v}“`);
  return { lhs: m[1], rhs, rhsTxt: m[2].trim() };
}
export function tryAssign(src) { try { return { a: parseAssign(src) }; } catch (e) { return { err: e.message }; } }

/** Zwangssteuerung „G2{INIT}“ → { g, mode:'init'|'empty'|'freeze'|'list', steps } */
export function parseForce(src) {
  const m = String(src || '').trim().match(/^([A-Za-z0-9_]+)\s*\{\s*([^}]*)\}$/);
  if (!m) throw new Error('Form: G2{INIT}, G2{}, G2{*} oder G2{3,4}');
  const inner = m[2].trim();
  if (/^init$/i.test(inner)) return { g: m[1], mode: 'init' };
  if (!inner) return { g: m[1], mode: 'empty' };
  if (inner === '*') return { g: m[1], mode: 'freeze' };
  return { g: m[1], mode: 'list', steps: inner.split(/[,;\s]+/).filter(Boolean) };
}

/** Variablen eines Baums sammeln */
export function varsOf(ast, out = new Set()) {
  if (!ast) return out;
  if (ast.op === 'var') out.add(ast.n);
  for (const k of ['a', 'b', 'l', 'r']) if (ast[k] && typeof ast[k] === 'object' && !Array.isArray(ast[k])) varsOf(ast[k], out);
  if (Array.isArray(ast.a)) ast.a.forEach((x) => varsOf(x, out));
  return out;
}

/** Darstellung: UND-Zeichen ('*' oder '·') und Kästchen um Übergangsbedingungen */
export const condStyle = { and: '*', box: false };
export function setCondStyle(o = {}) { condStyle.and = o.andSym === '·' ? '·' : '*'; condStyle.box = o.condBox === true; }
/** Baum → Anzeige-Segmente mit Überstrich-Ebenen (DIN: Negation als Überstrich) */
export function segs(ast, ol = 0) {
  const S = (s, o = ol) => [{ s, ol: o }];
  const comp = (x) => ['and', 'or'].includes(x.op);
  switch (ast.op) {
    case 'var': return S(ast.n);
    case 'num': return S(String(ast.v).replace('.', ','));
    case 'not': return segs(ast.a, ol + 1);
    case 'and': return ast.a.flatMap((x, i) => [...(i ? S(` ${condStyle.and} `) : []), ...(x.op === 'or' ? [...S('('), ...segs(x, ol), ...S(')')] : segs(x, ol))]);
    case 'or': return ast.a.flatMap((x, i) => [...(i ? S(' + ') : []), ...segs(x, ol)]);
    case 're': case 'fe': return [...S(ast.op === 're' ? '↑' : '↓'), ...(comp(ast.a) ? [...S('('), ...segs(ast.a, ol), ...S(')')] : segs(ast.a, ol))];
    case 'ton': return [...S(ast.ts + '/'), ...(comp(ast.a) ? [...S('('), ...segs(ast.a, ol), ...S(')')] : segs(ast.a, ol))];
    case 'tof': return [...(comp(ast.a) ? [...S('('), ...segs(ast.a, ol), ...S(')')] : segs(ast.a, ol)), ...S('/' + ast.ts)];
    case 'tt': return [...S(ast.t1s + '/'), ...(comp(ast.a) ? [...S('('), ...segs(ast.a, ol), ...S(')')] : segs(ast.a, ol)), ...S('/' + ast.t2s)];
    case 'cmp': return [...S('['), ...segs(ast.l, ol), ...S(ast.o), ...segs(ast.r, ol), ...S(']')];
    default: return S('?');
  }
}
export function condText(src) { const r = tryCond(src); return r.ast ? segs(r.ast).map((x) => (x.ol ? '¬' : '') + x.s).join('') : String(src || ''); }

// ================================================================ Struktur-Helfer
export const newStep = (n, init = false) => ({ t: 'S', id: 's' + uid(), n: String(n), init, c: '', acts: [] });
export const newTrans = (cond = '') => ({ t: 'T', id: 't' + uid(), cond, c: '' });
export const newAct = (k = 'N', v = '') => ({ id: 'a' + uid(), k, v, cond: '', ev: '', c: '' });
export function newGraph(name = 'G1', n0 = 0) { const s0 = { ...newStep(n0, true), c: 'Grundstellung' }; return { name, title: '', seq: [s0, newTrans('S1'), newStep(n0 + 1), newTrans('B1'), { t: 'J', id: 'j' + uid(), to: s0.id }] }; }

/** Alle Elemente der Reihe nach (Tiefensuche), mit Fundort */
export function walk(seq, fn, ctx = { depth: 0, owner: null, br: -1 }) {
  seq.forEach((it, i) => {
    fn(it, seq, i, ctx);
    if (it.br) it.br.forEach((b, bi) => walk(b, fn, { depth: ctx.depth + 1, owner: it, br: bi, parent: ctx }));
  });
}
export function find(seq, id) {
  let r = null;
  walk(seq, (it, arr, i, ctx) => { if (!r && it.id === id) r = { it, arr, i, ctx }; });
  return r;
}
export function stepsOf(seq) { const a = []; walk(seq, (it) => { if (it.t === 'S') a.push(it); }); return a; }
export function nextStepNo(graphs) {
  let m = -1;
  for (const g of graphs) for (const s of stepsOf(g.seq)) { const v = parseInt(s.n, 10); if (Number.isFinite(v)) m = Math.max(m, v); }
  return m + 1;
}

// ================================================================ Übersetzen in Schritte + Transitionen
/** graphs: [{name, seq}] → { steps, trans, errors } – die Grundlage für Simulation, Prüfung und ST-Code */
export function compile(graphs) {
  const steps = [], trans = [], errors = [];
  const stepById = new Map();
  graphs.forEach((g, gi) => {
    walk(g.seq, (it) => { if (it.t === 'S') { const st = { id: it.id, n: String(it.n), init: !!it.init, acts: it.acts || [], g: gi, src: it }; steps.push(st); stepById.set(it.id, st); } });
  });
  const err = (id, text, level = 'err') => errors.push({ id, text, level });
  graphs.forEach((g, gi) => {
    const run = (seq, pending) => {
      for (const it of seq) {
        if (it.t === 'S') {
          if (pending && pending.k === 'S') err(it.id, `Zwei Schritte ohne Transition dazwischen (vor Schritt ${it.n})`);
          else if (pending && pending.k === 'T') for (const t of pending.ids) t.to.push(it.id);
          pending = { k: 'S', ids: [it.id] };
        } else if (it.t === 'T') {
          const tr = { id: it.id, from: [], to: [], cond: it.cond, g: gi, src: it };
          let ast = null;
          try { ast = parseCond(it.cond); } catch (e) { err(it.id, `Transition: ${e.message}`); }
          tr.ast = ast;
          if (!pending) err(it.id, 'Transition ohne vorherigen Schritt');
          else if (pending.k === 'T') err(it.id, 'Zwei Transitionen ohne Schritt dazwischen');
          else tr.from = pending.ids.slice();
          trans.push(tr);
          pending = { k: 'T', ids: [tr] };
        } else if (it.t === 'OR') {
          if (!pending || pending.k !== 'S') { err(it.id, 'ODER-Verzweigung muss nach einem Schritt stehen'); }
          const ends = [];
          it.br.forEach((b, bi) => {
            if (!b.length || b[0].t !== 'T') err(it.id, `ODER-Zweig ${bi + 1} muss mit einer Transition beginnen`);
            const e = run(b, pending);
            if (e && e.k === 'T') ends.push(...e.ids);
            else if (e && e.k === 'S') err(it.id, `ODER-Zweig ${bi + 1} muss mit einer Transition enden`);
          });
          pending = ends.length ? { k: 'T', ids: ends } : null;
        } else if (it.t === 'AND') {
          if (!pending || pending.k !== 'T') { err(it.id, 'UND-Verzweigung muss nach einer Transition stehen'); }
          const ends = [];
          it.br.forEach((b, bi) => {
            if (!b.length || b[0].t !== 'S') err(it.id, `UND-Zweig ${bi + 1} muss mit einem Schritt beginnen`);
            const e = run(b, pending);
            if (e && e.k === 'S') ends.push(...e.ids);
            else err(it.id, `UND-Zweig ${bi + 1} muss mit einem Schritt enden (kein Sprung aus einer Parallelverzweigung)`);
          });
          pending = ends.length ? { k: 'S', ids: ends } : null;
        } else if (it.t === 'J') {
          const tgt = stepById.get(it.to);
          if (!tgt) err(it.id, 'Sprungziel fehlt');
          if (!pending || pending.k !== 'T') err(it.id, 'Sprung muss nach einer Transition stehen');
          else if (tgt) for (const t of pending.ids) t.to.push(tgt.id);
          pending = null;
        }
      }
      return pending;
    };
    const end = run(g.seq, null);
    if (end && end.k === 'T') for (const t of end.ids) err(t.id, 'Transition führt ins Leere – Folgeschritt oder Sprung fehlt');
    if (end && end.k === 'S') for (const id of end.ids) err(id, `Schritt ${stepById.get(id).n} hat keine Folgetransition (Ablauf endet hier)`, 'warn');
  });
  return { steps, trans, errors, stepById };
}

// ================================================================ Laufzeit (Simulation)
export class GcRuntime {
  constructor(graphs, vars) {
    this.graphs = graphs;
    this.varDefs = vars || [];
    this.P = compile(graphs);
    this.stepByN = new Map(this.P.steps.map((s) => [s.n, s]));
    this.parsed = new Map(); // Aktion → geparst
    this.contVars = new Set();
    for (const s of this.P.steps) for (const a of s.acts) {
      if (a.k === 'N' && a.v) this.contVars.add(a.v.trim());
    }
    this.reset();
  }
  reset(keepInputs) {
    const inp = keepInputs && this.vars ? new Map([...this.vars].filter(([k]) => this.isInput(k))) : null;
    this.now = 0;
    this.vars = new Map();
    for (const v of this.varDefs) this.vars.set(v.name, v.kind === 'in' && v.nc ? 1 : 0);
    if (inp) for (const [k, v] of inp) this.vars.set(k, v);
    this.active = new Set(this.P.steps.filter((s) => s.init).map((s) => s.id));
    this.since = new Map([...this.active].map((id) => [id, 0]));
    this.prev = new WeakMap(); // Flanken
    this.tst = new WeakMap(); // Zeitglieder
    this.forced = new Set();
    this.log = [];
    this.fired = new Set();
    for (const id of this.active) this.runActs(this.P.stepById.get(id), 'A');
    this.applyForcing();
    this.outputs();
    this.remember();
  }
  isInput(name) { const d = this.varDefs.find((v) => v.name === name); return d ? d.kind === 'in' : false; }
  get(name) {
    if (/^X/.test(name)) { const s = this.stepByN.get(name.slice(1)); if (s) return this.active.has(s.id) ? 1 : 0; }
    const v = this.vars.get(name);
    if (v === undefined) { const d = this.varDefs.find((x) => x.name === name); return d && d.nc ? 1 : 0; }
    return v;
  }
  ev(ast, first = true) {
    switch (ast.op) {
      case 'var': return this.get(ast.n);
      case 'num': return ast.v;
      case 'not': return this.ev(ast.a, first) ? 0 : 1;
      case 'and': return ast.a.every((x) => this.ev(x, first)) ? 1 : 0;
      case 'or': return ast.a.some((x) => this.ev(x, first)) ? 1 : 0;
      case 're': { if (!first) return 0; const v = !!this.ev(ast.a, first); return v && !this.prev.get(ast) ? 1 : 0; }
      case 'fe': { if (!first) return 0; const v = !!this.ev(ast.a, first); return !v && this.prev.get(ast) === true ? 1 : 0; }
      case 'ton': { const v = !!this.ev(ast.a, first); if (!v) return 0; const st = this.tst.get(ast); const since = st && st.on ? st.since : this.now; return this.now - since >= ast.t - 1e-9 ? 1 : 0; }
      case 'tof': { const v = !!this.ev(ast.a, first); if (v) return 1; const st = this.tst.get(ast); return st && st.lastTrue != null && this.now - st.lastTrue < ast.t ? 1 : 0; }
      case 'tt': {
        const v = !!this.ev(ast.a, first); const st = this.tst.get(ast) || {};
        const onOk = v && this.now - (st.on ? st.since : this.now) >= ast.t1 - 1e-9;
        if (onOk) return 1;
        return !v && st.wasOn && st.lastOnQ != null && this.now - st.lastOnQ < ast.t2 ? 1 : 0;
      }
      case 'cmp': {
        const l = this.ev(ast.l, first), r = this.ev(ast.r, first);
        switch (ast.o) { case '=': return l === r ? 1 : 0; case '≠': return l !== r ? 1 : 0; case '<': return l < r ? 1 : 0; case '>': return l > r ? 1 : 0; case '≤': return l <= r ? 1 : 0; case '≥': return l >= r ? 1 : 0; default: return 0; }
      }
      default: return 0;
    }
  }
  arith(a) {
    switch (a.op) {
      case 'num': return a.v;
      case 'var': return this.get(a.n);
      case 'neg': return -this.arith(a.a);
      case 'not': return this.arith(a.a) ? 0 : 1;
      case '+': return this.arith(a.a) + this.arith(a.b);
      case '-': return this.arith(a.a) - this.arith(a.b);
      case 'mul': return this.arith(a.a) * this.arith(a.b);
      case 'div': { const d = this.arith(a.b); return d ? Math.trunc(this.arith(a.a) / d) : 0; }
      default: return 0;
    }
  }
  /** Alle Zeit- und Flankenglieder einmal pro Zyklus nachführen */
  remember() {
    const visit = (ast) => {
      if (!ast || typeof ast !== 'object') return;
      if (ast.op === 're' || ast.op === 'fe') this.prev.set(ast, !!this.ev(ast.a, false));
      if (ast.op === 'ton' || ast.op === 'tof' || ast.op === 'tt') {
        const v = !!this.ev(ast.a, false);
        const st = this.tst.get(ast) || { on: false, since: 0, lastTrue: null };
        if (v && !st.on) { st.on = true; st.since = this.now; }
        if (!v) st.on = false;
        if (v) st.lastTrue = this.now;
        if (ast.op === 'tt') { const q = v && this.now - st.since >= ast.t1 - 1e-9; if (q) { st.wasOn = true; st.lastOnQ = this.now; } if (!v && st.lastOnQ != null && this.now - st.lastOnQ >= ast.t2) st.wasOn = false; }
        this.tst.set(ast, st);
      }
      for (const k of ['a', 'l', 'r']) { const c = ast[k]; if (Array.isArray(c)) c.forEach(visit); else if (c && typeof c === 'object') visit(c); }
    };
    for (const t of this.P.trans) if (t.ast) visit(t.ast);
    for (const s of this.P.steps) for (const a of s.acts) {
      if (a.k === 'N' && a.cond) { const r = tryCond(a.cond); if (r.ast) visit(r.ast); }
      if (a.k === 'E' && a.ev) { const r = tryCond(a.ev); if (r.ast) visit(r.ast); }
    }
  }
  runActs(step, kind) {
    for (const a of step.acts) {
      if (a.k !== kind) continue;
      if (kind === 'E') { const r = tryCond(a.ev); if (!r.ast || !this.ev(r.ast, true)) continue; }
      const r = tryAssign(a.v);
      if (r.a) { this.vars.set(r.a.lhs, this.arith(r.a.rhs)); this.log.push({ t: this.now, text: `${a.v} (Schritt ${step.n})` }); }
    }
  }
  /** Zwangssteuerungen der aktiven Schritte anwenden */
  applyForcing() {
    this.forced = new Set();
    for (const id of [...this.active]) {
      const s = this.P.stepById.get(id);
      if (!s) continue;
      for (const a of s.acts) {
        if (a.k !== 'F') continue;
        let f; try { f = parseForce(a.v); } catch (e) { continue; }
        const gi = this.graphs.findIndex((g) => g.name === f.g);
        if (gi < 0 || gi === s.g) continue;
        this.forced.add(gi);
        if (f.mode === 'freeze') continue;
        const inG = this.P.steps.filter((x) => x.g === gi);
        const want = new Set(f.mode === 'init' ? inG.filter((x) => x.init).map((x) => x.id) : f.mode === 'list' ? inG.filter((x) => f.steps.includes(x.n)).map((x) => x.id) : []);
        for (const x of inG) {
          if (want.has(x.id) && !this.active.has(x.id)) { this.active.add(x.id); this.since.set(x.id, this.now); }
          if (!want.has(x.id) && this.active.has(x.id)) this.active.delete(x.id);
        }
      }
    }
  }
  /** Ein Zyklus: Eingänge übernehmen, Ablauf bis zur stabilen Situation weiterschalten, Ausgänge bilden */
  cycle(dt, inputs) {
    this.now += dt;
    if (inputs) for (const [k, v] of inputs) this.vars.set(k, v ? 1 : 0);
    this.fired = new Set();
    this.applyForcing();
    for (let it = 0; it < 40; it++) {
      const first = it === 0;
      const fire = this.P.trans.filter((t) => !this.forced.has(t.g) && t.ast && t.from.length && t.from.every((id) => this.active.has(id)) && this.ev(t.ast, first));
      if (!fire.length) break;
      const deact = new Set(), act = new Set();
      for (const t of fire) { t.from.forEach((id) => deact.add(id)); t.to.forEach((id) => act.add(id)); this.fired.add(t.id); }
      for (const id of deact) if (!act.has(id)) this.runActs(this.P.stepById.get(id), 'D');
      for (const id of deact) this.active.delete(id);
      for (const id of act) { this.active.add(id); this.since.set(id, this.now); this.runActs(this.P.stepById.get(id), 'A'); }
      for (const t of fire) this.log.push({ t: this.now, text: `Transition ${t.src.cond || ''} → ${t.to.map((id) => this.P.stepById.get(id).n).join(', ')}` });
      this.applyForcing();
    }
    for (const id of this.active) this.runActs(this.P.stepById.get(id), 'E');
    this.outputs();
    this.remember();
    if (this.log.length > 300) this.log.splice(0, this.log.length - 300);
  }
  outputs() {
    for (const v of this.contVars) this.vars.set(v, 0);
    for (const id of this.active) {
      const s = this.P.stepById.get(id);
      for (const a of s.acts) {
        if (a.k !== 'N' || !a.v) continue;
        let ok = true;
        if (a.cond && a.cond.trim()) { const r = tryCond(a.cond); ok = r.ast ? !!this.ev(r.ast, false) : false; }
        if (ok) this.vars.set(a.v.trim(), 1);
      }
    }
  }
  /** Zustand einer Transition für die Anzeige */
  transState(t) {
    const enabled = t.from.length && t.from.every((id) => this.active.has(id));
    let val = false; try { val = t.ast ? !!this.ev(t.ast, false) : false; } catch (e) { /* */ }
    return { enabled, val };
  }
  stepTime(id) { return this.active.has(id) ? this.now - (this.since.get(id) || 0) : null; }
}

// ================================================================ Prüfung
export function checkProgram(graphs, vars) {
  const P = compile(graphs);
  const out = P.errors.map((e) => ({ ...e }));
  const known = new Set((vars || []).map((v) => v.name));
  const stepNs = new Map();
  for (const s of P.steps) {
    if (stepNs.has(s.n)) out.push({ id: s.id, level: 'err', text: `Schrittnummer ${s.n} kommt mehrfach vor` });
    stepNs.set(s.n, s);
  }
  graphs.forEach((g, gi) => {
    const st = P.steps.filter((s) => s.g === gi);
    if (st.length && !st.some((s) => s.init)) out.push({ id: st[0].id, level: 'warn', text: `${g.name}: kein Initialschritt – der Ablauf startet nie (außer per Zwangssteuerung)` });
  });
  const incoming = new Set(P.trans.flatMap((t) => t.to));
  for (const s of P.steps) if (!s.init && !incoming.has(s.id)) out.push({ id: s.id, level: 'warn', text: `Schritt ${s.n} wird nie erreicht` });
  const unknown = new Map();
  const useVar = (n, id) => {
    if (/^X/.test(n) && stepNs.has(n.slice(1))) return;
    if (!known.has(n) && !unknown.has(n)) unknown.set(n, id);
  };
  for (const t of P.trans) {
    if (!t.ast) continue;
    varsOf(t.ast).forEach((n) => useVar(n, t.id));
  }
  const contV = new Map(), storeV = new Map();
  for (const s of P.steps) for (const a of s.acts) {
    if (a.k === 'N') {
      if (!a.v || !a.v.trim()) { out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}: Aktion ohne Variable` }); continue; }
      useVar(a.v.trim(), s.id); contV.set(a.v.trim(), s);
      if (a.cond && a.cond.trim()) { const r = tryCond(a.cond); if (r.err) out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}, Zuweisungsbedingung: ${r.err}` }); else varsOf(r.ast).forEach((n) => useVar(n, s.id)); }
    } else if (a.k === 'A' || a.k === 'D' || a.k === 'E') {
      const r = tryAssign(a.v);
      if (r.err) { out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}, Aktion „${a.v}“: ${r.err}` }); continue; }
      useVar(r.a.lhs, s.id); varsOf(r.a.rhs).forEach((n) => useVar(n, s.id)); storeV.set(r.a.lhs, s);
      if (a.k === 'E') { const e = tryCond(a.ev); if (e.err) out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}, Ereignis: ${e.err}` }); else { varsOf(e.ast).forEach((n) => useVar(n, s.id)); if (!JSON.stringify(e.ast).match(/"op":"(re|fe)"/)) out.push({ id: s.id, level: 'warn', text: `Schritt ${s.n}: Ereignis ohne Flanke (↑ oder ↓) – wirkt dann in jedem Zyklus` }); } }
    } else if (a.k === 'F') {
      try { const f = parseForce(a.v); if (!graphs.some((g) => g.name === f.g)) out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}: Teil-GRAFCET ${f.g} gibt es nicht` }); } catch (e) { out.push({ id: s.id, level: 'err', text: `Schritt ${s.n}: ${e.message}` }); }
    }
  }
  for (const [n, s] of contV) if (storeV.has(n)) out.push({ id: s.id, level: 'warn', text: `${n} wird sowohl kontinuierlich als auch speichernd zugewiesen – nach DIN EN 60848 vermeiden` });
  // ODER-Verzweigungen: schließen sich die Bedingungen gegenseitig aus?
  graphs.forEach((g) => walk(g.seq, (it) => {
    if (it.t !== 'OR') return;
    const first = it.br.map((b) => b[0]).filter((x) => x && x.t === 'T');
    for (let i = 0; i < first.length; i++) for (let j = i + 1; j < first.length; j++) {
      const a = tryCond(first[i].cond).ast, b = tryCond(first[j].cond).ast;
      if (a && b && canBothBeTrue(a, b)) out.push({ id: first[j].id, level: 'warn', text: `ODER-Verzweigung: „${condText(first[i].cond)}“ und „${condText(first[j].cond)}“ können gleichzeitig wahr sein – Bedingungen gegenseitig verriegeln` });
    }
  }));
  for (const [n, id] of unknown) out.push({ id, level: 'info', text: `${n} steht nicht in der Zuordnungstabelle`, fix: 'vars', name: n });
  return out;
}

/** Brute-Force: können zwei Bedingungen gleichzeitig wahr sein? (Zeiten/Flanken als freie Variablen) */
function canBothBeTrue(a, b) {
  const atoms = new Map();
  const nums = new Map(); // Zahlenvariable → Kandidatenwerte
  const key = (x) => JSON.stringify(x);
  const collect = (x) => {
    if (x.op === 'cmp') {
      for (const [v, c] of [[x.l, x.r], [x.r, x.l]]) if (v.op === 'var') { if (!nums.has(v.n)) nums.set(v.n, new Set([0])); if (c.op === 'num') [c.v - 1, c.v, c.v + 1].forEach((q) => nums.get(v.n).add(q)); }
      return;
    }
    if (['var', 're', 'fe', 'ton', 'tof', 'tt'].includes(x.op)) { atoms.set(key(x), x); return; }
    if (x.op === 'num') return;
    if (x.op === 'not') collect(x.a); else x.a.forEach(collect);
  };
  collect(a); collect(b);
  const list = [...atoms.keys()].filter((k) => !nums.has(atoms.get(k).n));
  const numL = [...nums.entries()].map(([n, set]) => [n, [...set]]);
  let combos = 1 << list.length;
  for (const [, vals] of numL) combos *= vals.length;
  if (combos > 20000) return false;
  const val = (x, env, nenv) => (x.op === 'num' ? x.v : nenv.has(x.n) ? nenv.get(x.n) : env.get(key(x)) ? 1 : 0);
  const evalB = (x, env, nenv) => {
    switch (x.op) {
      case 'num': return !!x.v;
      case 'not': return !evalB(x.a, env, nenv);
      case 'and': return x.a.every((y) => evalB(y, env, nenv));
      case 'or': return x.a.some((y) => evalB(y, env, nenv));
      case 'cmp': { const l = val(x.l, env, nenv), r = val(x.r, env, nenv); return { '=': l === r, '≠': l !== r, '<': l < r, '>': l > r, '≤': l <= r, '≥': l >= r }[x.o]; }
      case 'var': if (nenv.has(x.n)) return !!nenv.get(x.n); return !!env.get(key(x));
      default: return !!env.get(key(x));
    }
  };
  const numCombos = [new Map()];
  for (const [n, vals] of numL) { const nx = []; for (const m of numCombos) for (const v of vals) nx.push(new Map([...m, [n, v]])); numCombos.splice(0, numCombos.length, ...nx); }
  for (const nenv of numCombos) for (let m = 0; m < 1 << list.length; m++) {
    const env = new Map(list.map((k, i) => [k, !!(m & (1 << i))]));
    if (evalB(a, env, nenv) && evalB(b, env, nenv)) return true;
  }
  return false;
}

// ================================================================ Variablen raten (Zuordnungstabelle)
export function guessVar(name) {
  const n = name.replace(/^-/, '').replace(/^\d+/, '');
  const L = n[0] ? n[0].toUpperCase() : '';
  if (/^(C|Z|CNT|ZAE)/i.test(n)) return { kind: 'cnt', dt: 'INT', c: 'Zähler' };
  if (L === 'S') return { kind: 'in', dt: 'BOOL', btn: true, c: 'Taster/Schalter' };
  if (L === 'B') return { kind: 'in', dt: 'BOOL', c: 'Sensor/Endlage' };
  if (L === 'F') return { kind: 'in', dt: 'BOOL', nc: true, c: 'Schutzeinrichtung' };
  if (L === 'Q' || L === 'K') return { kind: 'out', dt: 'BOOL', c: 'Schütz/Relais' };
  if (L === 'Y' || L === 'M') return { kind: 'out', dt: 'BOOL', c: L === 'Y' || /^\d/.test(name) ? 'Ventil(spule)' : 'Motor' };
  if (L === 'H' || L === 'P') return { kind: 'out', dt: 'BOOL', c: 'Meldeleuchte' };
  if (L === 'E') return { kind: 'out', dt: 'BOOL', c: 'Heizung' };
  return { kind: 'mem', dt: 'BOOL', c: '' };
}
export function autoAddr(vars, style = 'de') {
  const cnt = { in: 0, out: 0, mem: 0, cnt: 0 };
  const P = style === 'iec' ? { in: '%I', out: '%Q', mem: '%M', cnt: '%MW' } : { in: 'E', out: 'A', mem: 'M', cnt: 'MW' };
  for (const v of vars) {
    const i = cnt[v.kind]++;
    if (v.kind === 'cnt') v.addr = `${P.cnt}${10 + i * 2}`;
    else v.addr = `${P[v.kind]}${style === 'iec' ? '' : ' '}${Math.floor(i / 8) + (v.kind === 'mem' ? 10 : 0)}.${i % 8}`;
  }
}

// ================================================================ Zeichnen
// Stift-Schnittstelle: Canvas oder SVG
export class CanvasPen {
  constructor(ctx, theme) { this.c = ctx; this.th = theme; }
  font(sz, w = 400, it = false) { this.c.font = `${it ? 'italic ' : ''}${w} ${sz}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`; }
  measure(s, sz, w = 400) { this.font(sz, w); return this.c.measureText(s).width; }
  line(pts, col, lw = 1.4, dash) { const c = this.c; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash || []); c.stroke(); c.setLineDash([]); }
  rect(x, y, w, h, fill, stroke, lw = 1.4, r = 0) { const c = this.c; c.beginPath(); if (r && c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } }
  circle(x, y, r, fill, stroke, lw = 1.4) { const c = this.c; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } }
  poly(pts, fill) { const c = this.c; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = fill; c.fill(); }
  text(x, y, s, sz, col, align = 'left', w = 400, it = false) { const c = this.c; this.font(sz, w, it); c.fillStyle = col; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y); }
}
export class SvgPen {
  constructor(measureCtx) { this.out = []; this.m = measureCtx; }
  esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  measure(s, sz, w = 400) { this.m.font = `${w} ${sz}px Arial, sans-serif`; return this.m.measureText(s).width; }
  line(pts, col, lw = 1.4, dash) { const d = []; for (let i = 0; i < pts.length; i += 2) d.push(`${i ? 'L' : 'M'}${pts[i].toFixed(1)} ${pts[i + 1].toFixed(1)}`); this.out.push(`<path d="${d.join('')}" fill="none" stroke="${col}" stroke-width="${lw}"${dash ? ` stroke-dasharray="${dash.join(' ')}"` : ''}/>`); }
  rect(x, y, w, h, fill, stroke, lw = 1.4, r = 0) { this.out.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"${r ? ` rx="${r}"` : ''} fill="${fill || 'none'}"${stroke ? ` stroke="${stroke}" stroke-width="${lw}"` : ''}/>`); }
  circle(x, y, r, fill, stroke, lw = 1.4) { this.out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill || 'none'}"${stroke ? ` stroke="${stroke}" stroke-width="${lw}"` : ''}/>`); }
  poly(pts, fill) { const p = []; for (let i = 0; i < pts.length; i += 2) p.push(`${pts[i].toFixed(1)},${pts[i + 1].toFixed(1)}`); this.out.push(`<polygon points="${p.join(' ')}" fill="${fill}"/>`); }
  text(x, y, s, sz, col, align = 'left', w = 400, it = false) { this.out.push(`<text x="${x.toFixed(1)}" y="${(y + sz * 0.35).toFixed(1)}" font-size="${sz}" font-family="Arial, sans-serif" fill="${col}" text-anchor="${align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'}"${w > 400 ? ` font-weight="${w}"` : ''}${it ? ' font-style="italic"' : ''}>${this.esc(s)}</text>`); }
}

const SB = 34; // Schrittgröße
const GAPV = 16; // Linie zwischen Schritt und Transition
const FS = 12.5; // Schriftgröße
export const THEME_LIGHT = { line: '#1d1d24', text: '#1d1d24', sub: '#6b6b76', paper: '#ffffff', sel: '#6a5cff', act: '#18a058', actFill: 'rgba(24,160,88,.14)', ok: '#18a058', en: '#d97706', err: '#e5484d', grid: 'rgba(20,20,30,.05)', box: '#ffffff' };
export const THEME_DARK = { line: '#e8e8ee', text: '#f0f0f4', sub: '#9d9da8', paper: '#1b1b20', sel: '#8b7dff', act: '#3ddc84', actFill: 'rgba(61,220,132,.16)', ok: '#3ddc84', en: '#f5a524', err: '#ff6b70', grid: 'rgba(255,255,255,.04)', box: '#1b1b20' };

/** Text mit Überstrichen (Negation) zeichnen; gibt Breite zurück */
function drawSegs(pen, x, y, sg, col, sz = FS, measureOnly = false) {
  let cx = x;
  const pos = [];
  for (const s of sg) { const w = pen.measure(s.s, sz); pos.push([cx, w, s.ol]); if (!measureOnly) pen.text(cx, y, s.s, sz, col); cx += w; }
  if (!measureOnly) {
    const maxOl = Math.max(0, ...sg.map((s) => s.ol));
    for (let k = 1; k <= maxOl; k++) {
      let run = null;
      const flush = () => { if (run) { pen.line([run[0] + 0.5, y - sz * 0.62 - (k - 1) * 2.6, run[1] - 0.5, y - sz * 0.62 - (k - 1) * 2.6], col, 1.1); run = null; } };
      for (const [px, w, ol] of pos) {
        if (ol >= k) { if (run) run[1] = px + w; else run = [px, px + w]; } else flush();
      }
      flush();
    }
  }
  return cx - x;
}
function condSegs(src) {
  const r = tryCond(src);
  if (r.ast && r.ast.op === 'num' && r.ast.v === 1) return { sg: [{ s: '=1', ol: 0 }] };
  return r.ast ? { sg: segs(r.ast) } : { sg: [{ s: String(src || '').trim() || '? Bedingung', ol: 0 }], err: r.err };
}
const olH = (sg) => Math.max(0, ...sg.map((s) => s.ol)) * 2.6;

function actionLabel(a) {
  if (a.k === 'N') return { main: a.v || '?', cond: a.cond && a.cond.trim() ? a.cond : '' };
  if (a.k === 'E') return { main: a.v || '?', cond: a.ev || '' };
  return { main: a.v || '?', cond: '' };
}

/** Layout berechnen: gibt Knoten mit Koordinaten zurück. opt: { comments } */
export function layoutGraph(g, pen, opt = {}) {
  const showC = opt.comments !== false;
  const nodes = []; // {id, kind, x, y, w, h, ...}
  const lines = []; // [pts...]
  const dbl = []; // Doppellinien (parallel) {x1,x2,y}
  const jumps = []; // {from:{x,y}, to:id, id}
  const stepPos = new Map();
  // Maße messen
  const measureActs = (st) => {
    const rows = [];
    let row = [], rw = 0;
    for (const a of st.acts || []) {
      const L = actionLabel(a);
      const msg = a.k === 'N' || a.k === 'A' || a.k === 'D' || a.k === 'E' || a.k === 'F' ? [{ s: L.main, ol: 0 }] : [{ s: L.main, ol: 0 }];
      const w = Math.max(38, pen.measure(L.main, FS, a.k === 'F' ? 600 : 400) + 18 + (a.k === 'A' || a.k === 'D' || a.k === 'E' ? 10 : 0));
      const cs = L.cond ? condSegs(L.cond).sg : null;
      const cw = cs ? drawSegs(pen, 0, 0, cs, '#000', FS - 1.5, true) + 14 : 0;
      const bw = Math.max(w, cw);
      if (row.length && (rw + bw > 380 || row.length >= 4)) { rows.push(row); row = []; rw = 0; }
      row.push({ a, w: bw, L, cs }); rw += bw;
    }
    if (row.length) rows.push(row);
    const condH = rows.map((r) => (r.some((x) => x.L.cond) ? 17 + olH(r.flatMap((x) => x.cs || [])) : 0));
    const w = rows.length ? 16 + Math.max(...rows.map((r) => r.reduce((q, x) => q + x.w, 0))) : 0;
    const below = rows.length ? 13 + rows.slice(1).reduce((q, r, i) => q + 6 + condH[i + 1] + 26, 0) : 0;
    const topPad = condH[0] ? Math.max(0, condH[0] - (SB / 2 - 13)) + 2 : 0;
    const h = topPad + Math.max(SB, SB / 2 + below);
    return { rows, condH, w, h, topPad };
  };
  const cmtW = (s) => (showC && s ? Math.min(150, pen.measure(`„${s}“`, FS - 1.5)) + 10 : 0);

  // Folge messen (rekursiv) → {L, R, h, place(x, y)}
  const measure = (seq) => {
    const parts = seq.map((it) => {
      if (it.t === 'S') {
        const A = measureActs(it);
        const h = Math.max(SB, A.h);
        return { it, L: SB / 2 + cmtW(it.c), R: SB / 2 + A.w, h, A };
      }
      if (it.t === 'T') {
        const C = condSegs(it.cond);
        const cw = drawSegs(pen, 0, 0, C.sg, '#000', FS, true);
        C.w = cw; C.box = condStyle.box;
        return { it, L: 12 + cmtW(it.c), R: 18 + cw + (C.box ? 14 : 6), h: GAPV * 2 + 2, C };
      }
      if (it.t === 'J') return { it, L: 10, R: 30, h: 22 };
      if (it.t === 'OR' || it.t === 'AND') {
        const subs = it.br.map(measure);
        const gap = 26;
        let x = 0; const offs = [];
        subs.forEach((s, i) => { if (i) x += subs[i - 1].R + gap + s.L; offs.push(x); });
        const h = Math.max(...subs.map((s) => s.h)) + (it.t === 'AND' ? 16 : 14) * 2;
        return { it, subs, offs, L: subs[0].L, R: offs[offs.length - 1] + subs[subs.length - 1].R, h };
      }
      return { it, L: 0, R: 0, h: 0 };
    });
    // Abstand zwischen Elementen (kurze Linie)
    const h = parts.reduce((s, p) => s + p.h, 0);
    return { parts, L: Math.max(0, ...parts.map((p) => p.L)), R: Math.max(0, ...parts.map((p) => p.R)), h };
  };

  const place = (M, x, y) => {
    let cy = y;
    M.parts.forEach((p, idx) => {
      const it = p.it;
      if (it.t === 'S') {
        const sy = cy + p.A.topPad;
        if (sy > cy) lines.push([x, cy, x, sy]);
        nodes.push({ id: it.id, kind: 'S', x: x - SB / 2, y: sy, w: SB, h: SB, it });
        stepPos.set(it.id, { x, y: sy });
        if (cy + p.h > sy + SB) lines.push([x, sy + SB, x, cy + p.h]);
        if (showC && it.c) nodes.push({ id: it.id, kind: 'SC', x: x - SB / 2 - 8, y: sy + SB / 2, it, text: it.c });
        if (p.A.rows.length) {
          const ax = x + SB / 2 + 16;
          let by = sy + SB / 2 - 13, prevBot = 0;
          p.A.rows.forEach((row, ri) => {
            if (ri === 0) lines.push([x + SB / 2, sy + SB / 2, ax, sy + SB / 2]);
            else { by = prevBot + 6 + p.A.condH[ri]; lines.push([ax - 8, sy + SB / 2, ax - 8, by + 13, ax, by + 13]); }
            let bx = ax;
            for (const cell of row) {
              nodes.push({ id: cell.a.id, kind: 'A', step: it.id, x: bx, y: by, w: cell.w, h: 26, a: cell.a, L: cell.L, cs: cell.cs, it });
              bx += cell.w;
            }
            prevBot = by + 26;
          });
        }
        cy += p.h;
      } else if (it.t === 'T') {
        const ty = cy + GAPV + 1;
        lines.push([x, cy, x, cy + p.h]);
        nodes.push({ id: it.id, kind: 'T', x: x - 12, y: ty - 3, w: 24, h: 6, cx: x, cy: ty, it, C: p.C });
        if (showC && it.c) nodes.push({ id: it.id, kind: 'TC', x: x - 16, y: ty, it, text: it.c });
        cy += p.h;
      } else if (it.t === 'J') {
        lines.push([x, cy, x, cy + 6]);
        jumps.push({ id: it.id, x, y: cy + 6, to: it.to, it });
        cy += p.h;
      } else if (it.t === 'OR' || it.t === 'AND') {
        const par = it.t === 'AND';
        const x0 = x, x1 = x + p.offs[p.offs.length - 1];
        const top = cy + (par ? 8 : 6);
        const bot = cy + p.h - (par ? 8 : 6);
        if (par) { dbl.push({ x1: x0 - 14, x2: x1 + 14, y: top }); }
        else lines.push([x0, top, x1, top]);
        lines.push([x, cy, x, top]);
        const innerTop = top + (par ? 8 : 8);
        let anyConv = false;
        p.subs.forEach((s, i) => {
          const bx = x + p.offs[i];
          lines.push([bx, top + (par ? 3 : 0), bx, innerTop]);
          place(s, bx, innerTop);
          const end = innerTop + s.h;
          const last = it.br[i][it.br[i].length - 1];
          if (!last || last.t !== 'J') { lines.push([bx, end, bx, bot - (par ? 3 : 0)]); anyConv = true; }
        });
        // Zusammenführung nur, wenn mindestens ein Zweig zurückkommt
        const conv = it.br.map((b, i) => (b.length && b[b.length - 1].t === 'J' ? null : x + p.offs[i])).filter((v) => v != null);
        if (anyConv) {
          if (par) dbl.push({ x1: Math.min(...conv) - 14, x2: Math.max(...conv) + 14, y: bot });
          else if (conv.length > 1) lines.push([Math.min(...conv), bot, Math.max(...conv), bot]);
          if (idx < M.parts.length - 1) {
            const cx0 = conv.includes(x) ? x : conv[0];
            lines.push([cx0, bot, cx0, cy + p.h]);
            if (cx0 !== x) lines.push([cx0, cy + p.h, x, cy + p.h]);
          }
        }
        cy += p.h;
      }
    });
    return cy;
  };
  const M = measure(g.seq);
  const head = opt.head ? 34 : 14;
  const left = M.L + 30;
  const endY = place(M, left, head + 16);
  // Linie oberhalb des ersten Schritts (für Rücksprünge)
  let w = left + M.R + 20, h = endY + 18;
  // Sprünge: als Linie (links herum) oder als Verweis
  const jLanes = [];
  const leftmost = (id) => { const f = find(g.seq, id); if (!f) return false; let c = f.ctx; while (c && c.owner) { if (c.br !== 0) return false; c = c.parent; } return true; };
  jumps.forEach((j) => {
    const tgt = stepPos.get(j.to);
    const tStep = tgt && find(g.seq, j.to);
    const canLine = tgt && leftmost(j.id) && leftmost(j.to) && opt.jumpLines !== false;
    if (tgt && !canLine && opt.jumpLines !== false) {
      // Sprung aus/in einer Verzweigung: als Linie rechts herum
      j.rline = { lane: 0, ty: tgt.y - 9, tx: tgt.x };
    } else if (canLine) {
      const lane = jLanes.length;
      jLanes.push(j);
      const lx = 14 + 0; // wird unten nach links verschoben
      j.line = { lane, lx, sy: j.y, ty: tgt.y - 9, tx: tgt.x, isFirst: tStep && tStep.arr === g.seq && tStep.i === 0 };
    } else j.ref = tgt ? (tStep ? tStep.it.n : '?') : '?';
  });
  // Platz links für Sprunglinien schaffen
  const shift = jLanes.length ? jLanes.length * 12 + 6 : 0;
  if (shift) {
    for (const n of nodes) { n.x += shift; if (n.cx != null) n.cx += shift; }
    for (const l of lines) for (let i = 0; i < l.length; i += 2) l[i] += shift;
    for (const d of dbl) { d.x1 += shift; d.x2 += shift; }
    for (const j of jumps) { j.x += shift; if (j.line) j.line.tx += shift; if (j.rline) j.rline.tx += shift; }
    for (const [k, v] of stepPos) stepPos.set(k, { x: v.x + shift, y: v.y });
    w += shift;
  }
  // rechte Sprunglinien: Bahnen rechts neben dem Plan
  const rj = jumps.filter((j) => j.rline);
  rj.forEach((j, k) => {
    const R = j.rline;
    const rx = w - 6 + k * 12;
    R.pts = [j.x, j.y - 6, j.x, j.y + 4, rx, j.y + 4, rx, R.ty, R.tx, R.ty, R.tx, R.ty + 9];
    j.line = R;
    h = Math.max(h, j.y + 14);
  });
  if (rj.length) w += rj.length * 12 + 8;
  jumps.forEach((j) => {
    if (!j.line || j.rline) return;
    const L = j.line;
    const lx = left + shift - M.L - 6 - L.lane * 12 - 8;
    L.pts = [j.x, j.y - 6, j.x, j.y + 4, lx, j.y + 4, lx, L.ty, L.tx, L.ty, L.tx, L.ty + 9];
    h = Math.max(h, j.y + 14);
  });
  return { nodes, lines, dbl, jumps, w, h, stepPos };
}

/** Teil-GRAFCET zeichnen. st: Simulationszustand (optional), sel: gewählte id */
export function drawGraph(pen, g, L, th, opt = {}) {
  const { sim, sel, issues } = opt;
  const errIds = new Set((issues || []).filter((i) => i.level === 'err').map((i) => i.id));
  const col = th.line;
  if (opt.head) {
    pen.text(10, 16, `${g.name}${g.title ? ' – ' + g.title : ''}`, 13.5, th.text, 'left', 650);
  }
  for (const l of L.lines) pen.line(l, col, 1.4);
  for (const d of L.dbl) { pen.line([d.x1, d.y - 1.8, d.x2, d.y - 1.8], col, 1.3); pen.line([d.x1, d.y + 1.8, d.x2, d.y + 1.8], col, 1.3); }
  // Sprünge
  for (const j of L.jumps) {
    const on = sel === j.id;
    const c2 = on ? th.sel : col;
    if (j.line) {
      const p = j.line.pts;
      pen.line(p, c2, on ? 2 : 1.4);
      // Pfeil auf dem aufwärts laufenden Stück (DIN: Pfeil, wenn die Wirkrichtung nach oben geht)
      const ax = p[6], ay1 = p[5], ay2 = p[7];
      const my = (ay1 + ay2) / 2, up = ay2 < ay1;
      pen.poly(up ? [ax, my - 5, ax - 4, my + 3, ax + 4, my + 3] : [ax, my + 5, ax - 4, my - 3, ax + 4, my - 3], c2);
      pen.poly([p[10], p[11], p[10] - 3.5, p[11] - 6, p[10] + 3.5, p[11] - 6], c2);
    } else {
      pen.line([j.x, j.y - 6, j.x, j.y + 6], c2, on ? 2 : 1.4);
      pen.poly([j.x, j.y + 11, j.x - 4.5, j.y + 4, j.x + 4.5, j.y + 4], c2);
      pen.text(j.x + 8, j.y + 6, String(j.ref), FS, c2, 'left', 600);
    }
  }
  for (const n of L.nodes) {
    if (n.kind === 'S') {
      const act = sim && sim.active.has(n.id);
      const on = sel === n.id;
      const c2 = errIds.has(n.id) ? th.err : on ? th.sel : col;
      pen.rect(n.x, n.y, n.w, n.h, act ? th.actFill : th.box, c2, on ? 2.2 : 1.5);
      if (n.it.init) pen.rect(n.x + 3.5, n.y + 3.5, n.w - 7, n.h - 7, null, c2, 1.3);
      pen.text(n.x + n.w / 2, n.y + n.h / 2 + (act ? -3 : 0), String(n.it.n), 13.5, th.text, 'center', 650);
      if (act) {
        pen.circle(n.x + n.w / 2, n.y + n.h - 7, 3.2, th.act);
        const t = sim.stepTime(n.id);
        if (t != null && t > 0.05) pen.text(n.x + n.w + 4, n.y + n.h - 4, `${t.toFixed(1).replace('.', ',')} s`, 10, th.act, 'left', 650);
      }
    } else if (n.kind === 'T') {
      const on = sel === n.id;
      let c2 = errIds.has(n.id) ? th.err : on ? th.sel : col;
      if (sim) {
        const tr = sim.P.trans.find((t) => t.id === n.id);
        if (tr) { const s = sim.transState(tr); if (s.enabled && s.val) c2 = th.ok; else if (s.enabled) c2 = th.en; }
      }
      pen.rect(n.x, n.cy - 1.6, n.w, 3.2, c2);
      if (on) pen.rect(n.x - 4, n.cy - 7, n.w + 8, 14, null, th.sel, 1.2, 4);
      if (n.C.box) {
        const oh = olH(n.C.sg), bx = n.cx + 18;
        pen.line([n.x + n.w, n.cy, bx, n.cy], c2, 1.2);
        pen.rect(bx, n.cy - 10 - oh, n.C.w + 12, 19 + oh, th.box, sim ? c2 : th.line, 1.2);
        drawSegs(pen, bx + 6, n.cy, n.C.sg, n.C.err ? th.err : sim ? c2 : th.text);
      } else drawSegs(pen, n.cx + 18, n.cy, n.C.sg, n.C.err ? th.err : sim ? c2 : th.text);
    } else if (n.kind === 'A') {
      const on = sel === n.a.id || sel === n.step;
      const a = n.a;
      const actv = sim && sim.active.has(n.step);
      const c2 = on && sel === n.a.id ? th.sel : col;
      pen.rect(n.x, n.y, n.w, n.h, actv && a.k === 'N' && sim.get((a.v || '').trim()) ? th.actFill : th.box, c2, sel === n.a.id ? 2 : 1.3);
      if (a.k === 'F') { pen.line([n.x + 3, n.y, n.x + 3, n.y + n.h], c2, 1); pen.line([n.x + n.w - 3, n.y, n.x + n.w - 3, n.y + n.h], c2, 1); }
      const tx = n.x + (a.k === 'A' || a.k === 'D' || a.k === 'E' ? 14 : 9);
      pen.text(tx, n.y + n.h / 2, n.L.main, FS, a.k === 'T' ? th.sub : th.text, 'left', a.k === 'F' ? 600 : 400, a.k === 'T');
      // Speichernd: Pfeil (↑ bei Aktivierung, ↓ bei Deaktivierung), Fähnchen bei Ereignis
      if (a.k === 'A' || a.k === 'D') {
        const ax = n.x + 6;
        if (a.k === 'A') { pen.line([ax, n.y + n.h - 5, ax, n.y + 9], c2, 1.3); pen.poly([ax, n.y + 4, ax - 3, n.y + 10, ax + 3, n.y + 10], c2); }
        else { pen.line([ax, n.y + 5, ax, n.y + n.h - 9], c2, 1.3); pen.poly([ax, n.y + n.h - 4, ax - 3, n.y + n.h - 10, ax + 3, n.y + n.h - 10], c2); }
      }
      if (a.k === 'E') { const ax = n.x + 6; pen.line([ax, n.y + n.h - 5, ax, n.y + 5], c2, 1.2); pen.poly([ax, n.y + 5, ax + 5, n.y + 8, ax, n.y + 11], c2); }
      if (n.L.cond) {
        const cx = n.x + 10;
        pen.line([cx, n.y, cx, n.y - 9], c2, 1.2);
        drawSegs(pen, cx + 5, n.y - 9, n.cs, a.k === 'E' ? th.text : th.text, FS - 1.5);
      }
    } else if (n.kind === 'SC' || n.kind === 'TC') {
      let s = `„${n.text}“`;
      while (s.length > 4 && pen.measure(s, FS - 1.5) > 150) s = s.slice(0, -2) + '“';
      if (s !== `„${n.text}“`) s = s.slice(0, -1) + '…“';
      pen.text(n.x, n.y, s, FS - 1.5, th.sub, 'right', 400, true);
    }
  }
}

/** Trefferprüfung im Plan */
export function hitTest(L, x, y) {
  for (const n of L.nodes) if (n.kind === 'A' && x >= n.x && x <= n.x + n.w && y >= n.y - (n.L.cond ? 12 : 0) && y <= n.y + n.h) return { id: n.a.id, kind: 'A', step: n.step };
  for (const n of L.nodes) if (n.kind === 'S' && x >= n.x - 4 && x <= n.x + n.w + 4 && y >= n.y - 4 && y <= n.y + n.h + 4) return { id: n.id, kind: 'S' };
  for (const n of L.nodes) if (n.kind === 'T' && x >= n.x - 8 && x <= n.cx + 30 + Math.max(30, n.C.w || 0) && Math.abs(y - n.cy) <= 11) return { id: n.id, kind: 'T' };
  for (const n of L.nodes) if ((n.kind === 'SC' || n.kind === 'TC') && x <= n.x + 4 && x >= n.x - 150 && Math.abs(y - n.y) <= 9) return { id: n.id, kind: n.kind === 'SC' ? 'S' : 'T' };
  for (const j of L.jumps) if (Math.abs(x - j.x) <= 12 && y >= j.y - 8 && y <= j.y + 14) return { id: j.id, kind: 'J' };
  return null;
}

// ================================================================ Strukturierter Text (IEC 61131-3)
export function toST(graphs, vars, title = 'GRAFCET') {
  const P = compile(graphs);
  const X = (s) => `X${String(s.n).replace(/[^A-Za-z0-9_]/g, '_')}`;
  const nm = (n) => (/^X/.test(n) && P.steps.some((s) => 'X' + s.n === n) ? X(P.steps.find((s) => 'X' + s.n === n)) : n.replace(/^-/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1'));
  const fbs = [];
  let tn = 0, en = 0;
  const pre = [];
  const st = (ast) => {
    switch (ast.op) {
      case 'var': return nm(ast.n);
      case 'num': return ast.v === 1 ? 'TRUE' : ast.v === 0 ? 'FALSE' : String(ast.v);
      case 'not': return `NOT ${['var', 'num'].includes(ast.a.op) ? st(ast.a) : `(${st(ast.a)})`}`;
      case 'and': return ast.a.map((x) => (x.op === 'or' ? `(${st(x)})` : st(x))).join(' AND ');
      case 'or': return ast.a.map(st).join(' OR ');
      case 're': case 'fe': { const n = `${ast.op === 're' ? 'R_TRIG' : 'F_TRIG'}_${++en}`; fbs.push(`${n} : ${ast.op === 're' ? 'R_TRIG' : 'F_TRIG'};`); pre.push(`${n}(CLK := ${st(ast.a)});`); return `${n}.Q`; }
      case 'ton': { const n = `TON_${++tn}`; fbs.push(`${n} : TON;`); pre.push(`${n}(IN := ${st(ast.a)}, PT := T#${fmtT(ast.t)});`); return `${n}.Q`; }
      case 'tof': { const n = `TOF_${++tn}`; fbs.push(`${n} : TOF;`); pre.push(`${n}(IN := ${st(ast.a)}, PT := T#${fmtT(ast.t)});`); return `${n}.Q`; }
      case 'tt': { const a = `TON_${++tn}`, b = `TOF_${++tn}`; fbs.push(`${a} : TON;`, `${b} : TOF;`); pre.push(`${a}(IN := ${st(ast.a)}, PT := T#${fmtT(ast.t1)});`, `${b}(IN := ${a}.Q, PT := T#${fmtT(ast.t2)});`); return `${b}.Q`; }
      case 'cmp': return `(${st(ast.l)} ${{ '=': '=', '≠': '<>', '<': '<', '>': '>', '≤': '<=', '≥': '>=' }[ast.o]} ${st(ast.r)})`;
      default: return 'FALSE';
    }
  };
  const ar = (a) => {
    switch (a.op) { case 'num': return String(a.v); case 'var': return nm(a.n); case 'neg': return `-${ar(a.a)}`; case 'not': return `NOT ${ar(a.a)}`; case '+': return `${ar(a.a)} + ${ar(a.b)}`; case '-': return `${ar(a.a)} - ${ar(a.b)}`; case 'mul': return `${ar(a.a)} * ${ar(a.b)}`; case 'div': return `${ar(a.a)} / ${ar(a.b)}`; default: return '0'; }
  };
  const assign = (src) => { const r = tryAssign(src); if (!r.a) return `// ${src}`; const lhs = nm(r.a.lhs); const def = (vars || []).find((v) => v.name === r.a.lhs); const rhs = ar(r.a.rhs); const bool = !def || def.dt !== 'INT'; return `${lhs} := ${bool && /^[01]$/.test(rhs) ? (rhs === '1' ? 'TRUE' : 'FALSE') : rhs};`; };
  const tCode = P.trans.map((t, i) => ({ t, name: `T${i + 1}`, expr: t.ast ? st(t.ast) : 'FALSE' }));
  const lines = [];
  lines.push(`(* ${title} – GRAFCET nach DIN EN 60848, umgesetzt in Strukturierten Text (IEC 61131-3) *)`);
  lines.push('(* erzeugt mit FingerNote – vor dem Einsatz an der Anlage prüfen *)', '');
  lines.push('VAR');
  for (const s of P.steps) lines.push(`  ${X(s)} : BOOL;${s.src.c ? ` (* ${s.src.c} *)` : ''}`);
  for (const t of tCode) lines.push(`  ${t.name} : BOOL; (* ${condText(t.t.cond)} *)`);
  lines.push('  Init : BOOL;');
  const body = [];
  body.push('(* Initialsituation *)', 'IF NOT Init THEN');
  for (const s of P.steps.filter((x) => x.init)) {
    body.push(`  ${X(s)} := TRUE;`);
    for (const a of s.acts.filter((x) => x.k === 'A')) body.push(`  ${assign(a.v)}`);
  }
  body.push('  Init := TRUE;', 'END_IF;', '');
  // Zwangssteuerungen
  const force = [];
  for (const s of P.steps) for (const a of s.acts.filter((x) => x.k === 'F')) {
    let f; try { f = parseForce(a.v); } catch (e) { continue; }
    const gi = graphs.findIndex((g) => g.name === f.g);
    if (gi < 0) continue;
    const inG = P.steps.filter((x) => x.g === gi);
    if (f.mode === 'freeze') { force.push({ s, gi, freeze: true }); continue; }
    force.push({ s, gi, code: inG.map((x) => `  ${X(x)} := ${(f.mode === 'init' ? x.init : f.mode === 'list' ? f.steps.includes(x.n) : false) ? 'TRUE' : 'FALSE'};`) });
  }
  body.push('(* Transitionen: Bedingung UND alle vorherigen Schritte aktiv *)');
  const tl = [];
  for (const t of tCode) {
    const fr = force.filter((f) => f.gi === t.t.g);
    const blk = fr.length ? ` AND NOT (${fr.map((f) => X(f.s)).join(' OR ')})` : '';
    tl.push(`${t.name} := ${t.t.from.map((id) => X(P.stepById.get(id))).join(' AND ') || 'FALSE'} AND (${t.expr})${blk};`);
  }
  body.push(...pre.splice(0), ...tl, '');
  body.push('(* Weiterschalten: erst deaktivieren, dann aktivieren (Aktivierung hat Vorrang) *)');
  for (const t of tCode) {
    body.push(`IF ${t.name} THEN`);
    for (const id of t.t.from) {
      const s = P.stepById.get(id);
      body.push(`  ${X(s)} := FALSE;`);
      for (const a of s.acts.filter((x) => x.k === 'D')) body.push(`  ${assign(a.v)}`);
    }
    body.push('END_IF;');
  }
  for (const t of tCode) {
    body.push(`IF ${t.name} THEN`);
    for (const id of t.t.to) {
      const s = P.stepById.get(id);
      body.push(`  ${X(s)} := TRUE;`);
      for (const a of s.acts.filter((x) => x.k === 'A')) body.push(`  ${assign(a.v)}`);
    }
    body.push('END_IF;');
  }
  if (force.length) {
    body.push('', '(* Zwangssteuerungen *)');
    for (const f of force) if (!f.freeze) body.push(`IF ${X(f.s)} THEN`, ...f.code, 'END_IF;');
  }
  const ev = [];
  for (const s of P.steps) for (const a of s.acts.filter((x) => x.k === 'E')) { const r = tryCond(a.ev); if (r.ast) ev.push(`IF ${X(s)} AND (${st(r.ast)}) THEN ${assign(a.v)} END_IF;`); }
  if (ev.length) body.push('', '(* Speichernd bei Ereignis *)', ...pre.splice(0), ...ev);
  pre.length = 0;
  // kontinuierliche Aktionen
  const cont = new Map();
  for (const s of P.steps) for (const a of s.acts.filter((x) => x.k === 'N' && x.v)) {
    let term = X(s);
    if (a.cond && a.cond.trim()) { const r = tryCond(a.cond); if (r.ast) term = `(${X(s)} AND ${st(r.ast)})`; }
    const k = nm(a.v.trim());
    if (!cont.has(k)) cont.set(k, []);
    cont.get(k).push(term);
  }
  if (cont.size) { body.push('', '(* Kontinuierlich wirkende Aktionen (Zuweisung) *)', ...pre.splice(0)); for (const [k, ts] of cont) body.push(`${k} := ${ts.join(' OR ')};`); }
  for (const f of fbs) lines.push(`  ${f}`);
  lines.push('END_VAR', '');
  lines.push('(* Zuordnung (E/A) *)');
  for (const v of vars || []) lines.push(`(*  ${nm(v.name).padEnd(10)} ${String(v.addr || '').padEnd(9)} ${v.dt || 'BOOL'}  ${v.c || ''} *)`);
  lines.push('', ...body);
  return lines.join('\n');
}
function fmtT(sec) { if (sec >= 60 && sec % 60 === 0) return `${sec / 60}M`; if (sec < 1 || sec % 1) return `${Math.round(sec * 1000)}MS`; return `${sec}S`; }

// ================================================================ Beispiele
export function examples() {
  const S = (n, c, acts = [], init = false) => ({ ...newStep(n, init), c, acts: acts.map((a) => ({ ...newAct(a[0], a[1]), cond: a[2] || '', ev: a[3] || '' })) });
  const T = (cond, c = '') => ({ ...newTrans(cond), c });
  const J = (to) => ({ t: 'J', id: 'j' + uid(), to: to.id });
  const V = (name, kind, c, extra = {}) => ({ id: 'v' + uid(), name, addr: '', kind, dt: kind === 'cnt' ? 'INT' : 'BOOL', c, btn: false, nc: false, ...extra });
  const list = [];
  {
    const s0 = S(0, 'Grundstellung', [], true);
    const g = { name: 'G1', title: 'Zylinder aus- und einfahren', seq: [s0, T('S1 * 1B1', 'Start und Zylinder eingefahren'), S(1, 'Zylinder fährt aus', [['N', '1M1']]), T('1B2', 'vorne'), S(2, 'Zylinder fährt ein', [['N', '1M2']]), T('1B1', 'hinten'), J(s0)] };
    list.push({ name: 'Zylinder ein/aus (einfache Schrittkette)', desc: 'Grundbeispiel: Start → ausfahren → einfahren → Grundstellung', graphs: [g], vars: [V('S1', 'in', 'Starttaster', { btn: true }), V('1B1', 'in', 'Zylinder 1A eingefahren'), V('1B2', 'in', 'Zylinder 1A ausgefahren'), V('1M1', 'out', 'Ventil 1A ausfahren'), V('1M2', 'out', 'Ventil 1A einfahren')] });
  }
  {
    const s0 = S(0, 'Grundstellung', [['T', 'Anlage bereit']], true);
    const g = { name: 'G1', title: 'Stempelvorrichtung A+ B+ B− A−', seq: [s0, T('S1 * 1B1 * 2B1', 'Start'), S(1, 'Werkstück spannen', [['N', '1M1']]), T('1B2'), S(2, 'Stempeln', [['N', '1M1'], ['N', '2M1']]), T('2B2'), S(3, 'Stempel zurück', [['N', '1M1']]), T('2B1 * 2s/X3', 'Stempel oben, 2 s Haltezeit'), S(4, 'Entspannen', []), T('1B1'), J(s0)] };
    list.push({ name: 'Stempelvorrichtung (zwei Zylinder, Zeit)', desc: 'Zylinder A spannt, B stempelt, mit Wartezeit 2s/X3', graphs: [g], vars: [V('S1', 'in', 'Start', { btn: true }), V('1B1', 'in', 'A eingefahren'), V('1B2', 'in', 'A ausgefahren'), V('2B1', 'in', 'B eingefahren'), V('2B2', 'in', 'B ausgefahren'), V('1M1', 'out', 'Ventil A (monostabil)'), V('2M1', 'out', 'Ventil B (monostabil)')] });
  }
  {
    const s0 = S(0, 'Grundstellung', [], true);
    const s2 = S(2, 'Mischen', [['N', 'M1']]);
    const g = { name: 'G1', title: 'Behälter füllen, mischen, entleeren', seq: [
      s0, T('S1 * B2', 'Start, Behälter leer'),
      S(1, 'Füllen', [['N', 'Y1', '!B3']]), T('B3', 'voll'),
      s2,
      { t: 'OR', id: 'o' + uid(), br: [
        [T('20s/X2 * !S2', 'Mischzeit um, Automatik'), S(3, 'Entleeren', [['N', 'Y2'], ['A', 'C1:=C1+1']]), T('B2', 'leer')],
        [T('S2', 'Handbetrieb gewählt'), S(4, 'Warten auf Freigabe', [['N', 'H1']]), T('S3 * !S2', 'Freigabe'), J(s2)],
      ] },
      S(5, 'Zählen und prüfen', []),
      { t: 'OR', id: 'o' + uid(), br: [
        [T('[C1<3]', 'weniger als 3 Chargen'), J(s0)],
        [T('[C1≥3]', '3 Chargen fertig'), S(6, 'Fertig melden', [['N', 'H2'], ['D', 'C1:=0']]), T('S4', 'Quittieren'), J(s0)],
      ] },
    ] };
    list.push({ name: 'Mischbehälter (ODER-Verzweigung, Zähler)', desc: 'Alternativverzweigung, Rücksprung, Zähler C1 mit Vergleich', graphs: [g], vars: [V('S1', 'in', 'Start', { btn: true }), V('S2', 'in', 'Handbetrieb'), V('S3', 'in', 'Freigabe', { btn: true }), V('S4', 'in', 'Quittieren', { btn: true }), V('B2', 'in', 'Behälter leer', { nc: true }), V('B3', 'in', 'Behälter voll'), V('Y1', 'out', 'Zulaufventil'), V('Y2', 'out', 'Ablaufventil'), V('M1', 'out', 'Rührwerk'), V('H1', 'out', 'Leuchte Handbetrieb'), V('H2', 'out', 'Leuchte fertig'), V('C1', 'cnt', 'Chargenzähler')] });
  }
  {
    const s0 = S(0, 'Grundstellung', [], true);
    const g = { name: 'G1', title: 'Bohrstation mit Parallelverzweigung', seq: [
      s0, T('S1 * B1', 'Start, Teil vorhanden'),
      { t: 'AND', id: 'p' + uid(), br: [
        [S(1, 'Spannen', [['N', 'Y1']]), T('B2', 'gespannt'), S(2, 'gespannt halten', [['N', 'Y1']])],
        [S(3, 'Bohrmotor starten', [['A', 'Q1:=1']]), T('3s/X3', 'Hochlauf 3 s'), S(4, 'Motor läuft', [])],
      ] },
      T('1', 'Synchronisation'),
      S(5, 'Bohren', [['N', 'Y1'], ['N', 'Y2']]), T('B4', 'Bohrtiefe erreicht'),
      S(6, 'Bohrer zurück', [['N', 'Y1'], ['N', 'Y3'], ['D', 'Q1:=0']]), T('B3', 'Bohrer oben'),
      S(7, 'Entspannen', []), T('!B2'), J(s0),
    ] };
    list.push({ name: 'Bohrstation (UND-Verzweigung)', desc: 'Parallel: Spannen und Motor-Hochlauf, dann Synchronisation', graphs: [g], vars: [V('S1', 'in', 'Start', { btn: true }), V('B1', 'in', 'Teil vorhanden'), V('B2', 'in', 'gespannt'), V('B3', 'in', 'Bohrer oben'), V('B4', 'in', 'Bohrtiefe'), V('Y1', 'out', 'Spannen'), V('Y2', 'out', 'Bohrer ab'), V('Y3', 'out', 'Bohrer auf'), V('Q1', 'out', 'Bohrmotor (gespeichert)')] });
  }
  {
    const s0 = S(0, 'Aus', [], true);
    const s1 = S(1, 'Rot', [['N', 'P1']]);
    const g = { name: 'G1', title: 'Fußgängerampel', seq: [
      s0, T('S1', 'Ampel ein'), s1, T('S2 * 5s/X1', 'Anforderung'),
      S(2, 'Rot-Gelb', [['N', 'P1'], ['N', 'P2']]), T('2s/X2'),
      S(3, 'Grün', [['N', 'P3'], ['N', 'H2', '3s/X3']]), T('10s/X3'),
      S(4, 'Gelb', [['N', 'P2'], ['N', 'H2', '!(1s/X4)']]), T('3s/X4'), J(s1),
    ] };
    list.push({ name: 'Ampel (Zeiten, verzögerte/begrenzte Aktion)', desc: 'Zeitbedingungen t/Xn, Zuweisungsbedingung verzögert und begrenzt', graphs: [g], vars: [V('S1', 'in', 'Ampel ein'), V('S2', 'in', 'Anforderungstaster', { btn: true }), V('P1', 'out', 'Rot'), V('P2', 'out', 'Gelb'), V('P3', 'out', 'Grün'), V('H2', 'out', 'Signal Fußgänger')] });
  }
  {
    const a0 = S(0, 'Grundstellung', [], true);
    const g1 = { name: 'G1', title: 'Ablauf Förderband', seq: [a0, T('S1 * B1'), S(1, 'Band läuft', [['N', 'Q1']]), T('B2', 'Teil am Ende'), S(2, 'Teil zählen', [['A', 'C1:=C1+1']]), T('!B2'), J(a0)] };
    const n0 = S(10, 'Normalbetrieb', [], true);
    const g2 = { name: 'G2', title: 'Sicherheit (Not-Halt)', seq: [n0, T('!F1', 'Not-Halt betätigt'), S(11, 'Not-Halt aktiv', [['F', 'G1{INIT}'], ['N', 'H1']]), T('F1 * ↑S0', 'entriegelt und quittiert'), J(n0)] };
    list.push({ name: 'Not-Halt mit Zwangssteuerung (2 Teil-GRAFCETs)', desc: 'G2 zwingt G1 bei Not-Halt in die Initialsituation: G1{INIT}', graphs: [g1, g2], vars: [V('S0', 'in', 'Quittiertaster', { btn: true }), V('S1', 'in', 'Start', { btn: true }), V('F1', 'in', 'Not-Halt (Öffner)', { nc: true }), V('B1', 'in', 'Teil am Anfang'), V('B2', 'in', 'Teil am Ende'), V('Q1', 'out', 'Bandmotor'), V('H1', 'out', 'Leuchte Not-Halt'), V('C1', 'cnt', 'Teilezähler')] });
  }
  return list;
}
