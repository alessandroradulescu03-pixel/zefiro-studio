/**
 * Attività (#/attivita): tutte le cose da fare, con scadenza, progetto e cliente.
 * In cima "Cosa fare adesso": le 3 attività da fare per prime, con il perché.
 */

import { html, render, on } from '../utils/dom.js';
import { list, onDataChange } from '../core/api.js';
import { TASK_STATUS, PRIORITY } from '../config/crm.js';
import { editTask, toggleTask, deleteRow } from '../services/crm-service.js';
import { rankTasks, stepLabel } from '../services/priority-service.js';
import { emptyState } from '../components/empty-state.js';
import { completeFx } from '../components/complete-fx.js';
import { toast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { daysFromToday } from '../utils/format.js';
import { badge, pageHead, button, toolbar, row, loadingList, errorBox, ilike, due } from './crm-ui.js';

const STATUS_FILTER = [
  { value: 'aperte', label: 'Da completare' },
  ...TASK_STATUS.map((o) => ({ value: o.value, label: o.label })),
  { value: 'tutte', label: 'Tutte' },
];
const SORT_FILTER = [
  { value: 'consigliato', label: 'Ordine consigliato' },
  { value: 'scadenza', label: 'Per scadenza' },
];
const SORT_KEY = 'zefiro.tasks.sort';
const SELECT = '*,project:projects(id,name,due_date),client:clients(id,name)';

/** Gruppi per le attività aperte. */
function groupOf(t) {
  if (t.status === 'fatto') return 'Completate';
  if (!t.due_date) return 'Senza scadenza';
  const d = daysFromToday(t.due_date);
  if (d < 0) return 'In ritardo';
  if (d === 0) return 'Oggi';
  if (d <= 7) return 'Prossimi 7 giorni';
  return 'Più avanti';
}
const GROUP_ORDER = ['In ritardo', 'Oggi', 'Prossimi 7 giorni', 'Più avanti', 'Senza scadenza', 'Completate'];

/**
 * Divide le attività (già in ordine di importanza) per progetto / cliente.
 * I gruppi seguono l'attività più importante che contengono, e dentro ogni gruppo resta l'ordine di importanza.
 */
function byProject(ranked) {
  const groups = new Map();
  ranked.forEach((t, i) => {
    const key = t.project?.id ? `p:${t.project.id}` : t.client?.id ? `c:${t.client.id}` : 'g';
    if (!groups.has(key)) {
      groups.set(key, t.project?.id
        ? { name: t.project.name, sub: t.client?.name || '', icon: 'folder', items: [] }
        : t.client?.id ? { name: t.client.name, sub: 'Cliente', icon: 'users', items: [] }
          : { name: 'Generale', sub: '', icon: 'inbox', items: [] });
    }
    groups.get(key).items.push({ t, n: i + 1 });
  });
  return [...groups.values()];
}

/** Prima riga dei dettagli, senza il punto elenco. */
function preview(text) {
  // toglie i segni di elenco a inizio riga: • - – — * + e "1." / "1)"
  const lines = (text || '').split('\n').map((l) => l.replace(/^\s*(?:•\s*|[\-–—*+]+\s+|\d+[.)]\s+)/, '').trim()).filter(Boolean);
  if (!lines.length) return '';
  return lines.length > 1 ? `${lines[0]} (+${lines.length - 1})` : lines[0];
}

/** Riquadro "Cosa fare adesso" (usato anche dalla dashboard). */
export function focusCard(ranked, { compact = false } = {}) {
  const top = ranked.slice(0, 3);
  if (!top.length) return '';
  return html`
    <section class="card focus" aria-labelledby="focus-title">
      <div class="card__head">
        <div>
          <h3 class="card__title" id="focus-title">${icon('target')}Cosa fare adesso</h3>
          <p class="card__subtitle">Ordine consigliato in base a scadenza, priorità e testo della richiesta</p>
        </div>
        ${compact ? html`<a class="btn btn--sm btn--ghost" href="#/attivita"><span>Tutte</span>${icon('arrow-right', 'icon--sm')}</a>` : ''}
      </div>
      <div class="card__body">
        <ol class="focus__list">
          ${top.map((t, i) => html`
            <li class="focus__item focus__item--${t.advice.tone}">
              <span class="focus__step" aria-hidden="true">${i + 1}</span>
              <button type="button" class="focus__main" data-action="edit" data-id="${t.id}">
                <span class="focus__when">${stepLabel(i)}</span>
                <span class="focus__title">${t.title}</span>
                <span class="focus__why">${icon('sparkles', 'icon--sm')}<span>${t.advice.reasons.join(' · ')}</span></span>
                ${t.project?.name || t.client?.name ? html`<span class="focus__meta">${[t.project?.name, t.client?.name].filter(Boolean).join(' · ')}</span>` : ''}
              </button>
              <button type="button" class="crm-check" data-action="toggle" data-id="${t.id}" aria-label="Segna come fatto">${icon('check', 'icon--sm')}</button>
            </li>`)}
        </ol>
      </div>
    </section>`;
}

