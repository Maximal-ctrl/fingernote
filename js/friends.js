// Freunde & Status (optional): Freundesliste, „schreibt gerade in …“, Anstupsen und Bücher als Kopie teilen.
// Ohne eigenen Server: Firebase Realtime Database über REST, Anmeldung mit dem Google-Konto
// (Firebase Authentication, signInWithIdp). Nur aktiv, wenn in config.js (oder in der App) ein
// Firebase-Projekt eingetragen ist UND das FingerNote-Konto mit Google verknüpft ist.
// Was andere sehen, steht in der Datenschutzerklärung (Rechtliches) – Status kann man abschalten.
import { FIREBASE } from './config.js';
import * as gd from './gdrive.js';
import * as store from './store.js';
import { currentAccount, accountKey } from './accounts.js';

const CFG_KEY = 'fingernote.firebase';
const ONLINE_MS = 3 * 60 * 1000;   // so lange gilt jemand nach dem letzten Lebenszeichen als online
const BEAT_MS = 45 * 1000;          // Lebenszeichen
const WRITING_MS = 25 * 1000;       // „schreibt gerade“ nach der letzten Änderung

// ---------------------------------------------------------------- Einrichtung
export function config() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch (e) { /* */ }
  return { apiKey: (FIREBASE.apiKey || o.apiKey || '').trim(), dbUrl: (FIREBASE.dbUrl || o.dbUrl || '').trim().replace(/\/+$/, '') };
}
export function setConfig(c) { if (c && (c.apiKey || c.dbUrl)) localStorage.setItem(CFG_KEY, JSON.stringify(c)); else localStorage.removeItem(CFG_KEY); }
/** Nur Datenbank-Adressen von Firebase (passt zur Content-Security-Policy). */
export const validDbUrl = (u) => /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)$/i.test(u || '');
export const configured = () => { const c = config(); return !!c.apiKey && validDbUrl(c.dbUrl); };
export const ready = () => configured() && gd.isLinked();

// ---------------------------------------------------------------- Anmeldung bei Firebase (pro Google-Konto)
const sesKey = () => { const g = gd.linked(); return g ? `fingernote.fb.${g.sub}` : null; };
function getSes() { const k = sesKey(); try { return k ? JSON.parse(localStorage.getItem(k) || 'null') : null; } catch (e) { return null; } }
function setSes(s) { const k = sesKey(); if (!k) return; if (s) localStorage.setItem(k, JSON.stringify(s)); else localStorage.removeItem(k); }
export const signedIn = () => ready() && !!getSes();
export const myUid = () => (getSes() || {}).uid || null;

export class NeedGoogle extends Error { constructor() { super('Bitte kurz erneut mit Google anmelden.'); this.needGoogle = true; } }

async function idp(path, body) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/${path}?key=${encodeURIComponent(config().apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fbError(j));
  return j;
}
function fbError(j) {
  const m = (j && j.error && j.error.message) || '';
  if (/INVALID_IDP_RESPONSE|invalid_token/i.test(m)) return 'Google-Anmeldung wurde von Firebase nicht angenommen. Gehören Google-Client-ID und Firebase-Projekt zusammen? (README → Freunde einrichten)';
  if (/API key not valid|API_KEY_INVALID/i.test(m)) return 'Der Firebase-API-Schlüssel ist ungültig.';
  if (/OPERATION_NOT_ALLOWED/i.test(m)) return 'In Firebase ist „Google“ als Anmeldeanbieter noch nicht aktiviert.';
  return m ? `Firebase: ${m}` : 'Keine Verbindung zum Freunde-Dienst.';
}

/** Mit dem (gültigen) Google-Zugriffstoken bei Firebase anmelden. */
export async function signIn() {
  if (!ready()) throw new Error('Freunde ist nicht eingerichtet.');
  const token = gd.accessToken();
  if (!token) throw new NeedGoogle();
  const j = await idp('accounts:signInWithIdp', {
    postBody: `access_token=${encodeURIComponent(token)}&providerId=google.com`,
    requestUri: location.origin, returnSecureToken: true, returnIdpCredential: false,
  });
  setSes({ uid: j.localId, idToken: j.idToken, refresh: j.refreshToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000, email: (j.email || '').toLowerCase() });
  await ensureProfile();
  start();
  return myUid();
}

