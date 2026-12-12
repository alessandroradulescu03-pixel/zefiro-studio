/**
 * Allegati su Supabase Storage (bucket privato "allegati"), senza librerie.
 * ------------------------------------------------------------------------
 * Percorso di ogni file:  <id utente>/<tabella>/<id elemento>/<data>-<nome file>
 * Le regole del bucket (supabase/storage-schema.sql) fanno vedere a ogni
 * utente SOLO la propria cartella.
 *
 *   const files = await listFiles('tasks', task.id);
 *   await uploadFile('tasks', task.id, file);
 *   const blob = await downloadFile(files[0].path);
 *   await deleteFile(files[0].path);
 */

import { AUTH } from '../config/auth.js';
import { getAccessToken, currentUserId } from './auth.js';

export const BUCKET = 'allegati';
export const MAX_FILE_MB = 25;

const base = () => AUTH.url.replace(/\/+$/, '') + '/storage/v1';
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');

async function call(method, url, { body, headers = {} } = {}) {
  const token = await getAccessToken();
  if (!token) throw new Error('Sessione scaduta: effettua di nuovo l\'accesso.');
  let res;
  try {
    res = await fetch(url, { method, body, headers: { apikey: AUTH.key, Authorization: `Bearer ${token}`, ...headers } });
  } catch {
    throw new Error('Sei offline: gli allegati richiedono la connessione.');
  }
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    console.error('[storage]', method, url, res.status, info);
    const msg = `${info.error || ''} ${info.message || ''}`;
    if (/bucket not found/i.test(msg)) throw new Error('Allegati non ancora attivi: esegui supabase/storage-schema.sql su Supabase.');
    if (res.status === 413 || /too large|maximum allowed size/i.test(msg)) throw new Error(`File troppo grande (massimo ${MAX_FILE_MB} MB).`);
    if (/already exists|duplicate/i.test(msg)) throw new Error('Esiste già un file con questo nome.');
    if (res.status === 403 || /row-level security|unauthorized/i.test(msg)) throw new Error('Operazione non consentita sugli allegati.');
    throw new Error('Operazione sugli allegati non riuscita. Riprova.');
  }
  return res;
}

const folder = (table, id) => {
  const uid = currentUserId();
  if (!uid) throw new Error('Sessione non valida: esci e rientra.');
  return `${uid}/${table}/${id}`;
};

/** Nome sicuro per lo storage (niente accenti, spazi o simboli strani). */
function safeName(name) {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : '';
  const stem = (dot > 0 ? name.slice(0, dot) : name)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 80) || 'file';
  return ext ? `${stem}.${ext}` : stem;
}

/** Nome da mostrare (senza la data davanti). */
export const displayName = (storedName) => storedName.replace(/^\d{8}-\d{6}-/, '');

/** Elenco dei file di un elemento: [{ name, path, size, type, createdAt }]. */
export async function listFiles(table, id) {
  const prefix = `${folder(table, id)}/`;
  const res = await call('POST', `${base()}/object/list/${BUCKET}`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix, limit: 200, offset: 0, sortBy: { column: 'created_at', order: 'asc' } }),
  });
  const rows = await res.json();
  return rows
    .filter((r) => r.id && r.name && r.name !== '.emptyFolderPlaceholder')
    .map((r) => ({
      name: displayName(r.name),
      path: prefix + r.name,
      size: r.metadata?.size ?? 0,
      type: r.metadata?.mimetype || '',
      createdAt: r.created_at,
    }));
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export async function uploadFile(table, id, file) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`"${file.name}" è troppo grande (massimo ${MAX_FILE_MB} MB).`);
  const path = `${folder(table, id)}/${stamp()}-${safeName(file.name)}`;
  await call('POST', `${base()}/object/${BUCKET}/${enc(path)}`, {
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false', 'cache-control': '3600' },
  });
  return path;
}

/**
 * Link temporaneo (firmato) per aprire un file senza scaricarlo tutto prima:
 * i video partono subito e si caricano mentre li guardi, le foto e i PDF si aprono nel browser.
 * Il link scade dopo `expiresIn` secondi. Con `download` il browser lo salva invece di aprirlo.
 */
export async function signedUrl(path, { expiresIn = 3600, download = '' } = {}) {
  const res = await call('POST', `${base()}/object/sign/${BUCKET}/${enc(path)}`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn }),
  });
  const { signedURL, signedUrl: alt } = await res.json();
  const rel = signedURL || alt;
  if (!rel) throw new Error('Impossibile aprire il file. Riprova.');
  const url = new URL(rel.startsWith('http') ? rel : `${base()}${rel.startsWith('/') ? '' : '/'}${rel}`);
  if (download) url.searchParams.set('download', download);
  return url.toString();
}

export async function downloadFile(path) {
  const res = await call('GET', `${base()}/object/authenticated/${BUCKET}/${enc(path)}`);
  return res.blob();
}

export async function deleteFile(path) {
  await call('DELETE', `${base()}/object/${BUCKET}`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [path] }),
  });
}

/** Elimina tutti gli allegati di un elemento (quando l'elemento viene eliminato). */
export async function deleteAllFiles(table, id) {
  const files = await listFiles(table, id);
  if (!files.length) return;
  await call('DELETE', `${base()}/object/${BUCKET}`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: files.map((f) => f.path) }),
  });
}
