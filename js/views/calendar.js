/**
 * Calendario (#/calendario/AAAA-MM): vista del mese con attività, richieste,
 * scadenze dei progetti, promemoria e prospect da ricontattare.
 *
 * - Trascina un elemento su un altro giorno per spostarlo (mouse, o tieni
 *   premuto sul touch); compare una notifica con "Annulla".
 * - Dall'elenco del giorno si può spostare anche scegliendo la data (comodo sul telefono).
 * - I giorni festivi italiani sono segnati nella griglia.
 */

import { html, render, on } from '../utils/dom.js';
import { hrefFor } from '../config/modules.js';
import { replaceSegments } from '../core/router.js';
import { list, update, onDataChange } from '../core/api.js';
import { TASK_STATUS, REQUEST_STATUS, PROJECT_STATUS, PROSPECT_STATUS, OPEN_PROSPECTS, OPEN_REQUESTS, labelOf } from '../config/crm.js';
import { editTask, editReminder, editProspect, toggleTask, toggleReminder } from '../services/crm-service.js';
import { logActivity } from '../services/activity-service.js';
import { emptyState } from '../components/empty-state.js';
import { toast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { formatDateLong } from '../utils/format.js';
import { badge, pageHead, button, errorBox } from './crm-ui.js';

const TYPES = {
  task: { label: 'Da fare', icon: 'check-square' },
  request: { label: 'Contatti in arrivo', icon: 'inbox' },
  project: { label: 'Scadenze progetti', icon: 'folder' },
  reminder: { label: 'Promemoria', icon: 'bell' },
  prospect: { label: 'Ricontatti prospect', icon: 'flag' },
};
const SINGULAR = { task: 'Da fare', request: 'Contatto in arrivo', project: 'Scadenza progetto', reminder: 'Promemoria', prospect: 'Ricontattare prospect' };
/** Gli elementi che si possono spostare (i contatti in arrivo hanno la data in cui sono arrivati: restano lì). */
const MOVABLE = ['task', 'project', 'reminder', 'prospect'];
const ENTITY = { task: 'task', project: 'project', reminder: 'reminder', prospect: 'prospect' };
const PREFS_KEY = 'zefiro.calendar.types';
const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const monthFmt = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' });
const monthOnlyFmt = new Intl.DateTimeFormat('it-IT', { month: 'long' });
const timeFmt = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });
const shortDayFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });

const pad = (n) => String(n).padStart(2, '0');
/** Chiave del giorno nel fuso locale: "2026-11-26". */
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Le date "solo giorno" del database (AAAA-MM-GG) vanno lette come giorno locale, non UTC. */
const fromDateOnly = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const shortDay = (key) => shortDayFmt.format(fromDateOnly(key)).replace(/\./g, '');

/* ---------- festività italiane ---------- */

function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
const holidayCache = new Map();
function holidays(y) {
  if (!holidayCache.has(y)) {
    const e = easter(y);
    const em = new Date(e); em.setDate(e.getDate() + 1);
    holidayCache.set(y, new Map([
      [`${y}-01-01`, 'Capodanno'], [`${y}-01-06`, 'Epifania'], [dayKey(e), 'Pasqua'], [dayKey(em), 'Pasquetta'],
      [`${y}-04-25`, 'Liberazione'], [`${y}-05-01`, 'Festa del lavoro'], [`${y}-06-02`, 'Festa della Repubblica'],
      [`${y}-08-15`, 'Ferragosto'], [`${y}-11-01`, 'Ognissanti'], [`${y}-12-08`, 'Immacolata'],
      [`${y}-12-25`, 'Natale'], [`${y}-12-26`, 'Santo Stefano'],
    ]));
  }
  return holidayCache.get(y);
}
const holidayOf = (key) => holidays(Number(key.slice(0, 4))).get(key) || '';

/* ---------- preferenze e mese ---------- */

function loadTypes() {
  const all = { task: true, request: true, project: true, reminder: true, prospect: true };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (saved && typeof saved === 'object') return { ...all, ...saved };
  } catch { /* preferenze non disponibili */ }
  return all;
}
function saveTypes(types) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(types)); } catch { /* ignorato */ } }

