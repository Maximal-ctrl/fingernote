// GRAFCET-Editor (Elektrotechnik): Ablauftabelle ⇄ Plan nach DIN EN 60848, Zuordnungstabelle, Simulation, Prüfen, Export.
import { el, debounce, isDarkUI, shareOrDownload, safeFileName, uid } from './util.js';
import { icon } from './icons.js';
import { toast, dialog, prompt, confirm, menu, closePopover, segmented } from './ui.js';
import * as store from './store.js';
import { buildPdf } from './pdfio.js';
import {
  tryCond, tryAssign, parseForce, condText, newStep, newTrans, newAct, newGraph, walk, find, stepsOf, nextStepNo,
  compile, GcRuntime, checkProgram, guessVar, autoAddr, CanvasPen, SvgPen, layoutGraph, drawGraph, hitTest,
  THEME_LIGHT, THEME_DARK, toST, examples, segs as segsOf, condStyle, setCondStyle,
} from './grafcet.js';

const KIND = { in: 'Eingang', out: 'Ausgang', mem: 'Merker', cnt: 'Zähler/Wert' };
const AK = {
  N: { name: 'Kontinuierlich', short: '', hint: 'wirkt, solange der Schritt aktiv ist (optional mit Zuweisungsbedingung)' },
  A: { name: 'Bei Aktivierung', short: '↑', hint: 'speichernd – einmal beim Aktivieren des Schritts, z. B. Q1:=1' },
  D: { name: 'Bei Deaktivierung', short: '↓', hint: 'speichernd – einmal beim Verlassen des Schritts, z. B. Q1:=0' },
  E: { name: 'Bei Ereignis', short: '⚑', hint: 'speichernd – bei einer Flanke, solange der Schritt aktiv ist, z. B. ↑B1 → C1:=C1+1' },
  F: { name: 'Zwangssteuerung', short: 'G{}', hint: 'zwingt einen anderen Teil-GRAFCET in eine Situation, z. B. G2{INIT}' },
  T: { name: 'Beschreibung', short: '✎', hint: 'nur Text, z. B. „Zylinder ausfahren“ – wird nicht simuliert' },
};

