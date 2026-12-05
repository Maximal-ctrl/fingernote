// Google-Konto: Anmelden mit Google, FingerNote-Konto mit Google verknüpfen und Sicherung
// in Google Drive (Ordner „FingerNote“). Reine Web-App ohne Server: OAuth 2.0 für
// clientseitige Web-Apps (Weiterleitung, Zugriffstoken ca. 1 Stunde gültig).
// Berechtigung „drive.file“: FingerNote sieht in Drive nur die Dateien, die es selbst angelegt hat.
import { uid } from './util.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { currentAccount, portableAccount, listAccounts, updateAccount, createAccount } from './accounts.js';
import * as store from './store.js';
import { silently } from './db.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const API = 'https://www.googleapis.com';
const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
const PENDING = 'fingernote.goauth';
const CLIENT_KEY = 'fingernote.gclient';
const FOLDER = 'FingerNote';

export class NeedLogin extends Error { constructor() { super('Bitte erneut mit Google anmelden.'); this.needLogin = true; } }

// ---------------------------------------------------------------- Einstellungen (gerätweit)
export const clientId = () => (GOOGLE_CLIENT_ID || localStorage.getItem(CLIENT_KEY) || '').trim();
export function setClientId(id) { if (id) localStorage.setItem(CLIENT_KEY, id.trim()); else localStorage.removeItem(CLIENT_KEY); }
export const available = () => !!clientId();
const redirectUri = () => location.origin + location.pathname;

// Zugriffstoken gehören zur Google-Identität (sub), nicht zum FingerNote-Konto
const tokKey = (sub) => `fingernote.gtok.${sub}`;
function getToken(sub) { try { return JSON.parse(localStorage.getItem(tokKey(sub)) || 'null'); } catch (e) { return null; } }
function setToken(sub, t) { if (t) localStorage.setItem(tokKey(sub), JSON.stringify(t)); else localStorage.removeItem(tokKey(sub)); }

/** Google-Verknüpfung des angemeldeten Kontos ({sub, email, name, picture}) oder null. */
export const linked = (acc = currentAccount()) => (acc && acc.google) || null;
export const isLinked = () => !!linked();
export function tokenValid(acc = currentAccount()) {
  const g = linked(acc);
  const t = g && getToken(g.sub);
  return !!(t && Date.now() < t.exp - 60000);
}

/** Gültiges Google-Zugriffstoken des angemeldeten Kontos (für die Anmeldung bei „Freunde“) oder null. */
export function accessToken(acc = currentAccount()) {
  const g = linked(acc);
  const t = g && getToken(g.sub);
  return t && Date.now() < t.exp - 60000 ? t.access : null;
}

// ---------------------------------------------------------------- Status der Sicherung
const stKey = () => `fingernote.gstate.${currentAccount() ? currentAccount().id : 'main'}`;
// „busy“ gilt nur für diese Sitzung – wird die App mitten im Hochladen geschlossen, darf es nicht hängen bleiben.
let busyNow = false;
export function status() { let s = {}; try { s = JSON.parse(localStorage.getItem(stKey()) || '{}'); } catch (e) { /* */ } s.busy = busyNow; return s; }
function setStatus(patch) {
  if ('busy' in patch) busyNow = !!patch.busy;
  const s = { ...status(), ...patch };
  localStorage.setItem(stKey(), JSON.stringify(s));
  window.dispatchEvent(new CustomEvent('fingernote:sync', { detail: s }));
  return s;
}
export const autoOn = () => status().auto !== false;
export function setAuto(on) { setStatus({ auto: !!on }); }

// ---------------------------------------------------------------- Anmeldung (Weiterleitung)
/**
 * Zur Google-Anmeldung weiterleiten.
 * purpose: 'login' (Anmeldebildschirm), 'link' (Konto verknüpfen), 'refresh' (Zugriff erneuern, still)
 * then: was nach der Rückkehr passieren soll ('upload', 'restore' …)
 */
