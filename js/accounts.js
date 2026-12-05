// Konten: Anmelden mit Name + eigenem Passwort. Neue Konten brauchen zusätzlich den
// zentralen Anmeldecode (config.js). Jedes Konto hat seine eigene Datenbank.
// Optional lässt sich ein Konto mit einem Google-Konto verknüpfen: Anmelden per Knopfdruck,
// angemeldet bleiben und Sicherung in Google Drive (auch zum Abrufen auf anderen Geräten).
// Hinweis: Passwort und Code schützen vor fremdem Zugriff in der App – die Daten selbst
// liegen unverschlüsselt im App-Speicher des Geräts.
import { el, uid, useSettingsKey, pickFile } from './util.js';
import { useDatabase, deleteDatabase } from './db.js';
import { logoSvg } from './icons.js';
import { REGISTER_CODE } from './config.js';
import { showLegal } from './legal.js';

const AKEY = 'fingernote.accounts';
const SESSION = 'fingernote.unlocked';
export const ACCOUNT_COLORS = ['#5b5bf0', '#0ea5a4', '#ef4f6c', '#f59e0b', '#22a35a', '#8b5cf6', '#0ea5e9', '#64748b'];
export const MIN_PW = 4;

let current = null;

export function listAccounts() {
  try { return JSON.parse(localStorage.getItem(AKEY) || '[]'); } catch (e) { return []; }
}
function saveAccounts(list) { localStorage.setItem(AKEY, JSON.stringify(list)); }
const norm = (s) => (s || '').trim().toLowerCase();
export const findByName = (name) => listAccounts().find((a) => norm(a.name) === norm(name)) || null;

// ---------------------------------------------------------------- Passwörter
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(text) {
  if (window.crypto && crypto.subtle) return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'f' + (h >>> 0).toString(16);
}
async function pbkdf2(pw, salt) {
  if (!(window.crypto && crypto.subtle)) return sha256(`fingernote:${salt}:${pw}`);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 120000 }, key, 256);
  return hex(bits);
}
/** Passwort gegen gespeicherten Hash prüfen (auch alte Konten aus 2.0 mit 4-stelligem Code). */
export async function checkPassword(acc, pw) {
  if (acc.kdf === 'pbkdf2') return (await pbkdf2(pw, acc.salt)) === acc.pw;
  return (await sha256(`fingernote:${acc.salt}:${pw}`)) === (acc.pw || acc.pin);
}
async function makeSecret(pw) {
  const salt = uid() + uid();
  return { salt, pw: await pbkdf2(pw, salt), kdf: 'pbkdf2', pin: undefined };
}

export const checkRegisterCode = (code) => String(code || '').trim() === REGISTER_CODE;

export async function createAccount(name, pw, color, fixed = null) {
  const list = listAccounts();
  const first = !list.length;
  const id = fixed && fixed.id ? fixed.id : first ? 'main' : uid();
  if (list.some((a) => a.id === id)) throw new Error('Dieses Konto gibt es auf diesem Gerät schon.');
  const secret = fixed ? { salt: fixed.salt, pw: fixed.pw, kdf: fixed.kdf } : await makeSecret(pw);
  const acc = {
    id, name: (name || 'Ich').trim(), color: color || ACCOUNT_COLORS[list.length % ACCOUNT_COLORS.length],
    ...secret, created: fixed ? fixed.created || Date.now() : Date.now(),
    // Das erste Konto übernimmt vorhandene Notizen aus Version 1.x
    db: id === 'main' ? 'fingernote' : `fingernote-${id}`,
    skey: id === 'main' ? 'fingernote.settings' : `fingernote.settings.${id}`,
  };
  list.push(acc);
  saveAccounts(list);
  return acc;
}

/** Öffentliche Kontodaten für Sicherungen (nur Hash, nie das Passwort). */
export function portableAccount() {
  const a = current;
  const g = a && a.google ? { sub: a.google.sub, email: a.google.email, name: a.google.name } : undefined;
  return a ? { id: a.id, name: a.name, color: a.color, salt: a.salt, pw: a.pw || a.pin, kdf: a.kdf || 'sha', created: a.created, google: g } : null;
}

