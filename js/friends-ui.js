// Ansicht „Freunde“ in der Bibliothek und Benachrichtigungen (Anstupsen, geteilte Bücher).
import { el } from './util.js';
import { icon } from './icons.js';
import { toast, dialog, menu, confirm, progress, toggle } from './ui.js';
import * as fr from './friends.js';
import * as gd from './gdrive.js';
import * as store from './store.js';
import * as accounts from './accounts.js';

const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const face = (f, size = 46) => el('span', { class: 'fr-face' + (f.writing ? ' writing' : f.online ? ' online' : ''), style: { '--c': f.color || '#6a5cff', width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px' } }, initials(f.name));

/** Inhalt des Reiters „Freunde“. */
export async function renderFriends(lib, c) {
  const wrap = el('div', { class: 'fr' });
  c.append(wrap);
  const card = (...kids) => el('div', { class: 'fr-card' }, ...kids);

  // 1) Noch nicht eingerichtet (Betreiber muss ein Firebase-Projekt eintragen)
  if (!fr.configured()) {
    const cfg = fr.config();
    const key = el('input', { class: 'inp', placeholder: 'Web-API-Schlüssel', value: cfg.apiKey, autocomplete: 'off', spellcheck: 'false' });
    const url = el('input', { class: 'inp', placeholder: 'https://…firebasedatabase.app', value: cfg.dbUrl, autocomplete: 'off', spellcheck: 'false' });
    wrap.append(hero('Freunde', 'Sieh, wer gerade schreibt, stups Freunde an und teilt Bücher – sobald „Freunde“ eingerichtet ist.'),
      card(el('b', null, 'Einrichtung (einmalig)'),
        el('p', { class: 'muted' }, 'Für Freunde braucht FingerNote ein kostenloses Firebase-Projekt (Realtime Database). Die Schritte stehen in der README unter „Freunde einrichten“. Die Werte können auch fest in js/config.js stehen.'),
        key, url,
        el('div', { class: 'dlg-inline' }, el('button', { class: 'btn primary sm', onclick: () => {
          if (url.value.trim() && !fr.validDbUrl(url.value.trim().replace(/\/+$/, ''))) { toast('Die Adresse muss auf firebaseio.com oder firebasedatabase.app enden.'); return; }
          fr.setConfig({ apiKey: key.value.trim(), dbUrl: url.value.trim() }); lib.render();
        } }, 'Speichern'))));
    return;
  }
  // 2) Google fehlt
  if (!gd.isLinked()) {
    wrap.append(hero('Freunde', 'Freunde funktioniert mit deinem Google-Konto: So finden dich andere über deine E-Mail-Adresse.'),
      card(el('button', { class: 'btn wide g-btn', html: accounts.GOOGLE_G + '<span>Mit Google-Konto verknüpfen</span>', onclick: () => lib.googleDialog() })));
    return;
  }
  // 3) Noch nicht aktiviert
  if (!fr.signedIn()) {
    wrap.append(hero('Freunde', 'Füge Freunde per E-Mail hinzu, sieh, wer gerade in welchem Dokument schreibt, und frag per Anstupsen, ob ihr zusammen daran arbeiten könnt.'),
      card(el('ul', { class: 'g-list' },
        el('li', null, 'Freunde sehen deinen Namen und – wenn du willst – welches Buch du gerade offen hast.'),
        el('li', null, 'Inhalte werden nur geteilt, wenn du es beim Anstupsen erlaubst.'),
        el('li', null, 'Du kannst deinen Status jederzeit ausschalten.')),
      el('button', { class: 'btn primary wide', html: icon('users') + '<span>Freunde aktivieren</span>', onclick: () => activate(lib) })));
    return;
  }

  // 4) Aktiv
  const me = accounts.currentAccount();
  const listBox = el('div', { class: 'fr-list' }, el('div', { class: 'fr-empty muted' }, 'Lädt …'));
  const reqBox = el('div', { class: 'fr-reqs' });
  const emailInp = el('input', { class: 'inp', type: 'email', placeholder: 'E-Mail-Adresse deines Freundes', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false' });
  const addBtn = el('button', { class: 'btn primary', html: icon('plus') + '<span>Anfrage senden</span>' });
  const add = async () => {
    addBtn.disabled = true;
    try { await fr.addFriend(emailInp.value); emailInp.value = ''; toast('Anfrage gesendet'); load(); } catch (e) { toast(e.message, { ms: 6000 }); }
    addBtn.disabled = false;
  };
  addBtn.addEventListener('click', add);
  emailInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });

  wrap.append(
    el('div', { class: 'fr-me fr-card' },
      accounts.avatar(me, 48),
      el('div', { class: 'fr-me-t' }, el('b', null, (gd.linked() || {}).name || me.name), el('small', null, fr.showStatus() ? 'Freunde sehen, woran du schreibst' : 'Dein Status ist verborgen')),
      el('label', { class: 'fr-me-sw', title: 'Status zeigen' }, el('span', null, 'Status zeigen'), toggle(fr.showStatus(), (v) => { fr.setShowStatus(v); lib.render(); }))),
    el('div', { class: 'fr-add fr-card' }, emailInp, addBtn),
    reqBox,
    waitingShares(lib) || '',
    el('h3', { class: 'sec-h' }, 'Freundesliste'),
    listBox,
    el('p', { class: 'fr-foot muted' }, 'Der Status wird etwa alle 45 Sekunden aktualisiert. ',
      el('button', { class: 'link-btn', onclick: async () => { if (await confirm('Freunde deaktivieren?', 'Du bist dann für Freunde offline und bekommst keine Anfragen mehr auf diesem Gerät. Deine Freundesliste bleibt erhalten.', 'Deaktivieren', true)) { fr.signOut(); lib.render(); } } }, 'Auf diesem Gerät deaktivieren'),
      ' · ',
      el('button', { class: 'link-btn', onclick: async () => {
        if (!(await confirm('Meine Freunde-Daten löschen?', 'Profil, Freundesliste, Anfragen, Status und nicht abgeholte Freigaben werden beim Freunde-Dienst gelöscht. Deine Bücher auf dem Gerät bleiben unberührt.', 'Löschen', true))) return;
        const p = progress('Wird gelöscht');
        try { await fr.deleteMyData(); p.close(); toast('Deine Freunde-Daten wurden gelöscht'); } catch (e) { p.close(); toast(e.message, { ms: 6000 }); }
        lib.render();
      } }, 'Meine Daten löschen')));

  let alive = true;
  const load = async () => {
    if (!alive || !wrap.isConnected) { alive = false; return; }
    try {
      const [rq, list] = await Promise.all([fr.requests(), fr.friends()]);
      reqBox.replaceChildren(...(rq.length ? [el('h3', { class: 'sec-h' }, 'Anfragen'), ...rq.map((r) => el('div', { class: 'fr-row fr-card' },
        face({ name: r.name, color: r.color }, 42),
        el('div', { class: 'fr-t' }, el('b', null, r.name), el('small', null, r.email || 'möchte dich als Freund hinzufügen')),
        el('button', { class: 'btn sm', onclick: async () => { await fr.decline(r.uid).catch((e) => toast(e.message)); load(); } }, 'Ablehnen'),
        el('button', { class: 'btn sm primary', onclick: async () => { try { await fr.accept(r.uid); toast(`${r.name} ist jetzt dein Freund`); } catch (e) { toast(e.message); } load(); } }, 'Annehmen')))] : []));
      const sent = Object.values(fr.sentList());
      listBox.replaceChildren(...(list.length ? list.map((f) => friendRow(lib, f, load)) : [el('div', { class: 'fr-empty' },
        el('span', { class: 'fr-empty-ic', html: icon('users') }),
        el('b', null, 'Noch keine Freunde'),
        el('span', { class: 'muted' }, 'Gib oben die Google-E-Mail-Adresse eines Freundes ein. Er muss „Freunde“ einmal aktiviert haben.'))]),
      ...sent.map((s) => el('div', { class: 'fr-row fr-card pending' }, face({ name: s.email }, 42), el('div', { class: 'fr-t' }, el('b', null, s.email), el('small', null, 'Anfrage gesendet – wartet auf Bestätigung')))));
    } catch (e) {
      listBox.replaceChildren(el('div', { class: 'fr-empty' }, el('b', null, 'Keine Verbindung'), el('span', { class: 'muted' }, navigator.onLine ? e.message : 'Du bist offline.')));
    }
  };
  await load();
  const t = setInterval(() => { if (!wrap.isConnected) { clearInterval(t); return; } load(); }, 20000);
}

function hero(title, text) {
  return el('div', { class: 'fr-hero' }, el('span', { class: 'fr-hero-ic', html: icon('users') }), el('div', null, el('b', null, title), el('span', { class: 'muted' }, text)));
}

function friendRow(lib, f, reload) {
  const more = el('button', { class: 'ib sm', 'aria-label': 'Mehr', html: icon('more') });
  more.addEventListener('click', () => menu(more, [
    { title: f.name },
    { label: 'Buch senden …', icon: 'send', run: () => sendBook(lib, f) },
    { sep: true },
    { label: 'Entfernen', icon: 'trash', danger: true, run: async () => { if (await confirm(`${f.name} entfernen?`, 'Ihr seht euren Status dann nicht mehr.', 'Entfernen', true)) { await fr.removeFriend(f.uid).catch((e) => toast(e.message)); reload(); } } },
  ]));
  const pokeBtn = el('button', { class: 'btn sm' + (f.doc ? ' primary' : ''), html: icon('hand') + '<span>Anstupsen</span>', title: f.doc ? `Fragen, ob du bei „${f.doc}“ mitmachen darfst` : 'Hallo sagen' });
  pokeBtn.addEventListener('click', async () => {
    pokeBtn.disabled = true;
    try { await fr.poke(f); toast(f.doc ? `${f.name} wird gefragt, ob du bei „${f.doc}“ mitmachen darfst` : `${f.name} angestupst`, { ms: 4000 }); }
    catch (e) { toast(e.message); }
    setTimeout(() => { pokeBtn.disabled = false; }, 4000);
  });
  return el('div', { class: 'fr-row fr-card' + (f.writing ? ' writing' : '') },
    face(f),
    el('div', { class: 'fr-t' }, el('b', null, f.name), el('small', { class: 'fr-status' }, el('i', { class: 'dot' }), fr.statusText(f))),
    pokeBtn, more);
}

async function sendBook(lib, f) {
  const books = (await store.listItems()).filter((i) => i.kind === 'notebook' && !i.deleted).sort((a, b) => b.updated - a.updated);
  let pick = null;
  const list = el('div', { class: 'fr-pick' }, books.map((b) => {
    const r = el('button', { class: 'fr-pick-row' }, el('i', { class: 'swatch', style: { background: b.color } }), el('span', null, b.name));
    r.addEventListener('click', () => { list.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); r.classList.add('on'); pick = b; });
    return r;
  }));
  const ok = await dialog({ title: `Buch an ${f.name} senden`, body: el('div', null, el('p', { class: 'muted' }, 'Dein Freund bekommt eine Kopie. Schickt er sie zurück, wird deine Fassung aktualisiert – so könnt ihr abwechselnd daran arbeiten.'), list), buttons: [{ label: 'Abbrechen', value: null }, { label: 'Senden', value: true, primary: true }] });
  if (!ok || !pick) return;
  const p = progress('Wird gesendet');
  try { await fr.share(f.uid, pick.id); p.close(); toast(`„${pick.name}“ an ${f.name} gesendet`); } catch (e) { p.close(); toast(e.message, { ms: 6000 }); }
}

async function activate(lib) {
  const p = progress('Freunde wird aktiviert');
  try { await fr.signIn(); p.close(); fr.start(lib.app); toast('Freunde ist aktiv'); lib.render(); }
  catch (e) { p.close(); if (e.needGoogle) lib.googleConnect('refresh', 'friends'); else toast(e.message, { ms: 7000 }); }
}

/** Benachrichtigungen (überall in der App). */
export function installInbox(app) {
  fr.onEvent(async (e) => {
    if (e.type === 'requests') { app.library.updateFriendBadge(e.count); if (e.count) toast(`${e.count === 1 ? 'Neue Freundschaftsanfrage' : e.count + ' Freundschaftsanfragen'}`, { action: { label: 'Ansehen', run: () => openFriends(app) } }); return; }
    if (e.type === 'poke') {
      const own = e.docId && (await fr.hasBook(e.docId));
      if (!own) { toast(`👋 ${e.name} hat dich angestupst`, { ms: 5000 }); return; }
      const r = await dialog({
        title: `${e.name} stupst dich an`,
        body: el('div', { class: 'fr-ask' }, face({ name: e.name }, 56), el('p', null, `${e.name} möchte bei „${e.doc}“ mitmachen. Wenn du zustimmst, bekommt ${e.name} eine Kopie des Buchs und kann sie dir mit Änderungen zurückschicken.`)),
        buttons: [{ label: 'Ablehnen', value: 'no' }, { label: 'Kopie teilen', value: 'yes', primary: true }], dismissValue: 'later',
      });
      if (r === 'yes') {
        const p = progress('Wird geteilt');
        try { await fr.share(e.from, e.docId, { answerTo: true }); p.close(); toast(`„${e.doc}“ mit ${e.name} geteilt`); } catch (x) { p.close(); toast(x.message, { ms: 6000 }); }
      } else if (r === 'no') fr.answerNo(e.from, e.doc).catch(() => {});
      return;
    }
    if (e.type === 'answer') {
      if (!e.ok) { toast(`${e.name} möchte „${e.doc}“ gerade nicht teilen`, { ms: 5000 }); return; }
      const r = await dialog({
        title: e.kind === 'gift' ? `${e.name} schickt dir ein Buch` : `${e.name} hat „${e.doc}“ geteilt`,
        body: el('div', { class: 'fr-ask' }, face({ name: e.name }, 56), el('p', null, `„${e.doc}“ wird in deine Bibliothek übernommen. Hast du das Buch schon, wird es durch diese Fassung ersetzt.`)),
        buttons: [{ label: 'Später', value: null }, { label: 'Übernehmen & öffnen', value: true, primary: true }],
      });
      if (!r) { toast('Die Freigabe wartet bis zu 7 Tage.'); pendingShare(e); return; }
      await takeShare(app, e);
    }
  });
}

function waitingShares(lib) {
  const k = accounts.accountKey('fr.shares');
  let l = []; try { l = JSON.parse(localStorage.getItem(k) || '[]'); } catch (x) { /* */ }
  l = l.filter((x) => Date.now() - x.t < 7 * 864e5);
  if (!l.length) return null;
  return el('div', null, el('h3', { class: 'sec-h' }, 'Geteilt mit dir'), ...l.map((x) => el('div', { class: 'fr-row fr-card' },
    el('span', { class: 'fr-face', style: { '--c': '#0ea5a4', width: '42px', height: '42px' }, html: icon('book') }),
    el('div', { class: 'fr-t' }, el('b', null, x.doc), el('small', null, `von ${x.name}`)),
    el('button', { class: 'btn sm primary', onclick: async () => {
      localStorage.setItem(k, JSON.stringify(l.filter((y) => y.share !== x.share)));
      await takeShare(lib.app, x);
    } }, 'Übernehmen'))));
}

function pendingShare(e) {
  const k = accounts.accountKey('fr.shares');
  let l = []; try { l = JSON.parse(localStorage.getItem(k) || '[]'); } catch (x) { /* */ }
  l.push({ share: e.share, name: e.name, doc: e.doc, t: Date.now() });
  localStorage.setItem(k, JSON.stringify(l.slice(-20)));
}

async function takeShare(app, e) {
  const p = progress('Wird übernommen');
  try {
    const id = await fr.receive(e.share);
    p.close();
    await app.library.refresh();
    if (id) app.openNotebook(id);
  } catch (x) { p.close(); toast(x.message, { ms: 6000 }); }
}

function openFriends(app) {
  if (app.editor && app.editor.isOpen) app.closeEditor().then(() => app.library.setTab('friends'));
  else app.library.setTab('friends');
}

export const friendsTabVisible = () => fr.configured() || gd.available();