export function connect(purpose = 'login', { hint = '', then = '', silent = false } = {}) {
  const id = clientId();
  if (!id) throw new Error('Für die Google-Anmeldung ist noch keine Client-ID eingetragen.');
  const state = uid() + uid();
  const nonce = uid();
  localStorage.setItem(PENDING, JSON.stringify({ state, purpose, then, account: currentAccount() ? currentAccount().id : null, redirect: redirectUri(), t: Date.now() }));
  const q = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE,
    include_granted_scopes: 'true', state, nonce,
  });
  if (hint) q.set('login_hint', hint);
  if (silent) q.set('prompt', 'none');
  else if (!hint) q.set('prompt', 'select_account');
  location.href = `${AUTH}?${q}`;
}

async function userInfo(access) {
  const r = await fetch(`${API}/oauth2/v3/userinfo`, { headers: { Authorization: `Bearer ${access}` } });
  if (!r.ok) throw new Error(`Google antwortet nicht (${r.status})`);
  const j = await r.json();
  return { sub: j.sub, email: j.email || '', name: j.name || j.given_name || '', picture: j.picture || '' };
}

/**
 * Nach der Rückkehr von Google (Token steht im #-Teil der Adresse).
 * Liefert null oder {purpose, then, account, google, error, silentFail}.
 */
