/**
 * Accesso ai dati del CRM su Supabase (API REST di PostgREST), senza librerie.
 * ------------------------------------------------------------------------
 * Ogni chiamata porta il token dell'utente collegato: è la Row Level Security
 * del database a decidere cosa si può leggere e scrivere.
 *
 *   const clienti = await list('clients', { select: '*', order: 'name.asc', status: 'eq.attivo' });
 *   const c = await insert('clients', { name: 'Rossi Srl' });
 *   await update('clients', c.id, { phone: '035…' });
 *   await remove('clients', c.id);
 */

import { AUTH } from '../config/auth.js';
import { getAccessToken, sessionExpired, OFFLINE_CACHE } from './auth.js';

const rest = () => AUTH.url.replace(/\/+$/, '') + '/rest/v1';

/* ---------------- Notifica modifiche ---------------- */

const bus = new EventTarget();

/** Avvisa a ogni scrittura (la dashboard e le liste si aggiornano da sole). */
export function onDataChange(fn) {
  const handler = (event) => fn(event.detail);
  bus.addEventListener('change', handler);
  return () => bus.removeEventListener('change', handler);
}
const emit = (table, type, id) => {
  memory.clear(); // i dati cambiati: le prossime letture vanno a prenderli freschi
  if (id) recentLocal.set(`${table}:${id}`, Date.now());
  bus.dispatchEvent(new CustomEvent('change', { detail: { table, type, id } }));
};

/* ---- Modifiche arrivate da altri dispositivi (js/core/realtime.js) ----
 * Le nostre stesse scritture tornano indietro anche dal tempo reale: quelle
 * appena fatte qui si ignorano (le viste si sono già aggiornate).
 * Più avvisi ravvicinati diventano un solo ricaricamento.
 */
const recentLocal = new Map();
const LOCAL_ECHO_MS = 4000;
const pending = new Map();
let flushTimer = null;

export function notifyRemoteChange(table, type, id) {
  const now = Date.now();
  recentLocal.forEach((t, k) => { if (now - t > LOCAL_ECHO_MS) recentLocal.delete(k); });
  if (id && recentLocal.has(`${table}:${id}`)) return; // è una modifica fatta da questo dispositivo
  if (table === 'activity_log' && type === 'insert') return; // la cronologia segue sempre un'altra modifica: basta quella
  memory.clear();
  pending.set(table, { table, type, id, remote: true });
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    const changes = [...pending.values()];
    pending.clear();
    // "*" = rientro dopo una disconnessione: non sappiamo cosa è cambiato, si ridisegna la pagina aperta
    if (changes.some((c) => c.table === '*')) { window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
    // un avviso per tabella: ogni vista ricarica solo se le interessa
    changes.forEach((c) => bus.dispatchEvent(new CustomEvent('change', { detail: c })));
  }, 350);
}

/* ---------------- Copia offline delle letture ----------------
 * Ogni lettura riuscita viene salvata nel browser (Cache Storage).
 * Senza rete si mostrano gli ultimi dati visti; le modifiche invece
 * richiedono la connessione. La copia si cancella all'uscita.
 */

let offline = false;
/** Avvisa quando si passa da dati in tempo reale a copia offline e viceversa. */
function setOffline(value) {
  if (offline === value) return;
  offline = value;
  window.dispatchEvent(new CustomEvent('zefiro:connection', { detail: { offline } }));
}
export const isShowingOfflineCopy = () => offline;

async function saveCopy(url, text, headers) {
  try {
    if (!('caches' in window)) return;
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.put(url.toString(), new Response(text, {
      headers: { 'content-type': 'application/json', 'content-range': headers.get('content-range') || '', 'x-saved-at': new Date().toISOString() },
    }));
  } catch { /* spazio pieno o navigazione privata: pazienza */ }
}

async function readCopy(url) {
  try {
    if (!('caches' in window)) return null;
    const cache = await caches.open(OFFLINE_CACHE);
    const res = await cache.match(url.toString());
    return res ? { text: await res.text(), headers: res.headers } : null;
  } catch { return null; }
}