export function signOut() {
  const s = getSes();
  if (s) { del(`presence/${s.uid}`).catch(() => {}); }
  stop();
  setSes(null);
}

async function idToken() {
  const s = getSes();
  if (!s) throw new Error('Nicht bei „Freunde“ angemeldet.');
  if (Date.now() < s.exp - 60000) return s.idToken;
  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(config().apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(s.refresh)}`,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { if (res.status === 400) setSes(null); throw new Error(fbError(j)); }
  setSes({ ...s, idToken: j.id_token, refresh: j.refresh_token || s.refresh, exp: Date.now() + (+j.expires_in || 3600) * 1000 });
  return j.id_token;
}

// ---------------------------------------------------------------- Datenbank (REST)
async function req(path, method = 'GET', body) {
  const url = `${config().dbUrl}/${path}.json?auth=${encodeURIComponent(await idToken())}`;
  const res = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 401 || res.status === 403) throw new Error('Keine Berechtigung (Datenbank-Regeln prüfen, README → Freunde einrichten).');
  if (!res.ok) throw new Error(`Freunde-Dienst antwortet nicht (${res.status})`);
  return res.json();
}
const get = (p) => req(p);
const put = (p, v) => req(p, 'PUT', v);
const post = (p, v) => req(p, 'POST', v);
const del = (p) => req(p, 'DELETE');
const TS = { '.sv': 'timestamp' };
const emailKey = (e) => e.trim().toLowerCase().replace(/\./g, ',');

async function ensureProfile() {
  const s = getSes(), acc = currentAccount(), g = gd.linked();
  await put(`profiles/${s.uid}`, { name: (g && g.name) || acc.name, color: acc.color || '#6a5cff', ts: TS });
  if (s.email) await put(`emails/${emailKey(s.email)}`, s.uid);
}

// ---------------------------------------------------------------- Freunde
const profiles = new Map();
async function profile(uid) {
  if (!profiles.has(uid)) profiles.set(uid, (await get(`profiles/${uid}`).catch(() => null)) || { name: 'Unbekannt' });
  return profiles.get(uid);
}

export async function addFriend(email) {
  email = (email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Bitte eine gültige E-Mail-Adresse eingeben.');
  const me = myUid();
  const uid = await get(`emails/${emailKey(email)}`);
  if (!uid) throw new Error('Unter dieser Adresse nutzt noch niemand FingerNote mit „Freunde“. Bitte die Person, sich einmal mit Google anzumelden und „Freunde“ zu öffnen.');
  if (uid === me) throw new Error('Das bist du selbst 🙂');
  const p = await profile(me);
  await put(`requests/${uid}/${me}`, { name: p.name, color: p.color, email: getSes().email, ts: TS });
  const sent = sentList(); sent[uid] = { email, ts: Date.now() }; localStorage.setItem(accountKey('fr.sent'), JSON.stringify(sent));
  return uid;
}
export function sentList() { try { return JSON.parse(localStorage.getItem(accountKey('fr.sent')) || '{}'); } catch (e) { return {}; } }

export async function requests() {
  const r = (await get(`requests/${myUid()}`)) || {};
  return Object.entries(r).map(([uid, v]) => ({ uid, ...v }));
}
export async function accept(uid) {
  const me = myUid();
  await put(`friends/${me}/${uid}`, true);
  await put(`accepted/${uid}/${me}`, true);
  await del(`requests/${me}/${uid}`);
}
export const decline = (uid) => del(`requests/${myUid()}/${uid}`);
export async function removeFriend(uid) {
  await del(`friends/${myUid()}/${uid}`);
}

/** Freundesliste mit Status: [{uid, name, color, online, writing, doc, ts}] */
export async function friends() {
  const me = myUid();
  // Angenommene Anfragen: Gegenseite in die eigene Liste übernehmen
  const acc = (await get(`accepted/${me}`).catch(() => null)) || {};
  for (const uid of Object.keys(acc)) {
    await put(`friends/${me}/${uid}`, true);
    await del(`accepted/${me}/${uid}`);
    const sent = sentList(); delete sent[uid]; localStorage.setItem(accountKey('fr.sent'), JSON.stringify(sent));
  }
  const ids = Object.keys((await get(`friends/${me}`)) || {});
  const now = Date.now();
  const list = await Promise.all(ids.map(async (uid) => {
    const [p, pr] = await Promise.all([profile(uid), get(`presence/${uid}`).catch(() => null)]);
    const online = !!(pr && pr.ts && now - pr.ts < ONLINE_MS);
    return { uid, name: p.name, color: p.color, online, writing: online && !!pr.writing, doc: online ? pr.doc || '' : '', docId: online ? pr.docId || '' : '', ts: pr && pr.ts };
  }));
  return list.sort((a, b) => (b.writing - a.writing) || (b.online - a.online) || a.name.localeCompare(b.name, 'de'));
}

// ---------------------------------------------------------------- Status (Präsenz)
export const showStatus = () => localStorage.getItem(accountKey('fr.show')) !== '0';
export function setShowStatus(on) { localStorage.setItem(accountKey('fr.show'), on ? '1' : '0'); beat(true); }

let app = null, timer = null, lastChange = 0, lastSent = '', inboxT = null;
const listeners = new Set();
export function onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = (e) => listeners.forEach((fn) => { try { fn(e); } catch (x) { /* */ } });

function currentDoc() {
  if (!app) return null;
  if (app.sch && app.sch.isOpen && app.sch.nb) return app.sch.nb;
  if (app.editor && app.editor.isOpen && app.editor.nb) return app.editor.nb;
  return null;
}

async function beat(force = false) {
  if (!signedIn() || !navigator.onLine) return;
  const me = myUid();
  if (document.visibilityState === 'hidden') { if (lastSent !== 'away') { lastSent = 'away'; await del(`presence/${me}`).catch(() => {}); } return; }
  const nb = currentDoc();
  const show = showStatus();
  const v = { doc: show && nb ? nb.name : '', docId: show && nb ? nb.id : '', writing: !!(show && nb && Date.now() - lastChange < WRITING_MS) };
  const sig = JSON.stringify(v);
  if (!force && sig === lastSent && Date.now() - (beat.t || 0) < BEAT_MS - 2000) return;
  lastSent = sig; beat.t = Date.now();
  await put(`presence/${me}`, { ...v, ts: TS }).catch(() => {});
}

/** Nach der Anmeldung (und beim Start) aufrufen: Lebenszeichen + Posteingang. */
export function start(theApp) {
  if (theApp) app = theApp;
  if (!signedIn() || timer) return;
  timer = setInterval(() => beat(), BEAT_MS);
  inboxT = setInterval(() => checkInbox(), 30 * 1000);
  beat(true); checkInbox(); cleanShares().catch(() => {});
}
/** Beim Abmelden: sofort als offline zeigen. */
export async function goOffline() { stop(); if (signedIn()) await Promise.race([del(`presence/${myUid()}`).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]); }
export function stop() { clearInterval(timer); clearInterval(inboxT); timer = inboxT = null; lastSent = ''; }

if (typeof window !== 'undefined') {
  window.addEventListener('fingernote:changed', () => { const was = Date.now() - lastChange < WRITING_MS; lastChange = Date.now(); if (!was) beat(); });
  document.addEventListener('visibilitychange', () => { beat(); if (document.visibilityState === 'visible') checkInbox(); });
  window.addEventListener('fingernote:opened', () => beat(true));
}

// ---------------------------------------------------------------- Anstupsen & Teilen
/** Freund fragen, ob man bei seinem Dokument mitmachen darf. */
export async function poke(f) {
  const p = await profile(myUid());
  await post(`pokes/${f.uid}`, { from: myUid(), name: p.name, doc: f.doc || '', docId: f.docId || '', kind: 'join', ts: TS });
}

let checking = false;
async function checkInbox() {
  if (!signedIn() || checking || !navigator.onLine || document.visibilityState === 'hidden') return;
  checking = true;
  try {
    const me = myUid();
    const pokes = (await get(`pokes/${me}`)) || {};
    for (const [key, v] of Object.entries(pokes)) { await del(`pokes/${me}/${key}`); emit({ type: 'poke', ...v }); }
    const ans = (await get(`answers/${me}`)) || {};
    for (const [key, v] of Object.entries(ans)) { await del(`answers/${me}/${key}`); emit({ type: 'answer', ...v }); }
    const rq = (await get(`requests/${me}`)) || {};
    const n = Object.keys(rq).length;
    if (n !== checkInbox.n) { checkInbox.n = n; emit({ type: 'requests', count: n }); }
  } catch (e) { /* still – nächster Versuch in 30 s */ } finally { checking = false; }
}
export const pendingRequests = () => checkInbox.n || 0;

/** Buch als Kopie an einen Freund schicken (bleibt bis zum Abholen in der Datenbank). */
export async function share(toUid, nbId, { answerTo = null, note = '' } = {}) {
  const item = await store.getItem(nbId);
  if (!item) throw new Error('Buch nicht gefunden.');
  const text = await (await store.exportData([nbId])).text();
  if (text.length > 9 * 1024 * 1024) throw new Error('Das Buch ist zu groß zum Teilen (über 9 MB). Tipp: als Datei senden.');
  const p = await profile(myUid());
  const r = await post('shares', { owner: myUid(), to: toUid, name: item.name, data: text, ts: TS });
  const mine = myShares(); mine[r.name] = Date.now(); localStorage.setItem(accountKey('fr.myshares'), JSON.stringify(mine));
  await post(`answers/${toUid}`, { from: myUid(), name: p.name, doc: item.name, ok: true, share: r.name, kind: answerTo ? 'join' : 'gift', note, ts: TS });
  return r.name;
}
export async function answerNo(toUid, doc) {
  const p = await profile(myUid());
  await post(`answers/${toUid}`, { from: myUid(), name: p.name, doc, ok: false, kind: 'join', ts: TS });
}

function myShares() { try { return JSON.parse(localStorage.getItem(accountKey('fr.myshares')) || '{}'); } catch (e) { return {}; } }
/** Eigene, nicht abgeholte Freigaben löschen (alle oder älter als 7 Tage). */
async function cleanShares(all = false) {
  const mine = myShares();
  for (const [id, t] of Object.entries(mine)) {
    if (!all && Date.now() - t < 7 * 864e5) continue;
    await del(`shares/${id}`).catch(() => {});
    delete mine[id];
  }
  localStorage.setItem(accountKey('fr.myshares'), JSON.stringify(mine));
}

/** Alles, was „Freunde“ über mich gespeichert hat, löschen und abmelden (Art. 17 DSGVO). */
export async function deleteMyData() {
  const me = myUid(), s = getSes();
  stop();
  await cleanShares(true);
  for (const path of [`presence/${me}`, `pokes/${me}`, `answers/${me}`, `requests/${me}`, `accepted/${me}`, `friends/${me}`, `profiles/${me}`]) await del(path);
  if (s && s.email) await del(`emails/${emailKey(s.email)}`).catch(() => {});
  localStorage.removeItem(accountKey('fr.sent'));
  setSes(null);
}

/** Geteiltes Buch abholen und übernehmen. Gibt die Buch-ID zurück. */
export async function receive(shareId, { replace = true } = {}) {
  const s = await get(`shares/${shareId}`);
  if (!s || !s.data) throw new Error('Die Freigabe ist nicht mehr vorhanden.');
  const data = JSON.parse(s.data);
  const nb = data.items.find((i) => i.kind === 'notebook');
  // Geteilte Fassung soll die eigene ersetzen (abwechselnd daran arbeiten): als neuer markieren
  if (replace) for (const it of data.items) it.updated = Date.now();
  await store.importData({ text: async () => JSON.stringify(data) });
  await del(`shares/${shareId}`).catch(() => {});
  return nb ? nb.id : null;
}
export const hasBook = async (id) => { const it = id && (await store.getItem(id)); return !!(it && !it.deleted); };

// ---------------------------------------------------------------- Hilfen für die Anzeige
export function statusText(f) {
  if (f.writing) return f.doc ? `schreibt gerade in „${f.doc}“` : 'schreibt gerade';
  if (f.online) return f.doc ? `hat „${f.doc}“ offen` : 'online';
  if (f.ts) return 'offline';
  return 'noch nie online';
}