export async function handleRedirect() {
  const h = location.hash.startsWith('#') ? new URLSearchParams(location.hash.slice(1)) : null;
  if (!h || (!h.has('access_token') && !h.has('error'))) return null;
  history.replaceState(null, '', location.pathname + location.search);
  let pend = null;
  try { pend = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch (e) { /* */ }
  localStorage.removeItem(PENDING);
  if (!pend) return null;
  const base = { purpose: pend.purpose, then: pend.then, account: pend.account };
  if (h.has('error')) {
    const err = h.get('error');
    const silentFail = ['interaction_required', 'login_required', 'consent_required', 'account_selection_required'].includes(err);
    return { ...base, error: err === 'access_denied' ? 'Anmeldung abgebrochen.' : `Google: ${err}`, silentFail };
  }
  if (h.get('state') !== pend.state) return { ...base, error: 'Ungültige Antwort von Google (state).' };
  if (!/drive\.file/.test(h.get('scope') || '')) {
    // Häkchen für Drive nicht gesetzt → Anmeldung geht, Sicherung nicht
    base.noDrive = true;
  }
  try {
    const access = h.get('access_token');
    const google = await userInfo(access);
    setToken(google.sub, { access, exp: Date.now() + (+h.get('expires_in') || 3600) * 1000, drive: !base.noDrive });
    return { ...base, google };
  } catch (e) {
    return { ...base, error: e.message };
  }
}

/** Lokales FingerNote-Konto zu einer Google-Identität. */
export const accountForGoogle = (sub) => listAccounts().find((a) => a.google && a.google.sub === sub) || null;

/** Google mit einem FingerNote-Konto verknüpfen (kein anderes Konto auf dem Gerät darf es schon haben). */
export function linkAccount(acc, google) {
  const other = accountForGoogle(google.sub);
  if (other && other.id !== acc.id) throw new Error(`Dieses Google-Konto ist schon mit „${other.name}“ verknüpft.`);
  return updateAccount(acc.id, { google: { sub: google.sub, email: google.email, name: google.name, picture: google.picture, linked: Date.now() } });
}

export function unlink() {
  const acc = currentAccount();
  const g = linked(acc);
  if (!g) return;
  if (!listAccounts().some((a) => a.id !== acc.id && a.google && a.google.sub === g.sub)) setToken(g.sub, null);
  updateAccount(acc.id, { google: null });
  setStatus({ pending: false, error: '', needLogin: false });
}

/** Zugriff auf Drive erneuern: still über Google (die Seite lädt kurz neu). */
export function refresh(then = 'upload') {
  const g = linked();
  if (!g) throw new Error('Kein Google-Konto verknüpft.');
  setStatus({ lastRefresh: Date.now() });
  connect('refresh', { hint: g.email || g.sub, then, silent: true });
}

// ---------------------------------------------------------------- Drive
function token(sub) {
  const t = getToken(sub);
  if (!t || Date.now() > t.exp - 60000) throw new NeedLogin();
  if (t.drive === false) throw new Error('Google Drive wurde bei der Anmeldung nicht freigegeben – bitte neu verbinden und den Haken bei Drive setzen.');
  return t.access;
}

async function api(sub, path, opts = {}) {
  const res = await fetch(path.startsWith('http') ? path : API + path, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token(sub)}` } });
  if (res.status === 401) { const t = getToken(sub); if (t) setToken(sub, { ...t, exp: 0 }); throw new NeedLogin(); }
  return res;
}

const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function findFiles(sub, query, fields = 'files(id,name,size,modifiedTime,appProperties)') {
  const p = new URLSearchParams({ q: `${query} and trashed=false`, spaces: 'drive', fields, pageSize: '100', orderBy: 'modifiedTime desc' });
  const res = await api(sub, `/drive/v3/files?${p}`);
  if (!res.ok) throw new Error(`Google Drive antwortet nicht (${res.status})`);
  return (await res.json()).files || [];
}

async function folderId(sub) {
  const key = `fingernote.gfolder.${sub}`;
  const cached = localStorage.getItem(key);
  if (cached) return cached;
  const found = await findFiles(sub, `mimeType='application/vnd.google-apps.folder' and name='${FOLDER}'`, 'files(id)');
  let id = found[0] && found[0].id;
  if (!id) {
    const res = await api(sub, '/drive/v3/files?fields=id', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
    });
    if (!res.ok) throw new Error(`Ordner in Google Drive konnte nicht angelegt werden (${res.status})`);
    id = (await res.json()).id;
  }
  localStorage.setItem(key, id);
  return id;
}

const backupName = (a) => `FingerNote-${(a.name || 'Konto').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 30)}-${a.id}.json`;

async function remoteFile(sub, accId) {
  const f = await findFiles(sub, `appProperties has { key='fnAccount' and value='${q(accId)}' }`);
  return f[0] || null;
}

/** Sicherung dieses Kontos nach Google Drive hochladen. */
export async function upload() {
  const acc = currentAccount();
  const g = linked(acc);
  if (!g) throw new Error('Kein Google-Konto verknüpft.');
  if (!navigator.onLine) { setStatus({ pending: true }); throw new Error('Offline – wird gesichert, sobald du wieder online bist.'); }
  setStatus({ busy: true, error: '' });
  try {
    const blob = await store.exportData(null, { account: portableAccount() });
    const existing = await remoteFile(g.sub, acc.id);
    const meta = { name: backupName(acc), mimeType: 'application/json', appProperties: { fnAccount: acc.id, gsub: g.sub, fnName: acc.name.slice(0, 60) } };
    if (!existing) meta.parents = [await folderId(g.sub)];
    // Fortsetzbares Hochladen: erst Metadaten, dann die Datei in einem Stück (beliebige Größe)
    const init = await api(g.sub, existing
      ? `${API}/upload/drive/v3/files/${existing.id}?uploadType=resumable`
      : `${API}/upload/drive/v3/files?uploadType=resumable`, {
      method: existing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json', 'X-Upload-Content-Length': String(blob.size) },
      body: JSON.stringify(existing ? { name: meta.name, appProperties: meta.appProperties } : meta),
    });
    if (!init.ok) throw new Error(`Hochladen fehlgeschlagen (${init.status})`);
    const url = init.headers.get('Location');
    let ok;
    if (url) {
      const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: blob });
      ok = r.ok;
      if (!ok) throw new Error(`Hochladen fehlgeschlagen (${r.status})`);
    } else {
      // Fallback: mehrteiliges Hochladen
      const b = 'fn' + uid();
      const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(existing ? { name: meta.name, appProperties: meta.appProperties } : meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n`, blob, `\r\n--${b}--`]);
      const r = await api(g.sub, existing ? `${API}/upload/drive/v3/files/${existing.id}?uploadType=multipart` : `${API}/upload/drive/v3/files?uploadType=multipart`,
        { method: existing ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body });
      if (!r.ok) throw new Error(`Hochladen fehlgeschlagen (${r.status})`);
    }
    return setStatus({ busy: false, pending: false, lastUpload: Date.now(), size: blob.size, needLogin: false, error: '' });
  } catch (e) {
    setStatus({ busy: false, pending: true, error: e.needLogin ? '' : e.message, needLogin: !!e.needLogin });
    throw e;
  }
}

