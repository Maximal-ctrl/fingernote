// OneNote-Import: Anmeldung mit Microsoft-Konto (OAuth 2.0 mit PKCE, ohne Server), nur Lesezugriff
// auf die OneNote-Notizbücher. (Die frühere OneDrive-Sicherung wurde durch Google Drive ersetzt.)
import { getSettings, uid } from './util.js';
import { ONEDRIVE_CLIENT_ID } from './config.js';
import { currentAccount, accountKey } from './accounts.js';

const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'Notes.Read User.Read offline_access';
const PENDING = 'fingernote.oauth';

export class NeedLogin extends Error { constructor() { super('Bitte erneut mit Microsoft anmelden.'); this.needLogin = true; } }

export const clientId = () => (getSettings().odClientId || ONEDRIVE_CLIENT_ID || '').trim();
const redirectUri = () => location.origin + location.pathname;
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const tokKey = () => accountKey('odn');
function tokens() { try { return JSON.parse(localStorage.getItem(tokKey()) || 'null'); } catch (e) { return null; } }
function setTokens(t) { if (t) localStorage.setItem(tokKey(), JSON.stringify(t)); else localStorage.removeItem(tokKey()); }

/** Weiterleitung zur Microsoft-Anmeldung. */
export async function connect() {
  const id = clientId();
  if (!id) throw new Error('Es ist noch keine Microsoft-App-ID eingetragen.');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = uid() + uid();
  localStorage.setItem(PENDING, JSON.stringify({ verifier, state, account: currentAccount().id, redirect: redirectUri(), client: id, purpose: 'notes' }));
  const q = new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query',
    scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  });
  location.href = `${AUTH}/authorize?${q}`;
}

/** Nach der Rückkehr von Microsoft: Code gegen Tokens tauschen. Gibt {account, ok|error, purpose} zurück. */
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  let pend = null;
  try { pend = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch (e) { /* */ }
  localStorage.removeItem(PENDING);
  if (!pend || pend.purpose !== 'notes') return null;
  if (q.has('error')) return { account: pend.account, error: q.get('error_description') || q.get('error'), purpose: 'notes' };
  if (q.get('state') !== pend.state) return { account: pend.account, error: 'Ungültige Antwort (state).', purpose: 'notes' };
  try {
    const body = new URLSearchParams({
      client_id: pend.client, grant_type: 'authorization_code', code: q.get('code'),
      redirect_uri: pend.redirect, code_verifier: pend.verifier, scope: SCOPE,
    });
    const res = await fetch(`${AUTH}/token`, { method: 'POST', body });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error_description || j.error || 'Anmeldung fehlgeschlagen');
    const t = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, client: pend.client };
    localStorage.setItem(`fingernote.odn.${pend.account}`, JSON.stringify(t));
    return { account: pend.account, ok: true, purpose: 'notes' };
  } catch (e) {
    return { account: pend.account, error: e.message, purpose: 'notes' };
  }
}

async function accessToken() {
  const t = tokens();
  if (!t) throw new NeedLogin();
  if (Date.now() < t.exp - 90000) return t.access;
  if (!t.refresh) throw new NeedLogin();
  const body = new URLSearchParams({ client_id: t.client || clientId(), grant_type: 'refresh_token', refresh_token: t.refresh, scope: SCOPE });
  const res = await fetch(`${AUTH}/token`, { method: 'POST', body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { setTokens(null); throw new NeedLogin(); }
  setTokens({ ...t, access: j.access_token, refresh: j.refresh_token || t.refresh, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}

export const notesConnected = () => !!tokens();
export function notesDisconnect() { setTokens(null); }
export async function notesFetch(urlOrPath, opts = {}) {
  const tok = await accessToken();
  const url = urlOrPath.startsWith('http') ? urlOrPath : GRAPH + urlOrPath;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${tok}` } });
    if (res.status === 401) { setTokens(null); throw new NeedLogin(); }
    if ((res.status === 429 || res.status === 503) && attempt < 5) {
      const wait = (parseFloat(res.headers.get('Retry-After')) || 2 + attempt * 3) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    return res;
  }
}
