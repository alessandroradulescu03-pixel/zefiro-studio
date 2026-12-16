/**
 * Finestra con modulo (crea / modifica), nello stile delle modali esistenti.
 *
 * const saved = await formDialog({
 *   title: 'Nuovo cliente',
 *   fields: [{ name: 'name', label: 'Nome', required: true }, …],
 *   values: { name: '' },
 *   onSubmit: async (values) => insert('clients', values),   // se lancia un errore la finestra resta aperta
 *   extra: (slot) => ({ commit: async (saved) => {…} }),     // sezione aggiuntiva (es. allegati), non deve lanciare errori
 * });
 * Restituisce il risultato di onSubmit, oppure null se annullato.
 *
 * Tipi di campo: text, email, tel, url, textarea, select, date, datetime, number, checkbox.
 * Opzioni extra:
 *   select   + searchable: true  → tendina con ricerca (per elenchi lunghi: clienti, progetti…)
 *   select   + onPick(value, api, option) → reagisce alla scelta (api.set(nome, valore, nota))
 *   textarea + bullets: true     → ogni "a capo" crea un nuovo punto elenco
 * Pulsante in più nel piede (es. "Chiudi" = segna come fatta):
 *   secondary: { label, icon, values: { status: 'fatto' } } → salva il modulo con questi valori in più
 */

import { html } from '../utils/dom.js';
import { dismissOverlay } from '../utils/motion.js';
import { icon } from './icons.js';
import { closeFx } from './close-fx.js';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [href]';
const BULLET = '• ';
let seq = 0;

/* ---- conversioni tra valori del database e campi del modulo ---- */
const pad = (n) => String(n).padStart(2, '0');
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fieldValue(f, v) {
  if (f.type === 'datetime') return toLocalInput(v);
  if (v === null || v === undefined) return '';
  return String(v);
}
function readValue(f, el) {
  if (f.type === 'checkbox') return el.checked;
  let raw = el.value.trim();
  if (f.bullets) raw = cleanBullets(raw);
  if (f.type === 'number') return raw === '' ? null : Number(raw.replace(',', '.'));
  if (f.type === 'date') return raw || null;
  if (f.type === 'datetime') return raw ? new Date(raw).toISOString() : null;
  if (f.type === 'select' && f.nullable) return raw || null;
  return raw;
}

/** Toglie i punti elenco rimasti vuoti. */
function cleanBullets(text) {
  return text.split('\n').filter((line) => line.trim() !== '•').join('\n').trim();
}

/** Testo semplificato per la ricerca (minuscole, senza accenti). */
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function control(f, id, value) {
  const common = { id, name: f.name };
  if (f.type === 'textarea') {
    return html`<textarea class="textarea ${f.bullets ? 'textarea--bullets' : ''}" id="${common.id}" name="${common.name}" rows="${f.rows || 4}"
      maxlength="${f.maxLength || 10000}" placeholder="${f.placeholder || ''}" ${f.required ? 'required' : ''}>${value}</textarea>`;
  }
  if (f.type === 'select' && f.searchable) {
    const current = (f.options || []).find((o) => String(o.value) === value);
    return html`
      <div class="combo" data-combo="${f.name}">
        <input type="hidden" name="${common.name}" value="${current ? value : ''}">
        <span class="combo__icon">${icon('search', 'icon--sm')}</span>
        <input class="input combo__input" id="${common.id}" type="text" value="${current?.label || ''}"
          placeholder="${f.placeholder || 'Cerca o scegli…'}" autocomplete="off" autocapitalize="off" spellcheck="false"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${common.id}-list">
        <button type="button" class="combo__clear" data-combo-clear aria-label="Svuota" ${current ? '' : 'hidden'}>${icon('x', 'icon--sm')}</button>
        <ul class="combo__list" id="${common.id}-list" role="listbox" hidden></ul>
      </div>`;
  }
  if (f.type === 'select') {
    return html`<select class="select" id="${common.id}" name="${common.name}" ${f.required ? 'required' : ''}>
      ${f.nullable ? html`<option value="">${f.emptyLabel || '— Nessuno —'}</option>` : ''}
      ${(f.options || []).map((o) => html`<option value="${o.value}" ${String(o.value) === value ? 'selected' : ''}>${o.label}</option>`)}
    </select>`;
  }
  if (f.type === 'checkbox') {
    return html`<label class="check"><input type="checkbox" id="${common.id}" name="${common.name}" ${value === 'true' ? 'checked' : ''}><span>${f.checkLabel || f.label}</span></label>`;
  }
  const type = { datetime: 'datetime-local', number: 'number' }[f.type] || f.type || 'text';
  return html`<input class="input" id="${common.id}" name="${common.name}" type="${type}" value="${value}"
    ${f.required ? 'required' : ''} maxlength="${type === 'number' || type.startsWith('date') ? '' : (f.maxLength || 200)}"
    ${f.min !== undefined ? html`min="${f.min}"` : ''} ${f.step ? html`step="${f.step}"` : ''}
    placeholder="${f.placeholder || ''}" autocomplete="${f.autocomplete || 'off'}" ${f.inputmode ? html`inputmode="${f.inputmode}"` : ''}>`;
}

