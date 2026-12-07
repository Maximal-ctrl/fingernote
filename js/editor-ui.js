// Oberfläche des Editors: schwebende Leisten, Optionen, Kapitel, Seitenleiste, Menüs.
import { el, clamp, debounce, getSettings, saveSettings, safeFileName, pickFile, fmtBytes, shareOrDownload } from './util.js';
import { icon, treeFolderSvg, treeBookSvg } from './icons.js';
import { toast, dialog, menu, popover, closePopover, prompt, progress, segmented, toggle, confirm } from './ui.js';
import { renderPageToCanvas, pageRegion } from './ink.js';
import * as ink from './ink.js';
import { templatePicker, paperPicker, PALETTE, field, colorRow } from './pickers.js';
import { SHAPE_KINDS, shapeFromBox } from './shapes.js';
import * as store from './store.js';
import { exportPdf, exportPageImage, importPdfPages } from './pdfio.js';

const TOOLS = [
  ['pen', 'pen', 'Stift (P)'],
  ['marker', 'highlighter', 'Textmarker (H)'],
  ['eraser', 'eraser', 'Radierer (E)'],
  ['lasso', 'lasso', 'Lasso (L)'],
  ['shape', 'shapes', 'Formen (S)'],
  ['text', 'text', 'Text (T)'],
  ['tape', 'tape', 'Lernband (B)'],
  ['laser', 'laser', 'Laserpointer (Z)'],
];

const WIDTH_RANGE = { pen: [0.6, 16, 0.2], marker: [6, 60, 1], tape: [12, 90, 1], eraser: [4, 80, 1] };

/** Fertige Datei anbieten: Teilen braucht auf dem iPad einen frischen Fingertipp. */
export function offerFile(blob, filename, title = 'Datei ist fertig') {
  return dialog({
    title,
    body: el('p', null, `${filename} · ${fmtBytes(blob.size)}`, el('br'), el('span', { class: 'muted' }, 'Im Teilen-Menü z. B. „In Dateien sichern“, AirDrop oder eine andere App wählen.')),
    buttons: [
      { label: 'Schließen', value: null },
      { label: 'Teilen / Sichern', primary: true, value: () => { shareOrDownload(blob, filename); return true; } },
    ],
  });
}

export function showHelp() {
  const rows = [
    ['Zwei Finger tippen', 'Rückgängig'],
    ['Drei Finger tippen', 'Wiederholen'],
    ['Zwei Finger ziehen / spreizen', 'Bewegen und zoomen (rastet bei Seitenbreite ein)'],
    ['Zeichnen und kurz halten (1 s)', 'Gerade Linie, gerader Linienzug oder sauberes Viereck (Haltezeit einstellbar)'],
    ['Formen-Werkzeug', 'Kreis, Dreieck, Sechseck, Stern, Pfeil … auswählen und aufziehen'],
    ['Mit dem Stift wegkritzeln', 'Löscht die Schrift darunter'],
    ['Textmarker halten', 'Gerade Markierung'],
    ['Lernband antippen', 'Aufdecken / wieder abdecken'],
    ['Checkbox antippen', 'Abhaken'],
    ['Gesperrtes Bild mit dem Lasso antippen', 'Entsperren'],
    ['Farbe erneut antippen → Pipette', 'Farbe von der Seite aufnehmen'],
    ['Lineal: 1 Finger / 2 Finger', 'Verschieben / Drehen (rastet alle 15° ein)'],
    ['Lineal: roter Nullpunkt', 'Drehpunkt – mit ↺/↻ 120° Stern und Dreieck zeichnen, „⤳ Ende“ setzt ihn ans Linienende'],
    ['Lineal-Leiste: „∠ Winkel“ / „⌖ Einrasten“', 'Eigenen Winkel eingeben / Nullpunkt springt auf ein angetipptes Linienende'],
    ['Lineal-Leiste: „⚡ Zeiger“', 'Zeigerdiagramm Stern/Dreieck, φ per Regler, N-Leiterstrom wird berechnet'],
    ['Lineal-Leiste: „Messen“', 'Punkt A und B antippen (oder ziehen) – Abstand in cm; „Enden: an“ rastet an Linienenden ein'],
    ['Kariert / Punktiert', '2 Kästchen = 1 cm, Länge gerader Linien wird beim Zeichnen angezeigt'],
    ['Hand-Symbol oben rechts', 'Finger zeichnet ↔ Finger scrollt'],
  ];
  const keys = [
    ['⌘Z / ⇧⌘Z', 'Rückgängig / Wiederholen'],
    ['P H E L S T B Z', 'Stift, Textmarker, Radierer, Lasso, Formen, Text, Lernband, Laser'],
    ['R', 'Lineal ein/aus'],
    ['⌘C ⌘X ⌘V ⌘D', 'Kopieren, Ausschneiden, Einfügen, Duplizieren'],
    ['+ / − / 0', 'Zoomen / Einpassen'],
  ];
  const table = (list) => el('div', { class: 'help-list' }, list.map(([a, b]) => el('div', { class: 'help-row' }, el('span', { class: 'help-k' }, a), el('span', null, b))));
  dialog({
    title: 'Gesten & Tipps',
    wide: true,
    body: el('div', null,
      table(rows),
      el('h3', { class: 'help-h' }, 'Mit Tastatur'),
      table(keys),
      el('h3', { class: 'help-h' }, 'Text formatieren (Markdown)'),
      el('p', { class: 'muted' }, '# Überschrift · **fett** · *kursiv* · ~~durchgestrichen~~ · ==markiert== · - Liste · 1. Nummeriert · - [ ] Checkliste. Mit dem Apple Pencil kannst du in Textfelder auch per Scribble direkt schreiben.')),
    buttons: [{ label: 'Alles klar', value: true, primary: true }],
  });
}

export class EditorUI {
  constructor(ed) {
    this.ed = ed;
    this.root = ed.root;
    this.sideOpen = false;
    this.bmOnly = false;
    this.thumbs = new Map(); // pageId -> {canvas, ver}
    this.build();
    this.refreshThumbsSoon = debounce(() => this.renderVisibleThumbs(), 500);
  }

