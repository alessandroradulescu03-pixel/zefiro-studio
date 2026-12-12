/**
 * Sezione "Allegati" dentro le finestre di modifica (formDialog → extra).
 *
 *   formDialog({ …, extra: attachmentsSection({ table: 'tasks', id: task?.id }) })
 *
 * - elemento già salvato: i file si caricano subito
 * - elemento nuovo: i file restano in attesa e si caricano dopo il salvataggio
 */

import { html, render } from '../utils/dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { confirmDialog } from './modal.js';
import { listFiles, uploadFile, downloadFile, deleteFile, signedUrl, MAX_FILE_MB } from '../core/storage.js';

/** File che il browser sa mostrare da solo: si aprono in una nuova scheda. Gli altri si scaricano. */
const PREVIEW = /^(image\/|video\/|audio\/|application\/pdf|text\/plain)/;

export function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

const fileIcon = (type) => (type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'film' : type === 'application/pdf' ? 'file-text' : 'paperclip');

/**
 * Apre (foto, video, PDF) o scarica il file con un link temporaneo di Supabase:
 * niente attesa del download completo, i video partono subito.
 * La scheda nuova si apre SUBITO al clic (altrimenti Safari e iPhone la bloccano)
 * e riceve l'indirizzo appena il link è pronto.
 */
export async function openFile(path, name, type = '') {
  const preview = PREVIEW.test(type);
  const tab = preview ? window.open('', '_blank') : null;
  if (tab) {
    try { tab.document.title = name; tab.document.body.style.cssText = 'margin:0;background:#0b1630;color:#a9bad5;font:15px system-ui;display:grid;place-items:center;height:100vh'; tab.document.body.textContent = `Apertura di ${name}…`; } catch { /* scheda già su un altro sito */ }
  }
  try {
    const url = await signedUrl(path, { download: preview ? '' : name });
    if (tab) { tab.location.replace(url); return; }
    const a = document.createElement('a');
    a.href = url;
    if (preview) a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    tab?.close();
    throw err;
  }
}

