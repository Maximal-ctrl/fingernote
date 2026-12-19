// Bibliothek: Meine Welt (Netzwerk), Bücher & Ordner, Suche, Favoriten, Zuletzt, Papierkorb,
// Einstellungen mit Konto und Google-Konto (Drive-Sicherung).
import { el, relTime, debounce, getSettings, saveSettings, applyTheme, pickFile, dateStamp, safeFileName, fmtBytes, APP_VERSION } from './util.js';
import { icon, logoSvg, treeFolderSvg, treeBookSvg } from './icons.js';
import { toast, dialog, menu, prompt, confirm, progress, segmented, toggle } from './ui.js';
import * as store from './store.js';
import { templatePicker, paperPicker, formatPicker, colorRow, field } from './pickers.js';
import { importPdfPages, exportPdf } from './pdfio.js';
import { offerFile, showHelp } from './editor-ui.js';
import { renderPageToCanvas, ensureImages, pageRegion } from './ink.js';
import { World } from './world.js';
import * as accounts from './accounts.js';
import { showLegal } from './legal.js';
import * as ms from './msnotes.js';
import * as gd from './gdrive.js';
import { renderFriends, friendsTabVisible } from './friends-ui.js';
const importers = () => import('./importers.js');

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

const TABS = [
  ['all', 'book', 'Bibliothek'],
  ['world', 'network', 'Meine Welt'],
  ['fav', 'star', 'Favoriten'],
  ['recent', 'clock', 'Zuletzt'],
  ['friends', 'users', 'Freunde'],
  ['archive', 'archive', 'Archiv'],
  ['trash', 'trash', 'Papierkorb'],
];