export async function changePassword(acc, pw) {
  const list = listAccounts();
  const a = list.find((x) => x.id === acc.id);
  if (!a) return;
  Object.assign(a, await makeSecret(pw));
  delete a.pin;
  saveAccounts(list);
  if (current && current.id === acc.id) Object.assign(current, a);
}

export function updateAccount(id, patch) {
  const list = listAccounts();
  const a = list.find((x) => x.id === id);
  if (!a) return null;
  Object.assign(a, patch);
  saveAccounts(list);
  if (current && current.id === id) Object.assign(current, patch);
  return a;
}

export async function deleteAccount(acc) {
  saveAccounts(listAccounts().filter((a) => a.id !== acc.id));
  for (const k of Object.keys(localStorage)) {
    if (k === acc.skey || k.endsWith('.' + acc.id) || k.includes(`.${acc.id}.`)) localStorage.removeItem(k);
  }
  await deleteDatabase(acc.db);
}

export function activate(acc) {
  current = acc;
  useDatabase(acc.db);
  useSettingsKey(acc.skey);
  sessionStorage.setItem(SESSION, acc.id);
}

export function currentAccount() { return current; }
export function accountKey(name) { return `fingernote.${name}.${current ? current.id : 'main'}`; }

/** Innerhalb derselben Sitzung (z. B. nach der Google-Anmeldung) nicht erneut fragen. */
export function resumeSession() {
  const id = sessionStorage.getItem(SESSION);
  return id ? listAccounts().find((a) => a.id === id) || null : null;
}

export function logout() {
  sessionStorage.removeItem(SESSION);
  localStorage.removeItem('fingernote.stay'); // „Angemeldet bleiben“ (Google) beenden
  location.reload();
}