/* ---------------- Elenco puntato automatico ---------------- */

function setupBullets(ta) {
  const caretToEnd = () => { const n = ta.value.length; ta.setSelectionRange(n, n); };

  // Campo vuoto: si parte già con il primo punto
  ta.addEventListener('focus', () => {
    if (!ta.value.trim()) { ta.value = BULLET; requestAnimationFrame(caretToEnd); }
  });
  ta.addEventListener('blur', () => { if (ta.value.trim() === '•') ta.value = ''; });

  // Si lavora DOPO l'inserimento dell'a capo: funziona anche con le tastiere di iPhone e Android
  ta.addEventListener('input', (event) => {
    if (ta.selectionStart !== ta.selectionEnd) return;
    const type = event.inputType || '';
    const pos = ta.selectionStart;
    const isBreak = type === 'insertLineBreak' || type === 'insertParagraph'
      || (type.startsWith('insert') && type !== 'insertFromPaste' && ta.value[pos - 1] === '\n');
    if (!isBreak) return;

    const before = ta.value.slice(0, pos - 1);             // testo prima dell'a capo appena inserito
    const lineStart = before.lastIndexOf('\n') + 1;
    const prevLine = before.slice(lineStart);

    if (prevLine.trim() === '•') {
      // Punto vuoto + Invio = fine elenco: tolgo il punto vuoto e l'a capo
      ta.setRangeText('', lineStart, pos, 'end');
    } else {
      ta.setRangeText(BULLET, pos, pos, 'end');
    }
  });
}

/* ---------------- Tendina con ricerca ---------------- */

function setupCombo(root, f, onChange) {
  const hidden = root.querySelector('input[type="hidden"]');
  const input = root.querySelector('.combo__input');
  const listEl = root.querySelector('.combo__list');
  const clearBtn = root.querySelector('[data-combo-clear]');
  const options = f.options || [];
  let shown = [];
  let active = -1;

  const selected = () => options.find((o) => String(o.value) === hidden.value) || null;

  const draw = (query) => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    shown = options.filter((o) => {
      const text = norm(`${o.label} ${o.hint || ''}`);
      return words.every((w) => text.includes(w));
    });
    const rows = [];
    if (f.nullable && !words.length) rows.push(html`<li class="combo__opt combo__opt--empty" role="option" data-i="-1">${f.emptyLabel || '— Nessuno —'}</li>`);
    shown.slice(0, 80).forEach((o, i) => rows.push(html`
      <li class="combo__opt ${String(o.value) === hidden.value ? 'is-selected' : ''}" role="option" data-i="${i}"
        aria-selected="${String(String(o.value) === hidden.value)}">
        <span class="combo__label">${o.label}</span>${o.hint ? html`<span class="combo__hint">${o.hint}</span>` : ''}
      </li>`));
    if (!rows.length) rows.push(html`<li class="combo__none">Nessun risultato per “${query}”</li>`);
    listEl.innerHTML = String(html`${rows}`);
    active = -1;
  };

  const open = (query = '') => {
    draw(query);
    listEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    root.classList.add('is-open');
  };
  const close = () => {
    listEl.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    root.classList.remove('is-open');
  };

  const set = (value, { silent = false } = {}) => {
    const opt = options.find((o) => String(o.value) === String(value ?? '')) || null;
    hidden.value = opt ? String(opt.value) : '';
    input.value = opt?.label || '';
    clearBtn.hidden = !opt;
    if (!silent) onChange(hidden.value || null, opt);
  };

  const pick = (i) => {
    set(i === -1 ? '' : shown[i]?.value ?? '');
    close();
  };

  const highlight = (i) => {
    const items = [...listEl.querySelectorAll('.combo__opt')];
    if (!items.length) return;
    active = (i + items.length) % items.length;
    items.forEach((el, idx) => el.classList.toggle('is-active', idx === active));
    items[active].scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('focus', () => { input.select(); open(''); });
  input.addEventListener('click', () => { if (listEl.hidden) open(''); });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); if (listEl.hidden) open(''); highlight(active + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(active - 1); }
    else if (event.key === 'Enter') {
      if (listEl.hidden) return;
      event.preventDefault();
      const items = [...listEl.querySelectorAll('.combo__opt')];
      const el = items[active >= 0 ? active : 0];
      if (el) pick(Number(el.dataset.i));
    } else if (event.key === 'Escape' && !listEl.hidden) {
      event.preventDefault(); close(); input.value = selected()?.label || '';
    }
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (root.contains(document.activeElement)) return;
      close();
      if (!input.value.trim()) { if (hidden.value) set(''); }   // testo cancellato = nessuna scelta
      else input.value = selected()?.label || '';             // testo a metà = torna alla scelta attuale
    }, 150);
  });
  // pointerdown annullato: il campo non perde il focus mentre si tocca la lista (mouse e dito)
  listEl.addEventListener('pointerdown', (event) => event.preventDefault());
  listEl.addEventListener('click', (event) => {
    const li = event.target.closest('.combo__opt');
    if (li) pick(Number(li.dataset.i));
  });
  clearBtn.addEventListener('click', () => { set(''); input.focus(); });

  return { set };
}