function parseMonth(seg) {
  const m = /^(\d{4})-(\d{2})$/.exec(seg || '');
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}
const monthSeg = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** Primo lunedì della griglia e 42 giorni (6 settimane). */
function gridDays(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // lunedì = 0
  const start = new Date(first);
  start.setDate(first.getDate() - offset);
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}

/* ---------- spostamento di un elemento ---------- */

/** Giorno attuale dell'elemento (chiave AAAA-MM-GG). */
function currentKey(type, row) {
  if (type === 'reminder') return dayKey(new Date(row.remind_at));
  if (type === 'prospect') return row.follow_up_date;
  return row.due_date;
}

/** Scrive la nuova data nel database. Restituisce la funzione per tornare indietro. */
async function moveRow(type, row, toKey) {
  if (type === 'task') {
    const old = row.due_date;
    await update('tasks', row.id, { due_date: toKey });
    return () => update('tasks', row.id, { due_date: old });
  }
  if (type === 'project') {
    if (row.start_date && toKey < row.start_date) throw new Error(`La scadenza non può essere prima dell'inizio del progetto (${shortDay(row.start_date)}).`);
    const old = row.due_date;
    await update('projects', row.id, { due_date: toKey });
    return () => update('projects', row.id, { due_date: old });
  }
  if (type === 'reminder') {
    const old = row.remind_at;
    const d = new Date(old);
    const t = fromDateOnly(toKey);
    d.setFullYear(t.getFullYear(), t.getMonth(), t.getDate()); // stessa ora, altro giorno
    await update('reminders', row.id, { remind_at: d.toISOString() });
    return () => update('reminders', row.id, { remind_at: old });
  }
  if (type === 'prospect') {
    const old = row.follow_up_date;
    await update('prospects', row.id, { follow_up_date: toKey });
    return () => update('prospects', row.id, { follow_up_date: old });
  }
  throw new Error('Questo elemento non si può spostare.');
}

