/**
 * Timeline (#/timeline): cronologia di tutte le operazioni fatte nel
 * gestionale, raggruppate per giorno, con filtri per tipo e periodo.
 * Di base mostra solo le più recenti; "Vedi tutte" apre l'archivio completo
 * (a pagine da 100).
 * I dati arrivano dalla tabella "activity_log" (supabase/timeline-schema.sql).
 */

import { html, render, on } from '../utils/dom.js';
import { hrefFor } from '../config/modules.js';
import { onDataChange } from '../core/api.js';
import { ENTITY_TYPES, ACTIVITY_ACTIONS } from '../config/domain.js';
import { getActivity, countActivity, deleteActivity } from '../services/activity-service.js';
import { confirmDialog } from '../components/modal.js';
import { emptyState } from '../components/empty-state.js';
import { toast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { formatDateLong, formatNumber, startOfDay } from '../utils/format.js';
import { pageHead, toolbar, loadingList, errorBox } from './crm-ui.js';

const RECENT = 15;   // operazioni mostrate all'apertura
const PAGE = 100;    // pagina dell'archivio completo

const TYPE_FILTER = [
  { value: '', label: 'Tutti i tipi' },
  ...Object.entries(ENTITY_TYPES).map(([value, t]) => ({ value, label: t.label })),
];

const PERIOD_FILTER = [
  { value: '7', label: 'Ultimi 7 giorni' },
  { value: '30', label: 'Ultimi 30 giorni' },
  { value: '90', label: 'Ultimi 3 mesi' },
  { value: 'all', label: 'Tutto' },
];

/** Le schede con pagina di dettaglio; gli altri tipi portano all'elenco del modulo. */
const HAS_DETAIL = ['clients', 'requests', 'projects', 'quotes'];

const timeFmt = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dayLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const diff = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
  if (diff === 0) return 'Oggi';
  if (diff === 1) return 'Ieri';
  const text = formatDateLong(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function linkFor(a) {
  const type = ENTITY_TYPES[a.entityType];
  if (!type || a.action === 'deleted') return '';
  if (a.entityId && HAS_DETAIL.includes(type.module)) return hrefFor(type.module, a.entityId);
  return hrefFor(type.module);
}

export default {
  mount(container) {
    const state = { type: '', period: 'all', q: '', rows: null, error: '', more: false, loadingMore: false, showAll: false, total: null };
    let timer;
    let loadId = 0;

    render(container, html`
      <div class="view-enter">
        ${pageHead({ eyebrow: 'Management', title: 'Timeline', text: 'Le ultime cose successe nel gestionale. Se ti serve, puoi aprire tutta la cronologia.' })}
        <div data-slot="mode"></div>
        ${toolbar({
          placeholder: 'Cerca un cliente, un progetto, un prospect…',
          filters: [
            { name: 'type', label: 'Tipo', options: TYPE_FILTER, value: state.type },
            { name: 'period', label: 'Periodo', options: PERIOD_FILTER, value: state.period },
          ],
        })}
        <div class="card"><div class="card__body" data-slot="list"></div></div>
      </div>`);
    const slot = container.querySelector('[data-slot="list"]');
    const modeSlot = container.querySelector('[data-slot="mode"]');

    const totalText = () => (state.total === null ? '' : `${formatNumber(state.total)} ${state.total === 1 ? 'operazione' : 'operazioni'}`);

    const drawMode = () => render(modeSlot, html`
      <div class="tl-mode">
        <div class="tl-mode__tabs" role="tablist" aria-label="Quante operazioni mostrare">
          <button type="button" role="tab" class="tl-mode__tab" data-action="mode" data-mode="recent" aria-selected="${String(!state.showAll)}">${icon('clock', 'icon--sm')}<span>Più recenti</span></button>
          <button type="button" role="tab" class="tl-mode__tab" data-action="mode" data-mode="all" aria-selected="${String(state.showAll)}">${icon('archive', 'icon--sm')}<span>Tutte${state.total !== null ? html` <span class="tl-mode__n">${formatNumber(state.total)}</span>` : ''}</span></button>
        </div>
        <p class="tl-mode__info">${state.rows && state.total !== null
          ? (state.showAll
            ? `Stai vedendo ${formatNumber(state.rows.length)} di ${totalText()}`
            : `Le ${formatNumber(Math.min(RECENT, state.rows.length))} più recenti su ${totalText()}`)
          : ''}</p>
      </div>`);

    const since = () => {
      if (state.period === 'all') return '';
      const d = startOfDay(new Date());
      d.setDate(d.getDate() - Number(state.period) + 1);
      return d.toISOString();
    };

    const draw = () => {
      drawMode();
      if (state.error) return render(slot, errorBox(state.error));
      if (!state.rows) return render(slot, loadingList());
      if (!state.rows.length) {
        const filtered = state.q || state.type || state.period !== 'all';
        return render(slot, emptyState(filtered
          ? { icon: 'search', title: 'Nessuna operazione trovata', text: 'Prova a cambiare la ricerca, il tipo o il periodo.', compact: true }
          : { icon: 'activity', title: 'Ancora nessuna operazione', text: 'Ogni volta che crei, modifichi o completi qualcosa, lo trovi qui.' }));
      }

      const groups = [];
      state.rows.forEach((a) => {
        const key = dayKey(new Date(a.createdAt));
        const last = groups[groups.length - 1];
        if (last?.key === key) last.items.push(a); else groups.push({ key, items: [a] });
      });

      render(slot, html`
        <div class="tl">
          ${groups.map((g) => html`
            <section class="tl-day">
              <h3 class="tl-day__title">${dayLabel(g.key)} <span class="crm-count">${g.items.length}</span></h3>
              <ol class="tl-list">
                ${g.items.map((a) => {
                  const type = ENTITY_TYPES[a.entityType] || { label: 'Elemento', icon: 'info' };
                  const href = linkFor(a);
                  const body = html`
                    <span class="tl-item__title">${a.title || '(senza titolo)'}</span>
                    <span class="tl-item__meta">${type.label} ${ACTIVITY_ACTIONS[a.action] || a.action} · ${timeFmt.format(new Date(a.createdAt))}</span>`;
                  return html`
                    <li class="tl-item tl-item--${a.action}">
                      <span class="tl-item__dot tl-type--${a.entityType}">${icon(type.icon, 'icon--sm')}</span>
                      ${href ? html`<a class="tl-item__body" href="${href}">${body}</a>` : html`<span class="tl-item__body">${body}</span>`}
                      <button type="button" class="icon-btn tl-item__del" data-action="delete" data-id="${a.id}" aria-label="Togli dalla timeline" title="Togli dalla timeline">${icon('x', 'icon--sm')}</button>
                    </li>`;
                })}
              </ol>
            </section>`)}
          ${!state.showAll && state.total > state.rows.length ? html`
            <div class="tl-more tl-more--all">
              <button type="button" class="btn" data-action="mode" data-mode="all">
                ${icon('archive', 'icon--sm')}<span>Vedi tutte le operazioni (${formatNumber(state.total)})</span>
              </button>
            </div>` : ''}
          ${state.showAll && state.more ? html`
            <div class="tl-more">
              <button type="button" class="btn btn--sm" data-action="more" ${state.loadingMore ? 'disabled' : ''}>
                ${icon('download', 'icon--sm')}<span>${state.loadingMore ? 'Caricamento…' : 'Carica operazioni precedenti'}</span>
              </button>
            </div>` : ''}
        </div>`);
    };

    const load = async () => {
      const id = ++loadId;
      state.error = '';
      try {
        const filters = { type: state.type, since: since(), q: state.q };
        const limit = state.showAll ? PAGE : RECENT;
        const [rows, total] = await Promise.all([
          getActivity({ ...filters, limit }),
          countActivity(filters).catch(() => null),
        ]);
        if (id !== loadId) return;
        state.rows = rows;
        state.total = total;
        state.more = rows.length === limit;
      } catch (err) {
        if (id !== loadId) return;
        state.error = ['PGRST205', '42P01'].includes(err.code) || /activity_log|schema cache/i.test(err.message)
          ? 'La tabella della timeline non esiste ancora: esegui supabase/timeline-schema.sql in Supabase.'
          : err.message;
      }
      draw();
    };

    const loadMore = async () => {
      state.loadingMore = true; draw();
      try {
        const rows = await getActivity({ type: state.type, since: since(), q: state.q, limit: PAGE, offset: state.rows.length });
        state.rows = [...state.rows, ...rows];
        state.more = rows.length === PAGE;
      } catch (err) { toast.error(err.message); }
      state.loadingMore = false;
      draw();
    };

    const reset = () => { state.rows = null; state.more = false; draw(); load(); };

    const setMode = (mode) => {
      const showAll = mode === 'all';
      if (showAll === state.showAll) return;
      state.showAll = showAll;
      reset();
      if (!showAll) window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const offs = [
      on(container, 'click', '[data-action="reload"]', load),
      on(container, 'click', '[data-action="more"]', loadMore),
      on(container, 'click', '[data-action="mode"]', (_e, el) => setMode(el.dataset.mode)),
      on(container, 'click', '[data-action="delete"]', async (_e, el) => {
        const ok = await confirmDialog({
          title: 'Togliere questa riga dalla timeline?',
          message: 'Sparisce solo dalla cronologia: l\'elemento a cui si riferisce non viene toccato.',
          confirmLabel: 'Togli', danger: true,
        });
        if (!ok) return;
        try {
          await deleteActivity(el.dataset.id);
          state.rows = state.rows.filter((r) => r.id !== el.dataset.id);
          if (state.total) state.total -= 1;
          draw();
        } catch (err) { toast.error(err.message); }
      }),
      on(container, 'input', '[data-role="search"]', (_e, el) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = el.value.trim(); reset(); }, 250);
      }),
      on(container, 'change', '[data-role="filter"]', (_e, el) => { state[el.dataset.name] = el.value; reset(); }),
      // una scrittura in qualsiasi modulo aggiunge righe alla timeline: si ricarica poco dopo
      onDataChange((d) => { if (d.table !== 'activity_log') { clearTimeout(timer); timer = setTimeout(load, 600); } }),
    ];

    draw();
    load();
    return () => { clearTimeout(timer); offs.forEach((off) => off()); };
  },
};