export class GrafcetEditor {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('grafcet');
    this.isOpen = false;
    this.view = { x: 0, y: 0, s: 1 };
    this.hist = []; this.redoStack = [];
    this.pointers = new Map();
    this.saveSoon = debounce(() => this.save(), 700);
    this.build();
    window.addEventListener('resize', () => { if (this.isOpen) { this.layoutMode(); this.resize(); } });
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.isOpen) this.saveSoon.flush(); });
  }

  // ------------------------------------------------------------ Aufbau
  build() {
    const r = this.root;
    r.innerHTML = `
      <div class="ed-top gc-topbar">
        <div class="ed-bars">
          <div class="float-bar glass ed-left">
            <button class="ib" data-a="back" title="Zur Bibliothek" aria-label="Zur Bibliothek">${icon('back')}</button>
            <div class="ed-titles">
              <button class="ed-title" data-a="rename"><span class="t"></span><span class="save-state"></span></button>
              <button class="chapter-chip" data-a="graphs"><span class="dot"></span><span class="cn"></span>${icon('chevronDown')}</button>
            </div>
          </div>
          <div class="float-bar glass gc-views"></div>
          <div class="float-bar glass ed-right">
            <button class="ib" data-a="undo" title="Rückgängig" aria-label="Rückgängig">${icon('undo')}</button>
            <button class="ib" data-a="redo" title="Wiederholen" aria-label="Wiederholen">${icon('redo')}</button>
            <button class="ib gc-check" data-a="check" title="Prüfen" aria-label="Prüfen">${icon('checkCircle')}<i class="gc-badge" hidden></i></button>
            <button class="ib gc-play" data-a="sim" title="Simulieren" aria-label="Simulieren">${icon('play')}</button>
            <button class="ib" data-a="more" title="Mehr: Vorlagen, Export, SPS-Code, Hilfe" aria-label="Mehr">${icon('more')}</button>
          </div>
        </div>
      </div>
      <div class="gc-body">
        <section class="gc-pane"></section>
        <section class="gc-plan">
          <canvas class="gc-canvas"></canvas>
          <div class="gc-legend glass" hidden></div>
          <button class="glass gc-linkbtn" data-a="linkmode" aria-label="Verbinden">${icon('wire')}<span>Verbinden</span></button>
          <div class="gc-linkhint glass" hidden>Blauen Punkt auf einen Schritt ziehen</div>
          <div class="float-bar glass gc-zoom">
            <button class="ib sm" data-a="zout" aria-label="Verkleinern">${icon('minus')}</button>
            <button class="ib sm" data-a="fit" aria-label="Ganzer Plan">${icon('fit')}</button>
            <button class="ib sm" data-a="zin" aria-label="Vergrößern">${icon('plus')}</button>
          </div>
          <div class="gc-sel" hidden><div class="float-bar glass ctx-inner"></div></div>
        </section>
      </div>`;
    this.pane = r.querySelector('.gc-pane');
    this.canvas = r.querySelector('.gc-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.selBar = r.querySelector('.gc-sel');
    this.legend = r.querySelector('.gc-legend');
    r.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || !r.contains(b) || b.closest('.gc-pane')) return;
      this.action(b.dataset.a, b);
    });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', (e) => this.onUp(e, true));
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    const stop = (e) => e.preventDefault();
    c.addEventListener('touchstart', stop, { passive: false });
    c.addEventListener('touchmove', stop, { passive: false });
    c.addEventListener('contextmenu', stop);
    // Bedingungs-Tastatur (wandert unter das gerade bearbeitete Feld)
    this.kbd = el('div', { class: 'gc-kbd' });
    this.kbd.addEventListener('pointerdown', (e) => { e.preventDefault(); });
    this.kbd.addEventListener('mousedown', (e) => { e.preventDefault(); });
    this.kbd.addEventListener('click', (e) => { const b = e.target.closest('[data-ins]'); if (b) this.insertCond(b.dataset.ins); });
  }

  async open(nbId) {
    const data = await store.loadNotebook(nbId);
    if (!data) { toast('GRAFCET nicht gefunden.'); return false; }
    this.nb = data.nb;
    this.pages = data.pages;
    this.pages.forEach((p, i) => { if (!p.gc) p.gc = newGraph(`G${i + 1}`, i * 10); });
    this.nb.gcVars = this.nb.gcVars || [];
    this.nb.gcOpt = this.nb.gcOpt || { comments: true, jumpLines: true, addr: 'de' };
    setCondStyle(this.nb.gcOpt);
    this.gi = 0;
    this.sel = null;
    this.hist = []; this.redoStack = [];
    this.removed = [];
    this.tab = 'ablauf';
    this.isOpen = true;
    this.root.hidden = false;
    this.root.querySelector('.ed-title .t').textContent = this.nb.name;
    this.setSave('saved');
    this.layoutMode();
    this.refresh(true);
    requestAnimationFrame(() => { this.resize(); this.fit(); });
    return true;
  }

  async close() {
    if (this.sim) this.stopSim();
    this.saveSoon.cancel();
    await this.save();
    this.isOpen = false;
    this.root.hidden = true;
    closePopover();
  }

  get g() { return this.pages[this.gi].gc; }
  graphs() { return this.pages.map((p) => p.gc); }
  get vars() { return this.nb.gcVars; }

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
    nb.idx = this.pages.map((p) => {
      const t = [p.gc.name, p.gc.title];
      walk(p.gc.seq, (it) => { if (it.t === 'S') t.push(`Schritt ${it.n} ${it.c || ''}`, ...(it.acts || []).map((a) => `${a.v} ${a.cond || ''} ${a.ev || ''}`)); if (it.t === 'T') t.push(it.cond, it.c || ''); });
      t.push(...this.vars.map((v) => `${v.name} ${v.addr} ${v.c}`));
      return [p.id, t.filter(Boolean).join('\n').slice(0, 4000)];
    });
    this.setSave('saving');
    try {
      await store.savePages(nb, this.pages, this.removed || []);
      this.removed = [];
      this.setSave('saved');
    } catch (e) { console.error(e); this.setSave('error'); toast('Speichern fehlgeschlagen.'); }
  }

  // ------------------------------------------------------------ Verlauf
  snap() { return JSON.stringify({ gi: this.gi, gcs: this.pages.map((p) => ({ id: p.id, gc: p.gc })), vars: this.vars, ids: this.pages.map((p) => p.id) }); }
  restore(json) {
    const o = JSON.parse(json);
    const byId = new Map(this.pages.map((p) => [p.id, p]));
    const pages = [];
    for (const x of o.gcs) {
      let p = byId.get(x.id);
      if (!p) { p = { ...store.newPage(this.nb.id, { template: 'blank' }), id: x.id, sec: this.nb.sections[0].id }; this.removed = (this.removed || []).filter((r) => r !== x.id); }
      p.gc = x.gc; pages.push(p);
    }
    for (const p of this.pages) if (!o.gcs.some((x) => x.id === p.id)) (this.removed = this.removed || []).push(p.id);
    this.pages = pages;
    this.nb.gcVars = o.vars;
    this.gi = Math.min(o.gi, this.pages.length - 1);
    this.saveSoon();
    this.refresh(true);
  }
  /** vor einer Änderung aufrufen */
  before() { return this.snap(); }
  commit(before, keepPane) {
    if (before && before !== this.snap()) { this.hist.push(before); if (this.hist.length > 200) this.hist.shift(); this.redoStack = []; }
    this.setSave('dirty');
    this.saveSoon();
    if (this.sim) this.restartSim(true);
    this.refresh(!keepPane);
  }
  undo() { const s = this.hist.pop(); if (!s) { toast('Nichts zum Rückgängigmachen'); return; } this.redoStack.push(this.snap()); this.restore(s); }
  redo() { const s = this.redoStack.pop(); if (!s) { toast('Nichts zum Wiederholen'); return; } this.hist.push(this.snap()); this.restore(s); }
  /** Änderung als Block: fn verändert die Daten */
  change(fn, keepPane) { const b = this.before(); const r = fn(); this.commit(b, keepPane); return r; }

  // ------------------------------------------------------------ Darstellung
  layoutMode() {
    const narrow = window.innerWidth < 820;
    this.narrow = narrow;
    this.root.classList.toggle('narrow', narrow);
    if (!narrow && this.tab === 'plan' && this.wasSplit) { /* bleibt */ }
    this.drawViews();
    this.applyTab();
  }
  drawViews() {
    const v = this.root.querySelector('.gc-views');
    const opts = [['ablauf', this.narrow ? 'Tabelle' : 'Ablauf'], ['zuord', 'Zuordnung'], ['plan', 'Plan']];
    v.replaceChildren(segmented(opts, this.tab, (t) => { this.tab = t; this.applyTab(); this.renderPane(); requestAnimationFrame(() => { this.resize(); this.fit(); }); }));
  }
  applyTab() {
    const r = this.root;
    r.dataset.tab = this.sim && this.narrow ? 'plan' : this.tab;
    r.classList.toggle('simulating', !!this.sim);
  }
  refresh(pane = true) {
    this.issues = checkProgram(this.graphs(), this.vars);
    const errs = this.issues.filter((i) => i.level === 'err').length, warns = this.issues.filter((i) => i.level === 'warn').length;
    const badge = this.root.querySelector('.gc-badge');
    badge.hidden = !errs && !warns;
    badge.textContent = errs || warns;
    badge.className = `gc-badge ${errs ? 'err' : 'warn'}`;
    const chip = this.root.querySelector('.chapter-chip .cn');
    chip.textContent = this.g.name + (this.pages.length > 1 ? ` · ${this.gi + 1}/${this.pages.length}` : '');
    this.L = null;
    if (pane) this.renderPane();
    else this.markRows();
    this.draw();
  }

  // ------------------------------------------------------------ Linker Bereich
  renderPane() {
    const keepScroll = this.pane.scrollTop;
    if (this.sim) this.renderSim();
    else if (this.tab === 'zuord') this.renderVars();
    else this.renderTable();
    this.pane.scrollTop = keepScroll;
  }

  /** Tabelle der Schritte und Transitionen (Ablauftabelle) */
  renderTable() {
    const g = this.g;
    const head = el('div', { class: 'gc-phead' },
      el('div', { class: 'gc-gname' },
        el('input', { class: 'gc-in gc-gn', value: g.name, 'aria-label': 'Name des Teil-GRAFCET', title: 'Name des Teil-GRAFCET (für Zwangssteuerung, z. B. G1)' }),
        el('input', { class: 'gc-in gc-gt', value: g.title || '', placeholder: 'Titel, z. B. Bohrstation – Automatikablauf' })),
      el('div', { class: 'gc-cols' }, el('span', null, 'Nr.'), el('span', null, 'Aktionen · Übergangsbedingung'), el('span', null, 'Kommentar'), el('span')));
    const gn = head.querySelector('.gc-gn'), gt = head.querySelector('.gc-gt');
    this.bindInput(gn, () => g.name, (v) => { const old = g.name; const nv = v.trim().replace(/\s+/g, '_') || old; this.renameGraphRefs(old, nv); g.name = nv; });
    this.bindInput(gt, () => g.title || '', (v) => { g.title = v; });
    const list = el('div', { class: 'gc-rows' });
    const stepNo = new Map(stepsOf(g.seq).map((s) => [s.id, s.n]));
    let tNo = 0;
    const tIndex = new Map();
    walk(g.seq, (it) => { if (it.t === 'T') tIndex.set(it.id, ++tNo); });
    const rows = [];
    const emit = (seq, depth) => {
      seq.forEach((it) => {
        if (it.t === 'S') rows.push(this.stepRow(it, depth));
        else if (it.t === 'T') rows.push(this.transRow(it, depth, tIndex.get(it.id)));
        else if (it.t === 'J') rows.push(this.jumpRow(it, depth, stepNo));
        else if (it.t === 'OR' || it.t === 'AND') {
          const par = it.t === 'AND';
          rows.push(el('div', { class: `gc-row gc-br ${par ? 'and' : 'or'}`, style: { '--d': depth }, dataset: { id: it.id } },
            el('span', { class: 'gc-brsym', html: par ? '<i></i><i></i>' : '<i></i>' }),
            el('b', null, par ? 'UND-Verzweigung (parallel)' : 'ODER-Verzweigung (alternativ)'),
            el('span', { class: 'gc-brhint' }, par ? 'alle Zweige laufen gleichzeitig' : 'genau ein Zweig wird gewählt'),
            el('button', { class: 'gc-mini', onclick: () => this.addBranch(it.id) }, '+ Zweig'),
            el('button', { class: 'gc-dots', 'aria-label': 'Verzweigung', html: icon('more'), onclick: (e) => this.branchMenu(e.currentTarget, it) })));
          it.br.forEach((b, bi) => {
            rows.push(el('div', { class: `gc-row gc-bl ${par ? 'and' : 'or'}`, style: { '--d': depth + 1 }, dataset: { id: it.id, bi } },
              el('span', null, `Zweig ${bi + 1}`),
              b.length && b[b.length - 1].t === 'J' ? el('small', null, 'endet mit Sprung') : null,
              el('button', { class: 'gc-dots', 'aria-label': 'Zweig', html: icon('more'), onclick: (e) => this.branchItemMenu(e.currentTarget, it, bi) })));
            emit(b, depth + 1);
          });
          rows.push(el('div', { class: `gc-row gc-be ${par ? 'and' : 'or'}`, style: { '--d': depth } }, el('span', { class: 'gc-brsym', html: par ? '<i></i><i></i>' : '<i></i>' }), el('span', null, par ? 'Synchronisation – alle Zweige fertig' : 'Zusammenführung')));
        }
      });
    };
    emit(g.seq, 0);
    list.append(...rows);
    list.addEventListener('click', (e) => {
      if (e.target.closest('input,select,button,textarea,.gc-kbd')) return;
      const r = e.target.closest('.gc-row[data-id]');
      if (r) this.select(r.dataset.id, true);
    });
    const add = el('div', { class: 'gc-addbar' },
      el('button', { class: 'btn sm primary', onclick: () => this.appendPair() }, el('span', { class: 'gc-i', html: icon('plus') }), 'Schritt + Transition'),
      el('button', { class: 'btn sm', onclick: (e) => this.addMenu(e.currentTarget) }, 'Weitere …'));
    const help = el('p', { class: 'gc-help' }, 'Bedingungen: ', el('b', null, '·'), ' oder * = UND, ', el('b', null, '+'), ' = ODER, ', el('b', null, '¬'), ' oder ! = NICHT (Überstrich), ', el('b', null, '↑'), '/', el('b', null, '↓'), ' = Flanke, ', el('b', null, '5s/X2'), ' = 5 s nach Aktivierung von Schritt 2, ', el('b', null, '[C1≥3]'), ' = Vergleich, ', el('b', null, '1'), ' = immer wahr.');
    this.pane.replaceChildren(head, list, add, help);
    this.markRows();
  }

  stepRow(it, depth) {
    const num = el('input', { class: 'gc-in gc-num', value: it.n, 'aria-label': 'Schrittnummer', inputmode: 'text' });
    this.bindInput(num, () => it.n, (v) => { const nv = v.trim() || it.n; if (nv !== it.n) { this.renumberRefs(new Map([[it.n, nv]])); it.n = nv; } }, true);
    const acts = el('div', { class: 'gc-acts' });
    for (const a of it.acts || []) {
      const chip = el('button', { class: `gc-act k${a.k}`, title: AK[a.k].name, onclick: () => this.editAction(it, a) },
        AK[a.k].short ? el('i', null, AK[a.k].short) : null,
        a.k === 'N' && a.cond ? el('small', null, condText(a.cond) + ' →') : null,
        a.k === 'E' && a.ev ? el('small', null, condText(a.ev) + ' →') : null,
        el('span', null, a.v || '?'));
      acts.append(chip);
    }
    acts.append(el('button', { class: 'gc-act add', 'aria-label': 'Aktion hinzufügen', title: 'Aktion hinzufügen', onclick: () => this.editAction(it, null), html: icon('plus') }));
    const cmt = el('input', { class: 'gc-in gc-cmt', value: it.c || '', placeholder: 'z. B. Zylinder fährt aus' });
    this.bindInput(cmt, () => it.c || '', (v) => { it.c = v; });
    const box = el('button', { class: `gc-sbox ${it.init ? 'init' : ''}`, title: it.init ? 'Initialschritt (antippen zum Ändern)' : 'Schritt (antippen: Initialschritt)', onclick: () => this.change(() => { it.init = !it.init; }) }, el('span'));
    return el('div', { class: 'gc-row gc-s', style: { '--d': depth }, dataset: { id: it.id } },
      el('div', { class: 'gc-c1' }, box, num), acts, cmt,
      el('button', { class: 'gc-dots', 'aria-label': 'Schritt', html: icon('more'), onclick: (e) => this.rowMenu(e.currentTarget, it) }));
  }

  transRow(it, depth, no) {
    const cond = el('input', { class: 'gc-in gc-cond', value: it.cond || '', placeholder: `Bedingung, z. B. S1 ${condStyle.and} B1`, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const err = el('div', { class: 'gc-err' });
    const prev = el('div', { class: 'gc-prev' });
    const show = () => {
      const r = tryCond(cond.value);
      cond.classList.toggle('bad', !!r.err);
      err.textContent = r.err || '';
      err.hidden = !r.err;
      prev.innerHTML = r.ast && /[!¬↑↓^]|\b(und|oder|nicht|and|or|not)\b|\/|^\s*1\s*$/i.test(cond.value) ? fmtHtml(cond.value) : '';
    };
    this.bindInput(cond, () => it.cond || '', (v) => { it.cond = v; }, false, show);
    cond.addEventListener('focus', () => this.showKbd(cond, it));
    cond.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== cond) this.hideKbd(); }, 120));
    show();
    const cmt = el('input', { class: 'gc-in gc-cmt', value: it.c || '', placeholder: 'z. B. Endlage vorne' });
    this.bindInput(cmt, () => it.c || '', (v) => { it.c = v; });
    return el('div', { class: 'gc-row gc-t', style: { '--d': depth }, dataset: { id: it.id } },
      el('div', { class: 'gc-c1' }, el('span', { class: 'gc-tbar' }), el('small', null, `T${no}`)),
      el('div', { class: 'gc-condwrap' }, cond, prev, err), cmt,
      el('button', { class: 'gc-dots', 'aria-label': 'Transition', html: icon('more'), onclick: (e) => this.rowMenu(e.currentTarget, it) }));
  }

  jumpRow(it, depth, stepNo) {
    const sel = el('select', { class: 'gc-in gc-jsel', 'aria-label': 'Sprungziel' });
    for (const s of stepsOf(this.g.seq)) sel.append(el('option', { value: s.id, selected: s.id === it.to }, `Schritt ${s.n}${s.c ? ' – ' + s.c : ''}`));
    if (!stepNo.has(it.to)) sel.prepend(el('option', { value: '', selected: true }, '– Ziel wählen –'));
    sel.addEventListener('change', () => this.change(() => { it.to = sel.value; }, true));
    return el('div', { class: 'gc-row gc-j', style: { '--d': depth }, dataset: { id: it.id } },
      el('div', { class: 'gc-c1' }, el('span', { class: 'gc-jarrow' }, '↵')), el('div', { class: 'gc-jw' }, el('span', null, 'Sprung zu'), sel), el('span'),
      el('button', { class: 'gc-dots', 'aria-label': 'Sprung', html: icon('more'), onclick: (e) => menu(e.currentTarget, [{ label: 'Sprung löschen', icon: 'trash', danger: true, run: () => this.del(it.id) }]) }));
  }

  /** Eingabefeld mit Live-Vorschau und Rückgängig-Schritt beim Verlassen */
  bindInput(inp, get, set, full = false, live) {
    let before = null;
    inp.addEventListener('focus', () => { before = this.snap(); this.select(inp.closest('[data-id]') ? inp.closest('[data-id]').dataset.id : null, true); });
    inp.addEventListener('input', () => { set(inp.value); if (live) live(); this.L = null; this.setSave('dirty'); this.drawSoon(); });
    inp.addEventListener('change', () => { set(inp.value); const b = before; before = this.snap(); this.commit(b, !full); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const all = [...this.pane.querySelectorAll('.gc-cond, .gc-cmt')]; const i = all.indexOf(inp); inp.blur(); if (i >= 0 && all[i + 1]) all[i + 1].focus(); }
    });
  }

  markRows() {
    const bad = new Map();
    for (const i of this.issues || []) if (i.level !== 'info' && !bad.has(i.id)) bad.set(i.id, i);
    this.pane.querySelectorAll('.gc-row[data-id]').forEach((r) => {
      const id = r.dataset.id;
      r.classList.toggle('sel', !!id && (id === this.sel || id === this.selStep));
      const is = bad.get(id);
      r.classList.toggle('has-err', !!is && is.level === 'err');
      r.classList.toggle('has-warn', !!is && is.level === 'warn');
      r.title = is ? is.text : '';
      r.classList.toggle('live', !!this.sim && this.sim.active.has(id));
    });
  }

  // ------------------------------------------------------------ Bedingungs-Tastatur
  showKbd(inp, it) {
    this.kbdFor = inp;
    const prevStep = this.prevStepOf(it.id);
    const ins = (s, label = s, cls = '') => el('button', { type: 'button', class: `gc-k ${cls}`, dataset: { ins: s } }, label);
    const varsIn = this.vars.filter((v) => v.kind === 'in' || v.kind === 'mem');
    this.kbd.replaceChildren(
      ins(` ${condStyle.and} `, condStyle.and, 'op'), ins(' + ', '+', 'op'), ins('¬', '¬', 'op'), ins('(', '('), ins(')', ')'), ins('↑', '↑'), ins('↓', '↓'),
      ins(`2s/X${prevStep ? prevStep.n : '1'}`, `t/X${prevStep ? prevStep.n : ''}`, 'wide'), ins('[C1≥3]', '[ ≥ ]', 'wide'), ins('1', '=1'),
      el('span', { class: 'gc-ksep' }),
      ...varsIn.map((v) => ins(v.name, v.name, `var${v.nc ? ' nc' : ''}`)),
      ...(prevStep ? [ins(`X${prevStep.n}`, `X${prevStep.n}`, 'var x')] : []));
    const row = inp.closest('.gc-row') || inp.parentElement;
    row.after(this.kbd);
    this.kbd.hidden = false;
  }
  hideKbd() { this.kbd.hidden = true; if (this.kbd.parentElement && this.kbd.parentElement !== document.body) this.kbd.remove(); this.kbdFor = null; }
  insertCond(s) {
    const inp = this.kbdFor;
    if (!inp) return;
    const a = inp.selectionStart ?? inp.value.length, b = inp.selectionEnd ?? a;
    let txt = s;
    if (/^[A-Za-z0-9_]/.test(s) && a > 0 && /[A-Za-z0-9_)\]]$/.test(inp.value.slice(0, a).trimEnd()) && !/[·+*(]\s*$/.test(inp.value.slice(0, a))) txt = ` ${condStyle.and} ` + s;
    inp.value = inp.value.slice(0, a) + txt + inp.value.slice(b);
    const p = a + txt.length;
    inp.setSelectionRange(p, p);
    inp.dispatchEvent(new Event('input'));
    inp.focus();
  }
  prevStepOf(id) {
    let prev = null, found = null;
    const run = (seq, last) => { for (const it of seq) { if (found) return; if (it.id === id) { found = last; return; } if (it.t === 'S') last = it; if (it.br) for (const b of it.br) run(b, last); } };
    run(this.g.seq, null); prev = found;
    return prev;
  }

  // ------------------------------------------------------------ Strukturänderungen
  no() { return nextStepNo(this.graphs()); }
  appendPair() {
    const seq = this.g.seq;
    let focusId = null;
    this.change(() => {
      const last = seq[seq.length - 1];
      const s = newStep(this.no()), t = newTrans('');
      focusId = t.id;
      if (!last) seq.push({ ...s, init: true });
      else if (last.t === 'J') { const prev = seq[seq.length - 2]; if (prev && prev.t === 'T') seq.splice(seq.length - 1, 0, s, t); else seq.splice(seq.length - 1, 0, t, s); }
      else if (last.t === 'T' || last.t === 'AND') seq.push(s, t);
      else seq.push(t, s);
    });
    this.focusCond(focusId);
  }
  focusCond(id) {
    requestAnimationFrame(() => {
      const r = this.pane.querySelector(`.gc-row[data-id="${id}"]`);
      if (!r) return;
      r.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const i = r.querySelector('.gc-cond, .gc-cmt'); if (i && !this.narrow) i.focus();
    });
  }
  insertAfter(id) {
    const f = find(this.g.seq, id); if (!f) return;
    let focus = null;
    this.change(() => {
      if (f.it.t === 'S') { const t = newTrans(''); focus = t.id; f.arr.splice(f.i + 1, 0, t, newStep(this.no())); }
      else if (f.it.t === 'T') { const t = newTrans(''); focus = t.id; f.arr.splice(f.i + 1, 0, newStep(this.no()), t); }
    });
    this.select(focus);
    this.focusCond(focus);
  }
  /** Schritt parallel (UND) – packt den Schritt in eine Parallelverzweigung bzw. ergänzt einen Zweig */
  parallel(id) {
    const f = find(this.g.seq, id); if (!f || f.it.t !== 'S') return;
    if (f.ctx.owner && f.ctx.owner.t === 'AND' && f.i === 0) { this.addBranch(f.ctx.owner.id); return; }
    if (f.i === 0 && f.arr === this.g.seq) { toast('Vor dem Initialschritt kann keine Parallelverzweigung beginnen – erst eine Transition einfügen.'); return; }
    if (f.arr[f.i - 1] && f.arr[f.i - 1].t === 'S') { toast('Hier ist keine Parallelverzweigung möglich.'); return; }
    this.change(() => { f.arr.splice(f.i, 1, { t: 'AND', id: 'p' + uid(), br: [[f.it], [newStep(this.no())]] }); });
    toast('UND-Verzweigung: beide Schritte laufen gleichzeitig');
  }
  /** Alternative (ODER) zu einer Transition – bzw. ab einem Schritt */
  alternative(id) {
    const f = find(this.g.seq, id); if (!f) return;
    let t = f.it, tf = f;
    if (f.it.t === 'S') {
      const nx = f.arr[f.i + 1];
      if (nx && nx.t === 'OR') { this.addBranch(nx.id); return; }
      if (!nx || nx.t !== 'T') { toast('Nach diesem Schritt fehlt eine Transition.'); return; }
      t = nx; tf = { ...f, it: nx, i: f.i + 1 };
    }
    if (t.t !== 'T') return;
    if (tf.ctx.owner && tf.ctx.owner.t === 'OR' && tf.i === 0) { this.addBranch(tf.ctx.owner.id); return; }
    const prev = tf.arr[tf.i - 1];
    if (!prev || (prev.t !== 'S' && prev.t !== 'AND')) { toast('Eine ODER-Verzweigung beginnt nach einem Schritt.'); return; }
    let focus = null;
    this.change(() => { const nt = newTrans(''); focus = nt.id; tf.arr.splice(tf.i, 1, { t: 'OR', id: 'o' + uid(), br: [[t], [nt, newStep(this.no()), newTrans('')]] }); });
    toast('ODER-Verzweigung: genau ein Weg wird gewählt – Bedingungen gegenseitig verriegeln');
    this.focusCond(focus);
  }
  addBranch(id) {
    const f = find(this.g.seq, id); if (!f) return;
    this.change(() => {
      if (f.it.t === 'AND') f.it.br.push([newStep(this.no())]);
      else f.it.br.push([newTrans(''), newStep(this.no()), newTrans('')]);
    });
  }
  async jumpFrom(id) {
    const f = find(this.g.seq, id); if (!f || f.it.t !== 'T') return;
    const nx = f.arr[f.i + 1];
    if (nx && nx.t !== 'J') {
      const ok = await confirm('Sprung einfügen', 'Nach dieser Transition folgen noch Elemente. Ein Sprung beendet die Folge hier – die nachfolgenden Elemente werden entfernt.', 'Ersetzen', true);
      if (!ok) return;
    }
    const target = await this.pickStep('Sprung zu Schritt …', nx && nx.t === 'J' ? nx.to : null);
    if (!target) return;
    this.change(() => {
      if (nx && nx.t === 'J') nx.to = target;
      else { if (f.ctx.owner && f.ctx.owner.t === 'AND') { toast('Aus einer UND-Verzweigung darf nicht herausgesprungen werden.'); return; } f.arr.splice(f.i + 1, f.arr.length, { t: 'J', id: 'j' + uid(), to: target }); }
    });
  }
  async pickStep(title, cur) {
    const list = el('div', { class: 'move-list' });
    for (const s of stepsOf(this.g.seq)) list.append(el('button', { class: `move-item ${s.id === cur ? 'on' : ''}`, dataset: { id: s.id } }, el('span', { class: `gc-sbox sm ${s.init ? 'init' : ''}` }, el('span')), el('b', null, `Schritt ${s.n}`), el('span', null, s.c || '')));
    return dialog({ title, body: list, buttons: [{ label: 'Abbrechen', value: null }], onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(b.dataset.id); }) });
  }
  retargetJumps(deleted) {
    const first = stepsOf(this.g.seq).find((s) => !deleted.has(s.id));
    walk(this.g.seq, (it) => { if (it.t === 'J' && deleted.has(it.to) && first) it.to = first.id; });
  }
  dissolve(owner) {
    const f = find(this.g.seq, owner.id);
    if (f && owner.br.length === 1) f.arr.splice(f.i, 1, ...owner.br[0]);
    if (f && owner.br.length === 0) f.arr.splice(f.i, 1);
  }
  async del(id) {
    const f = find(this.g.seq, id); if (!f) return;
    const it = f.it, arr = f.arr, owner = f.ctx.owner;
    if (it.t === 'S' && arr === this.g.seq && stepsOf(this.g.seq).length === 1) { toast('Der letzte Schritt kann nicht gelöscht werden.'); return; }
    if (it.t === 'T' && owner && owner.t === 'OR' && f.i === 0 && arr.length > 1) {
      if (!(await confirm('Zweig löschen?', 'Diese Transition beginnt einen ODER-Zweig. Der ganze Zweig wird gelöscht.', 'Löschen', true))) return;
    }
    this.change(() => {
      const removed = [];
      const cut = (a, n) => { removed.push(...arr.slice(a, a + n)); arr.splice(a, n); };
      if (it.t === 'S') {
        if (arr.length === 1 && owner) { owner.br.splice(f.ctx.br, 1); removed.push(it); this.dissolve(owner); }
        else if (arr[f.i + 1] && arr[f.i + 1].t === 'T') cut(f.i, 2);
        else if (arr[f.i - 1] && arr[f.i - 1].t === 'T') cut(f.i - 1, 2);
        else cut(f.i, 1);
      } else if (it.t === 'T') {
        if (owner && owner.t === 'OR' && f.i === 0) { removed.push(...arr); owner.br.splice(f.ctx.br, 1); this.dissolve(owner); }
        else if (arr[f.i + 1] && (arr[f.i + 1].t === 'S' || arr[f.i + 1].t === 'J')) cut(f.i, 2);
        else if (arr[f.i - 1] && arr[f.i - 1].t === 'S' && !(arr === this.g.seq && f.i - 1 === 0)) cut(f.i - 1, 2);
        else cut(f.i, 1);
      } else if (it.t === 'J') cut(f.i, 1);
      else if (it.t === 'OR' || it.t === 'AND') { const keep = it.br[0] || []; removed.push(...it.br.slice(1).flat()); arr.splice(f.i, 1, ...keep); }
      const gone = new Set();
      walk(removed, (x) => { if (x.t === 'S') gone.add(x.id); });
      if (gone.size) this.retargetJumps(gone);
    });
    this.sel = null;
    this.refresh();
  }

  rowMenu(anchor, it) {
    if (it.t === 'S') {
      menu(anchor, [
        { label: 'Schritt + Transition danach', icon: 'plus', run: () => this.insertAfter(it.id) },
        { label: 'Aktion hinzufügen …', icon: 'plus', run: () => this.editAction(it, null) },
        { label: 'Paralleler Schritt (UND-Verzweigung)', icon: 'layout', run: () => this.parallel(it.id) },
        { label: 'Alternativer Weg danach (ODER-Verzweigung)', icon: 'network', run: () => this.alternative(it.id) },
        { sep: true },
        { label: it.init ? 'Kein Initialschritt' : 'Als Initialschritt', icon: 'check', checked: it.init, run: () => this.change(() => { it.init = !it.init; }) },
        { label: 'Schritt löschen', icon: 'trash', danger: true, run: () => this.del(it.id) },
      ]);
    } else {
      const f = find(this.g.seq, it.id);
      const nx = f && f.arr[f.i + 1];
      menu(anchor, [
        { label: 'Schritt + Transition danach', icon: 'plus', run: () => this.insertAfter(it.id) },
        { label: 'Alternative Transition (ODER-Verzweigung)', icon: 'network', run: () => this.alternative(it.id) },
        { label: 'UND-Verzweigung danach (parallel)', icon: 'layout', run: () => this.andAfter(it.id) },
        { label: nx && nx.t === 'J' ? 'Sprungziel ändern …' : 'Sprung zu Schritt … (Folge endet)', icon: 'undo', run: () => this.jumpFrom(it.id) },
        { sep: true },
        { label: 'Transition löschen', icon: 'trash', danger: true, run: () => this.del(it.id) },
      ]);
    }
  }
  andAfter(id) {
    const f = find(this.g.seq, id); if (!f || f.it.t !== 'T') return;
    this.change(() => {
      const nx = f.arr[f.i + 1];
      const n = this.no();
      if (nx && nx.t === 'S') f.arr.splice(f.i + 1, 1, { t: 'AND', id: 'p' + uid(), br: [[nx], [newStep(n)]] });
      else f.arr.splice(f.i + 1, 0, { t: 'AND', id: 'p' + uid(), br: [[newStep(n)], [newStep(n + 1)]] }, newTrans(''));
    });
  }
  branchMenu(anchor, it) {
    menu(anchor, [
      { label: 'Zweig hinzufügen', icon: 'plus', run: () => this.addBranch(it.id) },
      { label: 'Verzweigung auflösen (Zweig 1 behalten)', icon: 'trash', danger: true, run: () => this.del(it.id) },
    ]);
  }
  branchItemMenu(anchor, it, bi) {
    const mv = (d) => this.change(() => { const j = bi + d; if (j < 0 || j >= it.br.length) return; [it.br[bi], it.br[j]] = [it.br[j], it.br[bi]]; });
    menu(anchor, [
      { label: 'Zweig nach links', icon: 'back', disabled: bi === 0, run: () => mv(-1) },
      { label: 'Zweig nach rechts', icon: 'chevronRight', disabled: bi === it.br.length - 1, run: () => mv(1) },
      { label: 'Zweig löschen', icon: 'trash', danger: true, disabled: it.br.length < 2, run: () => this.change(() => { const gone = new Set(); walk(it.br[bi], (x) => { if (x.t === 'S') gone.add(x.id); }); it.br.splice(bi, 1); this.dissolve(it); this.retargetJumps(gone); }) },
    ]);
  }
  addMenu(anchor) {
    const last = this.g.seq[this.g.seq.length - 1];
    menu(anchor, [
      { label: 'Schritt + Transition am Ende', icon: 'plus', run: () => this.appendPair() },
      { label: 'Ende: Sprung zum Initialschritt', icon: 'undo', disabled: !last || last.t !== 'T', run: () => this.change(() => { const s0 = stepsOf(this.g.seq).find((s) => s.init) || stepsOf(this.g.seq)[0]; this.g.seq.push({ t: 'J', id: 'j' + uid(), to: s0.id }); }) },
      { sep: true },
      { label: 'Neuer Teil-GRAFCET', icon: 'folderPlus', run: () => this.addGraph() },
      { label: 'Schritte neu nummerieren', icon: 'list', run: () => this.renumberAll() },
    ]);
  }

  // ------------------------------------------------------------ Verweise (Xn, G{…}) pflegen
  renumberRefs(map) {
    const re = /(^|[^A-Za-z0-9_])X([A-Za-z0-9_]+)(?![A-Za-z0-9_])/g;
    const fix = (s) => String(s || '').replace(re, (m, pre, n) => (map.has(n) ? `${pre}X${map.get(n)}` : m));
    for (const g of this.graphs()) walk(g.seq, (it) => {
      if (it.t === 'T') it.cond = fix(it.cond);
      if (it.t === 'S') for (const a of it.acts || []) {
        a.cond = fix(a.cond); a.ev = fix(a.ev);
        if (a.k === 'F') { try { const f = parseForce(a.v); if (f.mode === 'list') a.v = `${f.g}{${f.steps.map((x) => (map.has(x) ? map.get(x) : x)).join(',')}}`; } catch (e) { /* */ } }
        else if (a.k !== 'T') a.v = fix(a.v);
      }
    });
  }
  renameGraphRefs(old, nv) {
    if (old === nv) return;
    for (const g of this.graphs()) walk(g.seq, (it) => { if (it.t === 'S') for (const a of it.acts || []) if (a.k === 'F') a.v = String(a.v || '').replace(new RegExp(`^\\s*${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`), `${nv}{`); });
    this.root.querySelector('.chapter-chip .cn').textContent = nv;
  }
  renumberAll() {
    this.change(() => {
      const map = new Map();
      let n = 0;
      for (const g of this.graphs()) {
        const st = stepsOf(g.seq);
        // jeder Teil-GRAFCET beginnt bei einem Zehner, wenn es mehrere gibt
        if (this.pages.length > 1) n = Math.ceil(n / 10) * 10;
        for (const s of st) { map.set(s.n, String(n)); s._nn = String(n); n++; }
      }
      this.renumberRefs(map);
      for (const g of this.graphs()) for (const s of stepsOf(g.seq)) { s.n = s._nn; delete s._nn; }
    });
    toast('Schritte neu nummeriert – Xn-Verweise angepasst');
  }

  // ------------------------------------------------------------ Aktionen
  async editAction(step, act) {
    const isNew = !act;
    const a = act ? { ...act } : newAct('N', '');
    const outs = this.vars.filter((v) => v.kind !== 'in');
    const dl = el('datalist', { id: 'gc-dl-out' }, outs.map((v) => el('option', { value: v.name }, v.c || '')));
    const types = el('div', { class: 'gc-atypes' });
    const fields = el('div', { class: 'gc-afields' });
    const hint = el('p', { class: 'field-hint' });
    const fld = (label, inp, sub) => el('label', { class: 'field' }, el('span', { class: 'field-label' }, label), inp, sub ? el('span', { class: 'field-hint' }, sub) : null);
    const asg = () => { const r = tryAssign(a.v); return r.a ? { lhs: r.a.lhs, rhs: r.a.rhsTxt } : { lhs: String(a.v || '').split(':=')[0].trim(), rhs: (String(a.v || '').split(':=')[1] || '1').trim() }; };
    const draw = () => {
      types.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === a.k));
      hint.textContent = AK[a.k].hint;
      fields.replaceChildren();
      const vIn = el('input', { class: 'inp', list: 'gc-dl-out', placeholder: 'z. B. 1M1, Q1, H1', autocapitalize: 'off', spellcheck: 'false' });
      if (a.k === 'N') {
        vIn.value = (a.v || '').replace(/:=.*/, '');
        vIn.addEventListener('input', () => { a.v = vIn.value.trim(); });
        const cIn = el('input', { class: 'inp', value: a.cond || '', placeholder: 'leer = immer, z. B. B3 oder 3s/X' + step.n, autocapitalize: 'off', spellcheck: 'false' });
        const cErr = el('span', { class: 'field-hint gc-ferr' });
        const vc = () => { const r = cIn.value.trim() ? tryCond(cIn.value) : {}; cErr.textContent = r.err || (cIn.value.trim() ? '= ' + condText(cIn.value) : ''); cErr.classList.toggle('bad', !!r.err); };
        cIn.addEventListener('input', () => { a.cond = cIn.value; vc(); });
        vc();
        const tIn = el('input', { class: 'inp gc-tsec', type: 'number', min: '0', step: '0.5', value: '3' });
        const quick = el('div', { class: 'gc-quick' },
          el('button', { type: 'button', class: 'btn sm', onclick: () => { cIn.value = ''; a.cond = ''; vc(); } }, 'ohne Bedingung'),
          el('span', null, 'Zeit'), tIn, el('span', null, 's:'),
          el('button', { type: 'button', class: 'btn sm', onclick: () => { cIn.value = `${fmtNum(tIn.value)}s/X${step.n}`; a.cond = cIn.value; vc(); } }, 'verzögert (D)'),
          el('button', { type: 'button', class: 'btn sm', onclick: () => { cIn.value = `¬(${fmtNum(tIn.value)}s/X${step.n})`; a.cond = cIn.value; vc(); } }, 'begrenzt (L)'));
        fields.append(fld('Variable (wird 1, solange der Schritt aktiv ist)', vIn), fld('Zuweisungsbedingung (optional)', cIn, null), cErr, quick);
      } else if (a.k === 'A' || a.k === 'D' || a.k === 'E') {
        const cur = asg();
        vIn.value = cur.lhs;
        const rIn = el('input', { class: 'inp', value: cur.rhs, placeholder: '1, 0, C1+1 …', autocapitalize: 'off', spellcheck: 'false' });
        const err = el('span', { class: 'field-hint gc-ferr' });
        const upd = () => { a.v = `${vIn.value.trim()}:=${rIn.value.trim()}`; const r = tryAssign(a.v); err.textContent = r.err ? r.err : `→ ${a.v}`; err.classList.toggle('bad', !!r.err); };
        vIn.addEventListener('input', upd); rIn.addEventListener('input', upd);
        upd();
        const q = (label, rhs) => el('button', { type: 'button', class: 'btn sm', onclick: () => { rIn.value = typeof rhs === 'function' ? rhs() : rhs; upd(); } }, label);
        if (a.k === 'E') {
          const eIn = el('input', { class: 'inp', value: a.ev || '', placeholder: 'z. B. ↑B1', autocapitalize: 'off', spellcheck: 'false' });
          const eErr = el('span', { class: 'field-hint gc-ferr' });
          const ve = () => { const r = tryCond(eIn.value); eErr.textContent = r.err || ''; eErr.classList.toggle('bad', !!r.err); };
          eIn.addEventListener('input', () => { a.ev = eIn.value; ve(); }); ve();
          fields.append(fld('Ereignis (mit Flanke)', eIn), eErr, el('div', { class: 'gc-quick' }, el('button', { type: 'button', class: 'btn sm', onclick: () => { eIn.value = '↑' + eIn.value.replace(/^[↑↓]/, ''); a.ev = eIn.value; ve(); } }, '↑ steigend'), el('button', { type: 'button', class: 'btn sm', onclick: () => { eIn.value = '↓' + eIn.value.replace(/^[↑↓]/, ''); a.ev = eIn.value; ve(); } }, '↓ fallend')));
        }
        fields.append(el('div', { class: 'gc-asg' }, fld('Variable', vIn), el('b', { class: 'gc-asgop' }, ':='), fld('Wert', rIn)), err,
          el('div', { class: 'gc-quick' }, q('setzen :=1', '1'), q('rücksetzen :=0', '0'), q('zählen +1', () => `${vIn.value.trim() || 'C1'}+1`), q('zählen −1', () => `${vIn.value.trim() || 'C1'}-1`)));
      } else if (a.k === 'F') {
        const others = this.graphs().filter((g) => g !== this.g);
        if (!others.length) { fields.append(el('p', { class: 'gc-note' }, 'Für eine Zwangssteuerung brauchst du einen zweiten Teil-GRAFCET (oben auf den Namen tippen → „Neuer Teil-GRAFCET“).')); return; }
        let f = null; try { f = parseForce(a.v); } catch (e) { f = { g: others[0].name, mode: 'init' }; }
        const gSel = el('select', { class: 'inp' }, others.map((g) => el('option', { value: g.name, selected: g.name === f.g }, `${g.name}${g.title ? ' – ' + g.title : ''}`)));
        const mode = el('select', { class: 'inp' }, [['init', 'Initialsituation  {INIT}'], ['empty', 'alle Schritte inaktiv  { }'], ['freeze', 'einfrieren  {*}'], ['list', 'bestimmte Schritte …']].map(([k, l]) => el('option', { value: k, selected: k === f.mode }, l)));
        const lst = el('input', { class: 'inp', value: (f.steps || []).join(','), placeholder: 'Schrittnummern, z. B. 12,14' });
        const upd = () => { lst.parentElement && (lst.closest('.field').hidden = mode.value !== 'list'); a.v = `${gSel.value}{${mode.value === 'init' ? 'INIT' : mode.value === 'freeze' ? '*' : mode.value === 'list' ? lst.value.replace(/\s/g, '') : ''}}`; };
        [gSel, mode, lst].forEach((x) => x.addEventListener('input', upd));
        fields.append(fld('Teil-GRAFCET', gSel), fld('Situation', mode), fld('Schritte', lst));
        upd();
      } else {
        const tIn = el('textarea', { class: 'inp', rows: 2, placeholder: 'z. B. Werkstück spannen' });
        tIn.value = a.v || '';
        tIn.addEventListener('input', () => { a.v = tIn.value; });
        fields.append(fld('Beschreibung', tIn));
      }
    };
    for (const k of Object.keys(AK)) {
      const b = el('button', { type: 'button', dataset: { k }, class: 'gc-atype' }, el('i', null, AK[k].short || '▭'), AK[k].name);
      b.addEventListener('click', () => {
        if (a.k === k) return;
        const prevK = a.k;
        a.k = k;
        if ((k === 'A' || k === 'D' || k === 'E') && !/:=/.test(a.v || '')) a.v = a.v && prevK !== 'T' ? `${a.v}:=${k === 'D' ? '0' : '1'}` : '';
        if (k === 'N') a.v = String(a.v || '').replace(/:=.*/, '');
        if (k === 'F') a.v = '';
        draw();
      });
      types.append(b);
    }
    draw();
    const body = el('div', { class: 'gc-adlg' }, dl, types, hint, fields);
    const btns = [{ label: 'Abbrechen', value: null }, { label: isNew ? 'Hinzufügen' : 'Übernehmen', value: 'ok', primary: true }];
    if (!isNew) btns.unshift({ label: 'Löschen', value: 'del', danger: true });
    const r = await dialog({ title: `${isNew ? 'Aktion für' : 'Aktion in'} Schritt ${step.n}`, body, buttons: btns, wide: true });
    if (!r) return;
    if (r === 'ok' && !String(a.v || '').trim()) { toast('Aktion ohne Inhalt – nicht übernommen'); return; }
    this.change(() => {
      step.acts = step.acts || [];
      if (r === 'del') { step.acts = step.acts.filter((x) => x.id !== act.id); return; }
      if (a.k === 'N') a.v = String(a.v || '').trim();
      if (isNew) step.acts.push(a); else Object.assign(act, a);
      const name = a.k === 'N' ? a.v : a.k !== 'T' && a.k !== 'F' ? (tryAssign(a.v).a || {}).lhs : null;
      if (name && /^-?[A-Za-z0-9_ÄÖÜäöüß%][A-Za-z0-9_.ÄÖÜäöüß%]*$/.test(name) && !this.vars.some((v) => v.name === name)) { const gv = guessVar(name); this.vars.push({ id: 'v' + uid(), name, addr: '', kind: gv.kind === 'in' ? 'out' : gv.kind, dt: gv.dt, c: gv.c, btn: false, nc: false }); }
    });
  }

  // ------------------------------------------------------------ Zuordnungstabelle
  renderVars() {
    const vars = this.vars;
    const used = this.usedVars();
    const missing = [...used.keys()].filter((n) => !vars.some((v) => v.name === n));
    const head = el('div', { class: 'gc-phead' },
      el('div', { class: 'gc-vbar' },
        el('b', null, 'Zuordnungstabelle'),
        el('button', { class: 'btn sm primary', onclick: () => this.change(() => { vars.push({ id: 'v' + uid(), name: '', addr: '', kind: 'in', dt: 'BOOL', c: '', btn: false, nc: false }); }) }, el('span', { class: 'gc-i', html: icon('plus') }), 'Variable'),
        missing.length ? el('button', { class: 'btn sm', onclick: () => this.addMissing() }, `${missing.length} fehlende übernehmen`) : null,
        el('button', { class: 'btn sm', onclick: (e) => menu(e.currentTarget, [
          { title: 'Adressen automatisch vergeben' },
          { label: 'Siemens deutsch (E 0.0 / A 0.0)', run: () => this.change(() => { this.nb.gcOpt.addr = 'de'; autoAddr(this.sortedVars(), 'de'); }) },
          { label: 'IEC 61131 (%I0.0 / %Q0.0)', run: () => this.change(() => { this.nb.gcOpt.addr = 'iec'; autoAddr(this.sortedVars(), 'iec'); }) },
          { sep: true },
          { label: 'Sortieren (Eingänge, Ausgänge, Merker)', icon: 'sort', run: () => this.change(() => { this.nb.gcVars = this.sortedVars(); }) },
          { label: 'Als CSV exportieren', icon: 'download', run: () => this.exportVarsCsv() },
        ]) }, 'Adressen …')),
      el('div', { class: 'gc-vcols' }, ...['Symbol', 'Adresse', 'Art', 'Typ', 'Kommentar', ''].map((x) => el('span', null, x))));
    const list = el('div', { class: 'gc-vrows' });
    for (const v of vars) {
      const name = el('input', { class: 'gc-in gc-vn', value: v.name, placeholder: 'S1', autocapitalize: 'off', spellcheck: 'false' });
      this.bindInput(name, () => v.name, (x) => { v.name = x.trim(); }, false);
      const addr = el('input', { class: 'gc-in', value: v.addr || '', placeholder: this.nb.gcOpt.addr === 'iec' ? '%I0.0' : 'E 0.0', autocapitalize: 'off' });
      this.bindInput(addr, () => v.addr, (x) => { v.addr = x; });
      const kind = el('select', { class: 'gc-in' }, Object.entries(KIND).map(([k, l]) => el('option', { value: k, selected: v.kind === k }, l)));
      kind.addEventListener('change', () => this.change(() => { v.kind = kind.value; if (v.kind === 'cnt') v.dt = 'INT'; }));
      const dt = el('select', { class: 'gc-in' }, ['BOOL', 'INT'].map((k) => el('option', { value: k, selected: v.dt === k }, k)));
      dt.addEventListener('change', () => this.change(() => { v.dt = dt.value; }));
      const cmt = el('input', { class: 'gc-in', value: v.c || '', placeholder: 'Bedeutung' });
      this.bindInput(cmt, () => v.c, (x) => { v.c = x; });
      const flags = v.kind === 'in' ? el('div', { class: 'gc-vflags' },
        el('label', { title: 'Öffner: Signal ist 1, solange nicht betätigt (z. B. Not-Halt)' }, el('input', { type: 'checkbox', checked: v.nc, onchange: (e) => this.change(() => { v.nc = e.target.checked; }, true) }), 'Öffner'),
        el('label', { title: 'In der Simulation nur so lange 1, wie man drückt' }, el('input', { type: 'checkbox', checked: v.btn, onchange: (e) => this.change(() => { v.btn = e.target.checked; }, true) }), 'Taster')) : null;
      const u = used.get(v.name);
      list.append(el('div', { class: `gc-vrow k-${v.kind} ${u ? '' : 'unused'}` }, name, addr, kind, dt, el('div', { class: 'gc-vc' }, cmt, flags, u ? null : el('small', null, 'nicht verwendet')),
        el('button', { class: 'gc-dots', 'aria-label': 'Löschen', html: icon('trash'), onclick: () => this.change(() => { this.nb.gcVars = this.vars.filter((x) => x !== v); }) })));
    }
    if (!vars.length) list.append(el('p', { class: 'gc-note' }, 'Noch keine Variablen. Trage Eingänge (Taster, Sensoren) und Ausgänge (Ventile, Schütze, Leuchten) ein – oder lass sie aus dem Ablauf übernehmen.'));
    this.pane.replaceChildren(head, list);
  }
  usedVars() {
    const m = new Map();
    const stepNs = new Set(this.graphs().flatMap((g) => stepsOf(g.seq).map((s) => s.n)));
    const add = (n, kind) => { if (/^X/.test(n) && stepNs.has(n.slice(1))) return; if (!m.has(n)) m.set(n, kind); };
    const P = compile(this.graphs());
    const vs = (ast, k) => { if (!ast) return; const visit = (x) => { if (!x || typeof x !== 'object') return; if (x.op === 'var') add(x.n, k); for (const q of ['a', 'b', 'l', 'r']) { const c = x[q]; if (Array.isArray(c)) c.forEach(visit); else visit(c); } }; visit(ast); };
    for (const t of P.trans) vs(t.ast, 'in');
    for (const s of P.steps) for (const a of s.acts) {
      if (a.k === 'N' && a.v) { add(a.v.trim(), 'out'); if (a.cond) vs(tryCond(a.cond).ast, 'in'); }
      if (a.k === 'A' || a.k === 'D' || a.k === 'E') { const r = tryAssign(a.v); if (r.a) { add(r.a.lhs, 'out'); vs(r.a.rhs, 'mem'); } if (a.k === 'E') vs(tryCond(a.ev).ast, 'in'); }
    }
    return m;
  }
  addMissing() {
    const used = this.usedVars();
    this.change(() => {
      for (const [n, role] of used) {
        if (this.vars.some((v) => v.name === n)) continue;
        const gv = guessVar(n);
        let kind = gv.kind;
        if (role === 'out' && kind === 'in') kind = 'out';
        if (role === 'in' && kind === 'out') kind = 'in';
        this.vars.push({ id: 'v' + uid(), name: n, addr: '', kind, dt: kind === 'cnt' ? 'INT' : 'BOOL', c: gv.c, btn: !!gv.btn, nc: !!gv.nc });
      }
      const order = { in: 0, out: 1, mem: 2, cnt: 3 };
      this.nb.gcVars = this.sortedVars();
      if (this.vars.every((v) => !v.addr)) autoAddr(this.nb.gcVars, this.nb.gcOpt.addr || 'de');
      void order;
    });
    toast('Variablen übernommen – Art und Kommentar bitte prüfen');
  }
  sortedVars() {
    const order = { in: 0, out: 1, mem: 2, cnt: 3 };
    return [...this.vars].sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name, 'de', { numeric: true }));
  }

  // ------------------------------------------------------------ Teil-GRAFCETs
  graphMenu(anchor) {
    menu(anchor, [
      { title: 'Teil-GRAFCETs' },
      ...this.pages.map((p, i) => ({ label: `${p.gc.name}${p.gc.title ? ' – ' + p.gc.title : ''}`, icon: 'pages', checked: i === this.gi, run: () => { this.gi = i; this.sel = null; this.refresh(); this.fit(); } })),
      { sep: true },
      { label: 'Neuer Teil-GRAFCET', icon: 'plus', run: () => this.addGraph() },
      { label: 'Teil-GRAFCET duplizieren', icon: 'duplicate', run: () => this.dupGraph() },
      { label: 'Umbenennen …', icon: 'text', run: () => this.renameGraph() },
      { label: 'Nach vorne', icon: 'arrowUp', disabled: this.gi === 0, run: () => this.moveGraph(-1) },
      { label: 'Löschen', icon: 'trash', danger: true, disabled: this.pages.length < 2, run: () => this.delGraph() },
    ]);
  }
  addGraph(gc) {
    this.change(() => {
      const p = store.newPage(this.nb.id, { template: 'blank' });
      p.sec = this.nb.sections[0].id;
      const names = new Set(this.graphs().map((g) => g.name));
      let k = this.pages.length + 1; while (names.has(`G${k}`)) k++;
      p.gc = gc || newGraph(`G${k}`, Math.ceil(this.no() / 10) * 10);
      this.pages.push(p);
      this.gi = this.pages.length - 1;
    });
    this.fit();
    toast(`${this.g.name} angelegt`);
  }
  dupGraph() {
    const copy = JSON.parse(JSON.stringify(this.g));
    const idMap = new Map();
    walk(copy.seq, (it) => { const n = it.id[0] + uid(); idMap.set(it.id, n); it.id = n; if (it.acts) it.acts.forEach((a) => { a.id = 'a' + uid(); }); });
    walk(copy.seq, (it) => { if (it.t === 'J') it.to = idMap.get(it.to) || it.to; });
    const base = this.no();
    const off = Math.ceil(base / 10) * 10;
    const map = new Map(); let k = 0;
    for (const s of stepsOf(copy.seq)) { map.set(s.n, String(off + k)); s.n = String(off + k); k++; }
    const re = /(^|[^A-Za-z0-9_])X([A-Za-z0-9_]+)(?![A-Za-z0-9_])/g;
    walk(copy.seq, (it) => { if (it.t === 'T') it.cond = String(it.cond || '').replace(re, (m, p, n) => (map.has(n) ? `${p}X${map.get(n)}` : m)); });
    copy.name = copy.name + '_2';
    this.addGraph(copy);
  }
  async renameGraph() {
    const v = await prompt('Teil-GRAFCET benennen (z. B. G2 oder GSicherheit)', this.g.name, { okLabel: 'Umbenennen' });
    if (!v) return;
    this.change(() => { const nv = v.replace(/\s+/g, '_'); this.renameGraphRefs(this.g.name, nv); this.g.name = nv; });
  }
  moveGraph(d) { this.change(() => { const j = this.gi + d; [this.pages[this.gi], this.pages[j]] = [this.pages[j], this.pages[this.gi]]; this.gi = j; }); }
  async delGraph() {
    if (!(await confirm(`${this.g.name} löschen?`, 'Der Teil-GRAFCET mit allen Schritten wird gelöscht (Rückgängig möglich).', 'Löschen', true))) return;
    this.change(() => { const [p] = this.pages.splice(this.gi, 1); (this.removed = this.removed || []).push(p.id); this.gi = Math.max(0, this.gi - 1); });
    this.fit();
  }

  // ------------------------------------------------------------ Plan zeichnen
  theme() { return isDarkUI() ? THEME_DARK : THEME_LIGHT; }
  layout() {
    if (!this.L) {
      const pen = new CanvasPen(this.ctx, this.theme());
      const opt = { comments: this.nb.gcOpt.comments !== false, jumpLines: this.nb.gcOpt.jumpLines !== false, head: true };
      this.ctx.save();
      // In der Simulation alle Teil-GRAFCETs nebeneinander, sonst nur den gewählten
      const list = this.sim && this.pages.length > 1 ? this.graphs() : [this.g];
      let ox = 0, h = 0;
      this.Ls = list.map((g) => { const L = layoutGraph(g, pen, opt); const r = { g, L, ox }; ox += L.w + 24; h = Math.max(h, L.h); return r; });
      this.ctx.restore();
      const main = this.Ls.find((x) => x.g === this.g) || this.Ls[0];
      this.L = { ...main.L, w: ox - 24, h, ox: main.ox };
      const size = `${Math.round(this.L.w)}x${Math.round(this.L.h)}`;
      if (this.lastSize && this.lastSize !== size && !this.userView) requestAnimationFrame(() => this.fit());
      this.lastSize = size;
    }
    return this.L;
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.draw();
  }
  fit() {
    if (!this.W) this.resize();
    const L = this.layout();
    const padT = this.sim ? (this.narrow ? 70 : 50) : 16, padB = this.selBar.hidden ? 70 : 110;
    const s = Math.max(0.3, Math.min(1.7, (this.W - 32) / L.w, (this.H - padT - padB) / L.h));
    this.view = { s, x: Math.max(16, (this.W - L.w * s) / 2), y: padT + Math.max(0, (this.H - padT - padB - L.h * s) / 2) };
    this.userView = false;
    this.draw();
  }
  drawSoon() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
  draw() {
    if (!this.isOpen || !this.W) return;
    const c = this.ctx, dpr = this.dpr, th = this.theme();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    const L = this.layout();
    const v = this.view;
    c.save();
    c.translate(v.x, v.y); c.scale(v.s, v.s);
    const pen = new CanvasPen(c, th);
    for (const part of this.Ls) {
      c.save();
      c.translate(part.ox, 0);
      c.shadowColor = 'rgba(0,0,0,.12)'; c.shadowBlur = 18; c.shadowOffsetY = 4;
      c.fillStyle = th.paper; c.fillRect(0, 0, part.L.w, L.h);
      c.shadowColor = 'transparent';
      drawGraph(pen, part.g, part.L, th, { sim: this.sim, sel: part.g === this.g ? this.sel : null, issues: this.issues, head: true });
      if (part.g === this.g) this.drawLinks(pen, th, v.s);
      c.restore();
    }
    c.restore();
  }

  // ------------------------------------------------------------ Bedienung im Plan
  toWorld(e) { const r = this.canvas.getBoundingClientRect(); const ox = (this.L && this.L.ox) || 0; return { x: (e.clientX - r.left - this.view.x) / this.view.s - ox, y: (e.clientY - r.top - this.view.y) / this.view.s, sx: e.clientX - r.left, sy: e.clientY - r.top }; }
  /** Zieh-Griffe zum Verbinden (Rücksprung/Sprung per Linie ziehen) */
  linkHandles() {
    if (this.sim || !this.L) return [];
    const L = this.L, out = [];
    for (const n of L.nodes) {
      if (n.kind === 'T') {
        const f = find(this.g.seq, n.id); if (!f) continue;
        const open = !f.arr[f.i + 1] && f.arr === this.g.seq;
        if (open || this.linkAll || this.sel === n.id) out.push({ src: n.id, x: n.cx, y: n.cy + 15, open });
      } else if (n.kind === 'S' && this.sel === n.id) {
        const f = find(this.g.seq, n.id);
        if (f && !f.arr[f.i + 1] && !(f.ctx.owner && f.ctx.owner.t === 'AND')) out.push({ src: n.id, x: n.x + n.w / 2, y: n.y + n.h + 14 });
      }
    }
    for (const j of L.jumps) if (this.linkAll || this.sel === j.id) out.push({ src: j.id, x: j.x, y: j.y + 16 });
    return out;
  }
  setLinkAll(on) {
    this.linkAll = on;
    this.root.querySelector('.gc-linkbtn').classList.toggle('on', on);
    this.root.querySelector('.gc-linkhint').hidden = !on;
    this.draw();
  }
  drawLinks(pen, th, s) {
    const c = this.ctx, r = 13 / s;
    const k = this.link;
    if (k) {
      if (k.tgt) { const n = this.L.nodes.find((q) => q.kind === 'S' && q.id === k.tgt); if (n) pen.rect(n.x - 5, n.y - 5, n.w + 10, n.h + 10, null, th.sel, 2.4 / s, 6); }
      pen.line([k.x0, k.y0, k.x, k.y], th.sel, 2 / s, [6 / s, 4 / s]);
      pen.circle(k.x, k.y, 5 / s, th.sel);
    }
    for (const h of this.linkHandles()) {
      if (k && k.src === h.src) continue;
      c.save(); c.translate(h.x, h.y); c.scale(1 / s, 1 / s);
      c.shadowColor = 'rgba(80,60,255,.45)'; c.shadowBlur = 10;
      pen.circle(0, 0, 13, th.sel, '#fff', 2.2);
      c.shadowColor = 'transparent';
      pen.line([0, 6, 0, -5], '#fff', 2.2); pen.line([-4.5, -0.5, 0, -6, 4.5, -0.5], '#fff', 2.2);
      if (h.open && !this.linkAll) {
        const t = 'ziehen = verbinden', tw = pen.measure(t, 12, 600) + 16;
        pen.rect(-tw / 2, 18, tw, 22, th.sel, null, 0, 11);
        pen.text(0, 29, t, 12, '#fff', 'center', 600);
      }
      c.restore();
    }
  }
  async connect(src, to) {
    const f = find(this.g.seq, src); if (!f) return;
    const tgt = stepsOf(this.g.seq).find((x) => x.id === to);
    const done = () => toast(`Verbunden mit Schritt ${tgt ? tgt.n : ''}`);
    if (f.it.t === 'J') { this.change(() => { f.it.to = to; }); done(); return; }
    if (f.ctx.owner && f.ctx.owner.t === 'AND') { toast('Aus einer UND-Verzweigung darf nicht herausgesprungen werden.'); return; }
    const nx = f.arr[f.i + 1];
    if (f.it.t === 'S') {
      if (nx) return;
      const t = newTrans('');
      this.change(() => { f.arr.push(t, { t: 'J', id: 'j' + uid(), to }); });
      this.select(t.id); toast('Verbunden – jetzt die Übergangsbedingung eintragen'); return;
    }
    if (nx && nx.t === 'J') { this.change(() => { nx.to = to; }); done(); return; }
    if (nx) {
      const ok = await confirm('Verbinden', 'Nach dieser Transition folgen noch Elemente. Die Verbindung beendet die Folge hier – die nachfolgenden Elemente werden entfernt.', 'Ersetzen', true);
      if (!ok) return;
    }
    this.change(() => { f.arr.splice(f.i + 1, f.arr.length, { t: 'J', id: 'j' + uid(), to }); });
    done();
  }
  onDown(e) {
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.toWorld(e);
    if (!this.pointers.size && !this.sim) {
      const h = this.linkHandles().find((q) => Math.hypot(q.x - p.x, q.y - p.y) * this.view.s < 26);
      if (h) { this.link = { src: h.src, x0: h.x, y0: h.y, x: p.x, y: p.y, moved: false, id: e.pointerId }; this.drawSoon(); return; }
    }
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) this.drag = { sx: p.sx, sy: p.sy, vx: this.view.x, vy: this.view.y, moved: false, t: Date.now() };
    else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2, v: { ...this.view } };
      if (this.drag) this.drag.moved = true;
    }
  }
  onMove(e) {
    if (this.link && this.link.id === e.pointerId) {
      const p = this.toWorld(e), k = this.link;
      k.x = p.x; k.y = p.y;
      if (Math.hypot(k.x - k.x0, k.y - k.y0) * this.view.s > 8) k.moved = true;
      const h = hitTest(this.L, p.x, p.y);
      k.tgt = h && h.kind === 'S' ? h.id : null;
      this.drawSoon(); return;
    }
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.toWorld(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.sx - b.sx, a.sy - b.sy), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
      const P0 = this.pinch, s = Math.max(0.2, Math.min(4, P0.v.s * d / Math.max(1, P0.d)));
      this.view = { s, x: cx - (P0.cx - P0.v.x) * (s / P0.v.s), y: cy - (P0.cy - P0.v.y) * (s / P0.v.s) };
      this.userView = true;
      this.drawSoon();
      return;
    }
    const D = this.drag;
    if (!D) return;
    if (Math.hypot(p.sx - D.sx, p.sy - D.sy) > 6) D.moved = true;
    if (D.moved) { this.view.x = D.vx + p.sx - D.sx; this.view.y = D.vy + p.sy - D.sy; this.userView = true; this.drawSoon(); }
  }
  onUp(e, cancel) {
    if (this.link && this.link.id === e.pointerId) {
      const k = this.link; this.link = null; this.draw();
      if (cancel) return;
      if (k.tgt) this.connect(k.src, k.tgt);
      else if (!k.moved) toast('Zum Verbinden den Punkt auf einen Schritt ziehen');
      else toast('Bitte auf einem Schritt loslassen');
      return;
    }
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 1) { const q = [...this.pointers.values()][0]; this.drag = { sx: q.sx, sy: q.sy, vx: this.view.x, vy: this.view.y, moved: true }; return; }
    const D = this.drag; this.drag = null;
    if (cancel || !D || D.moved || !p) return;
    const L = this.layout();
    const h = hitTest(L, p.x, p.y);
    const now = Date.now();
    const dbl = h && this.lastTap && this.lastTap.id === h.id && now - this.lastTap.t < 380;
    this.lastTap = h ? { id: h.id, t: now } : null;
    if (!h) { this.select(null); return; }
    this.select(h.id);
    if (dbl) this.editSel();
  }
  onWheel(e) {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const f = Math.exp(-e.deltaY * 0.01), mx = e.clientX - r.left, my = e.clientY - r.top;
      const s = Math.max(0.2, Math.min(4, this.view.s * f));
      this.view = { s, x: mx - (mx - this.view.x) * (s / this.view.s), y: my - (my - this.view.y) * (s / this.view.s) };
    } else { this.view.x -= e.deltaX; this.view.y -= e.deltaY; }
    this.userView = true;
    this.drawSoon();
  }
  zoom(f) { this.userView = true; const s = Math.max(0.2, Math.min(4, this.view.s * f)); const cx = this.W / 2, cy = this.H / 2; this.view = { s, x: cx - (cx - this.view.x) * (s / this.view.s), y: cy - (cy - this.view.y) * (s / this.view.s) }; this.draw(); }

  /** Auswahl (aus Plan oder Tabelle) */
  select(id, fromTable) {
    let kind = null, step = null;
    if (id) {
      const f = find(this.g.seq, id);
      if (f) kind = f.it.t;
      else { for (const s of stepsOf(this.g.seq)) if ((s.acts || []).some((a) => a.id === id)) { kind = 'A'; step = s; } }
      if (!kind) id = null;
    }
    this.sel = id; this.selKind = kind; this.selStep = step ? step.id : null;
    this.markRows();
    this.draw();
    if (!fromTable && id) {
      const r = this.pane.querySelector(`.gc-row[data-id="${step ? step.id : id}"]`);
      if (r) r.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    this.selCtx();
  }
  selCtx() {
    const bar = this.selBar.querySelector('.ctx-inner');
    const id = this.sel, k = this.selKind;
    if (!id || this.sim) { this.selBar.hidden = true; return; }
    const B = (label, ic, run, cls = '') => el('button', { class: `ctx-btn ${cls}`, onclick: run }, ic ? el('span', { html: icon(ic) }) : null, label);
    const items = [];
    const f = find(this.g.seq, id);
    if (k === 'S') {
      const st = f.it;
      items.push(el('span', { class: 'gc-selname' }, `Schritt ${st.n}`), B('Bearbeiten', 'pen', () => this.editSel()), B('Aktion', 'plus', () => this.editAction(st, null)), B('Danach', 'plus', () => this.insertAfter(id)), B('UND', null, () => this.parallel(id)), B('ODER', null, () => this.alternative(id)), B('', 'trash', () => this.del(id), 'danger'));
    } else if (k === 'T') {
      items.push(el('span', { class: 'gc-selname' }, 'Transition'), B('Bedingung', 'pen', () => this.editSel()), B('Danach', 'plus', () => this.insertAfter(id)), B('ODER', null, () => this.alternative(id)), B('Sprung', 'undo', () => this.jumpFrom(id)), B('', 'trash', () => this.del(id), 'danger'));
    } else if (k === 'A') {
      const st = stepsOf(this.g.seq).find((s) => s.id === this.selStep);
      const a = st && st.acts.find((x) => x.id === id);
      items.push(el('span', { class: 'gc-selname' }, `Aktion ${a ? a.v : ''}`), B('Bearbeiten', 'pen', () => this.editAction(st, a)), B('', 'trash', () => this.change(() => { st.acts = st.acts.filter((x) => x !== a); this.sel = null; }), 'danger'));
    } else if (k === 'J') {
      items.push(el('span', { class: 'gc-selname' }, 'Sprung'), B('Ziel ändern', 'pen', async () => { const t = await this.pickStep('Sprung zu Schritt …', f.it.to); if (t) this.change(() => { f.it.to = t; }); }), B('', 'trash', () => this.del(id), 'danger'));
    } else if (k === 'OR' || k === 'AND') {
      items.push(el('span', { class: 'gc-selname' }, k === 'OR' ? 'ODER-Verzweigung' : 'UND-Verzweigung'), B('+ Zweig', null, () => this.addBranch(id)));
    }
    bar.replaceChildren(...items);
    this.selBar.hidden = !items.length;
  }
  /** Gewähltes Element bearbeiten: in der Tabelle fokussieren oder (schmal/Plan) als Dialog */
  async editSel() {
    const id = this.sel, k = this.selKind;
    if (!id) return;
    if (k === 'A') { const st = stepsOf(this.g.seq).find((s) => s.id === this.selStep); const a = st && st.acts.find((x) => x.id === id); if (a) this.editAction(st, a); return; }
    const f = find(this.g.seq, id); if (!f) return;
    const row = this.pane.querySelector(`.gc-row[data-id="${id}"]`);
    if (row && this.root.dataset.tab === 'ablauf' && !this.narrow) { const i = row.querySelector(k === 'T' ? '.gc-cond' : '.gc-cmt'); if (i) { i.focus(); i.select && i.select(); } return; }
    if (k === 'T') {
      const inp = el('input', { class: 'inp gc-cond', value: f.it.cond || '', autocapitalize: 'off', spellcheck: 'false', placeholder: `z. B. S1 ${condStyle.and} B1` });
      const prev = el('div', { class: 'gc-prev big' });
      const err = el('div', { class: 'gc-err' });
      const cmt = el('input', { class: 'inp', value: f.it.c || '', placeholder: 'Kommentar' });
      const upd = () => { const r = tryCond(inp.value); prev.innerHTML = r.ast ? fmtHtml(inp.value) : ''; err.textContent = r.err || ''; };
      inp.addEventListener('input', upd); upd();
      const wrap = el('div', { class: 'gc-tdlg' }, inp, prev, err, cmt);
      const r = await dialog({ title: 'Übergangsbedingung', body: wrap, buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }],
        onOpen: () => { this.showKbd(inp, f.it); wrap.insertBefore(this.kbd, cmt); setTimeout(() => inp.focus(), 80); } });
      this.hideKbd();
      if (r) this.change(() => { f.it.cond = inp.value; f.it.c = cmt.value; });
    } else if (k === 'S') {
      const st = f.it;
      const n = el('input', { class: 'inp', value: st.n });
      const c = el('input', { class: 'inp', value: st.c || '', placeholder: 'Beschreibung' });
      const init = el('input', { type: 'checkbox', class: 'switch', checked: st.init });
      const r = await dialog({ title: `Schritt ${st.n}`, body: el('div', { class: 'gc-tdlg' }, el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Nummer'), n), el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Beschreibung'), c), el('label', { class: 'row-toggle' }, el('span', null, 'Initialschritt'), init)), buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }] });
      if (r) this.change(() => { const nv = n.value.trim() || st.n; if (nv !== st.n) { this.renumberRefs(new Map([[st.n, nv]])); st.n = nv; } st.c = c.value; st.init = init.checked; });
    }
  }

  // ------------------------------------------------------------ Simulation
  startSim() {
    const P = compile(this.graphs());
    const hard = P.errors.filter((e) => e.level === 'err');
    if (hard.length) { toast(`Erst ${hard.length} Fehler beheben (Prüfen-Knopf).`, { ms: 3500 }); this.showIssues(); return; }
    this.sim = new GcRuntime(this.graphs(), this.vars);
    this.L = null;
    this.pressed = new Set();
    this.speed = this.speed || 1;
    this.running = true;
    this.trace = [];
    this.root.querySelector('.gc-play').innerHTML = icon('stop');
    this.root.querySelector('.gc-play').classList.add('on');
    this.sel = null; this.selCtx();
    this.applyTab();
    this.renderPane();
    this.legend.hidden = false;
    this.legend.innerHTML = '<span><i class="lg-a"></i>aktiver Schritt</span><span><i class="lg-ok"></i>schaltet</span><span><i class="lg-en"></i>freigegeben, Bedingung fehlt</span>';
    requestAnimationFrame(() => { this.resize(); this.fit(); });
    let last = performance.now(), acc = 0, lastDraw = 0;
    const tick = (now) => {
      if (!this.sim) return;
      const dt = Math.min(0.2, (now - last) / 1000); last = now;
      if (this.running) {
        acc += dt * this.speed;
        let changed = false;
        while (acc >= 0.02) { acc -= 0.02; const before = [...this.sim.active].join(); this.sim.cycle(0.02, this.inputMap()); if ([...this.sim.active].join() !== before) changed = true; this.record(); }
        if (changed || now - lastDraw > 100) { lastDraw = now; this.draw(); this.updateSim(); }
      }
      this.simRaf = requestAnimationFrame(tick);
    };
    this.simRaf = requestAnimationFrame(tick);
  }
  stopSim() {
    cancelAnimationFrame(this.simRaf);
    this.sim = null;
    this.L = null;
    this.root.querySelector('.gc-play').innerHTML = icon('play');
    this.root.querySelector('.gc-play').classList.remove('on');
    this.legend.hidden = true;
    this.applyTab();
    this.renderPane();
    requestAnimationFrame(() => { this.resize(); this.fit(); });
  }
  restartSim() { if (!this.sim) return; const inp = this.inputMap(); this.sim = new GcRuntime(this.graphs(), this.vars); this.sim.cycle(0, inp); this.trace = []; }
  inputMap() {
    const m = new Map();
    for (const v of this.vars) if (v.kind === 'in') { const p = this.pressed.has(v.name); m.set(v.name, v.nc ? !p : p); }
    return m;
  }
  record() {
    const t = this.trace;
    const sig = this.traceSignals();
    t.push({ t: this.sim.now, v: sig.map((s) => (s.x ? this.sim.active.has(s.x) : !!this.sim.get(s.n))) });
    while (t.length && this.sim.now - t[0].t > 20) t.shift();
  }
  traceSignals() {
    if (this._ts && this._tsFor === this.sim) return this._ts;
    const s = [...this.vars.filter((v) => v.kind === 'in' && v.dt !== 'INT').map((v) => ({ n: v.name })), ...this.vars.filter((v) => v.kind === 'out' && v.dt !== 'INT').map((v) => ({ n: v.name })), ...stepsOf(this.g.seq).map((x) => ({ n: 'X' + x.n, x: x.id }))];
    this._ts = s.slice(0, 18); this._tsFor = this.sim;
    return this._ts;
  }
  renderSim() {
    const ins = this.vars.filter((v) => v.kind === 'in');
    const outs = this.vars.filter((v) => v.kind !== 'in');
    const inBox = el('div', { class: 'gc-ins' });
    for (const v of ins) {
      const b = el('button', { class: `gc-inbtn ${v.btn ? 'tast' : ''}`, dataset: { n: v.name } }, el('i', { class: 'lamp' }), el('b', null, v.name), el('small', null, `${v.c || ''}${v.nc ? ' · Öffner' : ''}${v.btn ? ' · Taster' : ''}`));
      if (v.btn) {
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.pressed.add(v.name); this.updateSim(); });
        const up = () => { this.pressed.delete(v.name); this.updateSim(); };
        b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      } else b.addEventListener('click', () => { if (this.pressed.has(v.name)) this.pressed.delete(v.name); else this.pressed.add(v.name); this.updateSim(); });
      inBox.append(b);
    }
    if (!ins.length) inBox.append(el('p', { class: 'gc-note' }, 'Keine Eingänge in der Zuordnungstabelle. Unter „Zuordnung“ → „fehlende übernehmen“.'));
    const outBox = el('div', { class: 'gc-outs' }, outs.map((v) => el('div', { class: 'gc-out', dataset: { n: v.name } }, el('i', { class: 'lamp' }), el('b', null, v.name), el('span', { class: 'val' }), el('small', null, v.c || ''))));
    const speed = segmented([[0.25, '¼×'], [1, '1×'], [4, '4×']], this.speed, (s) => { this.speed = s; });
    const ctrl = el('div', { class: 'gc-simctl' },
      el('button', { class: 'btn sm', onclick: (e) => { this.running = !this.running; e.currentTarget.textContent = this.running ? 'Pause' : 'Weiter'; } }, this.running ? 'Pause' : 'Weiter'),
      el('button', { class: 'btn sm', onclick: () => { this.pressed.clear(); this.restartSim(); this.renderPane(); this.draw(); } }, 'Neustart'),
      speed,
      el('button', { class: 'btn sm primary', onclick: () => this.stopSim() }, 'Beenden'));
    this.traceCv = el('canvas', { class: 'gc-trace' });
    this.logEl = el('div', { class: 'gc-log' });
    this.activeEl = el('div', { class: 'gc-activ' });
    this.pane.replaceChildren(el('div', { class: 'gc-sim' },
      ctrl,
      el('h4', null, 'Eingänge ', el('small', null, 'antippen = Schalter, gedrückt halten bei Tastern')), inBox,
      el('h4', null, 'Ausgänge & Werte'), outBox,
      el('h4', null, 'Aktive Schritte'), this.activeEl,
      el('h4', null, 'Signal-Zeit-Verlauf ', el('small', null, 'letzte 20 s')), this.traceCv,
      el('h4', null, 'Protokoll'), this.logEl));
    this.updateSim();
  }
  updateSim() {
    if (!this.sim) return;
    const S = this.sim;
    this.pane.querySelectorAll('.gc-inbtn').forEach((b) => { const n = b.dataset.n; b.classList.toggle('on', this.pressed.has(n)); b.classList.toggle('hi', !!S.get(n)); });
    this.pane.querySelectorAll('.gc-out').forEach((o) => { const n = o.dataset.n; const v = S.get(n); const d = this.vars.find((x) => x.name === n); o.classList.toggle('on', !!v); o.querySelector('.val').textContent = d && d.dt === 'INT' ? String(v) : ''; });
    if (this.activeEl) {
      const items = [...S.active].map((id) => S.P.stepById.get(id)).filter(Boolean).sort((a, b) => a.g - b.g || String(a.n).localeCompare(String(b.n), 'de', { numeric: true }));
      this.activeEl.replaceChildren(...items.map((s) => el('span', { class: 'gc-achip' }, el('b', null, `${this.graphs()[s.g].name}: X${s.n}`), ` ${(S.stepTime(s.id) || 0).toFixed(1).replace('.', ',')} s`, s.src.c ? el('small', null, s.src.c) : null)));
    }
    if (this.logEl) {
      const L = S.log.slice(-8).reverse();
      const key = L.map((x) => x.t + x.text).join('|');
      if (key !== this.logKey) { this.logKey = key; this.logEl.replaceChildren(...L.map((x) => el('div', null, el('small', null, `${x.t.toFixed(2).replace('.', ',')} s`), ' ', x.text))); }
    }
    this.markRows();
    this.drawTrace();
  }
  drawTrace() {
    const cv = this.traceCv;
    if (!cv || !this.sim) return;
    const sig = this.traceSignals();
    const W = cv.clientWidth || 300, rowH = 16, H = sig.length * rowH + 18;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px'; }
    const c = cv.getContext('2d');
    const th = this.theme();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const x0 = 46, now = this.sim.now, span = 20;
    c.font = '600 10.5px -apple-system, Arial, sans-serif'; c.textBaseline = 'middle';
    sig.forEach((s, i) => {
      const y = 6 + i * rowH;
      c.fillStyle = s.x ? th.sub : th.text; c.fillText(s.n, 2, y + rowH / 2);
      c.strokeStyle = th.grid; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, y + rowH - 2); c.lineTo(W - 4, y + rowH - 2); c.stroke();
      c.strokeStyle = s.x ? th.act : th.sel; c.lineWidth = 1.6; c.beginPath();
      let first = true;
      for (const p of this.trace) {
        const x = x0 + (W - 4 - x0) * (1 - (now - p.t) / span);
        const yy = p.v[i] ? y + 3 : y + rowH - 2;
        if (first) { c.moveTo(x, yy); first = false; } else c.lineTo(x, yy);
      }
      c.stroke();
    });
    c.fillStyle = th.sub; c.font = '10px -apple-system, Arial, sans-serif';
    for (let k = 0; k <= 4; k++) { const x = x0 + (W - 4 - x0) * (k / 4); c.fillText(`${-span + k * 5} s`, x - (k === 4 ? 18 : 6), H - 5); }
  }

  // ------------------------------------------------------------ Prüfen
  async showIssues() {
    const list = el('div', { class: 'issue-list' });
    const iss = this.issues || [];
    if (!iss.length) list.append(el('div', { class: 'issue ok' }, el('span', { html: icon('checkCircle') }), 'Alles in Ordnung – Struktur, Bedingungen und Zuordnung passen.'));
    const where = (id) => { for (let gi = 0; gi < this.pages.length; gi++) { const g = this.pages[gi].gc; if (find(g.seq, id)) return gi; } return -1; };
    for (const i of iss) {
      const gi = where(i.id);
      const b = el('button', { class: `issue lv-${i.level}` }, el('span', { class: 'issue-dot' }), el('span', null, (gi >= 0 && this.pages.length > 1 ? `${this.pages[gi].gc.name}: ` : '') + i.text));
      b.dataset.id = i.id; b.dataset.gi = gi;
      list.append(b);
    }
    const missing = iss.filter((i) => i.fix === 'vars').length;
    const btns = [{ label: 'Schließen', value: null, primary: !missing }];
    if (missing) btns.push({ label: `${missing} Variablen übernehmen`, value: 'vars', primary: true });
    const r = await dialog({ title: iss.length ? `Prüfen: ${iss.filter((i) => i.level === 'err').length} Fehler, ${iss.filter((i) => i.level === 'warn').length} Warnungen, ${iss.filter((i) => i.level === 'info').length} Hinweise` : 'Prüfen', body: list, buttons: btns,
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.issue[data-id]'); if (b) close({ id: b.dataset.id, gi: +b.dataset.gi }); }) });
    if (r === 'vars') { this.addMissing(); return; }
    if (r && r.id) { if (r.gi >= 0 && r.gi !== this.gi) { this.gi = r.gi; this.refresh(); this.fit(); } this.select(r.id); }
  }

  // ------------------------------------------------------------ Mehr-Menü
  moreMenu(anchor) {
    const o = this.nb.gcOpt;
    menu(anchor, [
      { label: 'Vorlage / Beispiel laden …', icon: 'book', run: () => this.loadExample() },
      { label: 'SPS-Code (Strukturierter Text) …', icon: 'circuit', run: () => this.showST() },
      { sep: true },
      { label: 'PDF – Plan + Tabellen', icon: 'pdf', run: () => this.exportPdf() },
      { label: 'PNG – dieser Plan', icon: 'image', run: () => this.exportPng() },
      { label: 'SVG – dieser Plan (Vektor)', icon: 'image', run: () => this.exportSvg() },
      { label: 'Ablauftabelle (CSV)', icon: 'list', run: () => this.exportTableCsv() },
      { label: 'Zuordnungstabelle (CSV)', icon: 'list', run: () => this.exportVarsCsv() },
      { sep: true },
      { label: 'Kommentare im Plan', icon: 'text', checked: o.comments !== false, run: () => { o.comments = o.comments === false; this.change(() => {}); this.L = null; this.draw(); } },
      { label: 'Bedingungen im Kästchen', icon: 'shapes', checked: o.condBox !== false, run: () => { o.condBox = o.condBox === false; this.restyle(); } },
      { label: 'UND als * (statt ·)', icon: 'text', checked: o.andSym !== '·', run: () => { o.andSym = o.andSym === '·' ? '*' : '·'; this.restyle(); } },
      { label: 'Rücksprünge als Linie', icon: 'undo', checked: o.jumpLines !== false, run: () => { o.jumpLines = o.jumpLines === false; this.L = null; this.saveSoon(); this.draw(); } },
      { label: 'Schritte neu nummerieren', icon: 'list', run: () => this.renumberAll() },
      { label: 'Kurzanleitung GRAFCET', icon: 'info', run: () => this.help() },
    ]);
  }
  restyle() { setCondStyle(this.nb.gcOpt); this.L = null; this.saveSoon(); this.refresh(); this.draw(); }
  async loadExample() {
    const ex = examples();
    const list = el('div', { class: 'move-list' });
    ex.forEach((x, i) => list.append(el('button', { class: 'move-item gc-exitem', dataset: { i } }, el('b', null, x.name), el('span', null, x.desc))));
    const r = await dialog({ title: 'Vorlage laden', body: el('div', null, el('p', { class: 'field-hint' }, 'Ersetzt den aktuellen GRAFCET samt Zuordnungstabelle (Rückgängig möglich).'), list), buttons: [{ label: 'Abbrechen', value: null }],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(+b.dataset.i); }) });
    if (r == null) return;
    const x = ex[r];
    this.change(() => {
      x.graphs.forEach((gc, i) => {
        if (!this.pages[i]) { const p = store.newPage(this.nb.id, { template: 'blank' }); p.sec = this.nb.sections[0].id; this.pages.push(p); }
        this.pages[i].gc = gc;
      });
      const extra = this.pages.splice(x.graphs.length);
      (this.removed = this.removed || []).push(...extra.map((p) => p.id));
      this.nb.gcVars = x.vars;
      autoAddr(this.nb.gcVars, this.nb.gcOpt.addr || 'de');
      this.gi = 0; this.sel = null;
    });
    this.fit();
    toast(`„${x.name}“ geladen – mit ▶ simulieren`);
  }
  help() {
    const H = (t) => el('h4', null, t);
    const R = (a, b) => el('div', { class: 'gc-hrow' }, el('code', null, a), el('span', null, b));
    dialog({ title: 'GRAFCET-Kurzanleitung (DIN EN 60848)', wide: true, body: el('div', { class: 'gc-helpdlg' },
      H('Aufbau'),
      el('p', null, 'Ein GRAFCET wechselt immer ab: Schritt → Transition → Schritt … Der Initialschritt (doppelter Rahmen) ist beim Start aktiv. Eine Transition schaltet, wenn alle Schritte davor aktiv sind und ihre Bedingung wahr ist – dann werden die Schritte davor inaktiv und die Schritte danach aktiv.'),
      R('ODER-Verzweigung', 'mehrere Wege, genau einer wird gewählt – Bedingungen gegenseitig verriegeln (z. B. S2 und ¬S2)'),
      R('UND-Verzweigung', 'Doppellinie: alle Zweige laufen gleichzeitig; danach wartet die Synchronisation, bis alle Zweige fertig sind'),
      R('Sprung', 'Rücksprung oder Wiederholung zu einem früheren Schritt – im Plan den blauen Pfeil-Punkt unter einer Transition auf den Ziel-Schritt ziehen'),
      H('Bedingungen'),
      R('S1 · B1   oder   S1 * B1', 'UND'), R('S1 + S2', 'ODER'), R('¬B1   oder   !B1', 'NICHT – wird mit Überstrich gezeichnet'),
      R('↑B1  /  ↓B1', 'steigende / fallende Flanke'), R('5s/X2', '5 Sekunden, nachdem Schritt 2 aktiv wurde (Einschaltverzögerung)'), R('B1/3s', 'Ausschaltverzögerung von B1'),
      R('[C1≥3]', 'Vergleich (=, ≠, <, >, ≤, ≥)'), R('1', 'immer wahr (=1)'), R('X5', 'Schritt 5 ist aktiv'),
      H('Aktionen'),
      R('Y1', 'kontinuierlich: Y1 = 1, solange der Schritt aktiv ist'), R('Y1 mit Bedingung B3', 'nur wenn B3 = 1 (Zuweisungsbedingung über dem Kasten)'),
      R('3s/X4 → Y1', 'verzögert: Y1 erst nach 3 s'), R('¬(3s/X4) → Y1', 'begrenzt: Y1 nur in den ersten 3 s'),
      R('↑ Q1:=1', 'speichernd bei Aktivierung (bleibt gesetzt, bis Q1:=0)'), R('↓ C1:=0', 'speichernd bei Deaktivierung'), R('⚑ ↑B1 → C1:=C1+1', 'speichernd bei Ereignis (zählen)'),
      R('G2{INIT}', 'Zwangssteuerung: Teil-GRAFCET G2 in Initialsituation zwingen; G2{} alles aus, G2{*} einfrieren, G2{12,14} bestimmte Schritte'),
      H('Bedienung'),
      el('p', null, 'Links die Ablauftabelle, rechts entsteht der Plan automatisch. Im Plan antippen = auswählen, doppelt tippen = bearbeiten, zwei Finger = zoomen. ▶ startet die Simulation mit Tastern, Signal-Zeit-Verlauf und Protokoll. ⋯ → SPS-Code erzeugt Strukturierten Text für die Steuerung.')),
    buttons: [{ label: 'OK', value: true, primary: true }] });
  }
  async showST() {
    const code = toST(this.graphs(), this.vars, this.nb.name);
    const ta = el('textarea', { class: 'inp gc-code', rows: 18, readonly: true, spellcheck: 'false' });
    ta.value = code;
    const r = await dialog({ title: 'SPS-Code (IEC 61131-3 ST)', wide: true, body: el('div', null, el('p', { class: 'field-hint' }, 'Schrittkette als Strukturierter Text, z. B. für TIA Portal (SCL) oder CODESYS. Zeiten als TON/TOF, Flanken als R_TRIG/F_TRIG.'), ta),
      buttons: [{ label: 'Schließen', value: null }, { label: 'Kopieren', value: 'copy' }, { label: 'Als Datei', value: 'file', primary: true }] });
    if (r === 'copy') { try { await navigator.clipboard.writeText(code); toast('Code kopiert'); } catch (e) { ta.select(); toast('Kopieren nicht erlaubt – Text ist markiert'); } }
    if (r === 'file') shareOrDownload(new Blob([code], { type: 'text/plain' }), safeFileName(this.nb.name) + '.st');
  }

  // ------------------------------------------------------------ Export
  renderGraphCanvas(gi, k = 2, withFrame = true) {
    const g = this.pages[gi].gc;
    const th = THEME_LIGHT;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const L = layoutGraph(g, new CanvasPen(ctx, th), { comments: this.nb.gcOpt.comments !== false, jumpLines: this.nb.gcOpt.jumpLines !== false, head: true });
    const pad = withFrame ? 20 : 0;
    k = Math.min(k, Math.sqrt(14e6 / ((L.w + pad * 2) * (L.h + pad * 2))));
    c.width = Math.ceil((L.w + pad * 2) * k); c.height = Math.ceil((L.h + pad * 2) * k);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, L.w + pad * 2, L.h + pad * 2);
    ctx.translate(pad, pad);
    drawGraph(new CanvasPen(ctx, th), g, L, th, { head: true });
    return { c, L, k };
  }
  async exportPng() {
    const { c } = this.renderGraphCanvas(this.gi, 3);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    shareOrDownload(blob, `${safeFileName(this.nb.name)}_${this.g.name}.png`);
  }
  exportSvg() {
    const m = document.createElement('canvas').getContext('2d');
    const pen = new SvgPen(m);
    const L = layoutGraph(this.g, pen, { comments: this.nb.gcOpt.comments !== false, jumpLines: this.nb.gcOpt.jumpLines !== false, head: true });
    drawGraph(pen, this.g, L, THEME_LIGHT, { head: true });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(L.w)}" height="${Math.ceil(L.h)}" viewBox="0 0 ${Math.ceil(L.w)} ${Math.ceil(L.h)}"><rect width="100%" height="100%" fill="#fff"/>${pen.out.join('')}</svg>`;
    shareOrDownload(new Blob([svg], { type: 'image/svg+xml' }), `${safeFileName(this.nb.name)}_${this.g.name}.svg`);
  }
  tableRows() {
    const rows = [];
    const P = compile(this.graphs());
    const trById = new Map(P.trans.map((t, i) => [t.id, { t, i }]));
    this.graphs().forEach((g) => {
      walk(g.seq, (it) => {
        if (it.t === 'S') rows.push([g.name, `Schritt ${it.n}${it.init ? ' (Initial)' : ''}`, (it.acts || []).map((a) => actText(a)).join('; '), it.c || '', '']);
        if (it.t === 'T') { const x = trById.get(it.id); rows.push([g.name, `T${x ? x.i + 1 : ''}`, condText(it.cond), it.c || '', x ? `${x.t.from.map((id) => P.stepById.get(id).n).join('+')} → ${x.t.to.map((id) => P.stepById.get(id).n).join('+')}` : '']); }
      });
    });
    return rows;
  }
  exportTableCsv() {
    const rows = [['Teil-GRAFCET', 'Element', 'Aktionen / Bedingung', 'Kommentar', 'von → nach'], ...this.tableRows()];
    shareOrDownload(new Blob(['﻿' + rows.map((r) => r.map(csv).join(';')).join('\r\n')], { type: 'text/csv' }), `${safeFileName(this.nb.name)}_Ablauftabelle.csv`);
  }
  exportVarsCsv() {
    const rows = [['Symbol', 'Adresse', 'Art', 'Datentyp', 'Kommentar', 'Öffner'], ...this.vars.map((v) => [v.name, v.addr || '', KIND[v.kind], v.dt, v.c || '', v.nc ? 'ja' : ''])];
    shareOrDownload(new Blob(['﻿' + rows.map((r) => r.map(csv).join(';')).join('\r\n')], { type: 'text/csv' }), `${safeFileName(this.nb.name)}_Zuordnung.csv`);
  }
  async exportPdf() {
    await this.save();
    const PW = 210, PH = 297, k = 6; // mm, px/mm
    const imgs = [];
    const page = () => { const c = document.createElement('canvas'); c.width = PW * k; c.height = PH * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.scale(k, k); return { c, x }; };
    const frame = (x, title, no) => {
      x.strokeStyle = '#222'; x.lineWidth = 0.35; x.strokeRect(10, 10, PW - 20, PH - 20);
      x.fillStyle = '#222'; x.font = '600 4.2px Arial'; x.textBaseline = 'middle';
      x.fillText(this.nb.name, 14, PH - 15);
      x.font = '3.4px Arial'; x.fillText(title, 14, PH - 11.5);
      x.textAlign = 'right'; x.fillText(`GRAFCET nach DIN EN 60848 · ${new Date().toLocaleDateString('de-DE')} · Blatt ${no}`, PW - 14, PH - 13); x.textAlign = 'left';
      x.beginPath(); x.moveTo(10, PH - 19); x.lineTo(PW - 10, PH - 19); x.stroke();
    };
    const push = async (c) => { const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)); imgs.push({ bytes: new Uint8Array(await blob.arrayBuffer()), pxW: c.width, pxH: c.height, ptW: PW * 2.8346, ptH: PH * 2.8346 }); };
    let no = 1;
    for (let gi = 0; gi < this.pages.length; gi++) {
      const { c: gc, L, k: gk } = this.renderGraphCanvas(gi, 4, false);
      const areaW = PW - 30, areaH = PH - 44;
      const s = Math.min(areaW / L.w, 0.42); // mm pro Plan-Einheit
      const sliceH = areaH / s; // Plan-Einheiten je Blatt
      for (let y0 = 0; y0 < L.h; y0 += sliceH) {
        const { c, x } = page();
        const h = Math.min(sliceH, L.h - y0);
        x.drawImage(gc, 0, y0 * gk, L.w * gk, h * gk, 15, 16, L.w * s, h * s);
        frame(x, `${this.pages[gi].gc.name}${this.pages[gi].gc.title ? ' – ' + this.pages[gi].gc.title : ''}${y0 > 0 ? ' (Fortsetzung)' : ''}`, no++);
        await push(c);
      }
    }
    // Tabellen
    const table = async (title, head, widths, rows) => {
      let i = 0;
      while (i < rows.length || i === 0) {
        const { c, x } = page();
        x.fillStyle = '#111'; x.font = '600 6px Arial'; x.textBaseline = 'middle'; x.fillText(title, 15, 20);
        let y = 28;
        const drawRow = (r, bold) => {
          x.font = `${bold ? '600 ' : ''}3.3px Arial`;
          const lines = r.map((cell, j) => wrap(x, String(cell), widths[j] - 2));
          const h = Math.max(...lines.map((l) => l.length)) * 4.2 + 2;
          let cx = 15;
          lines.forEach((ls, j) => { ls.forEach((ln, q) => x.fillText(ln, cx + 1, y + 3 + q * 4.2)); cx += widths[j]; });
          x.strokeStyle = bold ? '#333' : '#ccc'; x.lineWidth = bold ? 0.3 : 0.15; x.beginPath(); x.moveTo(15, y + h); x.lineTo(15 + widths.reduce((a, b) => a + b, 0), y + h); x.stroke();
          y += h;
        };
        drawRow(head, true);
        while (i < rows.length && y < PH - 30) { drawRow(rows[i], false); i++; }
        frame(x, title, no++);
        await push(c);
        if (!rows.length) break;
      }
    };
    await table('Zuordnungstabelle', ['Symbol', 'Adresse', 'Art', 'Typ', 'Kommentar'], [24, 24, 26, 16, 90], this.vars.map((v) => [v.name, v.addr || '', KIND[v.kind], v.dt, `${v.c || ''}${v.nc && !/öffner/i.test(v.c || '') ? ' (Öffner)' : ''}`]));
    await table('Ablauftabelle', ['Graph', 'Element', 'Aktionen / Bedingung', 'Kommentar', 'Weiterschaltung'], [16, 26, 64, 42, 32], this.tableRows());
    const blob = buildPdf(imgs, this.nb.name);
    shareOrDownload(blob, safeFileName(this.nb.name) + '.pdf');
  }

  // ------------------------------------------------------------ Knöpfe & Tasten
  action(a, b) {
    switch (a) {
      case 'back': this.app.closeEditor(); break;
      case 'rename': prompt('GRAFCET umbenennen', this.nb.name, { okLabel: 'Umbenennen' }).then((v) => { if (v) { this.nb.name = v; this.root.querySelector('.ed-title .t').textContent = v; this.saveSoon(); } }); break;
      case 'graphs': this.graphMenu(b); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'check': this.showIssues(); break;
      case 'sim': if (this.sim) this.stopSim(); else this.startSim(); break;
      case 'more': this.moreMenu(b); break;
      case 'zin': this.zoom(1.25); break;
      case 'zout': this.zoom(0.8); break;
      case 'fit': this.fit(); break;
      case 'linkmode': this.setLinkAll(!this.linkAll); break;
      default: break;
    }
  }
  onKey(e) {
    if (!this.isOpen || document.querySelector('.dlg-back')) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (typing) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && this.selKind !== 'A') { e.preventDefault(); this.del(this.sel); }
    if (e.key === 'Escape') this.select(null);
  }
}