/* ---------------- Letture veloci ----------------
 * 1. Memoria: una lettura identica fatta da meno di FRESH_MS si riusa subito, senza rete
 *    (cambiare sezione e tornare indietro è istantaneo). Ogni modifica svuota la memoria.
 * 2. Copia sul dispositivo: la prima volta che apri una sezione dopo aver aperto l'app si mostra
 *    SUBITO l'ultima copia salvata e intanto si chiedono i dati freschi; se sono diversi,
 *    la sezione si ridisegna da sola (avviso "refresh").
 */
const FRESH_MS = 30_000;
const COPY_MAX_AGE_MS = 7 * 24 * 3600_000; // copie più vecchie di una settimana: meglio aspettare la rete
const memory = new Map(); // url → { text, range, at }
const refreshing = new Set();
const freshTables = new Set();
let freshTimer = null;

const tableOf = (url) => decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
const asResult = (text, range) => ({ data: text ? JSON.parse(text) : null, headers: new Headers({ 'content-range': range || '' }) });

/** Dati freschi arrivati in sottofondo e diversi dalla copia: le sezioni aperte si ridisegnano. */
function announceFresh(table) {
  freshTables.add(table);
  clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    const tables = [...freshTables];
    freshTables.clear();
    tables.forEach((t) => bus.dispatchEvent(new CustomEvent('change', { detail: { table: t, type: 'refresh', id: null } })));
  }, 250);
}

/* ---------------- Errori leggibili ---------------- */

export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function translate(status, body) {
  const code = body?.code || '';
  const msg = `${body?.message || ''} ${body?.details || ''}`;
  if (code === '23503') {
    return /is still referenced/i.test(msg)
      ? 'Non si può eliminare: ci sono altri elementi collegati (es. progetti di questo cliente). Archivialo invece di eliminarlo.'
      : 'L\'elemento collegato non esiste più. Ricarica la pagina e riprova.';
  }
  if (code === '23514') return 'Uno dei valori non è valido: controlla i campi del modulo.';
  if (code === '23505') return 'Esiste già un elemento identico.';
  if (code === '22P02' || code === '22007' || code === '22008') return 'Un campo contiene un valore nel formato sbagliato (es. una data).';
  if (code === '42501' || /row-level security/i.test(msg)) return 'Operazione non consentita per il tuo utente.';
  if (code === 'PGRST205' || code === '42P01') return 'Il database non è aggiornato: manca una tabella. Esegui supabase/crm-schema.sql.';
  if (status === 404) return 'Elemento non trovato: potrebbe essere stato eliminato.';
  if (status >= 500) return 'Il server di Supabase non risponde correttamente. Riprova tra poco.';
  return 'Operazione non riuscita. Riprova.';
}

/* ---------------- Richiesta base ---------------- */

/**
 * @param {string} method
 * @param {string} path  es. "clients"
 * @param {{ query?: Record<string,string>, body?: any, prefer?: string, retry?: boolean }} [opts]
 */
async function request(method, path, { query = {}, body, prefer, retry = true } = {}) {
  const token = await getAccessToken();
  if (!token) { sessionExpired(); throw new ApiError('Sessione scaduta: effettua di nuovo l\'accesso.', { status: 401 }); }

  const url = new URL(`${rest()}/${path}`);
  Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.append(k, v); });

  const headers = { apikey: AUTH.key, Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;

  if (method === 'GET' && retry) {
    const key = url.toString();
    const mem = memory.get(key);
    if (mem && Date.now() - mem.at < FRESH_MS) return asResult(mem.text, mem.range);
    // prima apertura: copia salvata subito, dati freschi in sottofondo
    if (!mem && !refreshing.has(key) && navigator.onLine) {
      const copy = await readCopy(url);
      const savedAt = Date.parse(copy?.headers.get('x-saved-at') || '');
      if (copy && Date.now() - savedAt < COPY_MAX_AGE_MS) {
        const range = copy.headers.get('content-range') || '';
        memory.set(key, { text: copy.text, range, at: 0 }); // "vecchia": la prossima lettura non la riusa come fresca
        refreshing.add(key);
        request(method, path, { query, prefer, retry: false })
          .then(() => {
            const now = memory.get(key);
            if (now && now.text !== copy.text) announceFresh(tableOf(key));
          })
          .catch(() => { /* offline o errore: resta la copia */ })
          .finally(() => refreshing.delete(key));
        return asResult(copy.text, range);
      }
    }
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    if (method === 'GET') {
      const copy = await readCopy(url);
      if (copy) {
        setOffline(true);
        return { data: copy.text ? JSON.parse(copy.text) : null, headers: copy.headers, fromCache: true };
      }
      setOffline(true);
      throw new ApiError('Sei offline e questi dati non sono ancora salvati sul dispositivo: aprili almeno una volta con la connessione.', { status: 0 });
    }
    throw new ApiError('Sei offline: le modifiche non sono state salvate. Riprova quando torna la connessione.', { status: 0 });
  }

  // token scaduto o revocato: un tentativo di rinnovo, poi si torna al login
  if (res.status === 401 && retry) {
    const fresh = await getAccessToken({ force: true });
    if (fresh) return request(method, path, { query, body, prefer, retry: false });
    sessionExpired();
  }

  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    console.error('[api]', method, path, res.status, data);
    throw new ApiError(translate(res.status, data), { status: res.status, code: data?.code, details: data });
  }
  setOffline(false);
  if (method === 'GET') {
    memory.set(url.toString(), { text, range: res.headers.get('content-range') || '', at: Date.now() });
    saveCopy(url, text, res.headers);
  }
  return { data, headers: res.headers };
}