/** Infos zur Sicherung in Drive oder null. */
export async function remoteInfo() {
  const acc = currentAccount();
  const g = linked(acc);
  const f = await remoteFile(g.sub, acc.id);
  return f ? { size: +f.size || 0, modified: Date.parse(f.modifiedTime) } : null;
}

async function download(sub, id) {
  const r = await api(sub, `/drive/v3/files/${id}?alt=media`);
  if (!r.ok) throw new Error(`Herunterladen fehlgeschlagen (${r.status})`);
  return new Blob([await r.arrayBuffer()], { type: 'application/json' });
}

export async function downloadBlob() {
  const acc = currentAccount();
  const g = linked(acc);
  const f = await remoteFile(g.sub, acc.id);
  if (!f) throw new Error('In Google Drive liegt noch keine Sicherung für dieses Konto.');
  return download(g.sub, f.id);
}

/** Aus Drive übernehmen (neuere Stände gewinnen, nichts wird gelöscht). */
export async function restore() {
  const blob = await downloadBlob();
  return silently(() => store.importData(new File([blob], 'google-drive.json')));
}

/**
 * Anmeldung mit Google auf einem Gerät, auf dem das Konto noch fehlt:
 * Sicherung mit dieser Google-Verknüpfung in Drive suchen und das Konto anlegen.
 */
export async function restoreForGoogle(google) {
  let files;
  try { files = await findFiles(google.sub, `appProperties has { key='gsub' and value='${q(google.sub)}' }`); }
  catch (e) { if (e.needLogin) throw e; return null; }
  for (const f of files) {
    const blob = await download(google.sub, f.id);
    let data;
    try { data = JSON.parse(await blob.text()); } catch (e) { continue; }
    const a = data && data.account;
    if (!a || !a.salt || !a.pw) continue;
    if (!a.google || a.google.sub !== google.sub) continue;
    if (listAccounts().some((x) => x.id === a.id)) continue;
    const acc = await createAccount(a.name, null, a.color, a);
    linkAccount(acc, google);
    return { account: acc, blob };
  }
  return null;
}

// ---------------------------------------------------------------- Automatisch sichern
let timer = 0;
export function startAutoSync() {
  const can = () => isLinked() && autoOn();
  const kick = (delay) => {
    if (!can()) return;
    setStatus({ pending: true });
    if (!tokenValid()) return; // wartet auf erneuerte Anmeldung (Hinweis in der Bibliothek)
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!navigator.onLine || !tokenValid()) return;
      try { await upload(); } catch (e) { /* Status zeigt den Fehler */ }
    }, delay);
  };
  window.addEventListener('fingernote:changed', () => kick(30000));
  window.addEventListener('online', () => { if (status().pending) kick(3000); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && can() && status().pending && navigator.onLine && tokenValid()) {
      clearTimeout(timer);
      upload().catch(() => {});
    }
  });
  if (status().pending) kick(5000);
}

/**
 * Beim Start: Ist eine Sicherung fällig, der Zugriff aber abgelaufen, still bei Google erneuern
 * (höchstens alle 30 Minuten, nur online). Gibt true zurück, wenn weitergeleitet wird.
 */
export function maybeSilentRefresh() {
  if (!isLinked() || !autoOn() || !navigator.onLine || tokenValid()) return false;
  const s = status();
  if (!s.pending || s.needLogin) return false;
  if (Date.now() - (s.lastRefresh || 0) < 30 * 60000) return false;
  try { refresh('upload'); return true; } catch (e) { return false; }
}

// ---------------------------------------------------------------- Angemeldet bleiben
const STAY = 'fingernote.stay';
export function stayAccount() {
  const id = localStorage.getItem(STAY);
  return id ? listAccounts().find((a) => a.id === id && a.google) || null : null;
}
export function setStay(acc) { if (acc) localStorage.setItem(STAY, acc.id); else localStorage.removeItem(STAY); }
export function markNeedLogin(v = true) { setStatus({ needLogin: v }); }
