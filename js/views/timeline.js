/**
 * Timeline (#/timeline): cronologia di tutte le operazioni fatte nel
 * gestionale, raggruppate per giorno, con filtri per tipo e periodo.
 * Divisa in pagine da 20 operazioni: la prima pagina sono le più recenti.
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

const PAGE_SIZE = 20; // operazioni per pagina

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
    const state = { type: '', period: 'all', q: '', rows: null, error: '', page: 1, total: null };
    let timer;
    let loadId = 0;

    render(container, html`
      <div class="view-enter">
        ${pageHead({ eyebrow: 'Management', title: 'Timeline', text: 'Tutto quello che è successo nel gestionale, dal più recente, diviso in pagine.' })}
        ${toolbar({
          placeholder: 'Cerca un cliente, un progetto, un prospect…',
          filters: [
            { name: 'type', label: 'Tipo', options: TYPE_FILTER, value: state.type },
            { name: 'period', label: 'Periodo', options: PERIOD_FILTER, value: state.period },
          ],
        })}
        <div class="card tl-card">
          <div class="tl-bar" data-slot="bar"></div>
          <div class="card__body" data-slot="list"></div>
          <div class="tl-foot" data-slot="pager"></div>
        </div>
      </div>`);
    const slot = container.querySelector('[data-slot="list"]');
    const barSlot = container.querySelector('[data-slot="bar"]');
    const pagerSlot = container.querySelector('[data-slot="pager"]');
    const card = container.querySelector('.tl-card');

    const pages = () => (state.total ? Math.max(1, Math.ceil(state.total / PAGE_SIZE)) : 1);

    /** Numeri da mostrare: 1 … 4 5 6 … 12 */
    const pageList = () => {
      const last = pages();
      const p = state.page;
      const set = new Set([1, last, p - 1, p, p + 1].filter((n) => n >= 1 && n <= last));
      if (p <= 3) [2, 3, 4].forEach((n) => n <= last && set.add(n));
      if (p >= last - 2) [last - 1, last - 2, last - 3].forEach((n) => n >= 1 && set.add(n));
      const sorted = [...set].sort((a, b) => a - b);
      const out = [];
      sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push('…'); out.push(n); });
      return out;
    };

    const arrows = (small = false) => html`
      <button type="button" class="icon-btn tl-pager__arrow tl-pager__prev" data-action="page" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''} aria-label="Pagina precedente" title="Più recenti"><span class="tl-flip">${icon('chevron-right', 'icon--sm')}</span></button>
      ${small ? html`<span class="tl-pager__where">${formatNumber(state.page)} / ${formatNumber(pages())}</span>` : ''}
      <button type="button" class="icon-btn tl-pager__arrow tl-pager__next" data-action="page" data-page="${state.page + 1}" ${state.page >= pages() ? 'disabled' : ''} aria-label="Pagina successiva" title="Meno recenti">${icon('chevron-right', 'icon--sm')}</button>`;

    const drawPager = () => {
      if (!state.rows || state.error || !state.total) { render(barSlot, ''); render(pagerSlot, ''); return; }
      const from = (state.page - 1) * PAGE_SIZE + 1;
      const to = from + state.rows.length - 1;
      render(barSlot, html`
        <p class="tl-bar__info">
          ${state.page === 1 ? html`<strong>Le più recenti</strong> · ` : ''}operazioni <strong>${formatNumber(from)}–${formatNumber(to)}</strong> di ${formatNumber(state.total)}
        </p>
        ${pages() > 1 ? html`<div class="tl-pager tl-pager--mini">${arrows(true)}</div>` : ''}`);
      render(pagerSlot, pages() > 1 ? html`
        <nav class="tl-pager" aria-label="Pagine della timeline">
          ${arrows()}
          <div class="tl-pager__nums">
            ${pageList().map((n) => (n === '…'
              ? html`<span class="tl-pager__gap">…</span>`
              : html`<button type="button" class="tl-pager__num ${n === state.page ? 'is-current' : ''}" data-action="page" data-page="${n}" ${n === state.page ? 'aria-current="page"' : ''} aria-label="Pagina ${n}">${formatNumber(n)}</button>`))}
          </div>
        </nav>` : '');
    };

    const since = () => {
      if (state.period === 'all') return '';
      const d = startOfDay(new Date());
      d.setDate(d.getDate() - Number(state.period) + 1);
      return d.toISOString();
    };

    const draw = () => {
      drawPager();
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
        </div>`);
    };

    const load = async () => {
      const id = ++loadId;
      state.error = '';
      try {
        const filters = { type: state.type, since: since(), q: state.q };
        const [rows, total] = await Promise.all([
          getActivity({ ...filters, limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE }),
          countActivity(filters).catch(() => null),
        ]);
        if (id !== loadId) return;
        state.total = total;
        // la pagina non esiste più (es. righe tolte): torna all'ultima
        if (!rows.length && state.page > 1) { state.page = pages(); return load(); }
        state.rows = rows;
      } catch (err) {
        if (id !== loadId) return;
        state.error = ['PGRST205', '42P01'].includes(err.code) || /activity_log|schema cache/i.test(err.message)
          ? 'La tabella della timeline non esiste ancora: esegui supabase/timeline-schema.sql in Supabase.'
          : err.message;
      }
      draw();
    };

    const reset = () => { state.rows = null; state.page = 1; draw(); load(); };

    const goTo = async (page) => {
      const target = Math.min(Math.max(1, page), pages());
      if (target === state.page) return;
      state.page = target;
      state.rows = null;
      draw();
      await load();
      const top = card.getBoundingClientRect().top + window.scrollY - 90;
      if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
    };

    const offs = [
      on(container, 'click', '[data-action="reload"]', load),
      on(container, 'click', '[data-action="page"]', (_e, el) => goTo(Number(el.dataset.page))),
      on(container, 'click', '[data-action="delete"]', async (_e, el) => {
        const ok = await confirmDialog({
          title: 'Togliere questa riga dalla timeline?',
          message: 'Sparisce solo dalla cronologia: l\'elemento a cui si riferisce non viene toccato.',
          confirmLabel: 'Togli', danger: true,
        });
        if (!ok) return;
        try {
          await deleteActivity(el.dataset.id);
          load(); // riempie la pagina con la riga successiva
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
