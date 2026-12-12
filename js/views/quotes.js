/**
 * Preventivi (#/preventivi): elenco con riepilogo e filtri,
 * editor (#/preventivi/<id>, nuovo: #/preventivi/nuovo) con anteprima
 * del documento in tempo reale, salvataggio automatico e stampa / PDF.
 * Schema: supabase/quotes-schema.sql.
 */

import { html, render, on, raw, escapeHtml } from '../utils/dom.js';
import { hrefFor } from '../config/modules.js';
import { replaceSegments } from '../core/router.js';
import { list, getOne, insert, update, onDataChange } from '../core/api.js';
import { appState } from '../core/state.js';
import { QUOTE_STATUS, QUOTE_VAT, QUOTE_UNITS } from '../config/crm.js';
import { editProject, deleteRow } from '../services/crm-service.js';
import { logActivity } from '../services/activity-service.js';
import { emptyState } from '../components/empty-state.js';
import { openComposer } from '../components/contact.js';
import { toast } from '../components/toast.js';
import { icon, BRAND } from '../components/icons.js';
import { formatDate, formatNumber, daysFromToday } from '../utils/format.js';
import { badge, pageHead, button, toolbar, row, loadingList, errorBox, money } from './crm-ui.js';
import { mountIncassi } from './incassi-panel.js';
import { editIncasso } from '../services/incassi-service.js';

/* ======================= Calcoli ======================= */