/* ---------------- CRUD ---------------- */

/** Elenco con filtri PostgREST (es. { status: 'eq.attivo', order: 'name.asc' }). */
export async function list(table, query = {}) {
  const { data } = await request('GET', table, { query: { select: '*', ...query } });
  return Array.isArray(data) ? data : [];
}

/** Un singolo elemento per id, oppure null. */
export async function getOne(table, id, select = '*') {
  const rows = await list(table, { select, id: `eq.${id}`, limit: '1' });
  return rows[0] || null;
}

/** Numero di righe che rispettano i filtri. */
export async function count(table, query = {}) {
  const { headers } = await request('GET', table, { query: { select: 'id', limit: '1', ...query }, prefer: 'count=exact' });
  const range = headers.get('content-range') || '';
  const total = Number(range.split('/')[1]);
  return Number.isFinite(total) ? total : 0;
}

/** silent: true non avvisa le liste (usato per la timeline, che non deve far ricaricare tutto). */
export async function insert(table, row, { silent = false } = {}) {
  const { data } = await request('POST', table, { body: clean(row), prefer: 'return=representation' });
  const saved = Array.isArray(data) ? data[0] : data;
  if (!silent) emit(table, 'insert', saved?.id);
  return saved;
}

/** Inserisce più righe in una sola chiamata (es. importazione da CSV). */
export async function insertMany(table, rows) {
  if (!rows.length) return 0;
  await request('POST', table, { body: rows.map(clean), prefer: 'return=minimal' });
  emit(table, 'insert', null);
  return rows.length;
}

export async function update(table, id, patch) {
  const { data } = await request('PATCH', table, { query: { id: `eq.${id}` }, body: clean(patch), prefer: 'return=representation' });
  const saved = Array.isArray(data) ? data[0] : data;
  if (!saved) throw new ApiError('Elemento non trovato: potrebbe essere stato eliminato.', { status: 404 });
  emit(table, 'update', id);
  return saved;
}

export async function remove(table, id) {
  const { data } = await request('DELETE', table, { query: { id: `eq.${id}` }, prefer: 'return=representation' });
  if (Array.isArray(data) && !data.length) throw new ApiError('Elemento non trovato: potrebbe essere già stato eliminato.', { status: 404 });
  emit(table, 'delete', id);
}

/** Non si inviano mai campi gestiti dal database. */
function clean(row) {
  const out = { ...row };
  ['id', 'owner_id', 'created_at', 'updated_at'].forEach((k) => delete out[k]);
  Object.keys(out).forEach((k) => {
    if (out[k] !== null && typeof out[k] === 'object' && !Array.isArray(out[k])) delete out[k]; // relazioni incluse nelle letture
  });
  return out;
}

/**
 * Riga personale unica (es. user_settings, chiave owner_id):
 * la crea o aggiorna solo le colonne passate.
 */
export async function upsertMine(table, row) {
  const { data } = await request('POST', table, {
    query: { on_conflict: 'owner_id' },
    body: row, // qui gli oggetti sono colonne jsonb: niente clean()
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return Array.isArray(data) ? data[0] : data;
}