export default {
  mount(container) {
    let savedSort = 'consigliato';
    try { savedSort = localStorage.getItem(SORT_KEY) || savedSort; } catch { /* niente */ }
    const state = { q: '', status: 'aperte', sort: savedSort, rows: null, open: [], error: '' };
    let timer;

    render(container, html`
      <div class="view-enter">
        ${pageHead({ title: 'Da fare', text: 'Le cose che devi fare tu (anche le modifiche chieste dai clienti). Spunta il cerchio quando le hai fatte.', actions: button('new', 'Nuova cosa da fare', { primary: true }) })}
        <div data-slot="focus"></div>
        ${toolbar({ placeholder: 'Cerca nel titolo o nei dettagli…', filters: [
          { name: 'status', label: 'Stato', options: STATUS_FILTER, value: state.status },
          { name: 'sort', label: 'Ordine', options: SORT_FILTER, value: state.sort },
        ] })}
        <div data-slot="list"></div>
        <button type="button" class="fab" data-action="new" aria-label="Nuova cosa da fare">${icon('plus')}</button>
      </div>`);
    const slot = container.querySelector('[data-slot="list"]');
    const focusSlot = container.querySelector('[data-slot="focus"]');

    const taskRow = (t, n = null, grouped = false) => row({
      id: t.id, action: 'edit', check: { action: 'toggle', done: t.status === 'fatto' },
      title: html`${n !== null ? html`<span class="task-num">${n}</span>` : ''}<span class="crm-row__text">${t.title}</span>`,
      meta: grouped
        ? (preview(t.description) ? html`<span class="task-preview">${preview(t.description)}</span>` : '')
        : html`${[t.project?.name, t.client?.name].filter(Boolean).join(' · ') || 'Generale'}${preview(t.description) ? html`<span class="task-preview"> — ${preview(t.description)}</span>` : ''}`,
      aside: html`${t.priority === 'alta' ? badge(PRIORITY, 'alta') : ''} ${t.status === 'in_corso' ? badge(TASK_STATUS, 'in_corso') : ''} ${t.status !== 'fatto' ? due(t.due_date) : ''}
        <button type="button" class="icon-btn" data-action="delete" data-id="${t.id}" aria-label="Elimina">${icon('trash', 'icon--sm')}</button>`,
      muted: t.status === 'fatto',
    });

    const draw = () => {
      // riquadro "Cosa fare adesso" (nascosto durante la ricerca, per non confondere)
      render(focusSlot, state.q ? '' : focusCard(rankTasks(state.open)));

      if (state.error) return render(slot, html`<div class="card"><div class="card__body">${errorBox(state.error)}</div></div>`);
      if (!state.rows) return render(slot, html`<div class="card"><div class="card__body">${loadingList()}</div></div>`);
      if (!state.rows.length) {
        return render(slot, html`<div class="card">${emptyState(state.q || state.status !== 'aperte'
          ? { icon: 'search', title: 'Niente trovato', text: 'Prova a cambiare la ricerca o il filtro.', compact: true }
          : { icon: 'check-square', title: 'Tutto fatto!', text: 'Non hai niente in sospeso.', actions: [{ label: 'Nuova cosa da fare', action: 'new', primary: true, icon: 'plus' }] })}</div>`);
      }

      if (state.sort === 'consigliato') {
        const ranked = rankTasks(state.rows);
        const done = state.rows.filter((t) => t.status === 'fatto');
        return render(slot, html`
          ${ranked.length ? html`
            <section class="card crm-section crm-group">
              <div class="card__head"><div><h3 class="card__title">${icon('sparkles')}In ordine di importanza <span class="crm-count">${ranked.length}</span></h3>
                <p class="card__subtitle">Divise per progetto e cliente · il numero è la posizione in ordine di importanza</p></div></div>
              <div class="card__body">${byProject(ranked).map((g) => html`
                <div class="task-group">
                  <div class="task-group__head">${icon(g.icon, 'icon--sm')}<span class="task-group__name">${g.name}</span>${g.sub ? html`<span class="task-group__sub">${g.sub}</span>` : ''}<span class="crm-count">${g.items.length}</span></div>
                  <ul class="crm-list">${g.items.map(({ t, n }) => taskRow(t, n, true))}</ul>
                </div>`)}</div>
            </section>` : ''}
          ${done.length ? html`
            <section class="card crm-section crm-group">
              <div class="card__head"><h3 class="card__title">Completate <span class="crm-count">${done.length}</span></h3></div>
              <div class="card__body"><ul class="crm-list">${done.map((t) => taskRow(t))}</ul></div>
            </section>` : ''}`);
      }

      const groups = new Map(GROUP_ORDER.map((g) => [g, []]));
      state.rows.forEach((t) => groups.get(groupOf(t)).push(t));
      render(slot, html`${[...groups].filter(([, items]) => items.length).map(([name, items]) => html`
        <section class="card crm-section crm-group">
          <div class="card__head"><h3 class="card__title">${name} <span class="crm-count">${items.length}</span></h3></div>
          <div class="card__body">
            <ul class="crm-list">${items.map((t) => taskRow(t))}</ul>
          </div>
        </section>`)}`);
    };

    const load = async () => {
      state.error = '';
      const query = { select: SELECT, order: 'due_date.asc.nullslast,created_at.asc', limit: '1000' };
      if (state.status === 'aperte') query.status = 'neq.fatto';
      else if (state.status !== 'tutte') query.status = `eq.${state.status}`;
      if (state.q) {
        const q = ilike(state.q).replace(/"/g, ' ');
        query.or = `(title.ilike."${q}",description.ilike."${q}")`;
      }
      try {
        const [rows, open] = await Promise.all([
          list('tasks', query),
          state.status === 'aperte' && !state.q ? null : list('tasks', { select: SELECT, status: 'neq.fatto', limit: '1000' }),
        ]);
        state.rows = rows;
        state.open = open || rows;
      } catch (err) { state.error = err.message; }
      draw();
    };

    const find = (tid) => state.rows?.find((t) => t.id === tid) || state.open.find((t) => t.id === tid);
    const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };

    const offs = [
      on(container, 'click', '[data-action="new"]', act(() => editTask())),
      on(container, 'click', '[data-action="reload"]', load),
      on(container, 'click', '[data-action="edit"]', act((_e, el) => editTask(find(el.dataset.id)))),
      on(container, 'click', '[data-action="toggle"]', act(async (_e, el) => {
        const t = find(el.dataset.id);
        if (!t) return;
        if (t.status !== 'fatto') await completeFx(el);
        else el.classList.remove('is-done');
        await toggleTask(t);
        if (t.status !== 'fatto') toast.success(`Fatto: ${t.title} ✔`);
      })),
      on(container, 'click', '[data-action="delete"]', act((_e, el) => { const t = find(el.dataset.id); return deleteRow('tasks', t, t.title); })),
      on(container, 'input', '[data-role="search"]', (_e, el) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = el.value.trim(); load(); }, 250);
      }),
      on(container, 'change', '[data-role="filter"]', (_e, el) => {
        if (el.dataset.name === 'sort') {
          state.sort = el.value;
          try { localStorage.setItem(SORT_KEY, el.value); } catch { /* niente */ }
          draw();
          return;
        }
        state.status = el.value; state.rows = null; draw(); load();
      }),
      onDataChange((d) => { if (['tasks', 'projects', 'clients'].includes(d.table)) load(); }),
    ];

    draw();
    load();
    return () => { clearTimeout(timer); offs.forEach((off) => off()); };
  },
};