// ---------------------------------------------------------------- Anmeldebildschirm
const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export function avatar(acc, size = 64) {
  const av = el('span', { class: 'avatar', style: { '--c': acc.color, width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px' } }, initials(acc.name));
  if (!acc.google || size < 26) return av;
  // Kleines Google-Zeichen am Rand: Konto ist mit Google verknüpft
  const b = Math.max(13, Math.round(size * 0.36));
  return el('span', { class: 'avatar-wrap', title: 'Mit Google verknüpft' }, av,
    el('span', { class: 'av-g', style: { width: b + 'px', height: b + 'px' }, html: GOOGLE_G }));
}

function pwField(placeholder, autocomplete) {
  const inp = el('input', { class: 'inp', type: 'password', placeholder, autocomplete, autocapitalize: 'off', spellcheck: 'false' });
  const eye = el('button', { class: 'pw-eye', type: 'button', 'aria-label': 'Passwort zeigen' }, 'Zeigen');
  eye.addEventListener('click', () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.textContent = show ? 'Verbergen' : 'Zeigen'; });
  const wrap = el('div', { class: 'pw-wrap' }, inp, eye);
  wrap.input = inp;
  return wrap;
}

export const GOOGLE_G = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';

/**
 * Zeigt den Anmeldebildschirm. Liefert {account}, {restoreFile …} oder {googleLogin: true}.
 * google: Anmelden mit Google möglich; googleNew: {sub,email,name} → Konto erstellen und verknüpfen.
 */
export function showLogin({ notice = '', google = false, googleNew = null } = {}) {
  const root = document.getElementById('login');
  root.hidden = false;
  window.fingernoteStarted = true;
  return new Promise((resolve) => {
    let fails = 0, lockedUntil = 0;
    const finish = (v) => {
      root.classList.add('leaving');
      setTimeout(() => { root.hidden = true; root.classList.remove('leaving'); root.innerHTML = ''; }, 260);
      resolve(v);
    };
    const shell = (mode, ...content) => {
      root.innerHTML = '';
      const tabs = el('div', { class: 'login-tabs seg' },
        el('button', { type: 'button', class: mode === 'login' ? 'on' : '', onclick: () => login('', true) }, 'Anmelden'),
        el('button', { type: 'button', class: mode === 'create' ? 'on' : '', onclick: () => create() }, 'Konto erstellen'));
      root.append(el('div', { class: 'login-bg' }), el('form', { class: 'login-card', novalidate: true, onsubmit: (e) => e.preventDefault() },
        el('div', { class: 'login-logo', html: logoSvg(60) }), tabs, ...content,
        el('div', { class: 'login-legal' },
          el('button', { type: 'button', onclick: () => showLegal('privacy') }, 'Datenschutz'), el('span', null, '·'),
          el('button', { type: 'button', onclick: () => showLegal('imprint') }, 'Impressum'), el('span', null, '·'),
          el('button', { type: 'button', onclick: () => showLegal('licenses') }, 'Lizenzen'))));
    };
    const msgEl = () => el('div', { class: 'pin-msg', role: 'alert' }, '');
    const googleBtn = (label) => (google ? el('div', { class: 'g-wrap' },
      el('div', { class: 'login-or' }, el('span', null, 'oder')),
      el('button', { class: 'btn wide g-btn', type: 'button', html: `${GOOGLE_G}<span>${label}</span>`, onclick: () => finish({ googleLogin: true }) })) : null);

    // Konto aus einer FingerNote-Sicherungsdatei holen (z. B. von Safari zur Home-Bildschirm-App)
    const fromFile = async (n, p) => {
      const f = await pickFile('application/json,.json,.fingernote');
      if (f) finish({ restoreFile: f, name: n, password: p });
    };
    const login = (prefill = '', forced = false) => {
      const list = listAccounts();
      if (!list.length && !prefill && !google && !forced && !notice) { create(true); return; }
      const name = el('input', { class: 'inp', type: 'text', placeholder: 'Name', autocomplete: 'username', autocapitalize: 'words', value: prefill || (list.length === 1 ? list[0].name : '') });
      const pw = pwField('Passwort', 'current-password');
      const msg = msgEl();
      const restoreBox = el('div', { class: 'restore-box', hidden: true });
      const submit = async () => {
        msg.textContent = '';
        restoreBox.hidden = true;
        if (Date.now() < lockedUntil) { msg.textContent = `Zu viele Versuche – bitte ${Math.ceil((lockedUntil - Date.now()) / 1000)} s warten.`; return; }
        const n = name.value.trim(), p = pw.input.value;
        if (!n) { name.focus(); name.classList.add('shake'); setTimeout(() => name.classList.remove('shake'), 450); return; }
        if (!p) { pw.input.focus(); return; }
        const acc = findByName(n);
        if (!acc) {
          msg.textContent = `Auf diesem Gerät gibt es kein Konto „${n}“.`;
          restoreBox.hidden = false;
          restoreBox.replaceChildren(...[
            el('p', null, 'Die App auf dem Home-Bildschirm hat einen eigenen Speicher – Konten aus Safari (oder von einem anderen Gerät) sind hier nicht automatisch vorhanden. So holst du dein Konto mit allen Büchern hierher:'),
            el('button', { class: 'btn wide', type: 'button', onclick: () => fromFile(n, p) }, 'Konto aus Sicherungsdatei holen'),
            el('p', { class: 'restore-hint' }, 'Die Datei bekommst du dort, wo das Konto bisher ist: Einstellungen → „Sichern“ → „In Dateien sichern“.'),
            google ? el('button', { class: 'btn wide g-btn', type: 'button', html: GOOGLE_G + '<span>Mit Google anmelden &amp; Konto holen</span>', onclick: () => finish({ googleLogin: true }) }) : null,
            el('button', { class: 'link-btn', type: 'button', onclick: () => create(false, n) }, 'Oder neues Konto erstellen')].filter(Boolean));
          return;
        }
        if (await checkPassword(acc, p)) { finish({ account: acc }); return; }
        fails++;
        if (fails >= 5) { lockedUntil = Date.now() + 30000; fails = 0; msg.textContent = 'Zu viele Versuche – 30 Sekunden warten.'; }
        else msg.textContent = 'Falsches Passwort';
        pw.input.value = '';
        pw.classList.add('shake'); setTimeout(() => pw.classList.remove('shake'), 450);
      };
      [name, pw.input].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (i === name) pw.input.focus(); else submit(); } }));
      const chips = list.length > 1 ? el('div', { class: 'acc-chips' }, list.map((a) => {
        const b = el('button', { class: 'acc-chip', type: 'button' }, avatar(a, 26), el('span', null, a.name));
        b.addEventListener('click', () => { name.value = a.name; pw.input.focus(); });
        return b;
      })) : null;
      shell('login',
        el('h1', { class: 'login-h' }, 'Willkommen zurück'),
        notice ? el('p', { class: 'login-notice' }, notice) : null,
        !list.length ? el('p', { class: 'login-notice soft' }, 'Auf diesem Gerät bzw. in dieser Home-Bildschirm-App gibt es noch kein Konto. Gib Name und Passwort ein – danach kannst du dein Konto aus einer Sicherungsdatei holen' + (google ? ' oder dich direkt mit Google anmelden.' : '.')) : null,
        chips, name, pw, msg,
        el('button', { class: 'btn primary wide', type: 'button', onclick: submit }, 'Anmelden'),
        googleBtn('Mit Google anmelden'),
        restoreBox);
      notice = '';
      setTimeout(() => (name.value ? pw.input : name).focus(), 60);
    };

    const create = (first = false, prefill = '') => {
      const g = googleNew;
      if (g && !prefill) prefill = g.name || '';
      let color = ACCOUNT_COLORS[listAccounts().length % ACCOUNT_COLORS.length];
      const name = el('input', { class: 'inp', type: 'text', placeholder: 'Dein Name', autocomplete: 'username', autocapitalize: 'words', maxlength: '30', value: prefill });
      const pw = pwField(`Passwort (mind. ${MIN_PW} Zeichen)`, 'new-password');
      const pw2 = pwField('Passwort wiederholen', 'new-password');
      const code = el('input', { class: 'inp code', type: 'password', inputmode: 'numeric', placeholder: '4 Ziffern', autocomplete: 'off', maxlength: '12' });
      const msg = msgEl();
      const sw = el('div', { class: 'acc-colors' }, ACCOUNT_COLORS.map((c) => {
        const b = el('button', { class: `acc-color ${c === color ? 'on' : ''}`, type: 'button', style: { '--c': c }, 'aria-label': 'Farbe' });
        b.addEventListener('click', () => { color = c; sw.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
        return b;
      }));
      const fail = (t, inp) => { msg.textContent = t; if (inp) { inp.focus(); inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 450); } };
      const submit = async () => {
        msg.textContent = '';
        const n = name.value.trim();
        if (!n) return fail('Bitte einen Namen eingeben.', name);
        if (findByName(n)) return fail(`„${n}“ gibt es auf diesem Gerät schon – bitte anmelden.`, name);
        if (pw.input.value.length < MIN_PW) return fail(`Das Passwort braucht mindestens ${MIN_PW} Zeichen.`, pw.input);
        if (pw.input.value !== pw2.input.value) return fail('Die Passwörter stimmen nicht überein.', pw2.input);
        if (!checkRegisterCode(code.value)) return fail('Der Anmeldecode ist falsch.', code);
        const acc = await createAccount(n, pw.input.value, color);
        finish({ account: acc, created: true, google: g || null });
      };
      [name, pw.input, pw2.input, code].forEach((i, k, arr) => i.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (k < arr.length - 1) arr[k + 1].focus(); else submit();
      }));
      shell('create',
        el('h1', { class: 'login-h' }, first ? 'Willkommen bei FingerNote' : 'Konto erstellen'),
        g ? el('div', { class: 'g-linked' }, el('span', { html: GOOGLE_G }), el('div', null, el('b', null, g.name || 'Google-Konto'), el('small', null, g.email || '')),
          el('span', { class: 'g-ok' }, 'wird verknüpft')) : null,
        el('p', { class: 'login-sub' }, g ? 'Für dieses Google-Konto gibt es noch kein FingerNote-Konto. Lege es jetzt an – danach meldest du dich einfach mit Google an. Das Passwort brauchst du nur ohne Internet oder ohne Google.'
          : 'Name und Passwort wählst du selbst. Zum Erstellen brauchst du den Anmeldecode.'),
        name, pw, pw2,
        el('div', { class: 'code-row' }, el('span', { class: 'code-label' }, 'Anmeldecode'), code),
        sw, msg,
        el('button', { class: 'btn primary wide', type: 'button', onclick: submit }, 'Konto erstellen'),
        g ? null : googleBtn('Mit Google erstellen'));
      setTimeout(() => (prefill ? pw.input : name).focus(), 60);
    };

    if (googleNew) create(false); else login();
  });
}

