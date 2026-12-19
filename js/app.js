// Einstieg: Anmeldung, Bibliothek und Editor verbinden, Offline-Betrieb, Google-Konto.
import { applyTheme, getSettings, saveSettings } from './util.js';
import * as store from './store.js';
import { Library } from './library.js';
import { toast } from './ui.js';
import * as accounts from './accounts.js';
import * as ms from './msnotes.js';
import * as gd from './gdrive.js';
import * as fr from './friends.js';
import { installInbox } from './friends-ui.js';
import { silently } from './db.js';

// Immer über die sichere Adresse (https) laden – außer beim lokalen Testen
if (location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
  location.replace('https://' + location.host + location.pathname + location.search + location.hash);
}

class App {
  async init() {
    applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); this.editor && this.editor.themeChanged(); });
    if ('serviceWorker' in navigator && window.isSecureContext) {
      this.initUpdates();
    }
    // Safari: Zoomen der ganzen Seite verhindern (die App zoomt selbst)
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    this.libEl = document.getElementById('library');
    this.edEl = document.getElementById('editor');
    document.body.classList.remove('loading');

    // Rückkehr von der Microsoft-Anmeldung (OneNote-Import) bzw. von Google?
    const oauth = await ms.handleRedirect();
    const gAuth = await gd.handleRedirect();

    // Anmelden: innerhalb einer Sitzung nicht erneut; mit Google angemeldet → angemeldet bleiben
    let acc = accounts.resumeSession() || gd.stayAccount();
    let restored = null, notice = '', googleNew = null, justLinked = false;
    if (gAuth && gAuth.purpose === 'login') {
      if (gAuth.error) notice = gAuth.error;
      else {
        acc = gd.accountForGoogle(gAuth.google.sub);
        if (!acc) {
          // Konto liegt nicht auf diesem Gerät → Sicherung in Google Drive suchen
          try { restored = await gd.restoreForGoogle(gAuth.google); } catch (e) { notice = e.message; }
          if (restored) acc = restored.account;
          else googleNew = gAuth.google;
        }
        if (acc) gd.setStay(acc);
      }
    } else if (gAuth && gAuth.account) acc = accounts.listAccounts().find((a) => a.id === gAuth.account) || acc;
    if (oauth && oauth.account) acc = accounts.listAccounts().find((a) => a.id === oauth.account) || acc;
    while (!acc) {
      const r = await accounts.showLogin({ notice, google: gd.available(), googleNew });
      notice = '';
      const gNew = googleNew;
      googleNew = null;
      if (r.googleLogin) {
        try { gd.connect('login'); return; } // Weiterleitung zu Google
        catch (e) { notice = e.message; }
      } else if (r.account) {
        acc = r.account;
        if (r.google || gNew) {
          try { acc = gd.linkAccount(acc, r.google || gNew); gd.setStay(acc); justLinked = true; }
          catch (e) { notice = e.message; }
        }
      } else if (r.restoreFile) {
        try { restored = await accounts.restoreFromFile(r.restoreFile, r.name, r.password); acc = restored.account; }
        catch (e) { notice = e.message; }
      }
    }
    accounts.activate(acc);
    applyTheme();
    if (restored) {
      try {
        await silently(() => store.importData(new File([restored.blob], 'sicherung.json')));
        saveSettings({ welcomed: true });
        toast(`Willkommen zurück, ${acc.name} – deine Bücher wurden übernommen.`, { ms: 5000 });
      } catch (e) { toast('Konto angelegt, aber die Bücher konnten nicht geladen werden: ' + e.message, { ms: 7000 }); }
    }
    // Ist eine Drive-Sicherung fällig, aber der Zugriff abgelaufen → still bei Google erneuern
    if (!gAuth && !oauth && gd.maybeSilentRefresh()) return;

    try {
      await store.purgeOldTrash();
      const st = getSettings();
      if (!st.welcomed) {
        const items = await store.listItems();
        if (!items.length) await store.createWelcome();
        saveSettings({ welcomed: true });
        store.requestPersist();
      }
    } catch (e) {
      console.error(e);
      toast('Der Speicher ist nicht verfügbar (privater Modus?). Notizen können nicht gesichert werden.', { ms: 8000 });
    }

    this.library = new Library(this);
    this.libEl.hidden = false;
    window.fingernoteStarted = true;
    await this.library.refresh();
    this.applyUpdate();
    // Editor im Leerlauf vorladen, damit das erste Öffnen sofort geht
    (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => import('./editor.js').catch(() => {}));
    gd.startAutoSync();
    installInbox(this);
    fr.start(this);

    if (oauth && oauth.purpose === 'notes') {
      const parent = sessionStorage.getItem('fingernote.notesParent') || null;
      sessionStorage.removeItem('fingernote.notesParent');
      if (oauth.ok) this.library.importOneNote(parent, true);
      else toast('OneNote: ' + oauth.error, { ms: 6000 });
      return;
    }
    if (gAuth && gAuth.purpose !== 'login') {
      if (gAuth.error) {
        if (gAuth.silentFail) gd.markNeedLogin(true);
        else toast(gAuth.error, { ms: 6000 });
      } else if (gAuth.purpose === 'link') {
        try {
          gd.linkAccount(accounts.currentAccount(), gAuth.google);
          gd.setStay(accounts.currentAccount());
          justLinked = true;
        } catch (e) { toast(e.message, { ms: 6000 }); }
      } else if (gAuth.purpose === 'refresh') {
        const g = gd.linked();
        if (!g || g.sub !== gAuth.google.sub) toast('Das war ein anderes Google-Konto als das verknüpfte.', { ms: 6000 });
        else {
          gd.markNeedLogin(false);
          if (gAuth.then === 'restore') this.library.driveRestore();
          else if (gAuth.then === 'friends') {
            this.library.setTab('friends');
            fr.signIn().then(() => { fr.start(this); toast('Freunde ist aktiv'); this.library.render(); }).catch((e) => toast(e.message, { ms: 7000 }));
          }
          else if (gAuth.then === 'dialog') this.library.googleDialog();
          else gd.upload().then(() => toast('In Google Drive gesichert')).catch((e) => toast(e.message));
        }
      }
      this.library.render();
    }
    if (justLinked) {
      toast('Google-Konto verknüpft – du bleibst auf diesem Gerät angemeldet. Sicherung läuft …', { ms: 4500 });
      gd.upload().then(() => { toast('In Google Drive gesichert'); this.library.render(); }).catch((e) => toast(e.message, { ms: 6000 }));
    } else if (gAuth && gAuth.purpose === 'login' && !gAuth.error && gd.status().pending && gd.tokenValid()) {
      gd.upload().catch(() => {});
    }

    // Zuletzt geöffnetes Buch wieder öffnen (iPadOS beendet Web-Apps im Hintergrund gern)
    let last = null;
    try { last = JSON.parse(localStorage.getItem(accounts.accountKey('last')) || 'null'); } catch (e) { /* */ }
    if (last && last.nb) {
      const ok = await this.openNotebook(last.nb, last.page);
      if (!ok) localStorage.removeItem(accounts.accountKey('last'));
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && ((this.editor && this.editor.isOpen) || (this.sch && this.sch.isOpen) || (this.gc && this.gc.isOpen))) this.rememberPage();
    });
  }

  /** Notizbuch-Editor erst bei Bedarf laden (schnellerer Start). */
  async getEditor() {
    if (!this.editor) { const { Editor } = await import('./editor.js'); if (!this.editor) this.editor = new Editor(this); }
    return this.editor;
  }

  /** Neue Version: im Hintergrund laden, aktivieren erst in einem ruhigen Moment (Bibliothek oder App im Hintergrund). */
  initUpdates() {
    const sw = navigator.serviceWorker;
    const hadController = !!sw.controller;
    sw.addEventListener('controllerchange', () => { if (!hadController || this.reloading) return; this.reloading = true; location.reload(); });
    sw.register('sw.js').then((reg) => {
      const ready = (w) => { this.waitingSW = w; this.applyUpdate(); };
      if (reg.waiting && sw.controller) ready(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) ready(w); });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.applyUpdate();
        else reg.update().catch(() => {});
      });
    }).catch((e) => console.warn('Service Worker', e));
  }
  applyUpdate() {
    const w = this.waitingSW;
    if (!w) return;
    const busy = (this.editor && this.editor.isOpen) || (this.sch && this.sch.isOpen) || (this.gc && this.gc.isOpen) || document.querySelector('.dlg-back');
    if (busy || !this.library || this.libEl.hidden) return; // nie mitten in der Arbeit neu laden
    this.waitingSW = null;
    w.postMessage('skip');
  }

  rememberPage() {
    if (this.sch && this.sch.isOpen) { localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: this.sch.nb.id, page: this.sch.pages[this.sch.idx].id })); return; }
    if (this.gc && this.gc.isOpen) { localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: this.gc.nb.id, page: null })); return; }
    const ed = this.editor;
    if (!ed || !ed.isOpen || !ed.nb) return;
    const p = ed.pages[ed.currentIndex()];
    localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: ed.nb.id, page: p && p.id }));
  }

  /** Aus einem offenen Buch direkt in ein anderes wechseln (ohne Umweg über die Bibliothek). */
  async switchNotebook(id, pageId) {
    if (this.sch && this.sch.isOpen) await this.sch.close();
    if (this.gc && this.gc.isOpen) await this.gc.close();
    if (this.editor && this.editor.isOpen) await this.editor.close();
    this.edEl.hidden = true;
    const ok = await this.openNotebook(id, pageId);
    if (!ok) { this.libEl.hidden = false; await this.library.refresh(); }
  }

  /** Zuletzt geöffnete Bücher (neueste zuerst). */
  recentOpened() {
    try { return JSON.parse(localStorage.getItem(accounts.accountKey('opened')) || '[]'); } catch (e) { return []; }
  }

  async openNotebook(id, pageId) {
    localStorage.setItem(accounts.accountKey('opened'), JSON.stringify([id, ...this.recentOpened().filter((x) => x !== id)].slice(0, 12)));
    setTimeout(() => window.dispatchEvent(new Event('fingernote:opened')), 800);
    const item = await store.getItem(id);
    if (item && item.mode === 'grafcet') {
      this.libEl.hidden = true;
      if (!this.gc) { const { GrafcetEditor } = await import('./grafcet-ed.js'); this.gc = new GrafcetEditor(this); }
      const ok = await this.gc.open(id);
      if (!ok) { this.libEl.hidden = false; return false; }
      localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: id, page: null }));
      return true;
    }
    if (item && ['schematic', 'install', 'cabinet', 'plant'].includes(item.mode)) {
      this.libEl.hidden = true;
      if (!this.sch) { const { SchematicEditor } = await import('./schematic.js'); this.sch = new SchematicEditor(this); }
      const ok = await this.sch.open(id, pageId);
      if (!ok) { this.libEl.hidden = false; return false; }
      localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: id, page: pageId || null }));
      return true;
    }
    await this.getEditor();
    this.libEl.hidden = true;
    this.edEl.hidden = false;
    const ok = await this.editor.open(id, pageId);
    if (!ok) {
      this.edEl.hidden = true;
      this.libEl.hidden = false;
      return false;
    }
    localStorage.setItem(accounts.accountKey('last'), JSON.stringify({ nb: id, page: pageId || null }));
    return true;
  }

  async closeEditor() {
    if (this.sch && this.sch.isOpen) await this.sch.close();
    if (this.gc && this.gc.isOpen) await this.gc.close();
    if (this.editor && this.editor.isOpen) await this.editor.close();
    localStorage.removeItem(accounts.accountKey('last'));
    this.edEl.hidden = true;
    this.libEl.hidden = false;
    window.fingernoteStarted = true;
    await this.library.refresh();
    this.applyUpdate();
  }

  /** Abmelden: offenes Buch speichern, dann Anmeldebildschirm. */
  async lock() {
    if (this.editor && this.editor.isOpen) await this.editor.close();
    if (this.sch && this.sch.isOpen) await this.sch.close();
    if (this.gc && this.gc.isOpen) await this.gc.close();
    await fr.goOffline();
    accounts.logout();
  }
}

const app = new App();
window.fingernote = app;
app.init();