export default {
  mount(container, { segments }) {
    let month = parseMonth(segments[0]);
    if (segments[0] !== monthSeg(month)) replaceSegments('calendar', monthSeg(month));
    const today = dayKey(new Date());
    let selected = month.getMonth() === new Date().getMonth() && month.getFullYear() === new Date().getFullYear()
      ? today : dayKey(month);
    let types = loadTypes();
    let byDay = null;   // Map dayKey → eventi
    let undated = null; // { tasks: [...], requests: [...] } — cose senza data, sempre visibili
    let error = '';
    let loadId = 0;

    /* ---------- dati ---------- */
    const load = async () => {
      const id = ++loadId;
      const days = gridDays(month);
      const from = days[0];
      const to = new Date(days[41]); to.setDate(to.getDate() + 1);
      const fromD = dayKey(from); const toD = dayKey(to);
      const fromTs = from.toISOString(); const toTs = to.toISOString();
      try {
        const [tasks, requests, projects, reminders, prospects] = await Promise.all([
          list('tasks', { select: 'id,title,status,priority,due_date,project:projects(id,name),client:clients(id,name)', and: `(due_date.gte.${fromD},due_date.lt.${toD})`, order: 'due_date.asc', limit: '1000' }),
          list('requests', { select: 'id,title,status,source,received_at,contact_name,client:clients(id,name)', and: `(received_at.gte.${fromTs},received_at.lt.${toTs})`, order: 'received_at.asc', limit: '1000' }),
          list('projects', { select: 'id,name,status,start_date,due_date,client:clients(id,name)', and: `(due_date.gte.${fromD},due_date.lt.${toD})`, order: 'due_date.asc', limit: '1000' }),
          list('reminders', { select: 'id,title,done,remind_at,client:clients(id,name),project:projects(id,name)', and: `(remind_at.gte.${fromTs},remind_at.lt.${toTs})`, order: 'remind_at.asc', limit: '1000' }),
          // se la tabella prospect non è ancora stata creata, il calendario funziona lo stesso
          list('prospects', { and: `(follow_up_date.gte.${fromD},follow_up_date.lt.${toD})`, order: 'follow_up_date.asc', limit: '1000' }).catch(() => []),
        ]);
        // Da fare senza scadenza e contatti ancora da gestire: non dipendono dal mese mostrato
        const [noDate, openReq] = await Promise.all([
          list('tasks', { select: 'id,title,status,priority,due_date,project:projects(id,name),client:clients(id,name)', due_date: 'is.null', status: 'neq.fatto', order: 'created_at.asc', limit: '200' }),
          list('requests', { select: 'id,title,status,source,received_at,contact_name,client:clients(id,name)', status: `in.(${OPEN_REQUESTS.join(',')})`, order: 'received_at.asc', limit: '200' }),
        ]);
        if (id !== loadId) return;
        const map = new Map();
        const add = (key, ev) => { if (!key) return; if (!map.has(key)) map.set(key, []); map.get(key).push(ev); };
        tasks.forEach((t) => add(t.due_date, { type: 'task', id: t.id, title: t.title, done: t.status === 'fatto', row: t,
          meta: [t.project?.name, t.client?.name].filter(Boolean).join(' · '), sort: 2 }));
        requests.forEach((r) => { const d = new Date(r.received_at); add(dayKey(d), { type: 'request', id: r.id, title: r.title, row: r, time: timeFmt.format(d),
          meta: r.client?.name || r.contact_name || '', sort: 1, done: ['accettata', 'rifiutata', 'archiviata'].includes(r.status) }); });
        projects.forEach((p) => add(p.due_date, { type: 'project', id: p.id, title: p.name, row: p,
          meta: p.client?.name || '', sort: 0, done: ['completato', 'annullato'].includes(p.status) }));
        reminders.forEach((m) => { const d = new Date(m.remind_at); add(dayKey(d), { type: 'reminder', id: m.id, title: m.title, row: m, time: timeFmt.format(d),
          meta: [m.client?.name, m.project?.name].filter(Boolean).join(' · '), sort: 3, done: m.done }); });
        prospects.forEach((p) => add(p.follow_up_date, { type: 'prospect', id: p.id, title: p.name, row: p,
          meta: [p.sector, p.phone || p.instagram].filter(Boolean).join(' · '), sort: 4, done: !OPEN_PROSPECTS.includes(p.status) }));
        map.forEach((evs) => evs.sort((a, b) => a.done - b.done || a.sort - b.sort || String(a.time || '').localeCompare(String(b.time || ''))));
        byDay = map;
        undated = {
          tasks: noDate.map((t) => ({ type: 'task', id: t.id, title: t.title, done: false, row: t,
            meta: [t.project?.name, t.client?.name].filter(Boolean).join(' · ') })),
          requests: openReq.map((r) => ({ type: 'request', id: r.id, title: r.title, done: false, row: r,
            meta: [r.client?.name || r.contact_name, shortDay(dayKey(new Date(r.received_at)))].filter(Boolean).join(' · ') })),
        };
        error = '';
      } catch (err) {
        if (id !== loadId) return;
        error = err.message;
      }
      if (!drag?.active) draw();
    };

    const visible = (key) => (byDay?.get(key) || []).filter((e) => types[e.type]);

    /** Quanti elementi (visibili) cadono nel mese mostrato. */
    const monthCount = () => {
      let n = 0;
      byDay?.forEach((evs, key) => {
        const d = fromDateOnly(key);
        if (d.getMonth() === month.getMonth() && d.getFullYear() === month.getFullYear()) n += evs.filter((e) => types[e.type]).length;
      });
      return n;
    };

    /* ---------- disegno ---------- */
    const chip = (e) => {
      const movable = MOVABLE.includes(e.type) && !e.done;
      return html`<span class="cal-chip cal-chip--${e.type} ${e.done ? 'is-done' : ''} ${movable ? 'is-movable' : ''}"
        ${movable ? html`data-drag="1" data-type="${e.type}" data-id="${e.id}" title="${e.title} — trascina per spostare"` : html`title="${e.title}"`}>
        ${e.done ? icon('check', 'cal-chip__icon') : icon(TYPES[e.type].icon, 'cal-chip__icon')}<span class="cal-chip__text">${e.title}</span></span>`;
    };

    const draw = () => {
      const days = gridDays(month);
      const title = capitalize(monthFmt.format(month));
      const count = byDay ? monthCount() : null;
      render(container, html`
        <div class="view-enter">
          ${pageHead({
            title: 'Calendario',
            text: 'Cose da fare, contatti in arrivo, scadenze dei progetti, promemoria e prospect da ricontattare. Trascina un elemento su un altro giorno per spostarlo.',
            actions: html`${button('new-task', 'Da fare', {})}${button('new-reminder', 'Promemoria', { primary: true })}`,
          })}

          <div class="cal-bar">
            <div class="cal-nav">
              <button type="button" class="btn btn--icon" data-action="prev" aria-label="Mese precedente">${icon('chevrons-left', 'icon--sm')}</button>
              <div class="cal-heading">
                <h3 class="cal-title" aria-live="polite">${title}</h3>
                <p class="cal-sub">${count === null ? 'Caricamento…' : count === 1 ? `1 impegno a ${monthOnlyFmt.format(month)}` : `${count} impegni a ${monthOnlyFmt.format(month)}`}</p>
              </div>
              <button type="button" class="btn btn--icon" data-action="next" aria-label="Mese successivo">${icon('chevrons-right', 'icon--sm')}</button>
              <button type="button" class="btn btn--sm" data-action="today">Oggi</button>
            </div>
            <div class="cal-types" role="group" aria-label="Cosa mostrare">
              ${Object.entries(TYPES).map(([k, t]) => html`
                <button type="button" class="cal-type cal-type--${k} ${types[k] ? 'is-on' : ''}" data-action="type" data-type="${k}" aria-pressed="${String(types[k])}">
                  <span class="cal-dot"></span>${t.label}
                </button>`)}
            </div>
          </div>

          ${error ? errorBox(error) : ''}

          <div class="cal-layout">
            <section class="card cal-month" aria-label="${title}">
              <div class="cal-grid cal-grid--head" aria-hidden="true">${WEEKDAYS.map((w) => html`<div class="cal-wd">${w}</div>`)}</div>
              <div class="cal-grid" role="grid">
                ${days.map((d) => {
                  const key = dayKey(d);
                  const evs = visible(key);
                  const out = d.getMonth() !== month.getMonth();
                  const holiday = holidayOf(key);
                  const weekend = d.getDay() === 0 || d.getDay() === 6;
                  const shown = evs.slice(0, holiday ? 2 : 3);
                  return html`
                    <button type="button" class="cal-day ${out ? 'is-out' : ''} ${key === today ? 'is-today' : ''} ${key === selected ? 'is-selected' : ''} ${holiday ? 'is-holiday' : ''} ${weekend ? 'is-weekend' : ''}"
                      data-action="select" data-day="${key}" aria-pressed="${String(key === selected)}"
                      aria-label="${d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${holiday ? `, ${holiday}` : ''}${evs.length ? `, ${evs.length} elementi` : ''}">
                      <span class="cal-day__top"><span class="cal-num">${d.getDate()}</span>${key === today ? html`<span class="cal-today">Oggi</span>` : ''}</span>
                      ${holiday && !out ? html`<span class="cal-holiday">${holiday}</span>` : ''}
                      ${byDay ? html`
                        <span class="cal-chips">${shown.map(chip)}
                          ${evs.length > shown.length ? html`<span class="cal-more">+${evs.length - shown.length}</span>` : ''}</span>
                        <span class="cal-dots">${evs.slice(0, 4).map((e) => html`<span class="cal-dot cal-dot--${e.type}"></span>`)}</span>` : ''}
                    </button>`;
                })}
              </div>
            </section>

            <div class="cal-side">
            <section class="card cal-agenda" aria-labelledby="cal-agenda-title">
              <div class="card__head">
                <div>
                  <h3 class="card__title" id="cal-agenda-title">${icon('calendar')}${capitalize(formatDateLong(fromDateOnly(selected)))}</h3>
                  ${selected === today || holidayOf(selected) ? html`<p class="card__subtitle">${[selected === today ? 'Oggi' : '', holidayOf(selected)].filter(Boolean).join(' · ')}</p>` : ''}
                </div>
              </div>
              <div class="card__body">${agenda()}</div>
              <div class="card__foot cal-agenda__foot">
                ${button('new-task-day', 'Da fare in questo giorno', { small: true })}
                ${button('new-reminder-day', 'Promemoria', { small: true })}
              </div>
            </section>
            ${undatedCard()}
            </div>
          </div>
        </div>`);
    };

    const agenda = () => {
      if (!byDay && !error) return html`<p class="crm-empty">Caricamento…</p>`;
      const evs = visible(selected);
      if (!evs.length) return emptyState({ icon: 'calendar', title: 'Niente in programma', text: 'In questo giorno non ci sono cose da fare, contatti, scadenze, promemoria o prospect da ricontattare.', compact: true });
      return html`<ul class="crm-list">${evs.map((e) => {
        const status = e.type === 'task' ? labelOf(TASK_STATUS, e.row.status).label
          : e.type === 'request' ? labelOf(REQUEST_STATUS, e.row.status).label
          : e.type === 'project' ? labelOf(PROJECT_STATUS, e.row.status).label
          : e.type === 'prospect' ? labelOf(PROSPECT_STATUS, e.row.status).label : (e.done ? 'Fatto' : 'Da fare');
        const canCheck = e.type === 'task' || e.type === 'reminder';
        const movable = MOVABLE.includes(e.type) && !e.done;
        const main = html`
          <span class="crm-row__main">
            <span class="crm-row__title">${e.title}</span>
            <span class="crm-row__meta">${[SINGULAR[e.type], e.time, e.meta].filter(Boolean).join(' · ')}</span>
          </span>`;
        return html`
          <li class="crm-row cal-item cal-item--${e.type} ${e.done ? 'is-muted' : ''}">
            ${canCheck
              ? html`<button type="button" class="crm-check ${e.done ? 'is-done' : ''}" data-action="toggle" data-type="${e.type}" data-id="${e.id}"
                  aria-label="${e.done ? 'Segna come da fare' : 'Segna come fatto'}" aria-pressed="${String(e.done)}">${icon('check', 'icon--sm')}</button>`
              : html`<span class="list-row__icon cal-ico--${e.type}">${icon(TYPES[e.type].icon, 'icon--sm')}</span>`}
            ${e.type === 'request' || e.type === 'project'
              ? html`<a class="crm-row__link" href="${hrefFor(e.type === 'request' ? 'requests' : 'projects', e.id)}">${main}</a>`
              : html`<button type="button" class="crm-row__link" data-action="open" data-type="${e.type}" data-id="${e.id}">${main}</button>`}
            <span class="crm-row__aside">
              ${e.type === 'request' ? badge(REQUEST_STATUS, e.row.status)
                : e.type === 'prospect' ? badge(PROSPECT_STATUS, e.row.status) : html`<span class="badge">${status}</span>`}
              ${movable ? html`
                <span class="cal-move">
                  <button type="button" class="icon-btn" data-action="move-pick" title="Sposta a un altro giorno" aria-label="Sposta &quot;${e.title}&quot; a un altro giorno">${icon('calendar', 'icon--sm')}</button>
                  <input type="date" class="cal-move__input" data-role="move-date" data-type="${e.type}" data-id="${e.id}" value="${selected}" tabindex="-1" aria-hidden="true"
                    style="position:absolute;right:0;bottom:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none">
                </span>` : ''}
            </span>
          </li>`;
      })}</ul>`;
    };

    /** Riquadro "Senza scadenza": cose da fare senza data e contatti ancora da gestire. */
    const undatedCard = () => {
      const tasks = undated?.tasks || [];
      const reqs = undated?.requests || [];
      const total = tasks.length + reqs.length;
      const row = (e) => {
        const isTask = e.type === 'task';
        const main = html`
          <span class="crm-row__main">
            <span class="crm-row__title">${e.title}</span>
            ${e.meta ? html`<span class="crm-row__meta">${isTask ? e.meta : `Arrivato ${e.meta}`}</span>` : ''}
          </span>`;
        return html`
          <li class="crm-row cal-item cal-item--${e.type} ${isTask ? 'cal-undated__drag' : ''}"
            ${isTask ? html`data-drag="1" data-type="task" data-id="${e.id}" title="${e.title} — trascina su un giorno per dargli una data"` : ''}>
            ${isTask
              ? html`<button type="button" class="crm-check" data-action="toggle" data-type="task" data-id="${e.id}" aria-label="Segna come fatto" aria-pressed="false">${icon('check', 'icon--sm')}</button>`
              : html`<span class="list-row__icon cal-ico--request">${icon('inbox', 'icon--sm')}</span>`}
            ${isTask
              ? html`<button type="button" class="crm-row__link" data-action="open" data-type="task" data-id="${e.id}">${main}</button>`
              : html`<a class="crm-row__link" href="${hrefFor('requests', e.id)}">${main}</a>`}
            <span class="crm-row__aside">
              ${isTask ? html`
                <span class="cal-move">
                  <button type="button" class="icon-btn" data-action="move-pick" title="Dai una data" aria-label="Dai una data a &quot;${e.title}&quot;">${icon('calendar', 'icon--sm')}</button>
                  <input type="date" class="cal-move__input" data-role="move-date" data-type="task" data-id="${e.id}" value="${selected}" tabindex="-1" aria-hidden="true"
                    style="position:absolute;right:0;bottom:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none">
                </span>` : badge(REQUEST_STATUS, e.row.status)}
            </span>
          </li>`;
      };
      return html`
        <section class="card cal-undated" aria-labelledby="cal-undated-title">
          <div class="card__head">
            <div>
              <h3 class="card__title" id="cal-undated-title">${icon('inbox')}Senza scadenza${undated ? html` <span class="cal-undated__count">${total}</span>` : ''}</h3>
              <p class="card__subtitle">Sempre sotto controllo. Trascina una cosa da fare su un giorno per darle una data.</p>
            </div>
          </div>
          <div class="card__body">
            ${!undated ? html`<p class="crm-empty">Caricamento…</p>`
              : !total ? emptyState({ icon: 'check', title: 'Tutto in ordine', text: 'Nessuna cosa da fare senza data e nessun contatto in arrivo da gestire.', compact: true })
              : html`
                ${tasks.length ? html`
                  <p class="cal-undated__group">${icon('check-square', 'icon--sm')}Da fare senza data <span>${tasks.length}</span></p>
                  <ul class="crm-list">${tasks.map(row)}</ul>` : ''}
                ${reqs.length ? html`
                  <p class="cal-undated__group">${icon('inbox', 'icon--sm')}Contatti in arrivo da gestire <span>${reqs.length}</span></p>
                  <ul class="crm-list">${reqs.map(row)}</ul>` : ''}`}
          </div>
          <div class="card__foot cal-agenda__foot">
            ${button('new-task-undated', 'Da fare senza data', { small: true })}
          </div>
        </section>`;
    };

    /* ---------- spostamento ---------- */
    const find = (type, id) => {
      for (const evs of byDay?.values() || []) { const e = evs.find((x) => x.type === type && x.id === id); if (e) return e; }
      return undated?.tasks.find((x) => x.type === type && x.id === id) || null;
    };

    /** Sposta subito nella griglia (senza aspettare il server). */
    const moveLocal = (ev, fromKey, toKey) => {
      if (!fromKey) {
        // era senza data: esce dal riquadro ed entra nella griglia
        if (undated) undated.tasks = undated.tasks.filter((x) => x !== ev);
        ev.sort = 2;
        ev.meta = ev.meta || '';
      } else {
        const fromList = byDay.get(fromKey) || [];
        byDay.set(fromKey, fromList.filter((x) => x !== ev));
      }
      if (!byDay.has(toKey)) byDay.set(toKey, []);
      byDay.get(toKey).push(ev);
    };

    const moveEvent = async (type, id, toKey) => {
      const ev = find(type, id);
      if (!ev) return;
      const fromKey = currentKey(type, ev.row);
      if (!toKey || fromKey === toKey) return;
      moveLocal(ev, fromKey, toKey);
      selected = toKey;
      draw();
      try {
        const undo = await moveRow(type, ev.row, toKey);
        const holiday = holidayOf(toKey);
        logActivity({ entityType: ENTITY[type], entityId: id, action: 'updated', title: `${ev.title} → ${shortDay(toKey)}` }).catch(() => {});
        toast.success(html`<strong>${ev.title}</strong> spostato a ${shortDay(toKey)}${holiday ? html` <span class="toast__note">· è ${holiday}</span>` : ''}`, {
          action: {
            label: 'Annulla',
            onClick: async () => {
              try { await undo(); toast.info('Spostamento annullato.'); } catch (err) { toast.error(err.message); }
            },
          },
        });
      } catch (err) {
        toast.error(err.message);
        load();
      }
    };

    /* ---------- trascinamento (mouse e touch) ---------- */
    let drag = null;
    let suppressClick = false;

    const dayUnder = (x, y) => document.elementFromPoint(x, y)?.closest('.cal-day');

    const startDrag = () => {
      const { el } = drag;
      const rect = el.getBoundingClientRect();
      const ghost = el.cloneNode(true);
      ghost.classList.add('cal-chip--ghost');
      ghost.style.width = `${rect.width}px`;
      document.body.appendChild(ghost);
      el.classList.add('is-dragging');
      container.querySelector('.cal-month')?.classList.add('is-dragging');
      document.body.classList.add('is-cal-dragging');
      drag.ghost = ghost;
      drag.offX = drag.x - rect.left;
      drag.offY = drag.y - rect.top;
      drag.active = true;
      if (navigator.vibrate && drag.touch) navigator.vibrate(12);
      positionGhost(drag.x, drag.y);
    };

    const positionGhost = (x, y) => {
      drag.ghost.style.transform = `translate(${x - drag.offX}px, ${y - drag.offY}px) rotate(-2deg)`;
      const day = dayUnder(x, y);
      if (day !== drag.over) {
        drag.over?.classList.remove('is-drop');
        drag.over = day;
        day?.classList.add('is-drop');
      }
    };

    const endDrag = () => {
      if (!drag) return;
      clearTimeout(drag.timer);
      drag.ghost?.remove();
      drag.el.classList.remove('is-dragging');
      drag.over?.classList.remove('is-drop');
      container.querySelector('.cal-month')?.classList.remove('is-dragging');
      document.body.classList.remove('is-cal-dragging');
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('touchmove', blockScroll);
      drag = null;
    };

    const onMove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
      if (!drag.active) {
        if (drag.touch) { if (Math.hypot(dx, dy) > 8) endDrag(); return; } // sta scorrendo la pagina
        if (Math.hypot(dx, dy) < 5) return;
        startDrag();
      }
      e.preventDefault();
      positionGhost(e.clientX, e.clientY);
    };

    const onUp = (e) => {
      if (!drag) return;
      const { active, type, id } = drag;
      const target = active ? dayUnder(e.clientX, e.clientY)?.dataset.day : null;
      if (active) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
      endDrag();
      if (target) {
        // un giorno fuori dal mese: si sposta e si resta su questo mese
        moveEvent(type, id, target);
      }
    };
    const onCancel = () => endDrag();
    const blockScroll = (e) => { if (drag?.active) e.preventDefault(); };

    const onDown = (e) => {
      const el = e.target.closest('[data-drag]');
      if (!el || !container.contains(el) || e.button > 0 || drag) return;
      drag = { el, type: el.dataset.type, id: el.dataset.id, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', active: false };
      if (drag.touch) {
        drag.timer = setTimeout(() => { if (drag && !drag.active) startDrag(); }, 380); // tieni premuto per spostare
        document.addEventListener('touchmove', blockScroll, { passive: false });
      }
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    };
    container.addEventListener('pointerdown', onDown);
    // dopo un trascinamento il "click" sul giorno non deve selezionarlo
    const swallowClick = (e) => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); suppressClick = false; } };
    container.addEventListener('click', swallowClick, true);
    // niente menu "copia/condividi" del telefono mentre si tiene premuto
    const noContext = (e) => { if (e.target.closest?.('[data-drag]')) e.preventDefault(); };
    container.addEventListener('contextmenu', noContext);

    /* ---------- azioni ---------- */
    const goMonth = (delta) => {
      month = new Date(month.getFullYear(), month.getMonth() + delta, 1);
      const now = new Date();
      selected = month.getMonth() === now.getMonth() && month.getFullYear() === now.getFullYear() ? today : dayKey(month);
      replaceSegments('calendar', monthSeg(month));
      byDay = null;
      draw();
      load();
    };
    const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };
    const at9 = (key) => { const d = fromDateOnly(key); d.setHours(9, 0, 0, 0); return d.toISOString(); };

    const offs = [
      on(container, 'click', '[data-action="prev"]', () => goMonth(-1)),
      on(container, 'click', '[data-action="next"]', () => goMonth(1)),
      on(container, 'click', '[data-action="today"]', () => {
        const now = new Date();
        month = new Date(now.getFullYear(), now.getMonth(), 1);
        selected = today;
        replaceSegments('calendar', monthSeg(month));
        byDay = null; draw(); load();
      }),
      on(container, 'click', '[data-action="select"]', (_e, el) => {
        selected = el.dataset.day;
        const d = fromDateOnly(selected);
        if (d.getMonth() !== month.getMonth()) { month = new Date(d.getFullYear(), d.getMonth(), 1); replaceSegments('calendar', monthSeg(month)); byDay = null; draw(); load(); return; }
        draw();
        if (window.matchMedia('(max-width: 1100px)').matches) container.querySelector('.cal-agenda')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }),
      on(container, 'click', '[data-action="type"]', (_e, el) => {
        types = { ...types, [el.dataset.type]: !types[el.dataset.type] };
        saveTypes(types);
        draw();
      }),
      on(container, 'click', '[data-action="toggle"]', act((_e, el) => {
        const row = find(el.dataset.type, el.dataset.id)?.row;
        return el.dataset.type === 'task' ? toggleTask(row) : toggleReminder(row);
      })),
      on(container, 'click', '[data-action="open"]', act((_e, el) => {
        const row = find(el.dataset.type, el.dataset.id)?.row;
        if (el.dataset.type === 'prospect') return editProspect(row);
        return el.dataset.type === 'task' ? editTask(row) : editReminder(row);
      })),
      on(container, 'click', '[data-action="move-pick"]', (_e, el) => {
        const input = el.parentElement.querySelector('[data-role="move-date"]');
        try {
          if (input.showPicker) { input.showPicker(); return; }
        } catch { /* showPicker non permesso: si prova col focus */ }
        input.focus();
        input.click();
      }),
      on(container, 'change', '[data-role="move-date"]', (_e, el) => { if (el.value) moveEvent(el.dataset.type, el.dataset.id, el.value); }),
      on(container, 'click', '[data-action="new-task"]', act(() => editTask(null, { due_date: selected }))),
      on(container, 'click', '[data-action="new-task-day"]', act(() => editTask(null, { due_date: selected }))),
      on(container, 'click', '[data-action="new-task-undated"]', act(() => editTask(null, {}))),
      on(container, 'click', '[data-action="new-reminder"]', act(() => editReminder(null, { remind_at: at9(selected) }))),
      on(container, 'click', '[data-action="new-reminder-day"]', act(() => editReminder(null, { remind_at: at9(selected) }))),
      on(container, 'click', '[data-action="reload"]', load),
      onDataChange(() => load()),
    ];

    draw();
    load();
    return () => {
      endDrag();
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('click', swallowClick, true);
      container.removeEventListener('contextmenu', noContext);
      offs.forEach((off) => off());
    };
  },
};