export function formDialog({ title, subtitle = '', submitLabel = 'Salva', fields, values = {}, onSubmit, extra = null, secondary = null }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const previouslyFocused = document.activeElement;
    const uid = `fd${++seq}`;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = String(html`
      <form class="modal modal--form" role="dialog" aria-modal="true" aria-labelledby="${uid}-title" novalidate>
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="${uid}-title">${title}</h2>
            ${subtitle ? html`<p class="modal__text">${subtitle}</p>` : ''}
          </div>
          <button type="button" class="icon-btn" data-action="cancel" aria-label="Chiudi">${icon('x', 'icon--sm')}</button>
        </div>
        <div class="modal__scroll">
          <div class="form-grid">
            ${fields.map((f) => {
              const id = `${uid}-${f.name}`;
              return html`
                <div class="field ${f.full || f.type === 'textarea' ? 'field--full' : ''}">
                  ${f.type === 'checkbox' ? '' : html`<label class="field__label" for="${id}">${f.label}${f.required ? html` <span class="req" aria-hidden="true">*</span>` : ''}</label>`}
                  ${control(f, id, f.type === 'checkbox' ? String(Boolean(values[f.name])) : fieldValue(f, values[f.name] ?? f.default))}
                  <p class="field__hint" data-hint="${f.name}" ${f.hint ? '' : 'hidden'}>${f.hint || ''}</p>
                </div>`;
            })}
          </div>
          <div data-slot="extra"></div>
          <p class="form-error" role="alert" hidden></p>
        </div>
        <div class="modal__foot">
          ${secondary ? html`<button type="button" class="btn modal__secondary" data-action="secondary">
            <span class="modal__secondary-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" pathLength="1"/></svg></span>
            <span class="modal__secondary-label">${secondary.label}</span></button>` : ''}
          <button type="button" class="btn btn--ghost" data-action="cancel">Annulla</button>
          <button type="submit" class="btn btn--primary">${icon('check', 'icon--sm')}<span>${submitLabel}</span></button>
        </div>
      </form>
    `);

    const form = backdrop.querySelector('form');
    const errorEl = form.querySelector('.form-error');
    const submitBtn = form.querySelector('[type="submit"]');
    const secondaryBtn = form.querySelector('[data-action="secondary"]');
    let busy = false;
    let viaSecondary = false;   // il salvataggio è partito da "Chiudi"?

    /* --- api per i collegamenti tra campi (es. progetto → cliente) --- */
    const combos = {};
    const api = {
      get: (name) => form.elements[name]?.value ?? '',
      set: (name, value, note = '') => {
        if (combos[name]) combos[name].set(value, { silent: true });
        else if (form.elements[name]) form.elements[name].value = value ?? '';
        const hint = form.querySelector(`[data-hint="${name}"]`);
        if (hint && note) {
          hint.textContent = note;
          hint.hidden = false;
          hint.classList.remove('field__hint--flash');
          void hint.offsetWidth; // riavvia l'animazione
          hint.classList.add('field__hint--flash');
        }
      },
    };

    fields.forEach((f) => {
      if (f.type === 'select' && f.searchable) {
        const box = form.querySelector(`[data-combo="${f.name}"]`);
        combos[f.name] = setupCombo(box, f, (value, opt) => f.onPick?.(value, api, opt));
      } else if (f.type === 'select' && f.onPick) {
        const el = form.elements[f.name];
        el.addEventListener('change', () => f.onPick(el.value || null, api, (f.options || []).find((o) => String(o.value) === el.value)));
      }
      if (f.type === 'textarea' && f.bullets) setupBullets(form.elements[f.name]);
    });

    const extraCtl = extra ? extra(form.querySelector('[data-slot="extra"]')) : null;

    const close = (result) => {
      document.removeEventListener('keydown', onKey, true);
      keepLocked.disconnect();
      extraCtl?.dispose?.();
      dismissOverlay(backdrop); // esce con un'animazione (js/utils/motion.js)
      document.body.style.overflow = '';
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
      resolve(result);
    };

    function onKey(event) {
      if (backdrop.nextElementSibling) return; // c'è una finestra aperta sopra (es. conferma eliminazione allegato)
      if (event.key === 'Escape' && !busy) {
        if (event.target.closest?.('.combo.is-open')) return; // prima si chiude la tendina
        event.preventDefault(); close(null); return;
      }
      if (event.key === 'Tab') {
        const items = [...form.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }

    let override = null;   // valori in più del pulsante secondario
    form.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="cancel"]') && !busy) close(null);
      if (event.target.closest('[data-action="secondary"]') && !busy) {
        override = secondary.values || {};
        viaSecondary = true;
        form.requestSubmit();
      }
    });
    backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop && !busy) close(null); });
    // chiusa la finestra di conferma sopra, la pagina sotto deve restare bloccata
    const keepLocked = new MutationObserver(() => { if (!backdrop.nextElementSibling) document.body.style.overflow = 'hidden'; });
    keepLocked.observe(root, { childList: true });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      errorEl.hidden = true;
      form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));

      // validazione del browser (campi obbligatori, email, numeri…)
      const invalid = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
      if (invalid) {
        invalid.setAttribute('aria-invalid', 'true');
        const label = fields.find((f) => f.name === invalid.name)?.label || 'Un campo';
        errorEl.textContent = invalid.validity.valueMissing ? `${label}: campo obbligatorio.` : `${label}: valore non valido.`;
        errorEl.hidden = false;
        invalid.focus();
        override = null;
        viaSecondary = false;
        return;
      }

      const out = {};
      fields.forEach((f) => { out[f.name] = readValue(f, form.elements[f.name]); });
      if (override) { Object.assign(out, override); override = null; }

      const closing = viaSecondary;
      viaSecondary = false;
      busy = true;
      submitBtn.disabled = true;
      if (closing) { secondaryBtn?.classList.add('is-busy'); secondaryBtn?.setAttribute('aria-busy', 'true'); }
      try {
        const result = onSubmit ? await onSubmit(out) : out;
        // la sezione extra (allegati) gestisce da sola i propri errori: il record è già salvato
        if (extraCtl?.commit) await extraCtl.commit(result ?? out);
        // "Chiudi": prima di sparire la finestra festeggia la chiusura (js/components/close-fx.js)
        if (closing) {
          const first = fields.find((f) => !f.type || f.type === 'text');
          await closeFx({ modal: form, button: secondaryBtn, title: first ? out[first.name] : '' });
        }
        busy = false;
        close(result ?? out);
      } catch (err) {
        busy = false;
        submitBtn.disabled = false;
        secondaryBtn?.classList.remove('is-busy'); secondaryBtn?.removeAttribute('aria-busy');
        errorEl.textContent = err?.message || 'Salvataggio non riuscito.';
        errorEl.hidden = false;
      }
    });

    document.addEventListener('keydown', onKey, true);
    root.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    // Su telefono niente focus automatico: aprirebbe subito la tastiera
    if (!window.matchMedia('(pointer: coarse)').matches) {
      form.querySelector('input:not([type="checkbox"]):not([type="hidden"]), select, textarea')?.focus();
    }
  });
}