// ------------------------------------------------------------ Hilfsfunktionen
function fmtNum(v) { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? String(n).replace('.', ',') : '3'; }
function csv(s) { const t = String(s ?? ''); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }
function actText(a) {
  if (a.k === 'N') return a.cond ? `${a.v} [wenn ${condText(a.cond)}]` : a.v;
  if (a.k === 'A') return `↑ ${a.v}`;
  if (a.k === 'D') return `↓ ${a.v}`;
  if (a.k === 'E') return `bei ${condText(a.ev)}: ${a.v}`;
  if (a.k === 'F') return `Zwang ${a.v}`;
  return `„${a.v}“`;
}
function wrap(x, s, w) {
  const out = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (x.measureText(t).width > w && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}
/** Bedingung als HTML mit Überstrichen (für die Vorschau in der Tabelle) */
function fmtHtml(src) {
  const r = tryCond(src);
  if (!r.ast) return '';
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  if (r.ast.op === 'num' && r.ast.v === 1) return '=1';
  // Segmente mit gleichem Überstrich-Grad zusammenfassen
  const segsList = segsOf(r.ast);
  let html = '', cur = -1, buf = '';
  const flush = () => { if (!buf) return; let h = esc(buf); for (let k = 0; k < cur; k++) h = `<span class="ol">${h}</span>`; html += h; buf = ''; };
  for (const s of segsList) { if (s.ol !== cur) { flush(); cur = s.ol; } buf += s.s; }
  flush();
  return html;
}