export class Library {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('library');
    this.folder = null;
    this.tab = getSettings().libView === 'world' ? 'world' : 'all';
    this.query = '';
    this.items = [];
    this.world = new World({
      open: (id, node) => this.worldOpen(id, node),
      root: (node) => this.newMenu(node, null),
    });
    this.build();
    window.addEventListener('fingernote:sync', () => this.renderSync());
    window.addEventListener('online', () => this.renderSync());
    window.addEventListener('offline', () => this.renderSync());
  }

  build() {
    const me = accounts.currentAccount();
    this.root.innerHTML = `
      <aside class="lib-nav">
        <div class="brand">${logoSvg(34)}<span>FingerNote</span></div>
        <nav class="nav-tabs">
          ${TABS.filter(([k]) => k !== 'friends' || friendsTabVisible()).map(([k, ic, label]) => `<button data-tab="${k}">${icon(ic)}<span>${label}</span></button>`).join('')}
        </nav>
        <div class="nav-folders"></div>
        <div class="nav-resize" title="Breite ziehen (Doppelklick: zurücksetzen)"></div>
        <div class="nav-foot">
          <button class="sync-pill" hidden></button>
          <button class="me" data-a="me"></button>
        </div>
      </aside>
      <div class="lib-scrim"></div>
      <main class="lib-main">
        <header class="lib-head">
          <div class="lib-titlebox">
            <button class="ib lib-tree-btn" data-a="drawer" title="Notizbücher" aria-label="Notizbücher">${icon('sidebar')}</button>
            <button class="ib lib-back" hidden aria-label="Zurück">${icon('back')}</button>
            <div class="lib-titles">
              <div class="lib-crumb" hidden></div>
              <h1 class="lib-h1">FingerNote</h1>
            </div>
          </div>
          <div class="lib-actions">
            <label class="search">${icon('search')}<input type="search" placeholder="${matchMedia("(max-width: 680px)").matches ? "Suchen" : "Suchen – auch in Texten"}" autocomplete="off" aria-label="Suchen – auch in Texten"></label>
            <button class="ib lib-sort" data-a="sort" title="Sortieren" aria-label="Sortieren">${icon('sort')}</button>
            <button class="btn primary new-btn" data-a="new">${icon('plus')}<span>Neu</span></button>
          </div>
        </header>
        <div class="lib-banners"></div>
        <div class="lib-scroll"><div class="lib-content"></div></div>
      </main>`;
    this.content = this.root.querySelector('.lib-content');
    // Tastatur: Enter/Leertaste öffnet die fokussierte Karte, Kontextmenü-Taste/Umschalt+F10 zeigt ihr Menü
    this.content.addEventListener('keydown', (e) => {
      const card = e.target.classList && e.target.classList.contains('card') ? e.target : null;
      if (!card) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); }
      else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const m = card.querySelector('.card-more'); if (m) m.click(); }
    });
    this.scroller = this.root.querySelector('.lib-scroll');
    this.h1 = this.root.querySelector('.lib-h1');
    this.crumb = this.root.querySelector('.lib-crumb');
    this.backBtn = this.root.querySelector('.lib-back');
    this.banners = this.root.querySelector('.lib-banners');
    this.navFolders = this.root.querySelector('.nav-folders');
    this.tree = null;
    this.syncPill = this.root.querySelector('.sync-pill');
    const meBtn = this.root.querySelector('.me');
    meBtn.append(accounts.avatar(me, 30), el('span', { class: 'me-name' }, me.name), el('span', { html: icon('chevronDown') }));
    const search = this.root.querySelector('.search input');
    const doSearch = debounce(() => { this.query = search.value.trim(); this.render(); }, 180);
    search.addEventListener('input', doSearch);
    this.backBtn.addEventListener('click', () => this.goUp());
    this.root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab)));
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || !this.root.contains(b)) return;
      if (b.dataset.a === 'new') this.newMenu(b, this.tab === 'all' ? this.folder : null);
      if (b.dataset.a === 'settings') this.settings();
      if (b.dataset.a === 'sort') this.sortMenu(b);
      if (b.dataset.a === 'me') this.meMenu(b);
      if (b.dataset.a === 'drawer') this.drawer(!this.root.classList.contains('drawer'));
    });
    this.root.querySelector('.lib-scrim').addEventListener('click', () => this.drawer(false));
    this.syncPill.addEventListener('click', () => this.syncPillTap());
    this.installDrag();
    this.installResize();
  }

  /** Breite der Seitenleiste ziehen (wird gemerkt). */
  installResize() {
    const h = this.root.querySelector('.nav-resize');
    const set = (w) => { if (w) this.root.style.setProperty('--nav-w', `${Math.round(Math.max(220, Math.min(440, w)))}px`); else this.root.style.removeProperty('--nav-w'); };
    set(+localStorage.getItem('fingernote.navW') || 0);
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      h.classList.add('on');
      const x0 = e.clientX, w0 = this.root.querySelector('.lib-nav').getBoundingClientRect().width;
      const mv = (ev) => set(w0 + ev.clientX - x0);
      const up = () => {
        h.classList.remove('on');
        h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        localStorage.setItem('fingernote.navW', String(parseInt(getComputedStyle(this.root).getPropertyValue('--nav-w')) || 0));
      };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
    h.addEventListener('dblclick', () => { set(0); localStorage.removeItem('fingernote.navW'); });
  }

  /** Schmale Bildschirme (iPad hochkant, Handy): Seitenleiste mit Menübaum als Schublade. */
  drawer(on) {
    this.root.classList.toggle('drawer', on);
    if (on && this.tree) { const r = this.tree.querySelector('.tr-row.on'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  }

  setTab(tab, folder = null) {
    this.drawer(false);
    this.tab = tab;
    this.folder = tab === 'all' ? folder : null;
    if (tab === 'world' || tab === 'all') saveSettings({ libView: tab === 'world' ? 'world' : 'grid' });
    this.render();
  }

  async refresh() {
    this.items = await store.listItems();
    if (this.folder && !this.items.find((i) => i.id === this.folder && !i.deleted)) this.folder = null;
    this.render();
  }

  get(id) { return this.items.find((i) => i.id === id); }

  goUp() {
    const f = this.get(this.folder);
    this.folder = f ? f.parent : null;
    this.render();
  }

  sorted(list) {
    const s = getSettings().sort;
    return list.slice().sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (s === 'name') return a.name.localeCompare(b.name, 'de', { numeric: true });
      return (b.updated || 0) - (a.updated || 0);
    });
  }

  async render() {
    const live = this.items.filter((i) => !i.deleted && !i.archived);
    const archived = this.items.filter((i) => !i.deleted && i.archived);
    if (this.tab === 'archive' && !archived.length) this.tab = 'all';
    this.root.querySelectorAll('[data-tab]').forEach((x) => { x.classList.toggle('on', x.dataset.tab === this.tab); if (x.dataset.tab === 'archive') x.hidden = !archived.length; });
    this.renderBanners(live);
    this.renderNavFolders(live);
    this.renderSync();
    const f = this.folder && this.get(this.folder);
    const inFolder = !!f && this.tab === 'all' && !this.query;
    this.backBtn.hidden = !inFolder;
    this.crumb.hidden = !inFolder;
    const titles = { world: 'Meine Welt', all: 'Bibliothek', fav: 'Favoriten', recent: 'Zuletzt bearbeitet', trash: 'Papierkorb', friends: 'Freunde', archive: 'Archiv' };
    this.h1.textContent = this.query ? 'Suche' : inFolder ? f.name : titles[this.tab];
    if (inFolder) {
      // Klickbarer Pfad: Bibliothek › Ordner › Unterordner
      const chain = [];
      for (let c = f; c; c = c.parent && this.get(c.parent)) chain.unshift(c);
      chain.pop();
      const parts = [el('button', { class: 'crumb-b', onclick: () => this.setTab('all', null) }, 'Bibliothek')];
      for (const c of chain) parts.push(el('span', { class: 'crumb-sep' }, '›'), el('button', { class: 'crumb-b', onclick: () => this.setTab('all', c.id) }, c.name));
      this.crumb.replaceChildren(...parts);
    }
    const c = this.content;
    c.innerHTML = '';
    this.root.classList.toggle('world-mode', this.tab === 'world' && !this.query);

    if (this.query) { await this.renderSearch(c); return; }
    if (this.tab === 'friends') { await renderFriends(this, c); return; }

    if (this.tab === 'world') {
      c.append(this.world.el);
      this.world.render(live, accounts.currentAccount());
      const books = live.filter((i) => i.kind === 'notebook').length, folders = live.length - books;
      void books; void folders;
      c.append(el('div', { class: 'world-legend glass mini' },
        el('button', { class: 'ib sm', title: 'Alles zeigen', 'aria-label': 'Alles zeigen', html: icon('fit'), onclick: () => { this.world.userMoved = false; this.world.fit(); } })));
      const rs = this.resumeStrip(live);
      if (rs) c.append(rs);
      return;
    }

    let list;
    if (this.tab === 'all') list = this.sorted(live.filter((i) => (i.parent || null) === (this.folder || null)));
    else if (this.tab === 'fav') list = this.sorted(live.filter((i) => i.fav));
    else if (this.tab === 'recent') list = live.filter((i) => i.kind === 'notebook').sort((a, b) => b.updated - a.updated).slice(0, 40);
    else if (this.tab === 'archive') list = this.sorted(archived);
    else list = this.items.filter((i) => i.deleted && !(i.parent && this.get(i.parent) && this.get(i.parent).deleted)).sort((a, b) => b.deleted - a.deleted);

    if (this.tab === 'trash' && list.length) {
      c.append(el('div', { class: 'trash-bar' },
        el('span', { class: 'muted' }, 'Gelöschtes bleibt 30 Tage hier und wird dann endgültig entfernt.'),
        el('button', { class: 'btn danger sm', onclick: () => this.emptyTrash() }, 'Papierkorb leeren')));
    }
    if (!list.length) { c.append(this.empty()); return; }
    const folders = list.filter((i) => i.kind === 'folder');
    const books = list.filter((i) => i.kind !== 'folder');
    if (folders.length) {
      if (books.length) c.append(el('h3', { class: 'sec-h' }, 'Ordner'));
      c.append(el('div', { class: 'grid folders' }, folders.map((it) => this.folderCard(it))));
    }
    if (books.length) {
      if (folders.length) c.append(el('h3', { class: 'sec-h' }, 'Bücher'));
      c.append(el('div', { class: 'grid' }, books.map((it) => this.bookCard(it))));
    }
    this.fillThumbs(books);
  }

  /** Startseite: Begrüßung + zuletzt geöffnete Bücher zum direkten Weitermachen. */
  resumeStrip(live) {
    const h = new Date().getHours();
    const hi = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
    const name = (accounts.currentAccount().name || '').split(/\s+/)[0];
    const byId = new Map(live.map((i) => [i.id, i]));
    const recent = this.app.recentOpened().map((id) => byId.get(id)).filter((i) => i && i.kind === 'notebook').slice(0, 3);
    if (!recent.length) return null; // nichts zum Weitermachen → keine Begrüßungskarte, Fläche bleibt frei
    const box = el('div', { class: 'resume glass' }, el('div', { class: 'resume-hi' }, el('b', null, `${hi}, ${name}`), el('span', null, 'Weiter, wo du warst:')));
    for (const nb of recent) {
      const pathOf = (it) => { const p = it.parent && byId.get(it.parent); return p ? p.name : 'Bibliothek'; };
      box.append(el('button', { class: 'resume-b', title: `${nb.name} öffnen`, onclick: () => this.app.openNotebook(nb.id) },
        el('span', { class: 'resume-c', style: { '--c': nb.color || '#6a5cff' } }),
        el('span', { class: 'resume-t' }, el('b', null, nb.name), el('small', null, `${pathOf(nb)} · ${relTime(nb.updated)}`))));
    }
    return box;
  }

  // ------------------------------------------------------------ Menübaum (Seitenleiste)
  treeOpen() {
    if (!this._open) {
      try { this._open = new Set(JSON.parse(localStorage.getItem(accounts.accountKey('tree')) || '[]')); } catch (e) { this._open = new Set(); }
    }
    return this._open;
  }
  saveTreeOpen() { localStorage.setItem(accounts.accountKey('tree'), JSON.stringify([...this.treeOpen()])); }

  /** Ausklappbarer Baum: Ordner → Unterordner → Bücher → Kapitel (wie das Notizbuch-Fenster klassischer Notiz-Apps). */
  renderNavFolders(live) {
    const box = this.navFolders;
    const open = this.treeOpen();
    // Pfad zum aktuellen Ordner immer aufklappen
    const cur = this.tab === 'all' && this.get(this.folder);
    for (let f = cur && cur.parent && this.get(cur.parent); f; f = f.parent && this.get(f.parent)) open.add(f.id);
    const kids = new Map();
    for (const it of live) { const k = it.parent && live.some((x) => x.id === it.parent) ? it.parent : ''; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(it); }
    const books = (id) => (kids.get(id) || []).reduce((n, c) => n + (c.kind === 'folder' ? books(c.id) : 1), 0);
    // Filter: Treffer + deren Eltern zeigen, alles aufgeklappt
    const q = this.treeQ || '';
    let show = null;
    const hitName = (n) => q && (n || '').toLowerCase().includes(q);
    if (q) {
      show = new Set();
      for (const it of live) {
        const secHit = it.kind === 'notebook' && (((it.sections || []).length > 1 && it.sections.some((x) => hitName(x.name))) || (it.toc || []).some((t) => hitName(t[2])));
        if (!hitName(it.name) && !secHit) continue;
        for (let f = it; f; f = f.parent && this.get(f.parent)) show.add(f.id);
        if (secHit) show.add(it.id + ':secs');
      }
    }
    const mark = (name) => {
      const i = q ? (name || '').toLowerCase().indexOf(q) : -1;
      return i < 0 ? name : [name.slice(0, i), el('mark', null, name.slice(i, i + q.length)), name.slice(i + q.length)];
    };
    const lastNb = (() => { try { return (JSON.parse(localStorage.getItem(accounts.accountKey('last')) || 'null') || {}).nb; } catch (e) { return null; } })();

    if (!this.tree) {
    const head = el('div', { class: 'tree-head' },
      el('span', { class: 'nav-h' }, 'Notizbücher'),
      // seltene Baum-Aktionen gebündelt hinter „⋯“
      el('button', { class: 'tree-ib', title: 'Baum: suchen, zuklappen', 'aria-label': 'Baum-Optionen', html: icon('more'), onclick: (e) => menu(e.currentTarget, [
        { label: 'Im Baum suchen', icon: 'search', run: () => {
          const f = this.treeFilter; f.hidden = !f.hidden;
          if (f.hidden) { f.value = ''; this.treeQ = ''; this.renderNavFolders(this.items.filter((i) => !i.deleted && !i.archived)); } else f.focus();
        } },
        { label: 'Alle zuklappen', icon: 'minus', run: () => { open.clear(); this.saveTreeOpen(); this.renderNavFolders(this.items.filter((i) => !i.deleted && !i.archived)); } },
      ]) }),
      el('button', { class: 'tree-ib', title: 'Neu', 'aria-label': 'Neu', html: icon('plus'), onclick: (e) => this.newMenu(e.currentTarget, null) }));
    const tree = el('div', { class: 'tree', role: 'tree', 'aria-label': 'Notizbücher' });
    this.tree = tree;
    const filter = el('input', { class: 'tree-filter', type: 'search', placeholder: 'Ordner, Bücher, Kapitel …', autocomplete: 'off', spellcheck: 'false', hidden: true, 'aria-label': 'Im Baum suchen' });
    filter.addEventListener('input', () => { this.treeQ = filter.value.trim().toLowerCase(); this.renderNavFolders(this.items.filter((i) => !i.deleted && !i.archived)); });
    filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { filter.value = ''; filter.hidden = true; this.treeQ = ''; this.renderNavFolders(this.items.filter((i) => !i.deleted && !i.archived)); }
      if (e.key === 'ArrowDown' || e.key === 'Enter') { const r = tree.querySelector('.tr-row.hit') || tree.querySelector('.tr-row'); if (r) { e.preventDefault(); if (e.key === 'Enter') r.click(); else { this.focusRow(r); r.focus(); } } }
    });
    this.treeFilter = filter;
    box.append(head, filter, tree);
    this.bindTree(tree, head);
    }
    const tree = this.tree;
    const keepScroll = tree.scrollTop;
    tree.replaceChildren();

    const row = (it, depth) => {
      const isF = it.kind === 'folder';
      const toc = isF ? [] : (it.toc || []);
      const multi = !isF && (it.sections || []).length > 1;
      let ch = isF ? this.sorted(kids.get(it.id) || []) : multi ? it.sections : toc;
      if (show) ch = isF ? ch.filter((c) => show.has(c.id)) : show.has(it.id + ':secs') ? ch : [];
      const has = ch.length > 0;
      const isOpen = has && (show ? true : open.has(it.id));
      const active = isF ? this.tab === 'all' && this.folder === it.id : it.id === lastNb;
      const r = el('div', {
        class: `tr-row ${isF ? 'is-folder' : 'is-book'} ${active ? 'on' : ''} ${isOpen ? 'open' : ''} ${hitName(it.name) ? 'hit' : ''}`,
        role: 'treeitem', tabindex: '-1', 'aria-expanded': has ? String(isOpen) : null, 'aria-level': String(depth + 1),
        style: { '--d': depth, '--c': it.color || (isF ? '#64748b' : '#6a5cff') }, dataset: { id: it.id },
      },
      el('button', { class: `tr-chev ${has ? '' : 'none'}`, tabindex: '-1', 'aria-hidden': 'true', html: icon('chevronRight') }),
      el('span', { class: 'tr-ic', html: isF ? treeFolderSvg() : treeBookSvg(it.mode) }),
      el('span', { class: 'tr-name' }, mark(it.name)),
      it.fav ? el('span', { class: 'tr-fav', html: icon('star2') }) : null,
      isF ? el('span', { class: 'tr-count' }, String(books(it.id) || '')) : null,
      isF ? el('button', { class: 'tr-add', tabindex: '-1', 'aria-label': 'Neu in diesem Ordner', title: 'Neu in diesem Ordner', html: icon('plus') }) : null,
      el('button', { class: 'tr-more', tabindex: '-1', 'aria-label': 'Optionen', html: icon('more') }));
      const wrap = el('div', { class: 'tr-node', role: 'none' }, r);
      if (has) {
        const inner = el('div', { class: 'tr-inner', role: 'group' });
        if (isF) for (const c of ch) inner.append(row(c, depth + 1));
        else {
          // Seiten mit Titel oder Lesezeichen (Inhaltsverzeichnis)
          const pageRow = (t, d) => el('div', { class: 'tr-row is-page', role: 'treeitem', tabindex: '-1', 'aria-level': String(d + 1), style: { '--d': d, '--c': it.color || '#6a5cff' }, dataset: { id: it.id, page: t[0] } },
            el('span', { class: 'tr-chev none' }), el('span', { class: `tr-ic pg ${t[3] ? 'bm' : ''}`, html: t[3] ? icon('bookmark') : '<i></i>' }), el('span', { class: 'tr-name' }, mark(t[2])));
          if (!multi) for (const t of ch) inner.append(pageRow(t, depth + 1));
          else for (const sec of ch) {
            inner.append(el('div', { class: 'tr-row is-sec', role: 'treeitem', tabindex: '-1', 'aria-level': String(depth + 2), style: { '--d': depth + 1, '--c': sec.color || '#6a5cff' }, dataset: { id: it.id, sec: sec.id } },
              el('span', { class: 'tr-chev none' }), el('span', { class: 'tr-ic sec', html: '<i></i>' }), el('span', { class: 'tr-name' }, mark(sec.name || 'Kapitel'))));
            for (const t of toc) if (t[1] === sec.id) inner.append(pageRow(t, depth + 2));
          }
        }
        wrap.append(el('div', { class: `tr-kids ${isOpen ? '' : 'closed'}`, style: { '--d': depth } }, inner));
      }
      return wrap;
    };
    const top = this.sorted(kids.get('') || []).filter((it) => !show || show.has(it.id));
    for (const it of top) tree.append(row(it, 0));
    if (q && !top.length) tree.append(el('div', { class: 'tree-none' }, 'Nichts gefunden'));
    else if (!top.length) tree.append(el('button', { class: 'tree-empty', onclick: () => this.newBook(null) }, el('span', { html: icon('plus') }), 'Erstes Buch anlegen'));
    tree.scrollTop = keepScroll;
  }

  toggleTree(id, force) {
    const open = this.treeOpen();
    const want = force != null ? force : !open.has(id);
    if (want) open.add(id); else open.delete(id);
    this.saveTreeOpen();
    const r = this.tree && this.tree.querySelector(`.tr-row[data-id="${CSS.escape(id)}"]:not(.is-sec):not(.is-page)`);
    const k = r && r.nextElementSibling;
    if (!k) return;
    r.classList.toggle('open', want);
    r.setAttribute('aria-expanded', String(want));
    k.classList.toggle('closed', !want);
  }

  bindTree(tree, head) {
    if (tree._bound) return;
    tree._bound = true;
    const rowOf = (e) => e.target.closest('.tr-row');
    tree.addEventListener('click', (e) => {
      const r = rowOf(e);
      if (!r || this._dragJustEnded) return;
      const it = this.get(r.dataset.id);
      if (!it) return;
      this.focusRow(r);
      if (e.target.closest('.tr-add')) { this.newMenu(e.target.closest('.tr-add'), it.id); return; }
      if (e.target.closest('.tr-more')) { this._menuFromTree = true; this.cardMenu(e.target.closest('.tr-more'), it); setTimeout(() => { this._menuFromTree = false; }, 8000); return; }
      if (r.dataset.sec) { this.drawer(false); this.openAtSection(it, r.dataset.sec); return; }
      if (r.dataset.page) { this.drawer(false); this.app.openNotebook(it.id, r.dataset.page); return; }
      if (e.target.closest('.tr-chev')) { this.toggleTree(it.id); return; }
      if (it.kind === 'folder') {
        if (this.tab === 'all' && this.folder === it.id) this.toggleTree(it.id);
        else { this.treeOpen().add(it.id); this.saveTreeOpen(); this.setTab('all', it.id); }
      } else { this.drawer(false); this.app.openNotebook(it.id); }
    });
    tree.addEventListener('contextmenu', (e) => {
      const r = rowOf(e);
      const it = r && this.get(r.dataset.id);
      if (!it || r.dataset.sec || r.dataset.page) return;
      e.preventDefault();
      this.cardMenu(r.querySelector('.tr-more'), it);
    });
    tree.addEventListener('keydown', (e) => this.treeKey(e));
  }

  /**
   * Ziehen & Ablegen für Baum und Kacheln: lange drücken (Finger/Stift) oder mit der Maus ziehen,
   * dann auf einen Ordner im Baum, eine Ordner-Kachel oder „Notizbücher“ (oberste Ebene) fallen lassen.
   */
  installDrag() {
    const root = this.root;
    let drag = null;
    const head = () => this.navFolders.querySelector('.tree-head');
    const clear = () => root.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    const targetAt = (x, y) => {
      const t = document.elementFromPoint(x, y);
      if (!t || !root.contains(t)) return null;
      const h = head();
      if (h && h.contains(t)) return { el: h, id: null };
      const r = t.closest('.tr-row.is-folder, .card.folder');
      return r && r.dataset.id ? { el: r, id: r.dataset.id } : null;
    };
    const allowed = (it, fid) => {
      if (!fid) return !!it.parent;
      if (fid === it.id || fid === it.parent) return false;
      for (let f = this.get(fid); f; f = f.parent && this.get(f.parent)) if (f.id === it.id) return false; // nicht in sich selbst
      return true;
    };
    const move = (x, y) => {
      drag.ghost.style.transform = `translate(${x + 18}px, ${y + 14}px)`;
      clear();
      const t = targetAt(x, y);
      if (t && allowed(drag.it, t.id)) {
        t.el.classList.add('drop');
        drag.target = t;
        // Über einem zugeklappten Ordner im Baum kurz warten → aufklappen
        if (t.id && t.el.classList.contains('tr-row') && drag.hover !== t.id) { drag.hover = t.id; clearTimeout(drag.hoverT); drag.hoverT = setTimeout(() => this.toggleTree(t.id, true), 650); }
      } else { drag.target = null; drag.hover = null; clearTimeout(drag.hoverT); }
      // Am Rand des Baums automatisch scrollen
      const tree = this.tree;
      if (tree && x < tree.getBoundingClientRect().right) {
        const tb = tree.getBoundingClientRect();
        if (y < tb.top + 24) tree.scrollTop -= 8; else if (y > tb.bottom - 24) tree.scrollTop += 8;
      }
    };
    root.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || this.tab === 'trash' || this.query) return;
      const src = e.target.closest('.tr-row:not(.is-sec):not(.is-page), .card[data-id]');
      if (!src || e.target.closest('.tr-more, .tr-add, .card-more, .tr-edit')) return;
      const it = this.get(src.dataset.id);
      if (!it || it.deleted) return;
      const start = { x: e.clientX, y: e.clientY };
      drag = { it, src, start, on: false, id: e.pointerId, timer: 0, hover: null, hoverT: 0 };
      const begin = () => {
        if (!drag) return;
        drag.on = true;
        src.classList.add('dragging');
        root.classList.add('is-dragging');
        drag.ghost = el('div', { class: 'tr-ghost', style: { '--c': it.color || '#6a5cff' } }, el('span', { html: it.kind === 'folder' ? treeFolderSvg() : treeBookSvg(it.mode) }), el('span', null, it.name));
        document.body.append(drag.ghost);
        if (navigator.vibrate) navigator.vibrate(8);
        move(start.x, start.y);
      };
      if (e.pointerType === 'mouse') drag.mouse = begin; else drag.timer = setTimeout(begin, 380);
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y);
      if (!drag.on) {
        if (drag.mouse && d > 6) drag.mouse();
        else if (!drag.mouse && d > 8) { clearTimeout(drag.timer); drag = null; } // war Scrollen
        return;
      }
      e.preventDefault();
      move(e.clientX, e.clientY);
    }, { passive: false });
    const end = async (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      const d = drag;
      drag = null;
      clearTimeout(d.timer); clearTimeout(d.hoverT);
      if (!d.on) return;
      d.ghost.remove();
      d.src.classList.remove('dragging');
      root.classList.remove('is-dragging');
      clear();
      this._dragJustEnded = true;
      setTimeout(() => { this._dragJustEnded = false; }, 60);
      if (e && e.type === 'pointerup' && d.target) {
        const dest = d.target.id ? this.get(d.target.id) : null;
        const from = d.it.parent || null;
        await store.moveItem(d.it.id, d.target.id);
        if (d.target.id) { this.treeOpen().add(d.target.id); this.saveTreeOpen(); }
        await this.refresh();
        toast(`„${d.it.name}“ → ${dest ? dest.name : 'oberste Ebene'}`, { action: { label: 'Rückgängig', run: async () => { await store.moveItem(d.it.id, from); await this.refresh(); } } });
      }
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    root.addEventListener('touchmove', (e) => { if (drag && drag.on) e.preventDefault(); }, { passive: false });
    // Nach dem Ablegen kein „Antippen“ auslösen
    root.addEventListener('click', (e) => { if (this._dragJustEnded) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  focusRow(r) {
    if (!r) return;
    this.tree.querySelectorAll('.tr-row[tabindex="0"]').forEach((x) => x.setAttribute('tabindex', '-1'));
    r.setAttribute('tabindex', '0');
  }

  /** Tastatur: ↑/↓ bewegen, →/← auf-/zuklappen, Eingabe öffnet. */
  treeKey(e) {
    const rows = [...this.tree.querySelectorAll('.tr-row')].filter((r) => !r.closest('.tr-kids.closed'));
    const cur = document.activeElement && document.activeElement.closest('.tr-row');
    let i = rows.indexOf(cur);
    const go = (j) => { const r = rows[Math.max(0, Math.min(rows.length - 1, j))]; if (r) { this.focusRow(r); r.focus(); } };
    const id = cur && cur.dataset.id;
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'ArrowRight' && cur && cur.getAttribute('aria-expanded') === 'false') this.toggleTree(id, true);
    else if (e.key === 'ArrowRight') go(i + 1);
    else if (e.key === 'ArrowLeft' && cur && cur.getAttribute('aria-expanded') === 'true') this.toggleTree(id, false);
    else if (e.key === 'ArrowLeft' && cur) { const p = cur.parentElement.parentElement.closest('.tr-kids'); go(p ? rows.indexOf(p.previousElementSibling) : i); }
    else if (e.key === 'Enter' && cur) cur.click();
    else if (e.key === 'F2' && cur && !cur.dataset.sec && !cur.dataset.page) this.inlineRename(cur);
    else return;
    e.preventDefault();
  }

  /** Direkt im Baum umbenennen (F2 oder „Umbenennen“ im Menü). */
  inlineRename(r) {
    const it = this.get(r.dataset.id);
    const nameEl = r.querySelector('.tr-name');
    if (!it || !nameEl) return false;
    const inp = el('input', { class: 'tr-edit', type: 'text', value: it.name, maxlength: '80', spellcheck: 'false' });
    nameEl.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (save && v && v !== it.name) { await this.update(it, { name: v, updated: Date.now() }); }
      else this.render();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    return true;
  }

  async openAtSection(it, secId) {
    const fresh = await store.getItem(it.id);
    if (fresh) { fresh.lastSec = secId; await store.saveItem(fresh); }
    this.app.openNotebook(it.id);
  }

  /** Fehlende Vorschaubilder im Hintergrund erzeugen. */
  async fillThumbs(list) {
    for (const nb of list) {
      if (nb.kind !== 'notebook' || nb.thumb || nb.deleted || ['schematic', 'install', 'cabinet', 'plant', 'grafcet'].includes(nb.mode)) continue;
      try {
        const data = await store.loadNotebook(nb.id);
        if (!data) continue;
        const p = data.pages[0];
        await ensureImages(p);
        const cv = document.createElement('canvas');
        const R = pageRegion(p);
        renderPageToCanvas(cv, p, 300 / R.w, { region: R });
        nb.thumb = cv.toDataURL('image/jpeg', 0.72);
        cv.width = cv.height = 0;
        const fresh = await store.getItem(nb.id);
        if (fresh) { fresh.thumb = nb.thumb; await store.saveItem(fresh); }
        const card = [...this.content.querySelectorAll('.card.nb')].find((c) => c.dataset.id === nb.id);
        const cover = card && card.querySelector('.cover');
        if (cover) { cover.querySelector('.cover-blank')?.remove(); cover.prepend(el('img', { src: nb.thumb, alt: '', draggable: 'false' })); }
      } catch (e) { console.warn('Vorschau', e); }
    }
  }

  path(f) {
    const out = [];
    let cur = f;
    while (cur) { out.unshift(cur.name); cur = cur.parent && this.get(cur.parent); }
    out.unshift('Bibliothek');
    return out;
  }

  empty() {
    const msgs = {
      all: this.folder ? ['Dieser Ordner ist leer', 'Lege hier ein Buch oder einen Unterordner an.'] : ['Noch keine Bücher', 'Erstelle dein erstes Buch – mit Seiten oder als unendliche Leinwand.'],
      fav: ['Noch keine Favoriten', 'Markiere Bücher oder Ordner mit dem Stern, um sie hier schnell zu finden.'],
      recent: ['Noch nichts bearbeitet', 'Zuletzt geöffnete Bücher erscheinen hier.'],
      archive: ['Das Archiv ist leer', 'Archivierte Bücher verschwinden aus der Bibliothek, bleiben aber erhalten.'],
      trash: ['Der Papierkorb ist leer', 'Gelöschte Bücher bleiben hier 30 Tage, bevor sie endgültig verschwinden.'],
    };
    const [h, p] = msgs[this.tab];
    const box = el('div', { class: 'empty' }, el('div', { class: 'empty-art', html: emptyArt() }), el('h2', null, h), el('p', null, p));
    if (this.tab === 'all') {
      box.append(el('div', { class: 'empty-btns' },
        el('button', { class: 'btn primary', onclick: () => this.newBook(this.folder) }, 'Buch erstellen'),
        el('button', { class: 'btn', onclick: () => this.newFolder(this.folder) }, 'Ordner erstellen'),
        el('button', { class: 'btn', onclick: () => this.importPdf(this.folder) }, 'PDF importieren')));
    }
    return box;
  }

  folderCard(f) {
    const live = this.items.filter((i) => !i.deleted && !i.archived);
    const kids = live.filter((i) => i.parent === f.id);
    const nB = kids.filter((k) => k.kind === 'notebook').length, nF = kids.length - nB;
    const sub = this.tab === 'trash' ? `gelöscht ${relTime(f.deleted)}` :
      [nB ? `${nB} ${nB === 1 ? 'Buch' : 'Bücher'}` : '', nF ? `${nF} Ordner` : ''].filter(Boolean).join(' · ') || 'leer';
    const card = el('div', { class: 'card folder', tabindex: '0', role: 'button', 'aria-label': `Ordner ${f.name}`, style: { '--c': f.color || '#64748b' }, dataset: { id: f.id } },
      el('div', { class: 'folder-tile' }, el('span', { class: 'folder-ic', html: icon('folder') }),
        el('div', { class: 'card-meta' },
          el('div', { class: 'card-name' }, f.fav ? el('span', { class: 'fav', html: icon('star2') }) : null, f.name),
          el('div', { class: 'card-sub' }, sub))),
      this.moreBtn(f));
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-more')) return;
      if (this.tab === 'trash') { this.cardMenu(card.querySelector('.card-more'), f); return; }
      this.setTab('all', f.id);
    });
    return card;
  }

  bookCard(nb) {
    const cover = el('div', { class: 'cover', style: { '--c': nb.color || '#6a5cff' } });
    const MODE_IC = { canvas: 'canvas', schematic: 'circuit', install: 'layout', cabinet: 'cabinet', plant: 'cube', grafcet: 'grafcet' };
    if (nb.thumb) cover.append(el('img', { src: nb.thumb, alt: '', draggable: 'false' }));
    else if (['schematic', 'install', 'cabinet', 'plant', 'grafcet'].includes(nb.mode)) cover.append(el('div', { class: 'cover-art', html: icon(MODE_IC[nb.mode]) }));
    else cover.append(el('div', { class: 'cover-blank' }));
    cover.append(el('span', { class: 'spine' }));
    if (nb.mode && nb.mode !== 'pages') cover.append(
      el('span', { class: 'mode-badge', html: icon({ canvas: 'canvas', schematic: 'circuit', install: 'layout', cabinet: 'cabinet', plant: 'cube', grafcet: 'grafcet' }[nb.mode] || 'pages') + `<span>${{ canvas: 'Leinwand', schematic: 'Stromlaufplan', install: 'Installationsplan', cabinet: 'Aufbauplan', plant: 'Anlage', grafcet: 'GRAFCET' }[nb.mode] || 'Seiten'}</span>` }));
    const n = (nb.pages || []).length;
    const ns = (nb.sections || []).length;
    const sub = this.tab === 'trash' ? `gelöscht ${relTime(nb.deleted)}` :
      `${relTime(nb.updated)} · ${nb.mode === 'grafcet' ? (n > 1 ? `${n} Teil-GRAFCETs` : 'GRAFCET') : nb.mode === 'canvas' ? (ns > 1 ? `${ns} Leinwände` : 'Leinwand') : ['schematic', 'install', 'cabinet', 'plant'].includes(nb.mode) ? `${n} Blatt` : `${n} ${n === 1 ? 'Seite' : 'Seiten'}`}`;
    const card = el('div', { class: 'card nb', tabindex: '0', role: 'button', 'aria-label': `Buch ${nb.name}`, dataset: { id: nb.id } }, cover,
      el('div', { class: 'card-meta' },
        el('div', { class: 'card-name' }, nb.fav ? el('span', { class: 'fav', html: icon('star2') }) : null, nb.name),
        el('div', { class: 'card-sub' }, sub)),
      this.moreBtn(nb));
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-more')) return;
      if (this.tab === 'trash') { this.cardMenu(card.querySelector('.card-more'), nb); return; }
      this.app.openNotebook(nb.id);
    });
    return card;
  }

  moreBtn(it) {
    const b = el('button', { class: 'card-more', 'aria-label': 'Optionen', html: icon('more') });
    b.addEventListener('click', (e) => { e.stopPropagation(); this.cardMenu(b, it); });
    return b;
  }

  worldOpen(id, node) {
    const it = this.get(id);
    if (!it) return;
    if (it.kind === 'notebook') { this.app.openNotebook(id); return; }
    this.cardMenu(node, it);
  }

  cardMenu(anchor, it) {
    if (it.deleted) {
      menu(anchor, [
        { label: 'Wiederherstellen', icon: 'restore', run: async () => { await store.restoreItem(it.id); await this.refresh(); toast('Wiederhergestellt'); } },
        { label: 'Endgültig löschen', icon: 'trash', danger: true, run: async () => {
          if (await confirm('Endgültig löschen?', `„${it.name}“ wird unwiderruflich entfernt.`, 'Löschen', true)) { await store.purgeItem(it.id); await this.refresh(); }
        } },
      ]);
      return;
    }
    const nb = it.kind === 'notebook';
    menu(anchor, [
      { title: it.name },
      nb ? { label: 'Öffnen', icon: 'book', run: () => this.app.openNotebook(it.id) } : { label: 'Öffnen', icon: 'folder', run: () => this.setTab('all', it.id) },
      !nb ? { label: 'Neues Buch hier', icon: 'book', run: () => this.newBook(it.id) } : null,
      !nb ? { label: 'Neuer Ordner hier', icon: 'folderPlus', run: () => this.newFolder(it.id) } : null,
      { sep: true },
      { label: 'Umbenennen', icon: 'pencil', run: () => this.rename(it) },
      { label: it.fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'star', run: () => this.update(it, { fav: !it.fav }) },
      { label: 'Farbe ändern', icon: 'palette', run: () => this.recolor(it) },
      { label: 'Verschieben …', icon: 'move', run: () => this.move(it) },
      nb ? (it.archived ? { label: 'Aus dem Archiv holen', icon: 'archive', run: async () => { await this.update(it, { archived: false }); toast(`„${it.name}“ ist wieder in der Bibliothek`); } }
        : { label: 'Archivieren', icon: 'archive', run: async () => { await this.update(it, { archived: true }); toast(`„${it.name}“ archiviert`, { action: { label: 'Rückgängig', run: () => this.update(it, { archived: false }) } }); } }) : null,
      nb ? { label: 'Duplizieren', icon: 'duplicate', run: async () => { await store.duplicateNotebook(it.id); await this.refresh(); toast('Kopie erstellt'); } } : null,
      { sep: true },
      nb ? { label: 'Als PDF exportieren', icon: 'pdf', run: () => this.exportPdf(it) } : null,
      { label: 'Als FingerNote-Datei teilen', icon: 'share', run: () => this.exportFile(it) },
      { sep: true },
      { label: 'In den Papierkorb', icon: 'trash', danger: true, run: async () => {
        await store.trashItem(it.id);
        await this.refresh();
        toast(`„${it.name}“ im Papierkorb`, { action: { label: 'Rückgängig', run: async () => { await store.restoreItem(it.id); await this.refresh(); } } });
      } },
    ]);
  }

  async update(it, patch) {
    Object.assign(it, patch);
    await store.saveItem(it);
    this.render();
  }

  async rename(it) {
    const r = this.tree && !this.root.hidden && this.tree.querySelector(`.tr-row[data-id="${CSS.escape(it.id)}"]:not(.is-sec):not(.is-page)`);
    if (r && r.offsetParent && this._menuFromTree && this.inlineRename(r)) return;
    const v = await prompt('Umbenennen', it.name, { okLabel: 'Umbenennen' });
    if (v) await this.update(it, { name: v });
  }

  async recolor(it) {
    let c = it.color;
    const r = await dialog({
      title: 'Farbe',
      body: colorRow(store.COVER_COLORS, c, (v) => { c = v; }),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: true, primary: true }],
    });
    if (r) await this.update(it, { color: c });
  }

  folderOptions(selected, blocked = new Set()) {
    const folders = this.items.filter((i) => i.kind === 'folder' && !i.deleted);
    const list = el('div', { class: 'move-list' });
    const add = (parent, depth) => {
      for (const f of this.sorted(folders.filter((x) => (x.parent || null) === parent))) {
        if (blocked.has(f.id)) continue;
        const b = el('button', { class: `move-item ${selected === f.id ? 'on' : ''}`, dataset: { id: f.id }, style: { paddingLeft: 14 + depth * 22 + 'px', '--c': f.color }, html: icon('folder') + '<span></span>' });
        b.querySelector('span').textContent = f.name;
        list.append(b);
        add(f.id, depth + 1);
      }
    };
    list.append(el('button', { class: `move-item ${!selected ? 'on' : ''}`, dataset: { id: '' }, html: icon('network') + '<span>Meine Welt (oberste Ebene)</span>' }));
    add(null, 1);
    return list;
  }

  async move(it) {
    const blocked = new Set();
    if (it.kind === 'folder') {
      const folders = this.items.filter((i) => i.kind === 'folder');
      const mark = (id) => { blocked.add(id); folders.filter((f) => f.parent === id).forEach((f) => mark(f.id)); };
      mark(it.id);
    }
    const list = this.folderOptions(it.parent, blocked);
    const r = await dialog({
      title: `„${it.name}“ verschieben`,
      body: list,
      buttons: [{ label: 'Abbrechen', value: null }],
      onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close({ id: b.dataset.id }); }),
    });
    if (!r) return;
    await store.moveItem(it.id, r.id || null);
    await this.refresh();
    toast('Verschoben');
  }

  // ------------------------------------------------------------ Neu
  newMenu(btn, parent) {
    const where = parent ? this.get(parent) : null;
    menu(btn, [
      { title: where ? `In „${where.name}“` : 'In Meine Welt' },
      { label: 'Buch', icon: 'book', run: () => this.newBook(parent) },
      { label: 'Ordner', icon: 'folderPlus', run: () => this.newFolder(parent) },
      { sep: true },
      { label: 'PDF als Buch importieren', icon: 'pdf', run: () => this.importPdf(parent) },
      { label: 'Aus OneNote importieren', icon: 'cloud', run: () => this.importOneNote(parent) },
      { label: 'GoodNotes, PDFs, Bilder, ZIP …', icon: 'upload', run: () => this.importOther(parent) },
      { label: 'FingerNote-Datei öffnen', icon: 'upload', run: () => this.importFile() },
    ]);
  }

  async newFolder(parent = null) {
    let color = store.COVER_COLORS[(this.items.length + 3) % store.COVER_COLORS.length];
    const inp = el('input', { class: 'inp', type: 'text', placeholder: 'z. B. Uni, Arbeit, Ideen', autocomplete: 'off', autocapitalize: 'sentences' });
    const r = await dialog({
      title: 'Neuer Ordner',
      body: el('div', null, field('Name', inp), field('Farbe', colorRow(store.COVER_COLORS, color, (v) => { color = v; }))),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Erstellen', value: true, primary: true }],
      onOpen: () => setTimeout(() => inp.focus(), 80),
    });
    if (!r) return;
    await store.createFolder(inp.value.trim() || 'Neuer Ordner', parent, color);
    await this.refresh();
    toast('Ordner erstellt');
  }

  async newBook(parent = null) {
    const last = getSettings().lastNew || {};
    const o = { color: last.color || store.COVER_COLORS[0], template: last.template || 'lined', paper: last.paper || 'white', format: last.format || 'portrait', mode: last.mode || 'pages', parent };
    const name = el('input', { class: 'inp', type: 'text', placeholder: 'Buchname', autocomplete: 'off', autocapitalize: 'sentences' });
    const tplBox = el('div');
    const fmtField = field('Format', formatPicker(o.format, (v) => { o.format = v; }), 'Endlos: Die Seite wächst beim Schreiben nach unten.');
    const schSize = el('div', { class: 'seg' }, ['A4', 'A3'].map((k) => {
      const b = el('button', { type: 'button', class: (o.schSize || 'A4') === k ? 'on' : '' }, `${k} quer`);
      b.addEventListener('click', () => { o.schSize = k; schSize.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      return b;
    }));
    const schField = field('Blattgröße', schSize, 'Mit Rahmen, Spalteneinteilung für Querverweise und Schriftfeld.');
    const cabScale = el('div', { class: 'seg' }, [2, 5, 10].map((k) => {
      const b = el('button', { type: 'button', class: (o.cabScale || 5) === k ? 'on' : '' }, `1:${k}`);
      b.addEventListener('click', () => { o.cabScale = k; cabScale.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      return b;
    }));
    const cabField = field('Maßstab', cabScale, '1:5 passt für Schaltschränke bis ca. 1000 × 800 mm auf A4.');
    const drawTpl = () => {
      const plan = ['schematic', 'install', 'cabinet', 'plant', 'project', 'grafcet'].includes(o.mode);
      tplBox.hidden = plan;
      schField.hidden = !plan || o.mode === 'project' || o.mode === 'grafcet';
      cabField.hidden = o.mode !== 'cabinet';
      const allowed = o.mode === 'canvas' ? ['blank', 'lined', 'grid', 'dots'] : null;
      if (allowed && !allowed.includes(o.template)) o.template = 'dots';
      const tpl = templatePicker(o.template, o.paper, (v) => { o.template = v; }, allowed);
      tplBox.replaceChildren(field(o.mode === 'canvas' ? 'Muster' : 'Vorlage', tpl), field('Papier', paperPicker(o.paper, (v) => { o.paper = v; tpl.setPaper(v); })));
      fmtField.hidden = o.mode !== 'pages';
    };
    const ELEC = ['schematic', 'install', 'cabinet', 'plant', 'grafcet', 'project'];
    const modeCard = (k, ic, title, sub, cls = '') => {
      const b = el('button', { class: `mode-card ${cls} ${o.mode === k ? 'on' : ''}`, type: 'button', dataset: { mode: k } },
        el('span', { class: 'mode-ic', html: icon(ic) }), el('b', null, title), el('small', null, sub));
      b.addEventListener('click', () => { o.mode = k; syncModes(); drawTpl(); });
      return b;
    };
    // Elektrotechnik: alle Pläne gesammelt in einem „Ordner“
    const elecCard = el('button', { class: 'mode-card elec', type: 'button' },
      el('span', { class: 'mode-ic', html: icon('circuit') }), el('b', null, 'Elektrotechnik ›'), el('small', null, 'Stromlaufplan, Installation, Schaltschrank, Anlage 3D, GRAFCET, Projekt'));
    elecCard.addEventListener('click', () => { if (!ELEC.includes(o.mode)) o.mode = getSettings().lastElec || 'schematic'; syncModes(); drawTpl(); });
    const elecSub = el('div', { class: 'mode-sub' },
      el('div', { class: 'mode-sub-h' }, 'Elektrotechnik'),
      el('div', { class: 'mode-cards sub' },
        modeCard('schematic', 'circuit', 'Stromlaufplan', 'Nach DIN EN 60617 – BMK, Kontaktspiegel, SPS, Stückliste', 'small'),
        modeCard('install', 'layout', 'Installationsplan', 'Grundriss mit Steckdosen, Schaltern, Leuchten & Leitungen', 'small'),
        modeCard('cabinet', 'cabinet', 'Schaltschrank-Aufbauplan', 'Montageplatte, Hutschienen, Kanäle, Geräte – mit 3D-Ansicht', 'small'),
        modeCard('plant', 'cube', 'Anlagenplan (3D-Maschine)', 'Förderbänder, Roboter, Maschinen, Schutzzaun – 3D-Ansicht & Simulation', 'small'),
        modeCard('grafcet', 'grafcet', 'GRAFCET (Ablaufsteuerung)', 'Nach DIN EN 60848 – Ablauftabelle, Plan, Zuordnung, Simulation, SPS-Code', 'small'),
        modeCard('project', 'network', 'Anlagenprojekt (alles verknüpft)', 'Ordner mit Anlage, Stromlaufplan und Schaltschrank – automatisch erzeugt und verbunden', 'small project')));
    const modes = el('div', null, el('div', { class: 'mode-cards' },
      modeCard('pages', 'pages', 'Buch mit Seiten', 'Wie ein Heft – Seite für Seite, auch PDFs'),
      modeCard('canvas', 'canvas', 'Unendliche Leinwand', 'Grenzenlos in alle Richtungen – für Mindmaps & Skizzen'),
      elecCard), elecSub);
    function syncModes() {
      modes.querySelectorAll('.mode-card[data-mode]').forEach((x) => x.classList.toggle('on', x.dataset.mode === o.mode));
      const isE = ELEC.includes(o.mode);
      elecCard.classList.toggle('on', isE);
      elecSub.hidden = !isE;
    }
    syncModes();
    const whereBtn = el('button', { class: 'where-btn', type: 'button' });
    const drawWhere = () => { const f = o.parent && this.get(o.parent); whereBtn.innerHTML = icon(f ? 'folder' : 'network') + '<span></span>' + icon('chevronDown'); whereBtn.querySelector('span').textContent = f ? f.name : 'Meine Welt'; };
    whereBtn.addEventListener('click', async () => {
      const list = this.folderOptions(o.parent);
      const r = await dialog({ title: 'Speichern in', body: list, buttons: [{ label: 'Abbrechen', value: null }],
        onOpen: (box, close) => list.addEventListener('click', (e) => { const b = e.target.closest('.move-item'); if (b) close({ id: b.dataset.id }); }) });
      if (r) { o.parent = r.id || null; drawWhere(); }
    });
    drawWhere();
    drawTpl();
    const body = el('div', { class: 'new-nb' },
      field('Name', name), modes,
      el('div', { class: 'field-row' }, field('Farbe', colorRow(store.COVER_COLORS, o.color, (v) => { o.color = v; })), field('Ort', whereBtn)),
      tplBox, fmtField, schField, cabField);
    const r = await dialog({
      title: 'Neues Buch', body, wide: true,
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Erstellen', value: true, primary: true }],
      onOpen: () => setTimeout(() => name.focus(), 80),
    });
    if (!r) return;
    const nm = name.value.trim() || `Buch ${new Date().toLocaleDateString('de-DE')}`;
    saveSettings({ lastNew: { color: o.color, template: o.template, paper: o.paper, format: o.format, mode: o.mode }, ...(ELEC.includes(o.mode) ? { lastElec: o.mode } : {}) });
    if (o.mode === 'project') {
      // Projektordner mit Anlagenplan; Stromlaufplan und Schaltschrank entstehen nach der Wahl der Anlage im selben Ordner
      const folder = await store.createFolder(nm, o.parent || null, o.color);
      const pnb = await store.createNotebook({ name: nm, parent: folder.id, color: o.color, mode: 'plant', format: 'A3', cabScale: 50 });
      pnb.projectSetup = true; await store.saveItem(pnb);
      await this.app.openNotebook(pnb.id);
      return;
    }
    const nb = await store.createNotebook({ ...o, name: nm, format: ['schematic', 'install', 'cabinet', 'plant'].includes(o.mode) ? (o.schSize || (o.mode === 'plant' ? 'A3' : 'A4')) : o.format, cabScale: o.mode === 'plant' ? (o.plantScale || 50) : o.cabScale || 5 });
    await this.app.openNotebook(nb.id);
  }

  async importPdf(parent = null) {
    const f = await pickFile('application/pdf,.pdf');
    if (!f) return;
    const prog = progress('PDF wird importiert');
    try {
      const pages = await importPdfPages(f, (fr, t) => prog.set(fr, t));
      const pageObjs = pages.map((p) => ({ ...store.newPage(null, { template: 'blank' }), ...p }));
      const nb = await store.createNotebook({ name: f.name.replace(/\.pdf$/i, ''), parent, color: '#2f6bff', template: 'blank', pages: pageObjs });
      prog.close();
      await this.app.openNotebook(nb.id);
      toast('PDF importiert – jede Seite ist direkt beschreibbar');
    } catch (e) {
      console.error(e);
      prog.close();
      toast('Das PDF konnte nicht gelesen werden.');
    }
  }

  /** GoodNotes-Exporte, PDFs, Bilder und ZIP-Archive (mit Ordnern) importieren. */
  async importOther(parent = null) {
    const ok = await dialog({
      title: 'Aus GoodNotes & Co. importieren',
      body: el('div', { class: 'imp-help' },
        el('p', null, el('b', null, 'GoodNotes: '), 'Buch oder ganzen Ordner auswählen → Teilen/Exportieren → ', el('b', null, 'PDF'), '. So bleibt die Handschrift erhalten. Mehrere Bücher exportiert GoodNotes als ZIP – die Ordnerstruktur wird übernommen.'),
        el('p', null, el('b', null, 'Ordner von iPad/PC: '), 'In der Dateien-App einen Ordner lange drücken → „Komprimieren“ und die ZIP-Datei wählen – Unterordner werden zu Ordnern, jedes PDF zu einem Buch.'),
        el('p', null, el('b', null, '.goodnotes-Dateien '), 'werden auch geöffnet: enthaltene PDFs und Bilder werden übernommen (die Handschrift darin ist verschlüsselt gespeichert und nur über den PDF-Export lesbar).'),
        el('p', { class: 'field-hint' }, 'Erlaubt: PDF, PNG, JPG, ZIP, .goodnotes – auch mehrere auf einmal.')),
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Dateien wählen', primary: true, value: true }],
    });
    if (!ok) return;
    const files = await pickFile('application/pdf,.pdf,image/*,.zip,application/zip,.goodnotes', true);
    if (!files || !files.length) return;
    const prog = progress('Wird importiert');
    try {
      const { importFiles } = await importers();
      const r = await importFiles(files, parent, (f, t) => prog.set(f, t));
      prog.close();
      await this.refresh();
      this.importReport(r);
    } catch (e) { console.error(e); prog.close(); toast(e.message || 'Import fehlgeschlagen'); }
  }

  importReport(r) {
    const parts = [];
    if (r.books) parts.push(`${r.books} ${r.books === 1 ? 'Buch' : 'Bücher'}`);
    if (r.folders) parts.push(`${r.folders} Ordner`);
    if (r.pages) parts.push(`${r.pages} Seiten`);
    const msg = parts.length ? `Importiert: ${parts.join(', ')}` : 'Es wurde nichts importiert.';
    if (!r.warnings.length) { toast(msg, { ms: 4000 }); return; }
    dialog({ title: msg, body: el('div', null, el('p', null, 'Hinweise:'), el('ul', { class: 'imp-warn' }, r.warnings.slice(0, 30).map((w) => el('li', null, w)))), buttons: [{ label: 'OK', value: true, primary: true }] });
  }

  /** OneNote: alle Notizbücher mit Abschnitten und Seiten über das Microsoft-Konto holen. */
  async importOneNote(parent = null, afterLogin = false) {
    if (!ms.clientId()) {
      const idInp = el('input', { class: 'inp', type: 'text', placeholder: '00000000-0000-0000-0000-000000000000', autocomplete: 'off', spellcheck: 'false' });
      const ok = await dialog({ title: 'OneNote-Import', body: el('div', null,
        el('p', null, 'Für den direkten OneNote-Import braucht FingerNote einmalig eine kostenlose Microsoft-App-ID (Anleitung in der README). Trage sie hier ein:'),
        idInp,
        el('p', { class: 'field-hint' }, 'Alternative ohne App-ID: In OneNote ein Notizbuch/Abschnitt als PDF exportieren und mit „GoodNotes, PDFs, Bilder, ZIP …“ importieren.')),
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Weiter', value: true, primary: true }] });
      if (!ok || !idInp.value.trim()) return;
      saveSettings({ odClientId: idInp.value.trim() });
    }
    if (!ms.notesConnected()) {
      const go = await confirm('Mit OneNote verbinden', 'Du wirst zur Microsoft-Anmeldung weitergeleitet und erlaubst FingerNote, deine OneNote-Notizbücher zu lesen (nur lesen). Danach geht es hier weiter.', 'Anmelden');
      if (!go) return;
      sessionStorage.setItem('fingernote.notesParent', parent || '');
      try { await ms.connect(); } catch (e) { toast(e.message); }
      return;
    }
    const prog = progress('OneNote wird gelesen');
    let tree;
    try { const { oneNoteTree } = await importers(); tree = await oneNoteTree(); prog.close(); }
    catch (e) {
      prog.close();
      if (e.needLogin) { ms.notesDisconnect(); if (!afterLogin) return this.importOneNote(parent); }
      toast(e.message || 'OneNote konnte nicht gelesen werden', { ms: 6000 });
      return;
    }
    if (!tree.length) { toast('In diesem Microsoft-Konto wurden keine OneNote-Notizbücher gefunden.', { ms: 5000 }); return; }
    const count = (g) => g.sections.length + g.groups.reduce((a, x) => a + count(x), 0);
    const checks = tree.map((nb) => { const c = el('input', { type: 'checkbox', class: 'switch' }); c.checked = true; return c; });
    const r = await dialog({
      title: 'OneNote-Notizbücher importieren', wide: true,
      body: el('div', null,
        el('p', { class: 'field-hint' }, 'Notizbücher und Abschnittsgruppen werden zu Ordnern, jeder Abschnitt zu einem Buch. Text, Bilder und Handschrift werden übernommen.'),
        el('div', { class: 'imp-list' }, tree.map((nb, i) => el('label', { class: 'row-toggle' }, el('span', null, el('b', null, nb.displayName), ` · ${count(nb)} Abschnitte`), checks[i])))),
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Importieren', primary: true, value: true }],
    });
    if (!r) return;
    const pick = tree.filter((_, i) => checks[i].checked);
    if (!pick.length) return;
    const p2 = progress('Import aus OneNote');
    try {
      const { importOneNote } = await importers();
      const res = await importOneNote(pick, parent, (f, t) => p2.set(f, t));
      p2.close();
      await this.refresh();
      this.importReport(res);
    } catch (e) {
      console.error(e);
      p2.close();
      await this.refresh();
      toast(e.needLogin ? 'Die OneNote-Anmeldung ist abgelaufen – bitte erneut importieren.' : (e.message || 'Import fehlgeschlagen'), { ms: 6000 });
    }
  }

  async importFile() {
    const f = await pickFile('application/json,.json,.fingernote');
    if (!f) return;
    try {
      const r = await store.importData(f);
      await this.refresh();
      const parts = [];
      if (r.notebooks) parts.push(`${r.notebooks} ${r.notebooks === 1 ? 'Buch' : 'Bücher'}`);
      if (r.folders) parts.push(`${r.folders} Ordner`);
      toast(parts.length ? `Importiert: ${parts.join(', ')}` : 'Alles war schon aktuell vorhanden.');
    } catch (e) {
      toast(e.message || 'Import fehlgeschlagen');
    }
  }

  async exportPdf(nb) {
    if (['schematic', 'install', 'cabinet'].includes(nb.mode)) { await this.app.openNotebook(nb.id); this.app.sch.exportPdf(); return; }
    if (nb.mode === 'grafcet') { await this.app.openNotebook(nb.id); this.app.gc.exportPdf(); return; }
    const prog = progress('PDF wird erstellt');
    try {
      const data = await store.loadNotebook(nb.id);
      const order = (data.nb.sections || []).flatMap((s) => data.pages.filter((p) => p.sec === s.id));
      const blob = await exportPdf(nb.name, order.length ? order : data.pages, {}, (f, t) => prog.set(f, t));
      prog.close();
      await offerFile(blob, safeFileName(nb.name) + '.pdf', 'PDF ist fertig');
    } catch (e) {
      console.error(e);
      prog.close();
      toast('Export fehlgeschlagen.');
    }
  }

  async exportFile(it) {
    const blob = await store.exportData([it.id]);
    await offerFile(blob, safeFileName(it.name) + '.fingernote.json');
  }

  async emptyTrash() {
    if (!(await confirm('Papierkorb leeren?', 'Alle Elemente im Papierkorb werden endgültig gelöscht.', 'Leeren', true))) return;
    await store.emptyTrash();
    await this.refresh();
  }

  sortMenu(btn) {
    const s = getSettings().sort;
    menu(btn, [
      { title: 'Sortieren nach' },
      { label: 'Zuletzt bearbeitet', icon: 'clock', checked: s === 'updated', run: () => { saveSettings({ sort: 'updated' }); this.render(); } },
      { label: 'Name', icon: 'sort', checked: s === 'name', run: () => { saveSettings({ sort: 'name' }); this.render(); } },
    ]);
  }

  // ------------------------------------------------------------ Suche
  async renderSearch(c) {
    const { items, hits } = await store.search(this.query);
    if (!items.length && !hits.length) {
      c.append(el('div', { class: 'empty small' }, el('h2', null, 'Nichts gefunden'), el('p', null, 'Gesucht wird in Namen und getippten Texten.')));
      return;
    }
    if (items.length) {
      c.append(el('h3', { class: 'sec-h' }, 'Bücher & Ordner'));
      c.append(el('div', { class: 'grid' }, this.sorted(items).map((it) => (it.kind === 'folder' ? this.folderCard(it) : this.bookCard(it)))));
    }
    if (hits.length) {
      c.append(el('h3', { class: 'sec-h' }, 'In Notizen'));
      const list = el('div', { class: 'hits' });
      for (const h of hits) {
        const row = el('button', { class: 'hit' },
          el('span', { class: 'hit-ic', style: { background: h.nb.color }, html: icon('book') }),
          el('span', { class: 'hit-txt' }, el('b', null, h.nb.name), el('small', null, h.snippet)));
        row.addEventListener('click', () => this.app.openNotebook(h.nb.id, h.pageId));
        list.append(row);
      }
      c.append(list);
    }
  }

  // ------------------------------------------------------------ Hinweise
  renderBanners(live) {
    const b = this.banners;
    b.innerHTML = '';
    const st = getSettings();
    const now = Date.now();
    const snooze = +(localStorage.getItem(accounts.accountKey('snooze')) || 0);
    if (isIOS() && !isStandalone() && !localStorage.getItem('fingernote.installHint')) {
      b.append(this.banner('share', 'Als App installieren', 'In Safari auf „Teilen“ tippen und „Zum Home-Bildschirm“ wählen – dann startet FingerNote im Vollbild und offline.',
        null, () => { localStorage.setItem('fingernote.installHint', '1'); this.render(); }));
    }
    const s = gd.status();
    if (gd.isLinked() && s.needLogin && s.pending) {
      b.append(this.banner('cloud', 'Google-Anmeldung erneuern', 'Für die automatische Sicherung in Google Drive bitte kurz neu bei Google anmelden.',
        { label: 'Anmelden', run: () => this.googleConnect('refresh', 'upload') }, null));
    }
    const nbs = live.filter((i) => i.kind === 'notebook');
    const lastSafe = Math.max(st.lastBackup || 0, s.lastUpload || 0);
    const changedSince = nbs.some((n) => n.updated > lastSafe && n.updated - n.created > 60000);
    const due = lastSafe ? now - lastSafe > 14 * 86400000 : nbs.some((n) => now - n.created > 3 * 86400000);
    if (changedSince && due && now > snooze && !(gd.isLinked() && gd.autoOn())) {
      const txt = lastSafe ? `Letzte Sicherung ${relTime(lastSafe)}.` : 'Du hast noch keine Sicherung.';
      b.append(this.banner('download', 'Notizen sichern', `${txt} Verknüpfe dein Google-Konto oder sichere eine Datei – das schützt vor Datenverlust.`,
        { label: 'Sichern', run: () => this.backup() },
        () => { localStorage.setItem(accounts.accountKey('snooze'), String(now + 3 * 86400000)); this.render(); }));
    }
  }

  banner(ic, title, text, action, onClose) {
    return el('div', { class: 'banner' },
      el('span', { class: 'banner-ic', html: icon(ic) }),
      el('div', { class: 'banner-txt' }, el('b', null, title), el('span', null, text)),
      action ? el('button', { class: 'btn primary sm', onclick: action.run }, action.label) : null,
      onClose ? el('button', { class: 'ib sm', 'aria-label': 'Ausblenden', html: icon('x'), onclick: onClose }) : null);
  }

  /** Zahl offener Freundschaftsanfragen am Reiter „Freunde“. */
  updateFriendBadge(n) {
    const b = this.root.querySelector('[data-tab="friends"]');
    if (!b) return;
    let d = b.querySelector('.tab-badge');
    if (!n) { if (d) d.remove(); return; }
    if (!d) { d = el('span', { class: 'tab-badge' }); b.append(d); }
    d.textContent = n;
  }

  renderSync() {
    const p = this.syncPill;
    if (!p) return;
    if (!gd.isLinked()) { p.hidden = true; return; }
    p.hidden = false;
    const s = gd.status();
    let ic = 'cloud', txt = 'Google Drive', cls = '';
    if (s.busy) { ic = 'cloudUp'; txt = 'Sichert …'; cls = 'busy'; }
    else if (!navigator.onLine && s.pending) { txt = 'Offline – wartet'; cls = 'warn'; }
    else if (s.pending && !gd.tokenValid()) { ic = 'cloudUp'; txt = 'Tippen zum Sichern'; cls = 'warn'; }
    else if (s.error && s.pending) { txt = 'Fehler beim Sichern'; cls = 'warn'; }
    else if (s.pending) { ic = 'cloudUp'; txt = 'Änderungen ausstehend'; }
    else if (s.lastUpload) { txt = `Gesichert ${relTime(s.lastUpload)}`; cls = 'ok'; }
    p.className = `sync-pill ${cls}`;
    p.innerHTML = icon(ic) + '<span></span>';
    p.lastChild.textContent = txt;
    p.title = 'Google Drive – ' + (gd.linked().email || '');
  }

  syncPillTap() {
    const s = gd.status();
    if (s.pending && navigator.onLine && !gd.tokenValid()) { this.googleConnect('refresh', 'upload'); return; }
    if (s.pending && navigator.onLine && !s.busy) { gd.upload().then(() => toast('In Google Drive gesichert')).catch((e) => toast(e.message)); return; }
    this.googleDialog();
  }

  /** Zur Google-Anmeldung (Seite lädt danach neu und macht mit „then“ weiter). */
  googleConnect(purpose, then = '') {
    try {
      const g = gd.linked();
      gd.connect(purpose, { hint: g ? g.email : '', then, silent: false });
    } catch (e) { toast(e.message, { ms: 6000 }); }
  }

  /** Mit gültigem Zugriff ausführen, sonst erst bei Google erneuern. */
  withDrive(then, fn) {
    if (!navigator.onLine) { toast('Dafür brauchst du eine Internetverbindung.'); return; }
    if (!gd.tokenValid()) { this.googleConnect('refresh', then); return; }
    return fn();
  }

  async driveRestore() {
    if (!(await confirm('Aus Google Drive laden?', 'Fehlende oder in Drive neuere Bücher werden übernommen. Es wird nichts gelöscht.', 'Laden'))) return;
    const p = progress('Wird geladen');
    try { const r = await gd.restore(); p.close(); await this.refresh(); toast(`Übernommen: ${r.notebooks} ${r.notebooks === 1 ? 'Buch' : 'Bücher'}`); }
    catch (e) { p.close(); if (e.needLogin) this.googleConnect('refresh', 'restore'); else toast(e.message, { ms: 6000 }); }
  }

  // ------------------------------------------------------------ Konto
  meMenu(btn) {
    const others = accounts.listAccounts().filter((a) => a.id !== accounts.currentAccount().id);
    menu(btn, [
      { title: accounts.currentAccount().name },
      { label: 'Einstellungen', icon: 'settings', run: () => this.settings() },
      { label: 'Google-Konto', icon: 'cloud', run: () => this.googleDialog() },
      { sep: true },
      { label: others.length ? 'Konto wechseln' : 'Weiteres Konto anlegen', icon: 'user', run: () => this.app.lock() },
      { label: 'Abmelden', icon: 'logout', run: () => this.app.lock() },
    ], { placement: 'above' });
  }

  async accountDialog() {
    const acc = accounts.currentAccount();
    let color = acc.color;
    const name = el('input', { class: 'inp', type: 'text', value: acc.name, autocomplete: 'off' });
    const r = await dialog({
      title: 'Konto',
      body: el('div', null, field('Name', name), field('Farbe', colorRow(accounts.ACCOUNT_COLORS, color, (v) => { color = v; }))),
      buttons: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', value: true, primary: true }],
    });
    if (r) { accounts.updateAccount(acc.id, { name: name.value.trim() || acc.name, color }); this.build(); this.render(); }
  }

  async changePin() {
    const acc = accounts.currentAccount();
    if (!(await accounts.askPassword(acc, 'Aktuelles Passwort'))) return;
    const pw = await accounts.askNewPassword();
    if (!pw) return;
    await accounts.changePassword(acc, pw);
    toast('Passwort geändert' + (gd.isLinked() ? ' – gilt nach der nächsten Sicherung auch auf anderen Geräten' : ''));
    if (gd.isLinked() && gd.tokenValid()) gd.upload().catch(() => {});
  }

  async deleteAccount() {
    const acc = accounts.currentAccount();
    if (!(await confirm('Konto löschen?', `Das Konto „${acc.name}“ und alle seine Bücher werden von diesem Gerät gelöscht. Sichere vorher, was du behalten willst.`, 'Weiter', true))) return;
    if (!(await accounts.askPassword(acc, 'Zum Löschen Passwort eingeben'))) return;
    await accounts.deleteAccount(acc);
    accounts.logout();
  }

  // ------------------------------------------------------------ Google-Konto
  async googleDialog() {
    const g = gd.linked();
    const s = gd.status();
    const rows = [];
    const row = (label, ctrl, hint) => el('div', { class: 'set-row' }, el('div', { class: 'set-l' }, el('span', null, label), hint ? el('small', null, hint) : null), ctrl);
    let close;
    const run = (fn) => async () => { close && close(null); try { await fn(); } catch (e) { toast(e.message || 'Fehler', { ms: 6000 }); } this.render(); };
    let unsub = () => {};
    if (!gd.available()) {
      const idInp = el('input', { class: 'inp', type: 'text', placeholder: '1234567890-xxxx.apps.googleusercontent.com', autocomplete: 'off', spellcheck: 'false' });
      rows.push(el('p', { class: 'muted' }, 'Für „Mit Google anmelden“ und die Sicherung in Google Drive braucht FingerNote einmalig eine kostenlose OAuth-Client-ID aus der Google Cloud Console (Anleitung in der README). Trage sie hier ein – sie gilt für alle Konten auf diesem Gerät:'),
        idInp,
        el('div', { class: 'dlg-inline' }, el('button', { class: 'btn primary sm', onclick: () => { gd.setClientId(idInp.value.trim()); close && close(null); if (idInp.value.trim()) this.googleDialog(); } }, 'Speichern')));
    } else if (!g) {
      rows.push(el('div', { class: 'g-hero' },
        el('span', { class: 'g-hero-ic', html: accounts.GOOGLE_G }),
        el('div', null,
          el('b', null, 'Mit Google verknüpfen'),
          el('ul', { class: 'g-list' },
            el('li', null, 'Anmelden per Knopfdruck – auf diesem Gerät bleibst du angemeldet.'),
            el('li', null, 'Automatische Sicherung im Ordner „FingerNote“ deiner Google Drive.'),
            el('li', null, 'Auf einem neuen Gerät: „Mit Google anmelden“ holt Konto und Bücher zurück.')),
          el('small', { class: 'muted' }, 'Freiwillig – FingerNote funktioniert auch ohne. FingerNote sieht in Drive nur seine eigenen Dateien.'))),
      el('button', { class: 'btn wide g-btn', html: accounts.GOOGLE_G + '<span>Mit Google-Konto verknüpfen</span>', onclick: run(() => gd.connect('link')) }));
    } else {
      const stateBox = el('div', { class: 'g-state' });
      const paint = () => {
        const s = gd.status();
        const ok = s.lastUpload && !s.pending && !s.error;
        const txt = s.busy ? 'Sichert gerade …' : s.error && s.pending ? 'Letzte Sicherung fehlgeschlagen' : s.pending ? 'Änderungen warten auf Sicherung' : s.lastUpload ? `Gesichert ${relTime(s.lastUpload)}` : 'Noch nicht gesichert';
        stateBox.className = 'g-state' + (s.busy ? ' busy' : ok ? ' ok' : s.error ? ' warn' : '');
        stateBox.replaceChildren(el('span', { class: 'g-state-ic', html: icon(ok ? 'check' : 'cloudUp') }),
          el('div', null, el('b', null, txt), el('small', null, `Google Drive › FingerNote${s.size ? ' · ' + fmtBytes(s.size) : ''}${navigator.onLine ? '' : ' · offline'}`)));
      };
      paint();
      window.addEventListener('fingernote:sync', paint);
      unsub = () => window.removeEventListener('fingernote:sync', paint);
      const backupNow = () => this.withDrive('upload', async () => { const p = progress('Wird gesichert'); try { await gd.upload(); p.close(); toast('In Google Drive gesichert'); } catch (e) { p.close(); if (e.needLogin) this.googleConnect('refresh', 'upload'); else throw e; } });
      rows.push(
        el('div', { class: 'g-card' },
          el('div', { class: 'g-card-top' },
            accounts.avatar(accounts.currentAccount(), 54),
            el('div', { class: 'g-card-who' }, el('b', null, g.name || 'Google-Konto'), el('small', null, g.email || '')),
            el('span', { class: 'g-ok' + (gd.tokenValid() ? '' : ' idle') }, gd.tokenValid() ? 'Verbunden' : 'Verknüpft')),
          stateBox,
          el('div', { class: 'g-actions' },
            el('button', { class: 'btn primary', html: icon('cloudUp') + '<span>Jetzt sichern</span>', onclick: run(backupNow) }),
            el('button', { class: 'btn', html: icon('download') + '<span>Aus Drive laden</span>', onclick: run(() => this.withDrive('restore', () => this.driveRestore())) }))),
        row('Automatisch sichern', toggle(gd.autoOn(), (v) => gd.setAuto(v)), 'Nach Änderungen und sobald du wieder online bist.'),
        row('Sicherung als Datei', el('button', { class: 'btn sm', onclick: run(() => this.withDrive('dialog', async () => {
          const p = progress('Wird geladen'); try { const b = await gd.downloadBlob(); p.close(); await offerFile(b, `FingerNote-GoogleDrive-${dateStamp()}.json`, 'Sicherung aus Google Drive'); } catch (e) { p.close(); throw e; }
        })) }, 'Exportieren'), 'Die Drive-Sicherung als Datei teilen oder ablegen.'),
        row('Angemeldet bleiben', toggle(!!gd.stayAccount(), (v) => gd.setStay(v ? accounts.currentAccount() : null)), 'Beim Öffnen der App nicht nach dem Passwort fragen.'),
        row('Verknüpfung lösen', el('button', { class: 'btn sm danger', onclick: run(async () => {
          if (!(await confirm('Google-Verknüpfung lösen?', 'Die Sicherung in Google Drive bleibt erhalten. Anmelden geht danach wieder mit Name und Passwort.', 'Lösen', true))) return;
          gd.unlink(); gd.setStay(null); toast('Google-Konto getrennt');
        }) }, 'Lösen')));
      if (s.error) rows.push(el('p', { class: 'warn-text' }, `Letzter Fehler: ${s.error}`));
    }
    await dialog({ title: 'Google-Konto', wide: true, body: el('div', { class: 'settings' }, ...rows), buttons: [{ label: 'Fertig', value: true, primary: true }], onOpen: (box, c) => { close = c; } });
    unsub();
  }

  // ------------------------------------------------------------ Einstellungen & Backup
  async backup() {
    const prog = progress('Sicherung wird erstellt');
    try {
      // Konto (Name + Passwort-Hash) mitsichern → damit lässt es sich auf anderen Geräten/in der Home-Bildschirm-App anmelden
      const blob = await store.exportData(null, { account: accounts.portableAccount() });
      prog.close();
      const r = await offerFile(blob, `FingerNote-Backup-${dateStamp()}.json`, 'Sicherung ist fertig');
      if (r) { saveSettings({ lastBackup: Date.now() }); this.render(); }
    } catch (e) {
      prog.close();
      toast('Sicherung fehlgeschlagen.');
    }
  }

  async settings() {
    const st = getSettings();
    const acc = accounts.currentAccount();
    const info = await store.storageInfo();
    const row = (label, ctrl, hint) => el('div', { class: 'set-row' }, el('div', { class: 'set-l' }, el('span', null, label), hint ? el('small', null, hint) : null), ctrl);
    let close;
    const later = (fn) => () => { close && close(null); setTimeout(fn, 220); };
    const storageTxt = info.usage != null ? `${fmtBytes(info.usage)} belegt` : 'unbekannt';
    const persistBtn = el('button', { class: 'btn sm' }, info.persisted ? 'Dauerhaft ✓' : 'Dauerhaft speichern');
    persistBtn.disabled = !!info.persisted;
    persistBtn.addEventListener('click', async () => {
      const ok = await store.requestPersist();
      persistBtn.textContent = ok ? 'Dauerhaft ✓' : 'Nicht erlaubt';
      persistBtn.disabled = ok;
      if (!ok) toast('Tipp: Als App zum Home-Bildschirm hinzufügen – dann bleiben Daten zuverlässig erhalten.');
    });
    const body = el('div', { class: 'settings' },
      el('div', { class: 'set-account' }, accounts.avatar(acc, 52), el('div', null, el('b', null, acc.name), el('small', { class: 'muted' }, gd.isLinked() ? `Mit Google verknüpft · ${gd.linked().email || ''}` : 'Anmeldung mit Name und Passwort')),
        el('button', { class: 'btn sm', onclick: later(() => this.accountDialog()) }, 'Bearbeiten')),
      el('h3', { class: 'set-h' }, 'Darstellung'),
      row('Design', segmented([['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']], st.theme, (v) => { saveSettings({ theme: v }); applyTheme(); this.app.editor && this.app.editor.themeChanged(); })),
      row('Seiten im Dunkelmodus abdunkeln', toggle(st.darkPages, (v) => { saveSettings({ darkPages: v }); this.app.editor && this.app.editor && this.app.editor.themeChanged(); }), 'Weißes Papier wird dunkel, schwarze Schrift hell – schont die Augen.'),
      el('h3', { class: 'set-h' }, 'Schreiben'),
      row('Mit dem Finger zeichnen', segmented([['auto', 'Automatisch'], ['draw', 'Immer'], ['pan', 'Nie']], st.finger, (v) => saveSettings({ finger: v })),
        'Automatisch: Der Finger zeichnet, bis ein Apple Pencil benutzt wird – danach scrollt der Finger.'),
      row('Zeichnen & halten → gerade', toggle(st.holdShape, (v) => saveSettings({ holdShape: v })), 'Stift am Ende kurz stillhalten macht aus einem welligen Strich eine gerade Linie, aus einem Strich mit Knicken einen geraden Linienzug und aus einem Viereck ein sauberes Rechteck. Kreise, Dreiecke, Sechsecke … gibt es im Formen-Werkzeug.'),
      row('Haltezeit', segmented([['0.5', '0,5 s'], ['1', '1 s'], ['1.5', '1,5 s'], ['2', '2 s'], ['3', '3 s']], String(st.holdTime || 1), (v) => saveSettings({ holdTime: +v })), 'So lange muss der Stift stillstehen.'),
      row('Strichglättung', segmented([['0', 'Aus'], ['0.3', 'Leicht'], ['0.5', 'Mittel'], ['0.75', 'Stark']], String(st.smoothing == null ? 0.5 : st.smoothing), (v) => saveSettings({ smoothing: +v })), 'Beruhigt zittrige, langsame Striche. Schnelle Handschrift bleibt direkt.'),
      row('Wegkritzeln radiert', toggle(st.scribbleErase, (v) => saveSettings({ scribbleErase: v })), 'Mit dem Stift im Zickzack über Schrift fahren löscht sie – ohne Werkzeugwechsel.'),
      row('Radierer springt zurück', toggle(st.eraserBack, (v) => saveSettings({ eraserBack: v })), 'Nach dem Radieren automatisch wieder das vorige Werkzeug.'),
      row('Tipp-Gesten', toggle(st.tapUndo, (v) => saveSettings({ tapUndo: v })), 'Zwei Finger tippen = Rückgängig, drei Finger = Wiederholen.'),
      el('h3', { class: 'set-h' }, 'Konto & Sicherheit'),
      row('Passwort ändern', el('button', { class: 'btn sm', onclick: later(() => this.changePin()) }, 'Ändern')),
      row('Abmelden', el('button', { class: 'btn sm', onclick: () => this.app.lock() }, 'Abmelden'), 'Beim nächsten Öffnen wird wieder angemeldet (Passwort oder Google).'),
      row('Konto löschen', el('button', { class: 'btn sm danger', onclick: later(() => this.deleteAccount()) }, 'Löschen'), 'Entfernt dieses Konto und seine Bücher von diesem Gerät.'),
      el('h3', { class: 'set-h' }, 'Sicherung'),
      row('Google-Konto & Drive', el('button', { class: 'btn sm primary', onclick: later(() => this.googleDialog()) }, gd.isLinked() ? 'Verwalten' : 'Verknüpfen'),
        gd.isLinked() ? 'Verknüpft – automatische Sicherung in Google Drive' : 'Schneller anmelden und automatisch in Google Drive sichern'),
      row('Sicherung als Datei', el('button', { class: 'btn sm', onclick: later(() => this.backup()) }, 'Sichern'),
        st.lastBackup ? `Zuletzt ${relTime(st.lastBackup)}` : 'z. B. in iCloud Drive ablegen'),
      row('Sicherung wiederherstellen', el('button', { class: 'btn sm', onclick: later(() => this.importFile()) }, 'Datei wählen'), 'Fehlende oder ältere Bücher werden ergänzt, nichts wird gelöscht.'),
      row('Speicher', persistBtn, storageTxt),
      el('h3', { class: 'set-h' }, 'Hilfe & Rechtliches'),
      row('Impressum, Datenschutz, Lizenzen', el('button', { class: 'btn sm', onclick: later(() => showLegal()) }, 'Anzeigen')),
      row('Gesten & Tipps', el('button', { class: 'btn sm', onclick: () => showHelp() }, 'Anzeigen')),
      el('p', { class: 'about' }, el('span', { html: logoSvg(28) }), el('br'),
        el('b', null, `FingerNote ${APP_VERSION}`), el('br'),
        'Kein Abo, keine Werbung. Deine Notizen bleiben auf diesem Gerät – und auf Wunsch in deiner Google Drive.'));
    await dialog({ title: 'Einstellungen', body, wide: true, buttons: [{ label: 'Fertig', value: true, primary: true }], onOpen: (box, c) => { close = c; } });
    this.render();
  }
}

function emptyArt() {
  return `<svg viewBox="0 0 160 120" aria-hidden="true">
    <circle cx="80" cy="60" r="44" fill="none" stroke="var(--line-strong)" stroke-dasharray="4 6"/>
    <circle cx="80" cy="60" r="16" fill="var(--accent)"/>
    <circle cx="124" cy="60" r="9" fill="var(--surface)" stroke="var(--line-strong)" stroke-width="2"/>
    <circle cx="49" cy="29" r="9" fill="var(--surface)" stroke="var(--line-strong)" stroke-width="2"/>
    <circle cx="57" cy="98" r="9" fill="var(--surface)" stroke="var(--line-strong)" stroke-width="2"/>
    <path d="M96 60h19M68 48L56 36M72 74l-10 17" stroke="var(--line-strong)" stroke-width="2"/>
  </svg>`;
}
