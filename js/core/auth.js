/**
 * Accesso con Supabase Auth, senza librerie: poche chiamate fetch.
 * La sessione resta nel browser (localStorage) e si rinnova da sola.
 * All'avvio il token viene verificato con Supabase (non basta la copia locale),
 * e i dati del CRM sono comunque protetti lato server dalla Row Level Security.
 */
import { AUTH } from '../config/auth.js';
import { hideSplash } from '../components/splash.js';

const STORE = 'zefiro.auth.v1';
const base = () => AUTH.url.replace(/\/+$/, '') + '/auth/v1';

export const authConfigured = () => Boolean(AUTH.url && AUTH.key);

function readSession() {
  try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; }
}
function writeSession(s) {
  try { s ? localStorage.setItem(STORE, JSON.stringify(s)) : localStorage.removeItem(STORE); } catch { /* storage non disponibile */ }
}

const isAllowed = (email) => AUTH.allowed.map((e) => e.toLowerCase()).includes(String(email || '').toLowerCase());

function toSession(data) {
  const expiresAt = data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600);
  return { access: data.access_token, refresh: data.refresh_token, expiresAt, email: data.user?.email || '' };
}

class NetworkError extends Error {}

async function tokenRequest(grant, body) {
  let res;
  try {
    res = await fetch(`${base()}/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: AUTH.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new NetworkError('Non riesco a collegarmi. Controlla la connessione e riprova.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(data.error_description || data.msg || data.message || data.error || '');
    if (/invalid.*(credentials|grant)|invalid login/i.test(msg)) throw new Error('Email o password non corretti.');
    if (/not confirmed/i.test(msg)) throw new Error('Questo utente non è ancora confermato: in Supabase crealo con "Auto Confirm User".');
    if (/rate|too many/i.test(msg)) throw new Error('Troppi tentativi. Aspetta un minuto e riprova.');
    if (res.status === 401 || /api key/i.test(msg)) throw new Error('Chiave del progetto non valida: controlla js/config/auth.js.');
    throw new Error('Accesso non riuscito. Riprova tra poco.');
  }
  return toSession(data);
}

let refreshing = null;   // un solo rinnovo alla volta, anche con più richieste in parallelo

async function refreshSession(s) {
  if (!refreshing) {
    refreshing = tokenRequest('refresh_token', { refresh_token: s.refresh })
      .then((fresh) => { writeSession(fresh); return fresh; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

/**
 * Sessione valida (rinnovata se sta per scadere) oppure null.
 * Senza rete la sessione NON viene cancellata: si riprova al prossimo accesso.
 */
export async function getSession({ force = false } = {}) {
  const s = readSession();
  if (!s || !s.refresh || !isAllowed(s.email)) return null;
  if (!force && s.expiresAt - 60 > Date.now() / 1000) return s;
  try {
    return await refreshSession(s);
  } catch (err) {
    if (err instanceof NetworkError) return s;
    writeSession(null);
    return null;
  }
}

/** Token da usare nelle chiamate al database (rinnovato se serve). */
export async function getAccessToken({ force = false } = {}) {
  const s = await getSession({ force });
  return s?.access || null;
}

/** Email dell'utente collegato. */
export const currentEmail = () => readSession()?.email || '';

/** Id dell'utente collegato (dal token: campo "sub"). Serve per la cartella degli allegati. */
export function currentUserId() {
  const token = readSession()?.access;
  if (!token) return '';
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).sub || '';
  } catch { return ''; }
}

/** Cancella la copia offline dei dati (all'uscita o a sessione scaduta). */
export const OFFLINE_CACHE = 'zefiro-dati-offline';
function clearOfflineCopy() {
  try { if ('caches' in window) caches.delete(OFFLINE_CACHE); } catch { /* niente da fare */ }
}

/**
 * Controlla con Supabase che il token sia autentico e appartenga a un utente
 * abilitato. Una sessione inventata o revocata viene scartata.
 */
async function verifyWithServer(s) {
  const check = (token) => fetch(`${base()}/user`, { headers: { apikey: AUTH.key, Authorization: `Bearer ${token}` } });
  let res;
  try { res = await check(s.access); } catch { return s; } // offline: si entra, i dati arriveranno quando torna la rete
  if (res.status === 401 || res.status === 403) {
    const fresh = await getSession({ force: true });
    if (!fresh || fresh === s) return null;
    try { res = await check(fresh.access); } catch { return fresh; }
    if (!res.ok) return null;
    s = fresh;
  }
  if (!res.ok) return s; // errore temporaneo del server: non blocchiamo l'accesso
  const user = await res.json().catch(() => null);
  return user && isAllowed(user.email) ? s : null;
}

/** Sessione scaduta mentre l'app è aperta: si torna al login. */
export function sessionExpired() {
  writeSession(null);
  clearOfflineCopy();
  location.reload();
}

export async function signIn(email, password) {
  if (!isAllowed(email)) throw new Error('Questa email non è abilitata al gestionale.');
  const s = await tokenRequest('password', { email: email.trim(), password });
  if (!isAllowed(s.email)) throw new Error('Questa email non è abilitata al gestionale.');
  writeSession(s);
  return s;
}

export async function signOut() {
  const s = readSession();
  writeSession(null);
  clearOfflineCopy();
  if (s?.access) {
    fetch(`${base()}/logout`, { method: 'POST', headers: { apikey: AUTH.key, Authorization: `Bearer ${s.access}` } }).catch(() => {});
  }
}

/* -------- Schermata di accesso -------- */

/** Risolve quando l'utente è dentro. Finché non entra, il gestionale non parte. */
export function requireLogin() {
  return new Promise(async (resolve) => {
    if (!authConfigured()) { showGate({ setup: true }); return; }
    let s = await getSession();
    if (s) s = await verifyWithServer(s);
    if (s) { resolve(s); return; }
    writeSession(null);
    showGate({ onDone: resolve });
  });
}

const ICONS = {
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.6A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.6 6.6A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5a9.6 9.6 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
};

/** Sfondo video del login (assets/video, generato con Higgsfield). Se manca resta lo sfondo in CSS. */
const LOGIN_VIDEO = { enabled: false, webm: 'assets/video/login-wind.webm', mp4: 'assets/video/login-wind.mp4', poster: 'assets/video/login-wind.jpg' };
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Video di sfondo: solo se le animazioni sono attive e non si sta risparmiando dati. Muto, senza audio. */
function mountLoginVideo(gate) {
  if (!LOGIN_VIDEO.enabled || reducedMotion() || navigator.connection?.saveData) return;
  const video = document.createElement('video');
  video.className = 'auth-bg__video';
  Object.assign(video, { muted: true, defaultMuted: true, loop: true, autoplay: true, playsInline: true, preload: 'auto' });
  video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
  video.poster = LOGIN_VIDEO.poster;
  video.innerHTML = `<source src="${LOGIN_VIDEO.webm}" type="video/webm"><source src="${LOGIN_VIDEO.mp4}" type="video/mp4">`;
  video.addEventListener('playing', () => gate.classList.add('has-video'), { once: true });
  video.addEventListener('error', () => video.remove(), true);
  gate.querySelector('.auth-bg').prepend(video);
  video.play?.().catch(() => { /* autoplay bloccato: resta il poster */ });
  // fuori schermo o app in background: il video si ferma
  document.addEventListener('visibilitychange', () => { if (video.isConnected) document.hidden ? video.pause() : video.play().catch(() => {}); });
}

function showGate({ setup = false, onDone } = {}) {
  const gate = document.createElement('div');
  gate.className = 'auth-gate is-intro';
  setTimeout(() => gate.classList.remove('is-intro'), 2200); // dopo l'entrata nessun elemento rifà l'animazione
  const today = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  gate.innerHTML = `
    <div class="auth-bg" aria-hidden="true">
      <span class="auth-bg__blob auth-bg__blob--1"></span>
      <span class="auth-bg__blob auth-bg__blob--2"></span>
      <span class="auth-bg__blob auth-bg__blob--3"></span>
      <svg class="auth-bg__winds" viewBox="0 0 1200 800" preserveAspectRatio="none">
        <path d="M-50 260 C 200 160, 380 360, 620 250 S 1000 140, 1260 260"/>
        <path d="M-50 380 C 240 300, 420 480, 680 380 S 1040 290, 1260 400"/>
        <path d="M-50 520 C 220 450, 460 610, 720 520 S 1080 440, 1260 540"/>
      </svg>
      <svg class="auth-bg__gusts" viewBox="0 0 1200 800" preserveAspectRatio="none">
        <defs><linearGradient id="authGust" x1="0" x2="1"><stop offset="0" stop-color="#39B8F4" stop-opacity="0"/><stop offset=".6" stop-color="#9BE3FF"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>
        <path pathLength="1000" d="M-50 260 C 200 160, 380 360, 620 250 S 1000 140, 1260 260"/>
        <path pathLength="1000" d="M-50 380 C 240 300, 420 480, 680 380 S 1040 290, 1260 400"/>
        <path pathLength="1000" d="M-50 520 C 220 450, 460 610, 720 520 S 1080 440, 1260 540"/>
        <path pathLength="1000" d="M-50 640 C 260 580, 520 700, 800 630 S 1100 560, 1260 650"/>
      </svg>
      <span class="auth-bg__dust">${'<i></i>'.repeat(16)}</span>
      <span class="auth-bg__grid"></span>
      <span class="auth-bg__vignette"></span>
    </div>
    <div class="auth-shell">
      <section class="auth-hero" aria-hidden="true">
        <div class="auth-hero__mark">
          <span class="auth-hero__aura"></span>
          <span class="auth-hero__halo"><span class="auth-hero__sweep"></span></span>
          <img src="assets/img/brand/zefiro-simbolo-trasparente.svg" alt="">
        </div>
        <p class="auth-hero__date">${today}</p>
        <h2 class="auth-hero__title">${greeting()}, <span>Ale</span>.</h2>
        <p class="auth-hero__text">Clienti, progetti, preventivi e incassi:<br> tutto il tuo studio, in un soffio.</p>
        <ul class="auth-hero__chips">
          <li>Sincronizzato ovunque</li><li>Dati protetti</li><li>Funziona anche offline</li>
        </ul>
      </section>
      <form class="auth-card" novalidate>
        <span class="auth-card__edge" aria-hidden="true"></span>
        <img class="auth-card__logo" src="assets/img/brand/zefiro-logo-scuro.svg" alt="ZEFIRO Digital Studio" width="168" height="40">
        <div>
          <h1 class="auth-card__title">Studio Manager</h1>
          ${setup
            ? `<p class="auth-card__text">L'accesso non è ancora configurato. Apri <b>js/config/auth.js</b> e inserisci la chiave <b>publishable</b> del progetto Supabase, poi ricarica la pagina.</p>`
            : `<p class="auth-card__text">Bentornato! Accedi per continuare.</p>`}
        </div>
        ${setup ? '' : `
          <label class="auth-field">
            <span class="auth-field__label">Email</span>
            <span class="auth-field__box">
              <span class="auth-field__ico">${ICONS.mail}</span>
              <input type="email" name="email" autocomplete="username" placeholder="nome@esempio.it" required>
            </span>
          </label>
          <label class="auth-field">
            <span class="auth-field__label">Password</span>
            <span class="auth-field__box">
              <span class="auth-field__ico">${ICONS.lock}</span>
              <input type="password" name="password" autocomplete="current-password" placeholder="••••••••" required>
              <button type="button" class="auth-field__eye" data-action="toggle-pw" aria-label="Mostra password">${ICONS.eye}</button>
            </span>
          </label>
          <p class="auth-card__error" role="alert" hidden></p>
          <button class="auth-btn" type="submit"><span class="auth-btn__text">Entra</span><span class="auth-btn__ico">${ICONS.arrow}</span></button>
          <p class="auth-card__foot">ZEFIRO Digital Studio · accesso riservato</p>`}
      </form>
    </div>`;
  document.body.appendChild(gate);
  document.documentElement.classList.add('is-locked');
  hideSplash();
  if (setup) return;

  const form = gate.querySelector('form');
  const err = gate.querySelector('.auth-card__error');
  const btn = gate.querySelector('button[type="submit"]');
  const btnText = btn.querySelector('.auth-btn__text');
  const btnIco = btn.querySelector('.auth-btn__ico');
  const eye = gate.querySelector('[data-action="toggle-pw"]');
  eye.addEventListener('click', () => {
    const show = form.password.type === 'password';
    form.password.type = show ? 'text' : 'password';
    eye.innerHTML = show ? ICONS.eyeOff : ICONS.eye;
    eye.setAttribute('aria-label', show ? 'Nascondi password' : 'Mostra password');
    form.password.focus();
  });
  const fail = (msg) => {
    err.textContent = msg; err.hidden = false;
    form.classList.remove('is-shaking', 'is-error'); void form.offsetWidth; form.classList.add('is-shaking', 'is-error');
    setTimeout(() => form.classList.remove('is-error'), 1600);
  };
  mountLoginVideo(gate);
  // telefono: quando si apre la tastiera il campo resta visibile
  const small = window.matchMedia('(max-width: 900px)');
  form.addEventListener('focusin', (e) => {
    if (!small.matches || !e.target.matches('input')) return;
    setTimeout(() => e.target.closest('.auth-field')?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }), 320);
  });
  if (!small.matches) form.email.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!form.email.value || !form.password.value) { fail('Inserisci email e password.'); return; }
    btn.disabled = true; btn.classList.add('is-loading'); btnText.textContent = 'Accesso…';
    try {
      const s = await signIn(form.email.value, form.password.value);
      btn.classList.remove('is-loading'); btn.classList.add('is-done');
      gate.classList.add('is-success');
      btnText.textContent = 'Eccoci!'; btnIco.innerHTML = ICONS.check;
      await new Promise((r) => setTimeout(r, 650));
      gate.classList.add('is-leaving');
      document.documentElement.classList.remove('is-locked');
      onDone(s);
      setTimeout(() => gate.remove(), 650);
    } catch (ex) {
      btn.disabled = false; btn.classList.remove('is-loading'); btnText.textContent = 'Entra';
      form.password.value = ''; form.password.focus();
      fail(ex.message);
    }
  });
}
