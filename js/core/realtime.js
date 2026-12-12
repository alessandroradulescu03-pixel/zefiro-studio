/**
 * Aggiornamento in tempo reale tra dispositivi (Supabase Realtime, senza librerie).
 * ------------------------------------------------------------------------
 * Quando qualcosa cambia nel database (dal telefono, dal computer, da un'altra scheda)
 * Supabase lo avvisa su un WebSocket: qui lo giriamo alle viste con lo stesso
 * avviso usato per le modifiche locali (onDataChange), così si ricaricano da sole.
 *
 * Serve che le tabelle siano nella pubblicazione "supabase_realtime":
 * vedi supabase/realtime-schema.sql (da eseguire una volta nel SQL Editor).
 * La Row Level Security vale anche qui: arrivano solo le righe che l'utente può leggere.
 *
 * Se il collegamento cade (telefono in tasca, rete che va e viene) si ricollega da solo
 * e, al ritorno, fa ricaricare la vista per recuperare quello che si è perso.
 */

import { AUTH } from '../config/auth.js';
import { getAccessToken } from './auth.js';
import { notifyRemoteChange } from './api.js';

const TOPIC = 'realtime:zefiro-dati';
const HEARTBEAT_MS = 25000;
const TOKEN_REFRESH_MS = 10 * 60 * 1000;
const HIDDEN_RESYNC_MS = 30000; // tornando sull'app dopo almeno 30 secondi si ricarica comunque

let socket = null;
let ref = 0;
let heartbeat = null;
let tokenTimer = null;
let retryTimer = null;
let retryDelay = 1000;
let joined = false;
let started = false;
let hiddenAt = 0;
let lostConnection = false;

const nextRef = () => String(++ref);
const send = (msg) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg)); };

function socketUrl() {
  const base = AUTH.url.replace(/\/+$/, '').replace(/^http/, 'ws');
  return `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(AUTH.key)}&vsn=1.0.0`;
}

async function join() {
  const token = await getAccessToken();
  if (!token) return;
  const r = nextRef();
  send({
    topic: TOPIC, event: 'phx_join', ref: r, join_ref: r,
    payload: {
      config: { broadcast: { self: false, ack: false }, presence: { key: '' }, postgres_changes: [{ event: '*', schema: 'public' }], private: false },
      access_token: token,
    },
  });
}

/** Il token dura un'ora: glielo rinnoviamo prima che scada, altrimenti Supabase chiude il canale. */
async function refreshToken() {
  const token = await getAccessToken();
  if (token && joined) send({ topic: TOPIC, event: 'access_token', payload: { access_token: token }, ref: nextRef() });
}

function onMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw.data); } catch { return; }
  if (msg.topic !== TOPIC) return;

  if (msg.event === 'phx_reply' && msg.payload?.status === 'ok' && !joined) {
    joined = true;
    retryDelay = 1000;
    // se eravamo scollegati, nel frattempo può essere cambiato qualcosa
    if (lostConnection) { lostConnection = false; notifyRemoteChange('*', 'sync', null); }
    return;
  }
  if (msg.event === 'phx_reply' && msg.payload?.status === 'error') {
    console.warn('[realtime] canale rifiutato', msg.payload?.response);
    return;
  }
  if (msg.event === 'system' && msg.payload?.status === 'error') {
    console.warn('[realtime]', msg.payload?.message);
    return;
  }
  if (msg.event === 'postgres_changes') {
    const d = msg.payload?.data;
    if (!d?.table) return;
    const type = String(d.type || '').toLowerCase(); // insert | update | delete
    const id = d.record?.id ?? d.old_record?.id ?? null;
    notifyRemoteChange(d.table, type, id);
  }
  if (msg.event === 'phx_close' || msg.event === 'phx_error') reconnect();
}

function cleanup() {
  clearInterval(heartbeat); heartbeat = null;
  clearInterval(tokenTimer); tokenTimer = null;
  joined = false;
  if (socket) {
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    try { socket.close(); } catch { /* già chiuso */ }
    socket = null;
  }
}

function connect() {
  if (!started || !navigator.onLine) return;
  cleanup();
  try { socket = new WebSocket(socketUrl()); } catch (err) { console.warn('[realtime]', err); reconnect(); return; }
  socket.onopen = () => {
    join();
    heartbeat = setInterval(() => send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: nextRef() }), HEARTBEAT_MS);
    tokenTimer = setInterval(refreshToken, TOKEN_REFRESH_MS);
  };
  socket.onmessage = onMessage;
  socket.onclose = () => reconnect();
  socket.onerror = () => { /* segue sempre onclose */ };
}

function reconnect() {
  if (!started) return;
  lostConnection = true;
  cleanup();
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30000);
}

/** Da chiamare una volta, dopo l'accesso. */
export function startRealtime() {
  if (started || !('WebSocket' in window)) return;
  started = true;
  connect();

  window.addEventListener('online', () => { retryDelay = 1000; connect(); });
  window.addEventListener('offline', () => { lostConnection = true; cleanup(); });

  // Sul telefono, con l'app in sottofondo, il collegamento viene spesso chiuso:
  // al ritorno si ricollega e, se è passato un po', ricarica la vista.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (!socket || socket.readyState > WebSocket.OPEN || !joined) { retryDelay = 1000; connect(); }
    if (away > HIDDEN_RESYNC_MS) notifyRemoteChange('*', 'sync', null);
  });
}

export function stopRealtime() {
  started = false;
  clearTimeout(retryTimer);
  cleanup();
}