/** Passwort abfragen (z. B. vor dem Löschen des Kontos). */
export function askPassword(acc, title) {
  return passwordDialog(title, [{ ph: 'Passwort', ac: 'current-password' }], async ([p]) => ((await checkPassword(acc, p)) ? p : 'Falsches Passwort'));
}

/** Neues Passwort festlegen. */
export function askNewPassword() {
  return passwordDialog('Neues Passwort', [{ ph: `Neues Passwort (mind. ${MIN_PW} Zeichen)`, ac: 'new-password' }, { ph: 'Wiederholen', ac: 'new-password' }],
    async ([a, b]) => (a.length < MIN_PW ? `Mindestens ${MIN_PW} Zeichen.` : a !== b ? 'Stimmt nicht überein.' : a));
}

function passwordDialog(title, fields, check) {
  return new Promise((resolve) => {
    const back = el('div', { class: 'dlg-back show' });
    const inputs = fields.map((f) => pwField(f.ph, f.ac));
    const msg = el('div', { class: 'pin-msg' }, '');
    const close = (v) => { back.remove(); resolve(v); };
    const ok = async () => {
      const vals = inputs.map((i) => i.input.value);
      const r = await check(vals);
      if (vals.includes('') || (typeof r === 'string' && r !== vals[0])) { msg.textContent = vals.includes('') ? 'Bitte ausfüllen.' : r; return; }
      close(r);
    };
    inputs.forEach((i) => i.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') close(null); }));
    back.append(el('div', { class: 'dlg pw-dlg' }, el('h2', { class: 'dlg-title' }, title), ...inputs, msg,
      el('div', { class: 'dlg-btns' }, el('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen'), el('button', { class: 'btn primary', onclick: ok }, 'OK'))));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    document.getElementById('overlay').append(back);
    setTimeout(() => inputs[0].input.focus(), 60);
  });
}

/** Konto aus einer Sicherungsdatei übernehmen (Datei muss das Konto enthalten, Passwort wird geprüft). */
export async function restoreFromFile(file, name, password) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('Die Datei ist keine FingerNote-Sicherung.'); }
  if (!data || data.app !== 'FingerNote') throw new Error('Die Datei ist keine FingerNote-Sicherung.');
  const a = data.account;
  if (!a || !a.salt || !a.pw) throw new Error('Diese Sicherung enthält kein Konto (ältere Version). Erstelle ein Konto und öffne die Datei danach über „+ Neu → FingerNote-Datei öffnen“.');
  if (name && a.name.trim().toLowerCase() !== name.trim().toLowerCase()) throw new Error(`Die Sicherung gehört zum Konto „${a.name}“, nicht zu „${name}“.`);
  if (!(await checkPassword(a, password))) throw new Error('Das Passwort passt nicht zu dem Konto in der Sicherung.');
  const existing = listAccounts().find((x) => x.id === a.id);
  const account = existing || await createAccount(a.name, null, a.color, a);
  return { account, blob: file };
}