  build() {
    const r = this.root;
    r.innerHTML = `
      <div class="ed-body">
        <div class="ed-stage">
          <canvas class="base"></canvas>
          <div class="ruler" hidden><span class="ruler-angle">0°</span></div>
          <canvas class="live"></canvas>
          <textarea class="text-edit" hidden spellcheck="true" autocapitalize="sentences" aria-label="Text"></textarea>
          <div class="sel-menu glass" hidden></div>
          <div class="flash" hidden></div>
          <button class="pg-ind glass" title="Seitenübersicht"></button>
          <button class="zoom-ind glass" hidden title="Einpassen"></button>
          <button class="focus-exit glass ib" hidden title="Vollbild beenden" aria-label="Vollbild beenden">${icon('focus')}</button>
        </div>
        <aside class="ed-side glass" hidden>
          <button class="nb-switch" data-a="nbswitch" title="Anderes Buch öffnen"><span class="nbs-ic tr-ic"></span><span class="nbs-t"><small class="nbs-path"></small><b class="nbs-name"></b></span><span class="nbs-chev">${icon('chevronDown')}</span></button>
          <div class="side-head">
            <span class="side-title">Kapitel</span>
            <button class="ib sm" data-a="addsec" title="Neues Kapitel" aria-label="Neues Kapitel">${icon('plus')}</button>
            <button class="ib sm" data-a="closeside" aria-label="Schließen">${icon('x')}</button>
          </div>
          <div class="side-secs"></div>
          <div class="side-pages-head">
            <span class="side-title">Seiten</span>
            <button class="chip" data-a="bmonly">${icon('bookmark')}<span>Lesezeichen</span></button>
          </div>
          <div class="side-list"></div>
          <button class="side-add" data-a="addend">${icon('plus')}<span>Seite am Ende</span></button>
        </aside>
      </div>
      <div class="ed-top">
        <div class="ed-bars">
          <div class="float-bar glass ed-left">
            <button class="ib" data-a="back" title="Zur Bibliothek" aria-label="Zur Bibliothek">${icon('back')}</button>
            <button class="ib" data-a="pages" title="Kapitel & Seiten" aria-label="Kapitel und Seiten">${icon('sidebar')}</button>
            <div class="ed-titles">
              <button class="ed-title" data-a="rename" title="Umbenennen"><span class="t"></span><span class="save-state"></span></button>
              <button class="chapter-chip" data-a="chapters" title="Kapitel wechseln"><span class="dot"></span><span class="cn"></span>${icon('chevronDown')}</button>
            </div>
          </div>
          <div class="float-bar glass ed-tools" role="toolbar" aria-label="Werkzeuge">
            ${TOOLS.map(([k, ic, label], i) => `<button class="tb${i >= 6 ? ' tb-extra' : ''}" data-tool="${k}" title="${label}" aria-label="${label}">${icon(ic)}<span class="tdot"></span></button>`).join('')}
            <button class="tb tb-extra" data-a="image" title="Bild einfügen" aria-label="Bild einfügen">${icon('image')}</button>
            <button class="tb tb-extra" data-a="ruler" title="Lineal (R)" aria-label="Lineal">${icon('ruler')}</button>
            <button class="tb tb-moretools" data-a="toolsmore" title="Weitere Werkzeuge: Lernband, Laserpointer, Bild, Lineal" aria-label="Weitere Werkzeuge" aria-expanded="false">${icon('chevronDown')}</button>
          </div>
          <div class="float-bar glass ed-right">
            <button class="ib" data-a="finger"></button>
            <button class="ib" data-a="undo" title="Rückgängig (2 Finger tippen)" aria-label="Rückgängig">${icon('undo')}</button>
            <button class="ib" data-a="redo" title="Wiederholen (3 Finger tippen)" aria-label="Wiederholen">${icon('redo')}</button>
            <button class="ib" data-a="addpage" title="Neue Seite danach" aria-label="Neue Seite">${icon('plus')}</button>
            <button class="ib" data-a="more" title="Mehr" aria-label="Mehr">${icon('more')}</button>
          </div>
        </div>
        <div class="ed-ctx"><div class="float-bar glass ctx-inner"></div></div>
      </div>`;
    this.ctxInner = r.querySelector('.ctx-inner');
    this.ctxBar = r.querySelector('.ed-ctx');
    this.title = r.querySelector('.ed-title .t');
    this.saveEl = r.querySelector('.save-state');
    this.selMenu = r.querySelector('.sel-menu');
    this.pgInd = r.querySelector('.pg-ind');
    this.zoomInd = r.querySelector('.zoom-ind');
    this.flashEl = r.querySelector('.flash');
    this.side = r.querySelector('.ed-side');
    this.sideList = r.querySelector('.side-list');
    this.sideSecs = r.querySelector('.side-secs');
    this.chapChip = r.querySelector('.chapter-chip');

    r.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a],[data-tool]');
      if (!b || !r.contains(b)) return;
      if (b.dataset.tool) { this.ed.setTool(b.dataset.tool); this.collapseTools(); return; }
      this.action(b.dataset.a, b);
    });
    // Formatierungsknöpfe sollen das Textfeld nicht schließen
    this.ctxBar.addEventListener('pointerdown', (e) => {
      if (this.ed.editing && e.target.closest('button')) e.preventDefault();
    });
    this.selMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.pgInd.addEventListener('click', () => this.toggleSidebar());
    this.zoomInd.addEventListener('click', () => { this.ed.fit(); this.updateZoomIndicator(); });
    r.querySelector('.focus-exit').addEventListener('click', () => this.setFocus(false));
    this.thumbObserver = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) this.renderThumb(en.target.dataset.id);
    }, { root: this.side, rootMargin: '200px' });
  }

  /** Abstand von oben, damit Seiten unter den schwebenden Leisten beginnen. */
  topInset() {
    if (this.root.classList.contains('focus')) return 18;
    const st = this.ed.stage.getBoundingClientRect();
    const b = this.ctxBar.getBoundingClientRect();
    return Math.max(18, Math.round(b.bottom - st.top + 12));
  }

  async action(a, btn) {
    const ed = this.ed;
    switch (a) {
      case 'back': await ed.app.closeEditor(); break;
      case 'pages': this.toggleSidebar(); break;
      case 'nbswitch': this.notebookSwitcher(btn); break;
      case 'closeside': this.toggleSidebar(false); break;
      case 'bmonly': this.bmOnly = !this.bmOnly; btn.classList.toggle('on', this.bmOnly); this.refreshSidebar(); break;
      case 'addend': ed.addPage(ed.pages.length - 1); break;
      case 'addsec': this.newChapter(); break;
      case 'chapters': this.chapterMenu(btn); break;
      case 'rename': {
        const v = await prompt('Buch umbenennen', ed.nb.name, { okLabel: 'Umbenennen' });
        if (v) { ed.nb.name = v; ed.nbDirty = true; ed.scheduleSave(); this.title.textContent = v; }
        break;
      }
      case 'toolsmore': { const tb = this.root.querySelector('.ed-tools'); const on = !tb.classList.contains('expanded'); tb.classList.toggle('expanded', on); btn.setAttribute('aria-expanded', String(on)); break; }
      case 'image': this.collapseTools(); this.pickImage(); break;
      case 'ruler': this.collapseTools(); ed.ruler.toggle(); break;
      case 'finger': ed.toggleFinger(); break;
      case 'undo': ed.undo(); break;
      case 'redo': ed.redo(); break;
      case 'addpage':
        if (ed.infinite) { this.newChapter(); break; }
        ed.addPage(); toast(`Seite ${ed.currentIndex() + 1} hinzugefügt`); break;
      case 'more': this.moreMenu(btn); break;
      default: break;
    }
  }

  onOpen() {
    this.title.textContent = this.ed.nb.name;
    this.setFocus(false, true);
    this.thumbs.clear();
    this.root.classList.toggle('canvas-mode', this.ed.canvasMode);
    const add = this.root.querySelector('[data-a="addpage"]');
    add.title = this.ed.canvasMode ? 'Neue Leinwand (Kapitel)' : 'Neue Seite danach';
    this.refreshTool();
    this.updateUndo();
    this.updateFinger();
    this.updateRuler();
    this.setSaveState('saved');
    if (this.sideOpen) this.refreshSidebar();
  }

  onClose() {
    this.selMenu.hidden = true;
    closePopover();
    for (const t of this.thumbs.values()) { t.canvas.width = t.canvas.height = 0; }
    this.thumbs.clear();
    this.sideList.innerHTML = '';
  }

  // ------------------------------------------------------------ Kapitel
  refreshChapter() {
    const ed = this.ed;
    if (!ed.nb) return;
    const sec = ed.section();
    this.chapChip.querySelector('.dot').style.background = sec.color;
    this.chapChip.querySelector('.cn').textContent = sec.name;
    this.chapChip.title = `${ed.nb.sections.length} Kapitel – tippen zum Wechseln`;
    this.updatePageIndicator(true);
  }

  chapterMenu(anchor) {
    const ed = this.ed;
    const items = [{ title: 'Kapitel' }];
    for (const sec of ed.nb.sections) {
      items.push({ label: sec.name, icon: 'chapter', checked: sec.id === ed.sec, color: sec.color, run: () => ed.switchSection(sec.id) });
    }
    items.push({ sep: true },
      { label: 'Neues Kapitel', icon: 'plus', run: () => this.newChapter() },
      { label: 'Kapitel umbenennen …', icon: 'pencil', run: () => this.editChapter(ed.section()) },
      { label: 'Kapitel löschen', icon: 'trash', danger: true, disabled: ed.nb.sections.length < 2, run: () => this.deleteChapter(ed.section()) });
    menu(anchor, items);
  }

  async newChapter() {
    const ed = this.ed;
    const name = await prompt(ed.canvasMode ? 'Neue Leinwand' : 'Neues Kapitel', `Kapitel ${ed.nb.sections.length + 1}`, { okLabel: 'Erstellen' });
    if (name == null) return;
    ed.addSection(name || undefined);
    toast(`„${ed.section().name}“ erstellt`);
  }

  async editChapter(sec) {
    const ed = this.ed;
    let color = sec.color;
    const inp = el('input', { class: 'inp', type: 'text', value: sec.name, autocomplete: 'off' });
    const r = await dialog({
      title: 'Kapitel bearbeiten',
      body: el('div', null, field('Name', inp), field('Farbe', colorRow(store.SECTION_COLORS, color, (v) => { color = v; }))),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', value: true, primary: true }],
      onOpen: () => setTimeout(() => inp.select(), 60),
    });
    if (r) ed.renameSection(sec.id, inp.value.trim(), color);
  }

  async deleteChapter(sec) {
    const n = this.ed.secPages(sec.id).length;
    if (!(await confirm('Kapitel löschen?', `„${sec.name}“ mit ${n} Seite${n === 1 ? '' : 'n'} wird gelöscht. Das lässt sich nicht rückgängig machen.`, 'Löschen', true))) return;
    if (this.ed.deleteSection(sec.id)) toast('Kapitel gelöscht');
  }

  // ------------------------------------------------------------ Werkzeuge
  refreshTool() {
    const ed = this.ed;
    this.root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === ed.tool));
    this.updateToolDots();
    this.buildCtx();
    this.selectionChanged();
    if (ed.isOpen && !ed.infinite) requestAnimationFrame(() => { ed.clampView(); ed.requestRender(); });
  }

  updateToolDots() {
    const ts = this.ed.toolState;
    const set = (k, c) => { const d = this.root.querySelector(`[data-tool="${k}"] .tdot`); if (d) d.style.background = c; };
    set('pen', ts.pen.type === 'rainbow' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : ts.pen.colors[ts.pen.ci]);
    set('marker', ts.marker.colors[ts.marker.ci]);
    set('shape', ts.pen.colors[ts.pen.ci]);
    set('tape', ts.tape.colors[ts.tape.ci]);
  }

  buildCtx() {
    const ed = this.ed, ts = ed.toolState, box = this.ctxInner;
    box.innerHTML = '';
    const sep = () => el('span', { class: 'ctx-sep' });
    const hint = (t) => el('span', { class: 'ctx-hint' }, t);
    const save = () => { ed.saveToolState(); this.updateToolDots(); };
    switch (ed.tool) {
      case 'pen': {
        const presets = getSettings().presets || [];
        if (presets.length) {
          box.append(el('div', { class: 'presets' }, presets.map((pr) => {
            const b = el('button', { class: 'preset', title: 'Lieblingsstift', style: { '--c': pr.type === 'rainbow' ? '#999' : pr.c } }, el('span', { class: 'preset-dot', style: { width: Math.min(16, 4 + pr.w * 2) + 'px', height: Math.min(16, 4 + pr.w * 2) + 'px' } }));
            b.addEventListener('click', () => ed.applyPreset(pr));
            return b;
          })), sep());
        }
        box.append(
          this.pickButton([['pen', 'Füller'], ['pencil', 'Bleistift'], ['ball', 'Fineliner'], ['rainbow', 'Regenbogen']], ts.pen.type, 'Stiftart', (v) => { ts.pen.type = v; save(); this.buildCtx(); }),
          sep(), this.widthButtons('pen'), sep(), this.colorButtons('pen'), sep(),
          this.iconButton('star', 'Als Lieblingsstift speichern', (b) => this.presetMenu(b)));
        break;
      }
      case 'shape': {
        const sh = ts.shape || (ts.shape = { kind: 'auto' });
        const cur = SHAPE_KINDS.find(([k]) => k === sh.kind) || SHAPE_KINDS[0];
        const pick = el('button', { class: 'ctx-btn shape-pick', title: 'Form wählen' }, el('span', { class: 'shape-ic', html: shapeIcon(cur[0]) }), cur[1]);
        pick.addEventListener('click', () => {
          const grid = el('div', { class: 'shape-grid' }, SHAPE_KINDS.map(([k, l]) => {
            const b = el('button', { class: `shape-tile ${k === sh.kind ? 'on' : ''}`, title: l }, el('span', { class: 'shape-ic', html: shapeIcon(k) }), el('span', null, l));
            b.addEventListener('click', () => { sh.kind = k; save(); closePopover(); this.buildCtx(); });
            return b;
          }));
          popover(pick, el('div', { class: 'pal-pop' }, el('div', { class: 'pal-title' }, 'Form'), grid));
        });
        box.append(pick, sep(), hint(sh.kind === 'auto' ? 'Frei zeichnen – wird zur Form' : 'Von Ecke zu Ecke aufziehen'), sep(), this.widthButtons('pen'), sep(), this.colorButtons('pen'));
        break;
      }
      case 'marker':
        box.append(this.widthButtons('marker'), sep(), this.colorButtons('marker'), sep(),
          this.chip('Gerade Linien', ts.marker.straight, (v) => { ts.marker.straight = v; save(); }));
        break;
      case 'eraser':
        box.append(
          segmented([['stroke', 'Ganze Striche'], ['pixel', 'Teilweise']], ts.eraser.mode, (v) => { ts.eraser.mode = v; save(); }),
          sep(), this.widthButtons('eraser'), sep(),
          this.iconButton('more', 'Radierer-Optionen', (b) => popover(b, el('div', { class: 'pal-pop opt-pop' }, el('div', { class: 'pal-title' }, 'Radierer'),
            this.chip('Nur Textmarker', ts.eraser.markerOnly, (v) => { ts.eraser.markerOnly = v; save(); }),
            this.chip('Danach zurück zum Stift', !!getSettings().eraserBack, (v) => saveSettings({ eraserBack: v }))))));
        break;
      case 'lasso': {
        const f = ts.lasso;
        box.append(hint('Auswählen:'),
          this.chip('Schrift', f.strokes, (v) => { f.strokes = v; save(); }),
          this.chip('Text', f.texts, (v) => { f.texts = v; save(); }),
          this.chip('Bilder', f.images, (v) => { f.images = v; save(); }));
        if (ed.clipboard) box.append(sep(), this.ctxButton('Einfügen', () => ed.paste()));
        break;
      }
      case 'text':
        if (ed.editing) this.buildTextBar(box);
        else {
          box.append(hint('Auf die Seite tippen, um zu schreiben'), sep(),
            segmented([['14', 'S'], ['20', 'M'], ['28', 'L'], ['40', 'XL']], String(nearestSize(ts.text.size)), (v) => { ts.text.size = +v; save(); }),
            sep(), this.colorButtons('pen'));
        }
        break;
      case 'tape':
        box.append(this.widthButtons('tape'), sep(), this.colorButtons('tape'), sep(),
          this.ctxButton('Alle aufdecken', () => { const n = ed.setAllTapes(ed.currentLayout().page, true); if (!n) toast('Kein Lernband auf dieser Seite'); }),
          this.ctxButton('Alle abdecken', () => { const n = ed.setAllTapes(ed.currentLayout().page, false); if (!n) toast('Kein aufgedecktes Lernband'); }));
        break;
      case 'laser':
        box.append(hint('Zum Präsentieren – die Spur verblasst von selbst'));
        break;
      default: break;
    }
  }

  buildTextBar(box) {
    const ed = this.ed, ts = ed.toolState, t = ed.editing.t;
    const sep = () => el('span', { class: 'ctx-sep' });
    box.append(
      segmented([['14', 'S'], ['20', 'M'], ['28', 'L'], ['40', 'XL']], String(nearestSize(t.size)), (v) => {
        ts.text.size = +v; ed.saveToolState(); ed.applyTextProps({ size: +v });
      }),
      sep(),
      this.fmtButton('bold', 'Fett', () => ed.wrapText('**')),
      this.fmtButton(null, 'Kursiv', () => ed.wrapText('*'), 'I'),
      this.fmtButton('heading', 'Überschrift', () => ed.prefixLine('# ')),
      this.fmtButton('list', 'Liste', () => ed.prefixLine('- ')),
      this.fmtButton('checklist', 'Checkliste', () => ed.prefixLine('- [ ] ')),
      sep(),
      this.colorButtons('pen', (c) => ed.applyTextProps({ c: c === '#1d1d1f' ? null : c })),
      sep(),
      el('button', { class: 'btn primary sm', onclick: () => ed.finishTextEdit() }, 'Fertig'));
  }

  fmtButton(ic, label, run, text) {
    const b = el('button', { class: 'tb sm', title: label, 'aria-label': label, onclick: run });
    b.innerHTML = ic ? icon(ic) : `<span class="fmt-i">${text}</span>`;
    return b;
  }

  /** Auswahl als kleiner Knopf mit Menü (statt breiter Segmentleiste) */
  pickButton(opts, cur, title, onPick) {
    const lab = (opts.find(([v]) => v === cur) || opts[0])[1];
    const b = el('button', { class: 'ctx-btn pick-btn', title }, lab, el('span', { class: 'pick-chev', html: icon('chevronDown') }));
    b.addEventListener('click', () => popover(b, el('div', { class: 'pal-pop opt-pop' }, el('div', { class: 'pal-title' }, title),
      ...opts.map(([v, l]) => el('button', { class: `opt-row ${v === cur ? 'on' : ''}`, onclick: () => { closePopover(); onPick(v); } }, l)))));
    return b;
  }

  collapseTools() { const tb = this.root.querySelector('.ed-tools'); if (tb) { tb.classList.remove('expanded'); const m = tb.querySelector('.tb-moretools'); if (m) m.setAttribute('aria-expanded', 'false'); } }

  iconButton(ic, label, run) {
    const b = el('button', { class: 'tb sm', title: label, 'aria-label': label });
    b.innerHTML = icon(ic);
    b.addEventListener('click', () => run(b));
    return b;
  }

  ctxButton(label, run) { return el('button', { class: 'ctx-btn', onclick: run }, label); }

  chip(label, on, onChange) {
    const b = el('button', { class: `chip ${on ? 'on' : ''}` }, label);
    b.addEventListener('click', () => { on = !on; b.classList.toggle('on', on); onChange(on); });
    return b;
  }

  presetMenu(anchor) {
    const presets = getSettings().presets || [];
    menu(anchor, [
      { title: 'Lieblingsstifte' },
      { label: 'Aktuellen Stift speichern', icon: 'star', run: () => { this.ed.savePreset(); this.buildCtx(); } },
      presets.length ? { label: 'Alle Lieblingsstifte entfernen', icon: 'trash', danger: true, run: () => { saveSettings({ presets: [] }); this.buildCtx(); } } : null,
    ]);
  }

  widthButtons(tool) {
    const ts = this.ed.toolState;
    const t = ts[tool];
    const arr = tool === 'eraser' ? t.sizes : t.widths;
    const key = tool === 'eraser' ? 'si' : 'wi';
    const wrap = el('div', { class: 'wbtns' });
    arr.forEach((w, i) => {
      const b = el('button', { class: `wbtn ${i === t[key] ? 'on' : ''}`, title: `Stärke ${i + 1} – erneut tippen zum Anpassen`, 'aria-label': `Stärke ${i + 1}` });
      const px = [4, 8, 13][i];
      const dot = el('span', { class: `wdot ${tool === 'marker' || tool === 'tape' ? 'bar' : ''} ${tool === 'eraser' ? 'ring' : ''}` });
      dot.style.width = (tool === 'marker' || tool === 'tape' ? 16 : px) + 'px';
      dot.style.height = px + 'px';
      if (tool !== 'eraser') dot.style.background = tool === 'pen' && ts.pen.type === 'rainbow' ? '#888' : t.colors[t.ci];
      b.append(dot);
      b.addEventListener('click', () => {
        if (t[key] === i) this.widthSlider(b, tool, i);
        else { t[key] = i; this.ed.saveToolState(); this.buildCtx(); }
      });
      wrap.append(b);
    });
    return wrap;
  }

  widthSlider(anchor, tool, i) {
    const t = this.ed.toolState[tool];
    const arr = tool === 'eraser' ? t.sizes : t.widths;
    const [min, max, step] = WIDTH_RANGE[tool];
    const val = el('span', { class: 'slider-val' }, fmtW(arr[i], tool));
    const inp = el('input', { type: 'range', min, max, step, value: arr[i], class: 'slider' });
    inp.addEventListener('input', () => { arr[i] = +inp.value; val.textContent = fmtW(arr[i], tool); this.ed.saveToolState(); });
    popover(anchor, el('div', { class: 'slider-pop' }, el('div', { class: 'slider-head' }, 'Stärke', val), inp), { onClose: () => this.buildCtx() });
  }

  colorButtons(tool, onPick) {
    const ts = this.ed.toolState;
    const t = ts[tool];
    const wrap = el('div', { class: 'cbtns' });
    const editing = this.ed.editing;
    const activeColor = editing && onPick ? (editing.t.c || '#1d1d1f') : null;
    t.colors.forEach((c, i) => {
      const on = activeColor ? activeColor === c : i === t.ci;
      const b = el('button', { class: `csw ${on ? 'on' : ''}`, style: { '--c': c }, title: 'Farbe – erneut tippen zum Ändern', 'aria-label': `Farbe ${i + 1}` });
      b.addEventListener('click', () => {
        if (on && !onPick) { this.paletteFor(b, tool, i); return; }
        t.ci = i;
        this.ed.saveToolState();
        this.updateToolDots();
        if (onPick) onPick(c);
        this.buildCtx();
      });
      wrap.append(b);
    });
    if (!onPick) {
      const pal = el('button', { class: 'csw pal-open', title: 'Alle Farben', 'aria-label': 'Alle Farben' });
      pal.addEventListener('click', () => this.paletteFor(pal, tool, t.ci));
      wrap.append(pal);
    }
    return wrap;
  }

  paletteFor(anchor, tool, i) {
    const t = this.ed.toolState[tool];
    const pick = (c) => {
      t.colors[i] = c; t.ci = i;
      this.ed.saveToolState();
      this.updateToolDots();
    };
    const pickRecent = (c) => { pick(c); const r = [c, ...(getSettings().recentColors || []).filter((x) => x !== c)].slice(0, 12); saveSettings({ recentColors: r }); };
    const grid = el('div', { class: 'palette' });
    for (const c of PALETTE) {
      grid.append(el('button', { class: `pal-sw ${c === t.colors[i] ? 'on' : ''}`, style: { background: c }, title: c, 'aria-label': c, onclick: () => { pickRecent(c); closePopover(); } }));
    }
    const recent = getSettings().recentColors || [];
    const recentRow = recent.length ? el('div', null, el('div', { class: 'pal-sub' }, 'Zuletzt verwendet'),
      el('div', { class: 'palette' }, recent.map((c) => el('button', { class: 'pal-sw', style: { background: c }, title: c, 'aria-label': c, onclick: () => { pickRecent(c); closePopover(); } })))) : null;
    const custom = el('input', { type: 'color', value: t.colors[i] });
    custom.addEventListener('input', () => pick(custom.value));
    custom.addEventListener('change', () => pickRecent(custom.value));
    const hex = el('input', { class: 'inp pal-hex', type: 'text', value: t.colors[i], maxlength: '7', placeholder: '#rrggbb', autocapitalize: 'off' });
    hex.addEventListener('change', () => { const v = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { pickRecent(v[0] === '#' ? v : '#' + v); closePopover(); } else toast('Bitte als #rrggbb eingeben'); });
    const dropper = el('button', { class: 'ctx-btn pal-drop', html: `${icon('dropper')}<span>Pipette</span>` });
    dropper.addEventListener('click', () => {
      closePopover();
      this.ed.startDropper((c) => { pick(c); this.buildCtx(); toast('Farbe übernommen'); });
    });
    popover(anchor, el('div', { class: 'pal-pop' },
      el('div', { class: 'pal-title' }, 'Farbe wählen'), grid, recentRow,
      el('div', { class: 'pal-row' }, dropper, hex, el('label', { class: 'pal-custom' }, el('span', null, 'Eigene'), custom))), { onClose: () => this.buildCtx() });
  }

  updateUndo() {
    this.root.querySelector('[data-a="undo"]').disabled = !this.ed.history.undo.length;
    this.root.querySelector('[data-a="redo"]').disabled = !this.ed.history.redo.length;
  }

  updateFinger() {
    const b = this.root.querySelector('[data-a="finger"]');
    const draws = this.ed.fingerDraws();
    b.innerHTML = icon(draws ? 'finger' : 'hand');
    b.classList.toggle('on', draws);
    b.title = draws ? 'Finger zeichnet – tippen, damit der Finger scrollt' : 'Finger scrollt – tippen, damit der Finger zeichnet';
    b.setAttribute('aria-label', b.title);
  }

  updateRuler() {
    this.root.querySelector('[data-a="ruler"]').classList.toggle('on', this.ed.ruler.visible);
  }

  setSaveState(s) {
    const map = { dirty: '', saving: 'Speichert …', saved: 'Gespeichert', error: 'Nicht gespeichert!' };
    this.saveEl.textContent = map[s] || '';
    this.saveEl.className = 'save-state ' + s;
  }

  flash(kind) {
    const f = this.flashEl;
    f.innerHTML = kind === 'undo' ? `${icon('undo')}<span>Rückgängig</span>` : `${icon('redo')}<span>Wiederholen</span>`;
    f.hidden = false;
    f.classList.remove('show');
    void f.offsetWidth;
    f.classList.add('show');
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => { f.hidden = true; }, 750);
  }

  // ------------------------------------------------------------ Anzeige
  viewChanged() {
    this.updatePageIndicator();
    this.updateZoomIndicator();
    this.positionSelMenu();
    if (this.sideOpen) this.markCurrentThumb();
  }

  updatePageIndicator(force) {
    const ed = this.ed;
    if (!ed.pages.length) return;
    const sec = ed.nb.sections.length > 1 ? ed.section().name + ' · ' : '';
    let txt, bm = false;
    if (ed.infinite) txt = sec ? sec.slice(0, -3) : 'Leinwand';
    else {
      const i = ed.currentIndex();
      bm = ed.pages[i] && ed.pages[i].bm;
      txt = `${sec}${i + 1} / ${ed.pages.length}`;
    }
    if (force || this.pgInd.dataset.txt !== txt + bm) {
      this.pgInd.dataset.txt = txt + bm;
      this.pgInd.innerHTML = (bm ? icon('bookmark', 'bm') : '') + '<span></span>';
      this.pgInd.lastChild.textContent = txt;
    }
  }

  updateZoomIndicator(active) {
    const ed = this.ed;
    const pct = Math.round((ed.view.s / (ed.infinite ? 1 : ed.fitScale())) * 100);
    const show = active || (ed.infinite ? true : Math.abs(pct - 100) > 2);
    this.zoomInd.hidden = !show;
    if (show) this.zoomInd.textContent = pct + ' %';
  }

  setFocus(on, silent) {
    this.root.classList.toggle('focus', on);
    this.root.querySelector('.focus-exit').hidden = !on;
    if (!silent) { this.ed.resize(); if (on) toast('Vollbild – Symbol oben rechts beendet'); }
  }

  // ------------------------------------------------------------ Auswahl-Menü
  selectionChanged() {
    const ed = this.ed;
    if (!ed.selection) { this.selMenu.hidden = true; return; }
    const m = this.selMenu;
    m.innerHTML = '';
    const btn = (ic, label, run, danger) => {
      const b = el('button', { class: `sel-btn ${danger ? 'danger' : ''}`, title: label, onclick: (e) => run(e.currentTarget) });
      b.innerHTML = `${icon(ic)}<span>${label}</span>`;
      return b;
    };
    const it = ed.selectedItems();
    const hasImg = it && it.images.length;
    const hasBox = it && (it.images.length || it.texts.length);
    m.append(
      btn('copy', 'Kopieren', () => ed.copySelection()),
      btn('cut', 'Ausschneiden', () => ed.cutSelection()),
      btn('duplicate', 'Duplizieren', () => ed.duplicateSelection()));
    if (hasImg) {
      const front = it.images.every((im) => im.layer === 'front');
      m.append(front
        ? btn('layerBack', 'Hinter Text', () => ed.layerSelection('back'))
        : btn('layerFront', 'Vor Text', () => ed.layerSelection('front')));
    }
    if (hasBox) m.append(btn('lock', 'Sperren', () => ed.lockSelection(true)));
    const hasStroke = it && it.strokes && it.strokes.some((s) => s.t !== 'tape');
    m.append(btn('palette', 'Farbe', (b) => this.selColor(b)));
    if (hasStroke) m.append(btn('pen', 'Dicke', (b) => this.selWidth(b)));
    m.append(
      btn('trash', 'Löschen', () => ed.deleteSelection(), true));
    m.hidden = false;
    this.positionSelMenu();
  }

  /** Gesperrtes Element wurde mit dem Lasso angetippt. */
  lockedMenu(L, locked, pt) {
    const ed = this.ed;
    const anchor = el('span', { style: { position: 'fixed', left: (ed.rect.left + pt.sx) + 'px', top: (ed.rect.top + pt.sy) + 'px', width: '1px', height: '1px' } });
    document.body.append(anchor);
    const isImg = locked.kind === 'images';
    menu(anchor, [
      { title: isImg ? 'Gesperrtes Bild' : 'Gesperrtes Textfeld' },
      { label: 'Entsperren', icon: 'unlock', run: () => {
        ed.setItemProps(L.page, new Set([locked.item.id]), { lock: false });
        ed.setSelection(L, new Set([locked.item.id]));
      } },
      isImg ? { label: locked.item.layer === 'front' ? 'Hinter den Text legen' : 'Vor den Text legen', icon: locked.item.layer === 'front' ? 'layerBack' : 'layerFront', run: () => {
        ed.setItemProps(L.page, new Set([locked.item.id]), { layer: locked.item.layer === 'front' ? 'back' : 'front' }, ['images']);
      } } : null,
    ], { onClose: () => setTimeout(() => anchor.remove(), 200) });
  }

  selWidth(anchor) {
    const row = el('div', { class: 'seg w-seg' });
    for (const [f, label] of [[0.6, 'Viel dünner'], [0.8, 'Dünner'], [1.25, 'Dicker'], [1.6, 'Viel dicker']]) {
      row.append(el('button', { class: 'seg-b', title: label, 'aria-label': label, onclick: () => this.ed.rewidthSelection(f) },
        el('span', { class: 'w-dot', style: { width: `${Math.round(6 * f * f)}px`, height: `${Math.round(6 * f * f)}px` } })));
    }
    popover(anchor, el('div', { class: 'pal-pop' }, el('div', { class: 'muted', style: { fontSize: '12px', marginBottom: '6px' } }, 'Strichstärke – mehrmals tippen für mehr'), row));
  }

  selColor(anchor) {
    const grid = el('div', { class: 'palette' });
    for (const c of PALETTE) grid.append(el('button', { class: 'pal-sw', style: { background: c }, onclick: () => { closePopover(); this.ed.recolorSelection(c); } }));
    popover(anchor, el('div', { class: 'pal-pop' }, grid));
  }

  positionSelMenu() {
    const ed = this.ed;
    if (!ed.selection) return;
    const busy = ed.action && ed.action.sel;
    const r = ed.selScreenRect();
    if (busy || !r) { this.selMenu.style.visibility = 'hidden'; return; }
    this.selMenu.style.visibility = 'visible';
    const m = this.selMenu;
    const mw = m.offsetWidth, mh = m.offsetHeight;
    const top = this.topInset();
    let x = (r.x0 + r.x1) / 2 - mw / 2;
    let y = r.y0 - mh - 14;
    if (y < top) y = r.y1 + 18;
    if (y + mh > ed.H - 8) y = Math.max(top, ed.H - mh - 60);
    x = clamp(x, 8, ed.W - mw - 8);
    m.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ------------------------------------------------------------ Seitenleiste
  toggleSidebar(force) {
    this.sideOpen = force != null ? force : !this.sideOpen;
    this.side.hidden = !this.sideOpen;
    this.side.style.top = this.topInset() - 4 + 'px';
    this.root.querySelector('[data-a="pages"]').classList.toggle('on', this.sideOpen);
    if (this.sideOpen) {
      this.refreshSidebar();
      const cur = this.sideList.querySelector('.thumb.on');
      if (cur) cur.scrollIntoView({ block: 'center' });
    }
  }

  /** Kopf der Seitenleiste: Ordnerpfad und Name des Buchs (Antippen → anderes Buch). */
  async fillSwitcher() {
    const ed = this.ed;
    const b = this.side.querySelector('.nb-switch');
    if (!b || !ed.nb) return;
    const items = await store.listItems();
    const path = [];
    for (let f = items.find((i) => i.id === ed.nb.parent); f; f = f.parent && items.find((i) => i.id === f.parent)) path.unshift(f.name);
    b.style.setProperty('--c', ed.nb.color || '#6a5cff');
    b.querySelector('.nbs-ic').innerHTML = treeBookSvg(ed.nb.mode);
    b.querySelector('.nbs-path').textContent = path.length ? path.join(' › ') : 'Bibliothek';
    b.querySelector('.nbs-name').textContent = ed.nb.name;
  }

  /** Wechsler: zuletzt geöffnete Bücher und der ganze Menübaum, mit Suche. */
  async notebookSwitcher(anchor) {
    const ed = this.ed;
    const items = (await store.listItems()).filter((i) => !i.deleted);
    const get = (id) => items.find((i) => i.id === id);
    const kids = new Map();
    for (const it of items) { const k = it.parent && get(it.parent) ? it.parent : ''; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(it); }
    for (const l of kids.values()) l.sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name.localeCompare(b.name, 'de', { numeric: true })));
    const open = new Set();
    for (let f = get(ed.nb.parent); f; f = f.parent && get(f.parent)) open.add(f.id);
    let close;
    const go = (id) => { if (close) close(); if (id !== ed.nb.id) ed.app.switchNotebook(id); };
    const rowEl = (it, depth, extra = '') => {
      const isF = it.kind === 'folder';
      const has = isF && (kids.get(it.id) || []).length > 0;
      const r = el('div', { class: `tr-row ${isF ? 'is-folder' : 'is-book'} ${it.id === ed.nb.id ? 'on' : ''} ${has && open.has(it.id) ? 'open' : ''}`, style: { '--d': depth, '--c': it.color || (isF ? '#64748b' : '#6a5cff') }, role: 'treeitem' },
        el('span', { class: `tr-chev ${has ? '' : 'none'}`, html: icon('chevronRight') }),
        el('span', { class: 'tr-ic', html: isF ? treeFolderSvg() : treeBookSvg(it.mode) }),
        el('span', { class: 'tr-name' }, it.name),
        extra ? el('small', { class: 'nbs-where' }, extra) : null);
      return r;
    };
    const build = (pid, depth) => {
      const frag = el('div', { class: 'tr-inner' });
      for (const it of kids.get(pid) || []) {
        const r = rowEl(it, depth);
        const node = el('div', { class: 'tr-node' }, r);
        if (it.kind === 'folder' && (kids.get(it.id) || []).length) {
          const k = el('div', { class: `tr-kids ${open.has(it.id) ? '' : 'closed'}`, style: { '--d': depth } }, build(it.id, depth + 1));
          node.append(k);
          r.addEventListener('click', () => { const o = k.classList.toggle('closed'); r.classList.toggle('open', !o); });
        } else if (it.kind !== 'folder') r.addEventListener('click', () => go(it.id));
        frag.append(node);
      }
      return frag;
    };
    const pathOf = (it) => { const p = []; for (let f = get(it.parent); f; f = f.parent && get(f.parent)) p.unshift(f.name); return p.join(' › '); };
    const recent = ed.app.recentOpened().map(get).filter((x) => x && x.kind === 'notebook' && x.id !== ed.nb.id).slice(0, 4);
    const recentBox = el('div', { class: 'nbs-sec' }, recent.length ? el('div', { class: 'nbs-h' }, 'Zuletzt geöffnet') : null,
      ...recent.map((it) => { const r = rowEl(it, 0, pathOf(it)); r.addEventListener('click', () => go(it.id)); return r; }));
    const treeBox = el('div', { class: 'nbs-sec' }, el('div', { class: 'nbs-h' }, 'Alle Notizbücher'), build('', 0));
    const results = el('div', { class: 'nbs-sec', hidden: true });
    const q = el('input', { class: 'tree-filter', type: 'search', placeholder: 'Buch suchen …', autocomplete: 'off', spellcheck: 'false' });
    q.addEventListener('input', () => {
      const v = q.value.trim().toLowerCase();
      results.hidden = !v; treeBox.hidden = recentBox.hidden = !!v;
      results.replaceChildren(...items.filter((i) => i.kind === 'notebook' && i.name.toLowerCase().includes(v)).slice(0, 30)
        .map((it) => { const r = rowEl(it, 0, pathOf(it)); r.addEventListener('click', () => go(it.id)); return r; }));
      if (v && !results.children.length) results.append(el('div', { class: 'tree-none' }, 'Kein Buch gefunden'));
    });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = results.querySelector('.tr-row'); if (r) r.click(); } });
    const box = el('div', { class: 'nbs-pop' }, q, el('div', { class: 'nbs-scroll' }, recentBox, results, treeBox),
      el('button', { class: 'nbs-lib', onclick: () => { if (close) close(); ed.app.closeEditor(); } }, el('span', { html: icon('book') }), 'Zur Bibliothek'));
    close = popover(anchor, box, { cls: 'nbs' });
    const on = box.querySelector('.nbs-scroll .tr-row.on');
    if (on) on.scrollIntoView({ block: 'center' });
  }

  refreshSidebar() {
    if (!this.sideOpen) return;
    const ed = this.ed;
    this.fillSwitcher();
    this.thumbObserver.disconnect();
    // Kapitel
    this.sideSecs.innerHTML = '';
    ed.nb.sections.forEach((sec) => {
      const n = ed.secPages(sec.id).length;
      const row = el('div', { class: `sec-row ${sec.id === ed.sec ? 'on' : ''}` },
        el('span', { class: 'sec-dot', style: { background: sec.color } }),
        el('span', { class: 'sec-name' }, sec.name),
        el('span', { class: 'sec-n' }, ed.canvasMode ? '' : String(n)));
      if (ed.canvasMode) {
        const holder = el('div', { class: 'thumb-img canvas', dataset: { id: ed.secPages(sec.id)[0].id } });
        row.append(holder);
        const t = this.thumbs.get(holder.dataset.id);
        if (t) holder.append(t.canvas);
        this.thumbObserver.observe(holder);
      }
      const more = el('button', { class: 'thumb-more', 'aria-label': 'Kapitel-Optionen', html: icon('more') });
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        menu(more, [
          { label: 'Umbenennen & Farbe …', icon: 'pencil', run: () => this.editChapter(sec) },
          { label: 'Kapitel löschen', icon: 'trash', danger: true, disabled: ed.nb.sections.length < 2, run: () => this.deleteChapter(sec) },
        ]);
      });
      row.append(more);
      row.addEventListener('click', () => { if (sec.id !== ed.sec) ed.switchSection(sec.id); });
      this.sideSecs.append(row);
    });
    // Seiten
    const list = this.sideList;
    list.innerHTML = '';
    if (ed.canvasMode) return;
    const cur = ed.currentIndex();
    let shown = 0;
    ed.pages.forEach((p, i) => {
      if (this.bmOnly && !p.bm) return;
      shown++;
      const holder = el('div', { class: 'thumb-img', dataset: { id: p.id } });
      holder.style.aspectRatio = `${p.w} / ${p.h > p.w * 2.2 ? p.w * 2.2 : p.h}`;
      const more = el('button', { class: 'thumb-more', 'aria-label': 'Seitenoptionen' });
      more.innerHTML = icon('more');
      more.addEventListener('click', (e) => { e.stopPropagation(); this.pageMenu(more, i); });
      const item = el('div', { class: `thumb ${i === cur ? 'on' : ''}`, dataset: { idx: i } },
        holder,
        el('div', { class: 'thumb-meta' }, p.bm ? el('span', { class: 'thumb-bm', html: icon('bookmark') }) : null,
          el('span', { class: 'thumb-n' }, String(i + 1)),
          store.pageTitle(p) ? el('span', { class: `thumb-t ${p.title ? 'own' : ''}`, title: store.pageTitle(p) }, store.pageTitle(p)) : null, more));
      item.addEventListener('click', () => { ed.goToPage(i); if (window.innerWidth < 700) this.toggleSidebar(false); });
      list.append(item);
      const t = this.thumbs.get(p.id);
      if (t) holder.append(t.canvas);
      this.thumbObserver.observe(holder);
    });
    if (!shown) list.append(el('div', { class: 'side-empty' }, 'Keine Seiten mit Lesezeichen'));
  }

  markCurrentThumb() {
    const i = String(this.ed.currentIndex());
    if (this.lastCur === i) return;
    this.lastCur = i;
    this.sideList.querySelectorAll('.thumb').forEach((t) => t.classList.toggle('on', t.dataset.idx === i));
  }

  renderThumb(id) {
    const ed = this.ed;
    const p = ed.all.find((x) => x.id === id);
    if (!p) return;
    let t = this.thumbs.get(id);
    if (t && t.ver === (p._v || 0) && t.h === p.h) return;
    if (!t) { t = { canvas: document.createElement('canvas') }; this.thumbs.set(id, t); }
    const W = 160 * Math.min(window.devicePixelRatio || 1, 2);
    const c = t.canvas;
    if (p.infinite) {
      const R = pageRegion(p, 40);
      const region = { x: R.x, y: R.y, w: R.w, h: Math.min(R.h, R.w * 0.62) };
      renderPageToCanvas(c, p, W / region.w, { region });
    } else {
      const vis = Math.min(p.h, p.w * 2.2);
      renderPageToCanvas(c, p, W / p.w, { region: { x: 0, y: 0, w: p.w, h: vis } });
    }
    t.ver = p._v || 0;
    t.h = p.h;
    const holder = this.side.querySelector(`.thumb-img[data-id="${id}"]`);
    if (holder && c.parentNode !== holder) holder.append(c);
  }

  renderVisibleThumbs() {
    if (!this.sideOpen) return;
    const box = this.side.getBoundingClientRect();
    this.side.querySelectorAll('.thumb-img').forEach((h) => {
      const r = h.getBoundingClientRect();
      if (r.bottom > box.top - 100 && r.top < box.bottom + 100) this.renderThumb(h.dataset.id);
    });
  }

  pageChanged() { if (this.sideOpen) this.refreshThumbsSoon(); }
  invalidateThumbs() { this.thumbs.forEach((t) => { t.ver = -1; }); this.refreshThumbsSoon(); }

  pageMenu(anchor, i) {
    const ed = this.ed, p = ed.pages[i], n = ed.pages.length;
    const others = ed.nb.sections.filter((x) => x.id !== ed.sec);
    menu(anchor, [
      { title: store.pageTitle(p) || `Seite ${i + 1}` },
      { label: p.title ? 'Seitentitel ändern …' : 'Seitentitel …', icon: 'pencil', run: async () => {
        const v = await prompt('Seitentitel', p.title || store.autoTitle(p), { okLabel: 'Speichern', placeholder: `Seite ${i + 1}` });
        if (v != null) ed.setPageTitle(p, v);
      } },
      { label: 'Neue Seite davor', icon: 'plus', run: () => ed.addPage(i - 1) },
      { label: 'Neue Seite danach', icon: 'plus', run: () => ed.addPage(i) },
      { label: 'Duplizieren', icon: 'duplicate', run: () => ed.duplicatePage(i) },
      { label: ed.nb.tplPage === p.id ? 'Vorlage für neue Seiten ✓ (aufheben)' : 'Als Vorlage für neue Seiten', icon: 'layout', run: () => { ed.nb.tplPage = ed.nb.tplPage === p.id ? null : p.id; ed.nbDirty = true; ed.scheduleSave(); toast(ed.nb.tplPage ? 'Neue Seiten in diesem Buch übernehmen jetzt den Inhalt dieser Seite' : 'Seitenvorlage aufgehoben'); } },
      { label: p.bm ? 'Lesezeichen entfernen' : 'Lesezeichen setzen', icon: 'bookmark', run: () => ed.toggleBookmark(p) },
      { label: 'Vorlage ändern …', icon: 'layout', run: () => this.templateDialog(p) },
      { label: 'Nach oben', icon: 'arrowUp', disabled: i === 0, run: () => ed.movePage(i, -1) },
      { label: 'Nach unten', icon: 'arrowDown', disabled: i === n - 1, run: () => ed.movePage(i, 1) },
      others.length ? { label: 'In anderes Kapitel …', icon: 'chapter', run: () => this.movePageDialog(p) } : null,
      { sep: true },
      { label: n > 1 ? 'Seite löschen' : 'Seite leeren', icon: 'trash', danger: true, run: () => ed.deletePage(i) },
    ]);
  }

  async movePageDialog(p) {
    const ed = this.ed;
    const list = el('div', { class: 'move-list' });
    for (const sec of ed.nb.sections) {
      if (sec.id === ed.sec) continue;
      list.append(el('button', { class: 'move-item', dataset: { id: sec.id } }, el('span', { class: 'sec-dot', style: { background: sec.color } }), el('span', null, sec.name)));
    }
    const r = await dialog({
      title: 'In Kapitel verschieben', body: list, buttons: [{ label: 'Abbrechen', value: null }],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close(b.dataset.id); }),
    });
    if (r) { ed.movePageToSection(p, r); toast('Seite verschoben'); }
  }

  // ------------------------------------------------------------ Menüs & Dialoge
  moreMenu(btn) {
    const ed = this.ed;
    const st = getSettings();
    const i = ed.currentIndex(), p = ed.pages[i];
    const items = ed.infinite ? [
      { title: 'Leinwand' },
      { label: 'Hintergrund & Muster …', icon: 'layout', run: () => this.templateDialog(p) },
    ] : [
      { title: `Seite ${i + 1} von ${ed.pages.length}` },
      { label: 'Vorlage & Papier …', icon: 'layout', run: () => this.templateDialog(p) },
      { label: p.bm ? 'Lesezeichen entfernen' : 'Lesezeichen setzen', icon: 'bookmark', run: () => ed.toggleBookmark(p) },
      { label: 'Seite duplizieren', icon: 'duplicate', run: () => ed.duplicatePage(i) },
      { label: ed.pages.length > 1 ? 'Seite löschen' : 'Seite leeren', icon: 'trash', danger: true, run: () => ed.deletePage(i) },
    ];
    items.push(
      { sep: true },
      { label: 'Bild einfügen', icon: 'image', run: () => this.pickImage() },
      { label: 'Schaltzeichen einfügen …', icon: 'network', run: () => this.symbolDialog() },
      { label: 'Haftnotiz', icon: 'pages', run: () => this.ed.addSticky() },
      { label: 'Tabelle einfügen …', icon: 'grid', run: () => this.tableDialog() },
      { label: 'Elektro-Rechner …', icon: 'wand', run: async () => { const { openCalculator } = await import('./calc.js'); openCalculator({ onInsert: (t) => this.ed.insertTextBlock(t) }); } },
      { label: 'Schaltzeichen-Training …', icon: 'star', run: async () => { const { openQuiz } = await import('./quiz.js'); openQuiz(); } },
      { label: this.recording ? 'Aufnahme stoppen' : 'Audioaufnahme starten', icon: 'clock', run: async () => { const A = await import('./audio.js'); if (A.isRecording()) await A.stopRecording(); else await A.startRecording(ed); this.recording = A.isRecording(); } },
      { label: `Aufnahmen${(ed.nb.audio || []).length ? ` (${ed.nb.audio.length})` : ''} …`, icon: 'list', run: async () => { const A = await import('./audio.js'); await A.audioDialog(ed); this.recording = A.isRecording(); } },
      { label: ed.infinite ? 'PDF auf die Leinwand legen' : 'PDF-Seiten einfügen', icon: 'pdf', run: () => this.importPdf() },
      { label: 'Exportieren & teilen …', icon: 'share', run: () => this.exportDialog() },
      { sep: true },
      { label: 'Seiten dunkel anzeigen', icon: 'moon', checked: !!st.darkPages, run: () => { saveSettings({ darkPages: !st.darkPages }); ed.applyPageTheme(); ed.requestRender(); if (!st.darkPages && !document.documentElement.matches('[data-theme="dark"]') && !matchMedia('(prefers-color-scheme: dark)').matches) toast('Wirkt im dunklen Design (Einstellungen → Design)'); } },
      { label: 'Schreiblupe (vergrößert schreiben)', icon: 'zoomIn', run: async () => { const { toggleLupe } = await import('./lupe.js'); toggleLupe(ed); } },
      { label: 'Vollbild-Schreiben', icon: 'focus', run: () => this.setFocus(true) },
      { label: ed.infinite ? 'Alles zeigen' : 'Auf Seitenbreite zoomen', icon: 'fit', run: () => { ed.fit(); this.updateZoomIndicator(); } },
      { label: 'Gesten & Tipps', icon: 'info', run: () => showHelp() });
    menu(btn, items);
  }

  /** Tabelle als Linien (auf dem 5-mm-Raster) einfügen */
  async tableDialog() {
    const st = getSettings().table || { r: 5, c: 4, w: 30, h: 10, head: true };
    const num = (v, min, max) => el('input', { class: 'inp', type: 'number', min: String(min), max: String(max), value: String(v) });
    const R = num(st.r, 1, 40), C = num(st.c, 1, 12), Wd = num(st.w, 10, 100), Ht = num(st.h, 5, 40);
    const head = el('input', { type: 'checkbox', class: 'switch' }); head.checked = st.head !== false;
    const body = el('div', { class: 'form-grid' }, field('Zeilen', R), field('Spalten', C), field('Zellenbreite (mm)', Wd, 'Vielfaches von 5 passt genau aufs Karo'), field('Zeilenhöhe (mm)', Ht),
      el('label', { class: 'sx-row' }, head, el('span', null, 'Kopfzeile hervorheben (doppelte Linie)')));
    const ok = await dialog({ title: 'Tabelle einfügen', body, buttons: [{ label: 'Abbrechen', value: null }, { label: 'Einfügen', value: true, primary: true }] });
    if (!ok) return;
    const r = Math.max(1, Math.min(40, parseInt(R.value, 10) || 5)), c = Math.max(1, Math.min(12, parseInt(C.value, 10) || 4));
    const w = Math.max(10, Math.min(100, Math.round((parseFloat(Wd.value) || 30) / 5) * 5)), h = Math.max(5, Math.min(40, Math.round((parseFloat(Ht.value) || 10) / 5) * 5));
    saveSettings({ table: { r, c, w, h, head: head.checked } });
    // liniertes Papier: Zeilenhöhe = Vielfaches des Linienabstands, Zeilen liegen auf den Linien
    const page = this.ed.currentLayout()?.page;
    const lined = page && ['lined', 'lined_margin', 'todo'].includes(page.template);
    let hh = h;
    if (lined) { const sp = ink.LINE.sp / ink.MM; hh = Math.max(1, Math.round(h / sp)) * sp; }
    const x0 = -Math.round((c * w) / 2 / 5) * 5, y0 = lined ? -(r * hh) / 2 : -Math.round((r * h) / 2 / 5) * 5;
    const ops = [];
    for (let i = 0; i <= r; i++) ops.push(['l', x0, y0 + i * hh, x0 + c * w, y0 + i * hh]);
    for (let j = 0; j <= c; j++) ops.push(['l', x0 + j * w, y0, x0 + j * w, y0 + r * hh]);
    if (head.checked && r > 1) ops.push(['l', x0, y0 + hh + 1, x0 + c * w, y0 + hh + 1]);
    this.ed.insertSymbol({ name: `Tabelle ${r} × ${c}`, ops }, 1, lined ? { lineTop: y0 } : {});
  }

  /** Schaltzeichen-Auswahl: eingebaute Symbole + erweiterte Bibliothek (> 8000) */
  async symbolDialog() {
    const [{ allSymbols, CATEGORIES, INSTALL_CATEGORIES }, Q] = await Promise.all([import('./schem-symbols.js'), import('./qetlib.js')]);
    const cats = [...new Set([...CATEGORIES, ...INSTALL_CATEGORIES])].filter((c) => c !== 'Eigene Bauteile');
    const builtins = Object.entries(allSymbols()).filter(([, v]) => v.ops && v.kind !== 'cab' && (cats.includes(v.cat) || v.custom)).map(([id, v]) => ({ ...v, id }));
    let size = getSettings().symScale || 1;
    const inp = el('input', { class: 'inp qet-search', type: 'search', placeholder: 'Suchen: Schließer, Schütz, Motor, Steckdose, Wechselschalter …' });
    const grid = el('div', { class: 'sym-grid qet-grid' });
    const info = el('div', { class: 'qet-info' });
    const sizeSeg = segmented([[0.6, 'Klein'], [1, 'Normal (Raster 5 mm)'], [1.6, 'Groß']], size, (v) => { size = v; saveSettings({ symScale: v }); });
    let closeFn = () => {}, gen = 0;
    const pick = (def) => { closeFn(null); this.ed.insertSymbol(def, size); };
    const tileFor = (def) => { const b = el('button', { class: 'sym-tile qet-tile', title: def.name }, Q.svgPreview(def), el('span', null, def.name)); b.addEventListener('click', () => pick(def)); return b; };
    const run = async () => {
      const my = ++gen, q = inp.value.trim().toLowerCase();
      grid.innerHTML = '';
      const own = builtins.filter((d) => !q || `${d.name} ${d.cat} ${d.prefix || ''}`.toLowerCase().includes(q));
      if (!q) {
        for (const c of [...cats, 'Erweiterte Bibliothek', 'Eigene Bauteile']) {
          const l = own.filter((d) => d.cat === c || (c === 'Eigene Bauteile' && d.custom && !d.ext) || (c === 'Erweiterte Bibliothek' && d.ext));
          if (!l.length) continue;
          grid.append(el('div', { class: 'nav-h qet-span' }, c), ...l.map(tileFor));
        }
        info.textContent = `${own.length} Schaltzeichen · Suchbegriff eingeben, um zusätzlich über 8000 Zeichen der erweiterten Bibliothek zu durchsuchen`;
        return;
      }
      grid.append(...own.map(tileFor));
      info.textContent = `${own.length} eingebaute Treffer · suche in der erweiterten Bibliothek …`;
      try {
        const res = await Q.search(q, 120);
        if (my !== gen) return;
        if (res.length) grid.append(el('div', { class: 'nav-h qet-span' }, 'Erweiterte Bibliothek'));
        for (const it of res) grid.append(Q.tile(it, (d) => pick(d)));
        info.textContent = `${own.length} eingebaute + ${res.length >= 120 ? 'über 120' : res.length} Treffer aus der erweiterten Bibliothek`;
      } catch { if (my === gen) info.textContent = `${own.length} Treffer · erweiterte Bibliothek offline nicht verfügbar`; }
    };
    let t = 0;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 200); });
    const body = el('div', { class: 'qet-root' }, inp, sizeSeg, info, el('div', { class: 'qet-right' }, grid), el('div', { class: 'qet-credit' }, Q.QET_CREDIT));
    run();
    await dialog({ title: 'Schaltzeichen einfügen', body, wide: true, cls: 'qet-dlg', buttons: [{ label: 'Schließen', value: null }], onOpen: (box, close) => { closeFn = close; setTimeout(() => inp.focus(), 250); } });
  }

  async pickImage() {
    const f = await pickFile('image/*');
    if (!f) return;
    try { await this.ed.insertImageFile(f); } catch (e) { console.error(e); toast('Das Bild konnte nicht geladen werden.'); }
  }

  async importPdf() {
    const f = await pickFile('application/pdf,.pdf');
    if (!f) return;
    const prog = progress('PDF wird importiert');
    try {
      const pages = await importPdfPages(f, (fr, t) => prog.set(fr, t));
      prog.close();
      await this.ed.insertPages(pages);
      if (!this.ed.infinite) toast(`${pages.length} Seite${pages.length === 1 ? '' : 'n'} eingefügt – direkt beschreibbar`);
    } catch (e) {
      console.error(e);
      prog.close();
      toast('PDF konnte nicht gelesen werden.');
    }
  }

  async templateDialog(page) {
    const ed = this.ed;
    let tpl = page.template, paper = page.paper;
    const picker = templatePicker(tpl, paper, (v) => { tpl = v; }, page.infinite ? ['blank', 'lined', 'grid', 'dots'] : null);
    const papers = paperPicker(paper, (v) => { paper = v; picker.setPaper(v); });
    const body = el('div', null,
      page.bg ? el('p', { class: 'muted' }, 'Diese Seite hat einen PDF-Hintergrund. Linien werden darauf nicht angezeigt.') : null,
      field(page.infinite ? 'Muster' : 'Vorlage', picker), field('Papierfarbe', papers));
    const buttons = page.infinite
      ? [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: 'one', primary: true }]
      : [{ label: 'Abbrechen', value: null }, { label: 'Alle Seiten', value: 'all' }, { label: 'Diese Seite', value: 'one', primary: true }];
    const r = await dialog({ title: page.infinite ? 'Leinwand' : 'Vorlage & Papier', body, wide: true, buttons });
    if (r === 'one') ed.setPageProps(page, { template: tpl, paper });
    else if (r === 'all') {
      ed.setPagesProps(ed.pages, { template: tpl, paper });
      ed.nb.defaults = { ...(ed.nb.defaults || {}), template: tpl, paper };
      ed.nbDirty = true;
      ed.scheduleSave();
    }
  }

  async exportDialog() {
    const ed = this.ed;
    let hideTape = false;
    const opt = (ic, title, sub, value) => el('button', { class: 'opt', dataset: { v: value } },
      el('span', { class: 'opt-ic', html: icon(ic) }), el('span', { class: 'opt-txt' }, el('b', null, title), el('small', null, sub)));
    const nAll = ed.all.length;
    const list = el('div', { class: 'opt-list' },
      opt('pdf', 'Ganzes Buch als PDF', `${nAll} ${ed.canvasMode ? 'Leinwand' : 'Seite'}${nAll === 1 ? '' : (ed.canvasMode ? 'en' : 'n')} · alle Kapitel`, 'pdf-all'),
      ed.nb.sections.length > 1 ? opt('chapter', 'Dieses Kapitel als PDF', ed.section().name, 'pdf-sec') : null,
      !ed.infinite ? opt('file', 'Aktuelle Seite als PDF', `Seite ${ed.currentIndex() + 1}`, 'pdf-page') : null,
      opt('image', ed.infinite ? 'Leinwand als Bild' : 'Aktuelle Seite als Bild', 'PNG – z. B. für Nachrichten', 'png'),
      opt('notebook', 'FingerNote-Datei', 'Zum Sichern oder Weitergeben – mit FingerNote wieder öffnen', 'fn'));
    const tapeRow = el('label', { class: 'row-toggle' }, el('span', null, 'Lernband im Export ausblenden'), toggle(false, (v) => { hideTape = v; }));
    const r = await dialog({
      title: 'Exportieren & teilen',
      body: el('div', null, list, tapeRow),
      buttons: [{ label: 'Abbrechen', value: null }],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.opt'); if (b) close(b.dataset.v); }),
    });
    if (!r) return;
    await ed.save();
    const name = safeFileName(ed.nb.name);
    try {
      if (r.startsWith('pdf')) {
        const pages = r === 'pdf-all' ? ed.nb.sections.flatMap((s) => ed.secPages(s.id)) : r === 'pdf-sec' ? ed.pages : [ed.pages[ed.currentIndex()]];
        const prog = progress('PDF wird erstellt');
        const blob = await exportPdf(ed.nb.name, pages, { hideTape }, (f, t) => prog.set(f, t));
        prog.close();
        const suffix = r === 'pdf-page' ? ` – Seite ${ed.currentIndex() + 1}` : r === 'pdf-sec' ? ` – ${safeFileName(ed.section().name)}` : '';
        await offerFile(blob, `${name}${suffix}.pdf`, 'PDF ist fertig');
      } else if (r === 'png') {
        const blob = await exportPageImage(ed.pages[ed.currentIndex()], { hideTape });
        await offerFile(blob, `${name}${ed.infinite ? '' : ` – Seite ${ed.currentIndex() + 1}`}.png`, 'Bild ist fertig');
      } else if (r === 'fn') {
        const blob = await store.exportData([ed.nb.id]);
        await offerFile(blob, `${name}.fingernote.json`, 'Datei ist fertig');
      }
    } catch (e) {
      console.error(e);
      toast('Export fehlgeschlagen.');
    }
  }
}

function nearestSize(s) {
  const opts = [14, 20, 28, 40];
  return opts.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
}

function fmtW(v, tool) {
  if (tool === 'eraser') return Math.round(v) + ' px';
  return (Math.round(v * 0.21 * 10) / 10).toLocaleString('de-DE') + ' mm';
}

/** Kleines Vorschaubild einer Form (SVG). */
function shapeIcon(kind) {
  if (kind === 'auto') return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16c2-6 5-9 8-9s4 4 8 2"/><path d="M15 17l2 2 4-4"/></svg>';
  const p = shapeFromBox(kind, [4, 4], [20, 20]);
  if (!p) return '';
  const pts = [];
  for (let i = 0; i < p.length; i += 3) pts.push(`${p[i].toFixed(1)},${p[i + 1].toFixed(1)}`);
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="${pts.join(' ')}"/></svg>`;
}