export function attachmentsSection({ table, id = null }) {
  return (slot) => {
    const state = { files: [], queued: [], loading: Boolean(id), busy: 0, error: '', thumbs: new Map() };
    let disposed = false;

    const draw = () => {
      if (disposed) return;
      const items = [
        ...state.files.map((f) => ({ ...f, kind: 'saved' })),
        ...state.queued.map((f, i) => ({ name: f.name, size: f.size, type: f.type, kind: 'queued', i })),
      ];
      render(slot, html`
        <section class="attach" data-drop>
          <div class="attach__head">
            <span class="field__label">${icon('paperclip', 'icon--sm')} Allegati ${items.length ? html`<span class="crm-count">${items.length}</span>` : ''}</span>
            <label class="btn btn--sm attach__add">
              <input type="file" multiple data-role="pick" class="sr-only">
              ${icon('upload', 'icon--sm')}<span>${state.busy ? 'Caricamento…' : 'Aggiungi file'}</span>
            </label>
          </div>
          ${state.error ? html`<p class="attach__error">${state.error}</p>` : ''}
          ${state.loading ? html`<p class="field__hint">Caricamento allegati…</p>` : items.length ? html`
            <ul class="attach__list">
              ${items.map((f) => html`
                <li class="attach__item ${f.kind === 'queued' ? 'is-queued' : ''}">
                  ${state.thumbs.get(f.path)
                    ? html`<img class="attach__thumb" src="${state.thumbs.get(f.path)}" alt="">`
                    : html`<span class="attach__icon">${icon(fileIcon(f.type || ''), 'icon--sm')}</span>`}
                  ${f.kind === 'saved'
                    ? html`<button type="button" class="attach__name" data-att="open" data-path="${f.path}">${f.name}</button>`
                    : html`<span class="attach__name">${f.name}</span>`}
                  <span class="attach__meta">${f.kind === 'queued' ? 'si carica al salvataggio' : formatSize(f.size)}</span>
                  <button type="button" class="icon-btn" data-att="${f.kind === 'queued' ? 'unqueue' : 'delete'}"
                    data-path="${f.path || ''}" data-i="${f.i ?? ''}" aria-label="Rimuovi ${f.name}">${icon('trash', 'icon--sm')}</button>
                </li>`)}
            </ul>` : html`<p class="attach__empty">Trascina qui i file o usa “Aggiungi file” · foto, PDF, documenti fino a ${MAX_FILE_MB} MB</p>`}
        </section>`);
    };

    const loadThumbs = async () => {
      const imgs = state.files.filter((f) => f.type.startsWith('image/') && f.size < 6 * 1024 * 1024 && !state.thumbs.has(f.path)).slice(0, 12);
      for (const f of imgs) {
        try {
          const blob = await downloadFile(f.path);
          if (disposed) return;
          state.thumbs.set(f.path, URL.createObjectURL(blob));
          draw();
        } catch { /* niente anteprima */ }
      }
    };

    const load = async () => {
      if (!id) return;
      try {
        state.files = await listFiles(table, id);
        state.error = '';
      } catch (err) {
        state.error = err.message;
      }
      state.loading = false;
      draw();
      loadThumbs();
    };

    const uploadAll = async (rowId, files) => {
      state.busy += 1; draw();
      let ok = 0;
      for (const file of files) {
        try { await uploadFile(table, rowId, file); ok += 1; } catch (err) { toast.error(err.message); }
      }
      state.busy -= 1;
      return ok;
    };

    const add = async (fileList) => {
      const files = [...fileList].filter((f) => f.size > 0);
      if (!files.length) return;
      const tooBig = files.filter((f) => f.size > MAX_FILE_MB * 1024 * 1024);
      tooBig.forEach((f) => toast.error(`"${f.name}" è troppo grande (massimo ${MAX_FILE_MB} MB).`));
      const good = files.filter((f) => !tooBig.includes(f));
      if (!good.length) return;
      if (!id) { state.queued.push(...good); draw(); return; }
      const ok = await uploadAll(id, good);
      if (ok) toast.success(ok === 1 ? 'Allegato caricato.' : `${ok} allegati caricati.`);
      await load();
    };

    const onChange = (event) => {
      if (event.target.matches('[data-role="pick"]')) { add(event.target.files); event.target.value = ''; }
    };
    const onClick = async (event) => {
      const btn = event.target.closest('[data-att]');
      if (!btn) return;
      const { att, path, i } = btn.dataset;
      if (att === 'unqueue') { state.queued.splice(Number(i), 1); draw(); return; }
      const file = state.files.find((f) => f.path === path);
      if (!file) return;
      if (att === 'open') {
        try { await openFile(file.path, file.name, file.type); } catch (err) { toast.error(err.message); }
      } else if (att === 'delete') {
        const ok = await confirmDialog({ title: `Eliminare "${file.name}"?`, message: 'Il file verrà eliminato definitivamente.', confirmLabel: 'Elimina', danger: true });
        if (!ok) return;
        try { await deleteFile(file.path); toast.success('Allegato eliminato.'); await load(); } catch (err) { toast.error(err.message); }
      }
    };
    const onDrag = (event) => {
      const zone = event.target.closest?.('[data-drop]');
      if (!zone) return;
      event.preventDefault();
      zone.classList.toggle('is-drag', event.type === 'dragover');
      if (event.type === 'drop') add(event.dataTransfer?.files || []);
    };

    slot.addEventListener('change', onChange);
    slot.addEventListener('click', onClick);
    ['dragover', 'dragleave', 'drop'].forEach((t) => slot.addEventListener(t, onDrag));

    draw();
    load();

    return {
      /** Dopo il salvataggio: carica i file in attesa. Non lancia errori (il record è già salvato). */
      async commit(saved) {
        if (!state.queued.length || !saved?.id) return;
        const ok = await uploadAll(saved.id, state.queued);
        if (ok) toast.success(ok === 1 ? 'Allegato caricato.' : `${ok} allegati caricati.`);
        state.queued = [];
      },
      dispose() {
        disposed = true;
        state.thumbs.forEach((url) => URL.revokeObjectURL(url));
      },
    };
  };
}