/** Numero da testo italiano: "1.500,50" → 1500.5 */
export function num(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const s = String(value ?? '').replace(/[\s€]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const lineTotal = (it) => round2(num(it.qty) * num(it.price));
/** Numero per i campi di testo: 1500.5 → "1500,5" */
const inputNum = (n) => (n === null || n === undefined || n === '' ? '' : String(n).replace('.', ','));

export function totals(q) {
  const subtotal = round2((q.items || []).reduce((s, it) => s + lineTotal(it), 0));
  const discount = round2(subtotal * num(q.discount) / 100);
  const taxable = round2(subtotal - discount);
  const vat = round2(taxable * num(q.vat_rate) / 100);
  return { subtotal, discount, taxable, vat, total: round2(taxable + vat) };
}

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** Stato mostrato: un inviato con la validità passata è "scaduto". */
export const shownStatus = (q) => (q.status === 'inviato' && q.valid_until && daysFromToday(q.valid_until) < 0 ? 'scaduto' : q.status);

/** Prossimo numero dell'anno: 2026-001, 2026-002… */
export function nextNumber(numbers = []) {
  const year = new Date().getFullYear();
  const max = numbers.reduce((m, n) => {
    const hit = String(n || '').match(/^(\d{4})[-/](\d+)$/);
    return hit && Number(hit[1]) === year ? Math.max(m, Number(hit[2])) : m;
  }, 0);
  return `${year}-${String(max + 1).padStart(3, '0')}`;
}

const DEFAULT_TERMS = '50% all\'accettazione del preventivo, saldo alla consegna. Pagamento con bonifico bancario.';
const FORFETTARIO_NOTE = 'Operazione in franchigia da IVA ai sensi dell\'art. 1, commi 54-89, Legge n. 190/2014 (regime forfettario).';

const UNIT_ONE = { ore: 'ora', giorni: 'giorno', mesi: 'mese', anni: 'anno' };

const emptyItem = (description = '', unit = 'a corpo') => ({ description, details: '', qty: 1, unit, price: 0 });

/** Voci rapide: aggiungono la riga, il prezzo lo metti tu. */
const PRESETS = [
  { label: 'Sito vetrina', description: 'Sito web vetrina', details: 'Design su misura, responsive, fino a 5 pagine, modulo contatti' },
  { label: 'Landing page', description: 'Landing page', details: 'Pagina singola ottimizzata per la conversione' },
  { label: 'E-commerce', description: 'Negozio online', details: 'Catalogo prodotti, carrello e pagamenti' },
  { label: 'Restyling', description: 'Restyling del sito esistente', details: '' },
  { label: 'Dominio e hosting', description: 'Dominio e hosting', details: 'Registrazione dominio e spazio web', unit: 'anni' },
  { label: 'Manutenzione', description: 'Manutenzione e aggiornamenti', details: 'Aggiornamenti contenuti, backup e controlli di sicurezza', unit: 'mesi' },
  { label: 'SEO base', description: 'Ottimizzazione SEO di base', details: 'Meta tag, sitemap, Google Search Console e Google Business' },
  { label: 'Logo', description: 'Logo e identità visiva', details: 'Logo, palette colori e caratteri' },
];

/* ======================= Vista ======================= */

export default {
  mount(container, { segments }) {
    return segments[0] ? mountEditor(container, segments[0]) : mountList(container);
  },
};

/* ======================= Elenco ======================= */

const STATUS_FILTER = [
  { value: '', label: 'Tutti gli stati' },
  ...QUOTE_STATUS.map((o) => ({ value: o.value, label: o.label })),
];

function mountList(container) {
  const state = { q: '', status: '', rows: null, error: '' };

  render(container, html`
    <div class="view-enter">
      ${pageHead({
        eyebrow: 'Management',
        title: 'Preventivi',
        text: 'Crea, invia e segui i tuoi preventivi: dall\'offerta al progetto in un clic.',
        actions: html`<a class="btn btn--primary" href="${hrefFor('quotes', 'nuovo')}">${icon('plus', 'icon--sm')}<span>Nuovo preventivo</span></a>`,
      })}
      <div data-slot="incassi"></div>
      <h2 class="quote-section-title">${icon('file-text', 'icon--sm')}Preventivi</h2>
      <div data-slot="stats"></div>
      <div data-slot="toolbar"></div>
      <div class="card"><div class="card__body" data-slot="list"></div></div>
    </div>`);
  const slots = {
    stats: container.querySelector('[data-slot="stats"]'),
    toolbar: container.querySelector('[data-slot="toolbar"]'),
    list: container.querySelector('[data-slot="list"]'),
  };

  const sumOf = (rows) => rows.reduce((s, r) => s + num(r.total), 0);

  const drawStats = () => {
    const rows = state.rows || [];
    const by = (s) => rows.filter((r) => shownStatus(r) === s);
    const decided = by('accettato').length + by('rifiutato').length;
    const rate = decided ? Math.round((by('accettato').length / decided) * 100) : null;
    const cards = [
      { key: 'bozza', label: 'Bozze', icon: 'file-text', value: formatNumber(by('bozza').length), sub: 'da completare' },
      { key: 'inviato', label: 'In attesa di risposta', icon: 'clock', value: formatNumber(by('inviato').length), sub: money(sumOf(by('inviato'))) },
      { key: 'accettato', label: 'Accettati', icon: 'check', value: formatNumber(by('accettato').length), sub: money(sumOf(by('accettato'))) },
      { key: '', label: 'Tasso di accettazione', icon: 'target', value: rate === null ? '—' : `${rate}%`, sub: decided ? `su ${formatNumber(decided)} decisi` : 'nessuna risposta ancora' },
    ];
    render(slots.stats, html`
      <section class="stats quote-stats" aria-label="Riepilogo preventivi">
        ${cards.map((c) => html`
          <button type="button" class="stat ${c.key && state.status === c.key ? 'is-active' : ''}" data-action="stat" data-status="${c.key}">
            <div class="stat__top"><span class="stat__icon">${icon(c.icon)}</span></div>
            <div>
              <div class="stat__value">${state.rows ? c.value : html`<span class="skeleton" style="display:block"></span>`}</div>
              <div class="stat__label">${c.label}</div>
              ${state.rows ? html`<div class="quote-stats__sub">${c.sub}</div>` : ''}
            </div>
          </button>`)}
      </section>`);
  };

  const drawToolbar = () => render(slots.toolbar, toolbar({
    search: state.q,
    placeholder: 'Cerca per numero, oggetto o cliente…',
    filters: [{ name: 'status', label: 'Stato', options: STATUS_FILTER, value: state.status }],
  }));

  const visible = () => {
    const q = state.q.toLowerCase();
    return (state.rows || []).filter((r) => {
      if (state.status && shownStatus(r) !== state.status) return false;
      if (!q) return true;
      return [r.number, r.title, r.client?.name, r.recipient].some((v) => (v || '').toLowerCase().includes(q));
    });
  };

  const validity = (r) => {
    if (!r.valid_until || !['inviato', 'bozza'].includes(r.status)) return '';
    const days = daysFromToday(r.valid_until);
    if (days < 0) return `scaduto il ${formatDate(r.valid_until)}`;
    if (days === 0) return 'valido fino a oggi';
    return `valido ancora ${days} ${days === 1 ? 'giorno' : 'giorni'}`;
  };

  const drawList = () => {
    if (state.error) return render(slots.list, errorBox(state.error));
    if (!state.rows) return render(slots.list, loadingList());
    const rows = visible();
    if (!rows.length) {
      return render(slots.list, emptyState(state.rows.length
        ? { icon: 'search', title: 'Nessun preventivo trovato', text: 'Prova a cambiare la ricerca o il filtro.', compact: true }
        : {
          icon: 'file-text', title: 'Ancora nessun preventivo',
          text: 'Crea il primo: scegli il cliente, aggiungi le voci e scarica il PDF pronto da inviare.',
          actions: [{ label: 'Nuovo preventivo', href: hrefFor('quotes', 'nuovo'), primary: true, icon: 'plus' }],
        }));
    }
    render(slots.list, html`<ul class="crm-list quote-list">${rows.map((r) => row({
      href: hrefFor('quotes', r.id),
      title: html`<span class="quote-list__num">${r.number}</span> ${r.title || 'Senza oggetto'}`,
      meta: [r.client?.name || r.recipient.split('\n')[0] || 'Nessun destinatario', `del ${formatDate(r.issue_date)}`, validity(r)].filter(Boolean).join(' · '),
      aside: html`
        <span class="quote-list__total">${money(num(r.total))}</span>
        ${badge(QUOTE_STATUS, shownStatus(r))}
        <button type="button" class="icon-btn" data-action="duplicate" data-id="${r.id}" aria-label="Duplica ${r.number}" title="Duplica">${icon('copy', 'icon--sm')}</button>
        <button type="button" class="icon-btn" data-action="delete" data-id="${r.id}" aria-label="Elimina ${r.number}" title="Elimina">${icon('trash', 'icon--sm')}</button>`,
      muted: r.status === 'rifiutato',
    }))}</ul>`);
  };

  const draw = () => { drawStats(); drawList(); };

  const load = async () => {
    state.error = '';
    try {
      state.rows = await list('quotes', { select: '*,client:clients(id,name)', order: 'issue_date.desc,number.desc', limit: '1000' });
    } catch (err) {
      state.error = ['PGRST205', '42P01'].includes(err.code)
        ? 'La tabella dei preventivi non esiste ancora: esegui supabase/quotes-schema.sql in Supabase.'
        : err.message;
    }
    drawToolbar();
    draw();
  };

  const find = (id) => state.rows?.find((r) => r.id === id);
  const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };

  const offs = [
    on(container, 'click', '[data-action="reload"]', load),
    on(container, 'click', '[data-action="duplicate"]', act(async (_e, el) => {
      const copy = await duplicateQuote(find(el.dataset.id));
      toast.success(`Creato il preventivo ${copy.number}.`, { action: { label: 'Apri', onClick: () => { location.hash = hrefFor('quotes', copy.id); } } });
    })),
    on(container, 'click', '[data-action="delete"]', act((_e, el) => { const r = find(el.dataset.id); return deleteRow('quotes', r, `${r.number}${r.title ? ` · ${r.title}` : ''}`); })),
    on(container, 'click', '[data-action="stat"]', (_e, el) => {
      const s = el.dataset.status;
      if (!s) return;
      state.status = state.status === s ? '' : s;
      drawToolbar();
      draw();
    }),
    on(container, 'input', '[data-role="search"]', (_e, el) => { state.q = el.value.trim(); drawList(); }),
    on(container, 'change', '[data-role="filter"]', (_e, el) => { state[el.dataset.name] = el.value; draw(); }),
    onDataChange((d) => { if (['quotes', 'clients'].includes(d.table)) load(); }),
  ];

  const offIncassi = mountIncassi(container.querySelector('[data-slot="incassi"]'));
  draw();
  load();
  return () => { offs.forEach((off) => off()); offIncassi(); };
}

/** Copia come nuova bozza, con numero e date di oggi. */
async function duplicateQuote(q) {
  const numbers = (await list('quotes', { select: 'number', limit: '5000' })).map((r) => r.number);
  const days = q.valid_until && q.issue_date ? Math.max(0, daysFromToday(q.valid_until) - daysFromToday(q.issue_date)) : 30;
  const copy = await insert('quotes', {
    number: nextNumber(numbers),
    title: q.title,
    client_id: q.client_id,
    recipient: q.recipient,
    status: 'bozza',
    issue_date: today(),
    valid_until: addDays(today(), days || 30),
    items: q.items,
    discount: q.discount,
    vat_rate: q.vat_rate,
    total: q.total,
    intro: q.intro,
    payment_terms: q.payment_terms,
    notes: q.notes,
  });
  logActivity({ entityType: 'quote', entityId: copy.id, action: 'created', title: `${copy.number} · ${copy.title || 'Preventivo'}` }).catch(() => {});
  return copy;
}

/* ======================= Editor ======================= */

const STEPS = [
  { value: 'bozza', label: 'Bozza', icon: 'file-text' },
  { value: 'inviato', label: 'Inviato', icon: 'arrow-up-right' },
  { value: 'accettato', label: 'Accettato', icon: 'check' },
  { value: 'rifiutato', label: 'Rifiutato', icon: 'x' },
];

function mountEditor(container, id) {
  const isNew = id === 'nuovo';
  const state = {
    q: null,
    clients: [],
    error: '',
    tab: 'edit',          // su telefono: 'edit' | 'preview'
    save: 'saved',        // 'saved' | 'dirty' | 'saving' | 'error'
    saving: null,         // promessa del salvataggio in corso
    again: false,         // modifiche arrivate durante il salvataggio
    timer: null,
  };
  let alive = true;

  render(container, html`<div class="view-enter"><div class="card"><div class="card__body">${loadingList()}</div></div></div>`);

  const client = () => state.clients.find((c) => c.id === state.q?.client_id) || null;
  const label = (q = state.q) => `${q.number}${q.title ? ` · ${q.title}` : ''}`;

  /* ---------- disegno ---------- */

  const saveLabel = () => ({
    saved: [state.q?.id ? 'Salvato' : 'Non ancora salvato', state.q?.id ? 'check' : 'info'],
    dirty: ['Modifiche in corso…', 'clock'],
    saving: ['Salvataggio…', 'clock'],
    error: ['Non salvato — riprova', 'alert-triangle'],
  })[state.save];

  const drawSaveState = () => {
    const el = container.querySelector('[data-slot="save"]');
    if (!el) return;
    const [text, ic] = saveLabel();
    el.className = `qe-save qe-save--${state.save}`;
    render(el, html`${icon(ic, 'icon--sm')}<span>${text}</span>`);
  };

  const drawStatus = () => {
    const el = container.querySelector('[data-slot="status"]');
    if (!el) return;
    const q = state.q;
    const shown = shownStatus(q);
    const expired = shown === 'scaduto';
    render(el, html`
      <div class="qe-steps" role="group" aria-label="Stato del preventivo">
        ${STEPS.map((s) => html`
          <button type="button" class="qe-step qe-step--${s.value} ${q.status === s.value ? 'is-active' : ''}" data-action="status" data-status="${s.value}" aria-pressed="${String(q.status === s.value)}">
            ${icon(s.icon, 'icon--sm')}<span>${s.label}</span>
          </button>`)}
      </div>
      ${expired ? html`<p class="qe-callout qe-callout--warning">${icon('alert-triangle', 'icon--sm')}<span>La validità è scaduta il ${formatDate(q.valid_until)}. Allungala qui sotto o segna com'è andata.</span></p>` : ''}
      ${q.status === 'accettato' ? html`
        <div class="qe-callout qe-callout--success">
          ${icon('sparkles', 'icon--sm')}
          <span>${q.project_id ? 'Preventivo accettato: il progetto è già stato creato.' : 'Preventivo accettato! 🎉 Crea il progetto con cliente e importo già compilati.'}</span>
          ${q.project_id
            ? html`<a class="btn btn--sm" href="${hrefFor('projects', q.project_id)}">${icon('folder', 'icon--sm')}<span>Apri progetto</span></a>`
            : html`<button type="button" class="btn btn--sm btn--primary" data-action="project">${icon('rocket', 'icon--sm')}<span>Crea progetto</span></button>`}
          <button type="button" class="btn btn--sm" data-action="incasso">${icon('plus', 'icon--sm')}<span>Registra incasso</span></button>
        </div>` : ''}
      ${q.status === 'bozza' && q.id ? html`<p class="qe-callout">${icon('info', 'icon--sm')}<span>Quando l'hai mandato al cliente, segnalo come <strong>Inviato</strong>: la scadenza della validità comparirà in dashboard.</span></p>` : ''}`);
  };

  const itemRow = (it, i, count) => html`
    <li class="qe-item" data-index="${i}">
      <div class="qe-item__head">
        <span class="qe-item__n">${i + 1}</span>
        <input class="input qe-item__desc" type="text" data-item="description" value="${it.description}" placeholder="Descrizione della voce" maxlength="200" aria-label="Descrizione voce ${i + 1}">
        <div class="qe-item__tools">
          <button type="button" class="icon-btn" data-action="item-up" ${i === 0 ? 'disabled' : ''} aria-label="Sposta su" title="Sposta su"><span class="qe-rot-up">${icon('chevron-right', 'icon--sm')}</span></button>
          <button type="button" class="icon-btn" data-action="item-down" ${i === count - 1 ? 'disabled' : ''} aria-label="Sposta giù" title="Sposta giù"><span class="qe-rot-down">${icon('chevron-right', 'icon--sm')}</span></button>
          <button type="button" class="icon-btn qe-item__del" data-action="item-remove" aria-label="Rimuovi voce" title="Rimuovi">${icon('trash', 'icon--sm')}</button>
        </div>
      </div>
      <textarea class="textarea qe-item__details" data-item="details" rows="2" maxlength="1000" placeholder="Dettagli (facoltativi): cosa comprende, tempi…" aria-label="Dettagli voce ${i + 1}">${it.details}</textarea>
      <div class="qe-item__nums">
        <label class="qe-mini"><span>Quantità</span>
          <input class="input" type="text" inputmode="decimal" data-item="qty" value="${inputNum(it.qty)}"></label>
        <label class="qe-mini"><span>Unità</span>
          <select class="select" data-item="unit">${QUOTE_UNITS.map((u) => html`<option value="${u}" ${u === it.unit ? 'selected' : ''}>${u}</option>`)}</select></label>
        <label class="qe-mini"><span>Prezzo (€)</span>
          <input class="input" type="text" inputmode="decimal" data-item="price" value="${inputNum(it.price)}" placeholder="0,00"></label>
        <div class="qe-mini qe-mini--total"><span>Importo</span><strong data-line-total>${money(lineTotal(it))}</strong></div>
      </div>
    </li>`;

  const drawItems = () => {
    const el = container.querySelector('[data-slot="items"]');
    const items = state.q.items;
    render(el, items.length
      ? html`<ol class="qe-items">${items.map((it, i) => itemRow(it, i, items.length))}</ol>`
      : html`<div class="qe-items-empty">${icon('file-text')}<p>Nessuna voce. Aggiungine una o parti da una voce rapida qui sotto.</p></div>`);
  };

  const drawTotals = () => {
    const t = totals(state.q);
    const el = container.querySelector('[data-slot="totals"]');
    if (!el) return;
    render(el, html`
      <dl class="qe-sum">
        <div><dt>Subtotale</dt><dd>${money(t.subtotal)}</dd></div>
        ${t.discount ? html`<div><dt>Sconto ${formatNumber(num(state.q.discount))}%</dt><dd>− ${money(t.discount)}</dd></div>` : ''}
        <div><dt>Imponibile</dt><dd>${money(t.taxable)}</dd></div>
        <div><dt>${num(state.q.vat_rate) ? `IVA ${formatNumber(num(state.q.vat_rate))}%` : 'IVA'}</dt><dd>${num(state.q.vat_rate) ? money(t.vat) : 'non applicata'}</dd></div>
        <div class="qe-sum__total"><dt>Totale</dt><dd>${money(t.total)}</dd></div>
      </dl>`);
    const big = container.querySelector('[data-slot="head-total"]');
    if (big) big.textContent = money(t.total);
  };

  const drawRecipient = () => {
    const el = container.querySelector('[data-slot="recipient"]');
    if (!el) return;
    const c = client();
    render(el, c
      ? html`<div class="qe-client-card">
          <span class="qe-client-card__avatar">${icon('building', 'icon--sm')}</span>
          <div><strong>${c.name}</strong><span>${[c.contact_name, c.email, c.phone].filter(Boolean).join(' · ') || 'Nessun contatto in scheda'}</span></div>
          <a class="icon-btn" href="${hrefFor('clients', c.id)}" title="Apri scheda cliente" aria-label="Apri scheda cliente">${icon('arrow-up-right', 'icon--sm')}</a>
        </div>`
      : html`<div class="field field--full">
          <label class="field__label" for="qe-recipient">Destinatario</label>
          <textarea class="textarea" id="qe-recipient" data-field="recipient" rows="3" maxlength="1000" placeholder="Nome / ragione sociale&#10;Indirizzo, città&#10;P. IVA">${state.q.recipient}</textarea>
          <span class="field__hint">Per chi non è ancora in Clienti. Prima riga = nome.</span>
        </div>`);
  };

  const drawPreview = () => {
    const el = container.querySelector('[data-slot="preview"]');
    if (el) render(el, quoteDocument(state.q, client(), appState.get().studio));
  };

  const drawHeadTitle = () => {
    const el = container.querySelector('[data-slot="head-title"]');
    if (el) el.textContent = state.q.title || 'Nuovo preventivo';
    const n = container.querySelector('[data-slot="head-number"]');
    if (n) n.textContent = state.q.number;
    document.title = `Preventivo ${state.q.number} · ZEFIRO Studio Manager`;
  };

  const drawEditor = () => {
    const q = state.q;
    render(container, html`
      <div class="view-enter quote-editor" data-tab="${state.tab}">
        <header class="qe-head">
          <a class="qe-back" href="${hrefFor('quotes')}">${icon('chevrons-left', 'icon--sm')}<span>Preventivi</span></a>
          <div class="qe-head__row">
            <div class="qe-head__main">
              <p class="page-head__eyebrow">Preventivo <span data-slot="head-number">${q.number}</span></p>
              <h2 class="page-head__title qe-head__title" data-slot="head-title">${q.title || 'Nuovo preventivo'}</h2>
            </div>
            <div class="qe-head__side">
              <div class="qe-head__total"><span>Totale</span><strong data-slot="head-total">${money(totals(q).total)}</strong></div>
              <div class="qe-head__actions">
                <span data-slot="save" class="qe-save" role="status" aria-live="polite"></span>
                ${q.id ? html`
                  <button type="button" class="icon-btn" data-action="duplicate" title="Duplica" aria-label="Duplica preventivo">${icon('copy', 'icon--sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete" title="Elimina" aria-label="Elimina preventivo">${icon('trash', 'icon--sm')}</button>` : ''}
                <button type="button" class="btn" data-action="send-client" title="Scrivi al cliente con WhatsApp o email">${icon('message', 'icon--sm')}<span>Invia al cliente</span></button>
                <button type="button" class="btn btn--primary" data-action="print">${icon('download', 'icon--sm')}<span>Stampa / PDF</span></button>
              </div>
            </div>
          </div>
          <div data-slot="status" class="qe-status"></div>
        </header>

        <div class="qe-tabs" role="tablist" aria-label="Vista">
          <button type="button" role="tab" class="qe-tab" data-action="tab" data-tab="edit" aria-selected="${String(state.tab === 'edit')}">${icon('sliders', 'icon--sm')}<span>Modifica</span></button>
          <button type="button" role="tab" class="qe-tab" data-action="tab" data-tab="preview" aria-selected="${String(state.tab === 'preview')}">${icon('file-text', 'icon--sm')}<span>Anteprima</span></button>
        </div>

        <div class="qe-grid">
          <div class="qe-form">
            <section class="card qe-card">
              <div class="card__head"><h3 class="card__title">${icon('users')}Cliente e dettagli</h3></div>
              <div class="card__body form-grid">
                <div class="field field--full">
                  <label class="field__label" for="qe-client">Cliente</label>
                  <select class="select" id="qe-client" data-field="client_id">
                    <option value="">— Destinatario libero (non ancora cliente) —</option>
                    ${state.clients.map((c) => html`<option value="${c.id}" ${c.id === q.client_id ? 'selected' : ''}>${c.name}${c.status === 'archiviato' ? ' (archiviato)' : ''}</option>`)}
                  </select>
                </div>
                <div class="field--full" data-slot="recipient"></div>
                <div class="field field--full">
                  <label class="field__label" for="qe-title">Oggetto</label>
                  <input class="input" id="qe-title" type="text" data-field="title" value="${q.title}" maxlength="200" placeholder="Es. Realizzazione sito web aziendale">
                </div>
                <div class="field">
                  <label class="field__label" for="qe-number">Numero</label>
                  <input class="input" id="qe-number" type="text" data-field="number" value="${q.number}" maxlength="30" required data-no-caps>
                </div>
                <div class="field">
                  <label class="field__label" for="qe-issue">Data</label>
                  <input class="input" id="qe-issue" type="date" data-field="issue_date" value="${q.issue_date}">
                </div>
                <div class="field field--full">
                  <label class="field__label" for="qe-valid">Valido fino al</label>
                  <div class="qe-valid">
                    <input class="input" id="qe-valid" type="date" data-field="valid_until" value="${q.valid_until || ''}">
                    <div class="qe-chips" aria-label="Validità rapida">
                      ${[15, 30, 60].map((d) => html`<button type="button" class="qe-chip" data-action="valid" data-days="${d}">${d} giorni</button>`)}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section class="card qe-card">
              <div class="card__head">
                <h3 class="card__title">${icon('check-square')}Voci</h3>
                ${button('item-add', 'Aggiungi voce', { small: true })}
              </div>
              <div class="card__body">
                <div data-slot="items"></div>
                <div class="qe-presets">
                  <span class="qe-presets__label">${icon('sparkles', 'icon--sm')}Voci rapide</span>
                  ${PRESETS.map((p, i) => html`<button type="button" class="qe-chip" data-action="preset" data-index="${i}">${icon('plus', 'icon--sm')}${p.label}</button>`)}
                </div>
              </div>
            </section>

            <section class="card qe-card">
              <div class="card__head"><h3 class="card__title">${icon('target')}Sconto e IVA</h3></div>
              <div class="card__body qe-money">
                <div class="form-grid">
                  <div class="field">
                    <label class="field__label" for="qe-discount">Sconto (%)</label>
                    <input class="input" id="qe-discount" type="text" inputmode="decimal" data-field="discount" value="${num(q.discount) ? inputNum(q.discount) : ''}" placeholder="0">
                  </div>
                  <div class="field">
                    <label class="field__label" for="qe-vat">IVA</label>
                    <select class="select" id="qe-vat" data-field="vat_rate">
                      ${QUOTE_VAT.map((o) => html`<option value="${o.value}" ${num(o.value) === num(q.vat_rate) ? 'selected' : ''}>${o.label}</option>`)}
                    </select>
                  </div>
                </div>
                <div data-slot="totals"></div>
              </div>
            </section>

            <section class="card qe-card">
              <div class="card__head"><h3 class="card__title">${icon('note')}Testi e condizioni</h3></div>
              <div class="card__body form-grid">
                <div class="field field--full">
                  <label class="field__label" for="qe-intro">Introduzione</label>
                  <textarea class="textarea" id="qe-intro" data-field="intro" rows="3" maxlength="5000" placeholder="Es. Grazie per averci contattato! Ecco la nostra proposta per il vostro nuovo sito.">${q.intro}</textarea>
                </div>
                <div class="field field--full">
                  <label class="field__label" for="qe-terms">Condizioni di pagamento</label>
                  <textarea class="textarea" id="qe-terms" data-field="payment_terms" rows="2" maxlength="2000">${q.payment_terms}</textarea>
                </div>
                <div class="field field--full">
                  <label class="field__label" for="qe-notes">Note</label>
                  <textarea class="textarea" id="qe-notes" data-field="notes" rows="3" maxlength="10000" placeholder="Tempi di consegna, cosa è escluso, revisioni comprese…">${q.notes}</textarea>
                </div>
              </div>
            </section>
          </div>

          <aside class="qe-preview" aria-label="Anteprima del documento">
            <div class="qe-preview__bar">
              <span>${icon('file-text', 'icon--sm')}Anteprima</span>
              <span class="qe-preview__hint">Così lo vedrà il cliente</span>
            </div>
            <div class="qe-preview__paper" data-slot="preview"></div>
          </aside>
        </div>
      </div>`);
    drawSaveState();
    drawStatus();
    drawRecipient();
    drawItems();
    drawTotals();
    drawPreview();
  };

  /* ---------- salvataggio automatico ---------- */

  const payload = () => {
    const q = state.q;
    return {
      number: q.number.trim(),
      title: q.title.trim(),
      client_id: q.client_id || null,
      recipient: q.client_id ? '' : q.recipient,
      status: q.status,
      issue_date: q.issue_date || today(),
      valid_until: q.valid_until || null,
      items: q.items.map((it) => ({
        description: it.description.trim(), details: it.details.trim(), qty: num(it.qty), unit: it.unit, price: round2(num(it.price)),
      })),
      discount: Math.min(100, Math.max(0, num(q.discount))),
      vat_rate: num(q.vat_rate),
      total: totals(q).total,
      intro: q.intro,
      payment_terms: q.payment_terms,
      notes: q.notes,
      sent_at: q.sent_at || null,
      decided_at: q.decided_at || null,
      project_id: q.project_id || null,
    };
  };

  /** Una bozza nuova si salva solo quando c'è qualcosa dentro. */
  const worthSaving = () => state.q.id || state.q.title.trim() || state.q.client_id || state.q.recipient.trim()
    || state.q.items.some((it) => it.description.trim() || num(it.price));

  const save = async () => {
    clearTimeout(state.timer);
    if (state.saving) { state.again = true; return state.saving; }
    if (!worthSaving()) return null;
    if (!state.q.number.trim()) { state.save = 'error'; drawSaveState(); toast.error('Il numero del preventivo non può essere vuoto.'); return null; }
    state.save = 'saving';
    drawSaveState();
    state.saving = (async () => {
      try {
        const data = payload();
        if (state.q.id) {
          await update('quotes', state.q.id, data);
        } else {
          const saved = await insert('quotes', data);
          state.q.id = saved.id;
          state.q.created_at = saved.created_at;
          if (alive) {
            replaceSegments('quotes', saved.id);
            // ora esistono duplica ed elimina: ridisegno l'intestazione
            const actions = container.querySelector('.qe-head__actions');
            if (actions && !actions.querySelector('[data-action="delete"]')) {
              actions.querySelector('[data-action="print"]').insertAdjacentHTML('beforebegin', String(html`
                <button type="button" class="icon-btn" data-action="duplicate" title="Duplica" aria-label="Duplica preventivo">${icon('copy', 'icon--sm')}</button>
                <button type="button" class="icon-btn" data-action="delete" title="Elimina" aria-label="Elimina preventivo">${icon('trash', 'icon--sm')}</button>`));
            }
          }
          logActivity({ entityType: 'quote', entityId: saved.id, action: 'created', title: label() }).catch(() => {});
        }
        state.save = state.again ? 'dirty' : 'saved';
      } catch (err) {
        state.save = 'error';
        toast.error(err.code === '23505' ? `Il numero ${state.q.number} è già usato da un altro preventivo.` : err.message);
      } finally {
        state.saving = null;
        if (alive) { drawSaveState(); if (state.q.status === 'bozza') drawStatus(); }
      }
      if (state.again) { state.again = false; return save(); }
      return state.q;
    })();
    return state.saving;
  };

  const changed = ({ preview = true, totalsToo = false } = {}) => {
    if (state.save !== 'saving') state.save = 'dirty';
    drawSaveState();
    if (totalsToo) drawTotals();
    if (preview) drawPreview();
    clearTimeout(state.timer);
    state.timer = setTimeout(save, 900);
  };

  const setStatus = async (status) => {
    const q = state.q;
    if (q.status === status) return;
    if (!worthSaving()) { toast.info('Prima scegli il cliente o aggiungi una voce.'); return; }
    const before = q.status;
    q.status = status;
    if (status === 'inviato') q.sent_at = q.sent_at || new Date().toISOString();
    if (status === 'bozza') q.sent_at = null;
    q.decided_at = ['accettato', 'rifiutato'].includes(status) ? new Date().toISOString() : null;
    if (status === 'inviato' && !q.valid_until) q.valid_until = addDays(today(), 30);
    drawStatus();
    const valid = container.querySelector('[data-field="valid_until"]');
    if (valid) valid.value = q.valid_until || '';
    drawPreview();
    const saved = await save();
    if (!saved) { q.status = before; drawStatus(); return; }
    const action = status === 'accettato' ? 'completed' : 'updated';
    logActivity({ entityType: 'quote', entityId: q.id, action, title: `${label()} — ${QUOTE_STATUS.find((o) => o.value === status).label.toLowerCase()}` }).catch(() => {});
    if (status === 'inviato') toast.success('Segnato come inviato. In bocca al lupo! 🤞');
    if (status === 'accettato') toast.success(`${q.number} accettato! 🎉`);
  };

  const createProject = async () => {
    const q = state.q;
    await save();
    const c = client();
    const project = await editProject(null, {
      name: q.title || (c ? `Progetto ${c.name}` : `Progetto ${q.number}`),
      client_id: q.client_id || null,
      amount: totals(q).taxable,
      start_date: today(),
      description: [`Dal preventivo ${q.number}`, ...q.items.filter((it) => it.description.trim()).map((it) => `• ${it.description.trim()}`)].join('\n'),
    });
    if (!project) return;
    q.project_id = project.id;
    await save();
    drawStatus();
  };

  /* ---------- stampa / PDF ---------- */

  const print = async () => {
    if (state.save !== 'saved') await save();
    const root = document.createElement('div');
    root.id = 'print-root';
    root.innerHTML = String(quoteDocument(state.q, client(), appState.get().studio));
    document.body.appendChild(root);
    document.body.classList.add('is-printing-quote');
    const title = document.title;
    const who = client()?.name || state.q.recipient.split('\n')[0] || '';
    document.title = `Preventivo ${state.q.number}${who ? ` - ${who}` : ''}`.replace(/[\\/:*?"<>|]/g, '-');
    const done = () => {
      root.remove();
      document.body.classList.remove('is-printing-quote');
      document.title = title;
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    // aspetta che il logo sia caricato prima di aprire la stampa
    const img = root.querySelector('img');
    if (img && !img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 1500); });
    window.print();
  };

  /* ---------- eventi ---------- */

  const itemIndex = (el) => Number(el.closest('[data-index]').dataset.index);
  const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };

  const offs = [
    on(container, 'input', '[data-field]', (_e, el) => {
      const f = el.dataset.field;
      if (['client_id', 'vat_rate'].includes(f)) return; // gestiti da "change"
      state.q[f] = el.value;
      if (f === 'title' || f === 'number') drawHeadTitle();
      changed({ totalsToo: f === 'discount' });
    }),
    on(container, 'change', '[data-field="client_id"]', (_e, el) => {
      state.q.client_id = el.value || null;
      drawRecipient();
      changed();
    }),
    on(container, 'change', '[data-field="vat_rate"]', (_e, el) => { state.q.vat_rate = num(el.value); changed({ totalsToo: true }); }),
    on(container, 'input', '[data-item]', (_e, el) => {
      const i = itemIndex(el);
      const key = el.dataset.item;
      state.q.items[i][key] = el.value;
      if (key === 'qty' || key === 'price') {
        const cell = el.closest('.qe-item').querySelector('[data-line-total]');
        if (cell) cell.textContent = money(lineTotal(state.q.items[i]));
      }
      changed({ totalsToo: key === 'qty' || key === 'price' });
    }),
    on(container, 'change', 'select[data-item]', (_e, el) => { state.q.items[itemIndex(el)].unit = el.value; changed(); }),
    on(container, 'click', '[data-action="item-add"]', () => {
      state.q.items.push(emptyItem());
      drawItems();
      changed({ totalsToo: true });
      container.querySelector('.qe-item:last-child .qe-item__desc')?.focus();
    }),
    on(container, 'click', '[data-action="preset"]', (_e, el) => {
      const p = PRESETS[Number(el.dataset.index)];
      // se l'ultima voce è vuota la riempie, altrimenti ne aggiunge una
      const last = state.q.items[state.q.items.length - 1];
      const item = { ...emptyItem(p.description, p.unit || 'a corpo'), details: p.details };
      if (last && !last.description.trim() && !num(last.price)) state.q.items[state.q.items.length - 1] = item;
      else state.q.items.push(item);
      drawItems();
      changed({ totalsToo: true });
      container.querySelector('.qe-item:last-child [data-item="price"]')?.focus();
    }),
    on(container, 'click', '[data-action="item-remove"]', (_e, el) => {
      const i = itemIndex(el);
      const [removed] = state.q.items.splice(i, 1);
      drawItems();
      changed({ totalsToo: true });
      if (removed.description.trim() || num(removed.price)) {
        toast.info('Voce rimossa.', { action: { label: 'Annulla', onClick: () => { state.q.items.splice(i, 0, removed); if (alive) { drawItems(); changed({ totalsToo: true }); } } } });
      }
    }),
    on(container, 'click', '[data-action="item-up"], [data-action="item-down"]', (_e, el) => {
      const i = itemIndex(el);
      const j = el.dataset.action === 'item-up' ? i - 1 : i + 1;
      const items = state.q.items;
      if (j < 0 || j >= items.length) return;
      [items[i], items[j]] = [items[j], items[i]];
      drawItems();
      changed();
      container.querySelector(`.qe-item[data-index="${j}"] [data-action="${el.dataset.action}"]:not([disabled])`)?.focus();
    }),
    on(container, 'click', '[data-action="valid"]', (_e, el) => {
      state.q.valid_until = addDays(state.q.issue_date || today(), Number(el.dataset.days));
      container.querySelector('[data-field="valid_until"]').value = state.q.valid_until;
      drawStatus();
      changed();
    }),
    on(container, 'change', '[data-field="valid_until"], [data-field="issue_date"]', () => drawStatus()),
    on(container, 'click', '[data-action="status"]', act((_e, el) => setStatus(el.dataset.status))),
    on(container, 'click', '[data-action="incasso"]', act(() => {
      const q = state.q;
      return editIncasso(null, { quote_id: q.id, client_id: q.client_id || null, description: q.title || `Preventivo ${q.number}` });
    })),
    on(container, 'click', '[data-action="project"]', act(createProject)),
    on(container, 'click', '[data-action="print"]', act(print)),
    on(container, 'click', '[data-action="send-client"]', act(async () => {
      const c = client();
      if (!c) { toast.info('Scegli prima un cliente dall\'elenco: per un destinatario libero usa Stampa / PDF.'); return; }
      await save();
      const q = { ...state.q, total: totals(state.q).total };
      openComposer(c, {
        quote: q,
        template: state.q.status === 'inviato' ? 'sollecito' : 'preventivo',
        onSent: (_ch, tpl) => {
          if (tpl === 'preventivo' && state.q.status === 'bozza' && alive) setStatus('inviato').catch((err) => toast.error(err.message));
        },
      });
    })),
    on(container, 'click', '[data-action="tab"]', (_e, el) => {
      state.tab = el.dataset.tab;
      container.querySelector('.quote-editor').dataset.tab = state.tab;
      container.querySelectorAll('.qe-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === state.tab)));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }),
    on(container, 'click', '[data-action="duplicate"]', act(async () => {
      await save();
      const copy = await duplicateQuote({ ...state.q, ...payload() });
      toast.success(`Creato il preventivo ${copy.number}: lo stai modificando ora.`);
      location.hash = hrefFor('quotes', copy.id);
    })),
    on(container, 'click', '[data-action="delete"]', act(async () => {
      clearTimeout(state.timer);
      if (state.saving) await state.saving;
      const ok = await deleteRow('quotes', state.q, label());
      if (ok) { state.q.id = null; state.save = 'saved'; location.hash = hrefFor('quotes'); }
    })),
  ];

  const onBeforeUnload = (event) => {
    if (['dirty', 'saving', 'error'].includes(state.save) && worthSaving()) { save(); event.preventDefault(); event.returnValue = ''; }
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  /* ---------- caricamento ---------- */

  const load = async () => {
    try {
      const [clients, existing, numbers] = await Promise.all([
        list('clients', { select: 'id,name,kind,status,contact_name,email,phone,address,city,province,zip,vat_number,tax_code', order: 'name.asc', limit: '1000' }),
        isNew ? null : getOne('quotes', id),
        isNew ? list('quotes', { select: 'number', limit: '5000' }) : null,
      ]);
      if (!alive) return;
      state.clients = clients.sort((a, b) => (a.status === 'archiviato') - (b.status === 'archiviato'));
      if (!isNew && !existing) {
        render(container, html`<div class="card">${emptyState({
          icon: 'file-text', title: 'Preventivo non trovato', text: 'Potrebbe essere stato eliminato.',
          actions: [{ label: 'Torna ai preventivi', href: hrefFor('quotes'), primary: true, icon: 'chevrons-left' }],
        })}</div>`);
        return;
      }
      state.q = existing
        ? { ...existing, items: Array.isArray(existing.items) ? existing.items.map((it) => ({ ...emptyItem(), ...it })) : [] }
        : {
          id: null, number: nextNumber(numbers.map((r) => r.number)), title: '', client_id: null, recipient: '',
          status: 'bozza', issue_date: today(), valid_until: addDays(today(), 30), items: [emptyItem()],
          discount: 0, vat_rate: 22, intro: '', payment_terms: DEFAULT_TERMS, notes: '', sent_at: null, decided_at: null, project_id: null,
        };
      ['title', 'recipient', 'intro', 'payment_terms', 'notes'].forEach((k) => { state.q[k] = state.q[k] || ''; });
      drawEditor();
      drawHeadTitle();
      if (isNew) container.querySelector('#qe-client')?.focus();
    } catch (err) {
      if (!alive) return;
      const msg = ['PGRST205', '42P01'].includes(err.code)
        ? 'La tabella dei preventivi non esiste ancora: esegui supabase/quotes-schema.sql in Supabase.'
        : err.message;
      render(container, html`<div class="card"><div class="card__body">${errorBox(msg)}</div></div>`);
      offs.push(on(container, 'click', '[data-action="reload"]', load));
    }
  };

  load();

  return () => {
    alive = false;
    window.removeEventListener('beforeunload', onBeforeUnload);
    offs.forEach((off) => off());
    // uscendo dalla pagina le ultime modifiche vengono salvate
    if (state.q && ['dirty', 'error'].includes(state.save)) save();
  };
}

/* ======================= Documento ======================= */

const multiline = (text) => escapeHtml(text).replace(/\n/g, '<br>');

/** Il documento del preventivo (anteprima e stampa). */
export function quoteDocument(q, client, studio = {}) {
  const t = totals(q);
  const items = (q.items || []).filter((it) => it.description?.trim() || num(it.price));
  const vatRate = num(q.vat_rate);
  const recipientLines = client
    ? [
      client.contact_name ? `Alla c.a. di ${client.contact_name}` : '',
      client.address,
      [client.zip, client.city, client.province ? `(${client.province})` : ''].filter(Boolean).join(' '),
      client.vat_number ? `P. IVA ${client.vat_number}` : '',
      client.tax_code && client.tax_code !== client.vat_number ? `C.F. ${client.tax_code}` : '',
      client.email,
    ].filter(Boolean)
    : (q.recipient || '').split('\n').slice(1).filter((l) => l.trim());
  const recipientName = client?.name || (q.recipient || '').split('\n')[0] || '';
  const studioLines = [studio.address, studio.vat ? `P. IVA ${studio.vat}` : '', studio.email, studio.phone, studio.website].filter(Boolean);
  const qty = (it) => {
    const n = num(it.qty);
    if (!it.unit || it.unit === 'a corpo') return formatNumber(n);
    return `${formatNumber(n)} ${n === 1 ? (UNIT_ONE[it.unit] || it.unit) : it.unit}`;
  };
  const draft = q.status === 'bozza';

  return html`
    <article class="qdoc ${draft ? 'qdoc--draft' : ''}">
      <div class="qdoc__accent"></div>
      <header class="qdoc__top">
        <img class="qdoc__logo" src="${BRAND.logoLight}" alt="${studio.name || 'ZEFIRO Digital Studio'}" width="176" height="44">
        <div class="qdoc__id">
          <span class="qdoc__kicker">Preventivo</span>
          <span class="qdoc__number">N. ${q.number}</span>
          <span class="qdoc__date">${formatDate(q.issue_date)}</span>
        </div>
      </header>

      <section class="qdoc__parties">
        <div>
          <span class="qdoc__label">Da</span>
          <strong>${studio.name || 'ZEFIRO Digital Studio'}</strong>
          ${studioLines.map((l) => html`<span>${l}</span>`)}
        </div>
        <div>
          <span class="qdoc__label">Per</span>
          ${recipientName ? html`<strong>${recipientName}</strong>` : html`<strong class="qdoc__placeholder">Destinatario</strong>`}
          ${recipientLines.map((l) => html`<span>${l}</span>`)}
        </div>
      </section>

      <section class="qdoc__subject">
        <span class="qdoc__label">Oggetto</span>
        <h1>${q.title || 'Preventivo'}</h1>
        ${q.intro ? html`<p>${raw(multiline(q.intro))}</p>` : ''}
      </section>

      <table class="qdoc__table">
        <thead>
          <tr><th class="qdoc__c-desc">Descrizione</th><th class="qdoc__c-num">Q.tà</th><th class="qdoc__c-num">Prezzo</th><th class="qdoc__c-num">Importo</th></tr>
        </thead>
        <tbody>
          ${items.length ? items.map((it, i) => html`
            <tr>
              <td class="qdoc__c-desc"><div class="qdoc__desc">
                <span class="qdoc__item-n">${String(i + 1).padStart(2, '0')}</span>
                <div><strong>${it.description || '—'}</strong>${it.details ? html`<small>${raw(multiline(it.details))}</small>` : ''}</div>
              </div></td>
              <td class="qdoc__c-num">${qty(it)}</td>
              <td class="qdoc__c-num">${money(num(it.price))}</td>
              <td class="qdoc__c-num"><strong>${money(lineTotal(it))}</strong></td>
            </tr>`) : html`<tr><td colspan="4" class="qdoc__empty">Le voci del preventivo compariranno qui.</td></tr>`}
        </tbody>
      </table>

      <section class="qdoc__totals">
        <dl>
          <div><dt>Subtotale</dt><dd>${money(t.subtotal)}</dd></div>
          ${t.discount ? html`<div><dt>Sconto ${formatNumber(num(q.discount))}%</dt><dd>− ${money(t.discount)}</dd></div>
          <div><dt>Imponibile</dt><dd>${money(t.taxable)}</dd></div>` : ''}
          ${vatRate ? html`<div><dt>IVA ${formatNumber(vatRate)}%</dt><dd>${money(t.vat)}</dd></div>` : ''}
          <div class="qdoc__grand"><dt>Totale${vatRate ? ' IVA inclusa' : ''}</dt><dd>${money(t.total)}</dd></div>
        </dl>
      </section>

      <section class="qdoc__terms">
        ${q.valid_until ? html`<div><span class="qdoc__label">Validità</span><p>Offerta valida fino al ${formatDate(q.valid_until)}.</p></div>` : ''}
        ${q.payment_terms ? html`<div><span class="qdoc__label">Pagamento</span><p>${raw(multiline(q.payment_terms))}</p></div>` : ''}
        ${q.notes ? html`<div class="qdoc__terms-wide"><span class="qdoc__label">Note</span><p>${raw(multiline(q.notes))}</p></div>` : ''}
        ${!vatRate ? html`<div class="qdoc__terms-wide"><p class="qdoc__legal">${FORFETTARIO_NOTE}</p></div>` : ''}
      </section>

      <section class="qdoc__sign">
        <div><span class="qdoc__label">Per accettazione</span><span class="qdoc__line"></span><small>Data e firma del cliente</small></div>
        <div><span class="qdoc__label">${studio.name || 'ZEFIRO Digital Studio'}</span><span class="qdoc__line"></span><small>Firma</small></div>
      </section>

      <footer class="qdoc__foot">
        <span>${[studio.name || 'ZEFIRO Digital Studio', studio.vat ? `P. IVA ${studio.vat}` : '', studio.email, studio.website].filter(Boolean).join('  ·  ')}</span>
      </footer>
    </article>`;
}
