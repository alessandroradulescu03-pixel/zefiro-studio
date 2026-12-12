/**
 * Vista Dashboard.
 * Si aggiorna automaticamente quando cambia il database o il profilo.
 */

import { html, render, on } from '../utils/dom.js';
import { focusCard } from './tasks.js';
import { editTask, toggleTask } from '../services/crm-service.js';
import { onChange } from '../core/database.js';
import { onDataChange, list } from '../core/api.js';
import { appState } from '../core/state.js';
import { hrefFor } from '../config/modules.js';
import { ENTITY_TYPES, ACTIVITY_ACTIONS } from '../config/domain.js';
import { getDashboardData } from '../services/dashboard-service.js';
import { icon, brandImage, BRAND } from '../components/icons.js';
import { emptyState } from '../components/empty-state.js';
import { completeFx } from '../components/complete-fx.js';
import { toast } from '../components/toast.js';
import {
  greeting, formatDateLong, formatNumber, formatRelative, formatMonthShort, plural,
} from '../utils/format.js';

const STATS = [
  { key: 'clients', label: 'Clienti', icon: 'users', module: 'clients' },
  { key: 'activeProjects', label: 'Progetti attivi', icon: 'folder', module: 'projects' },
  { key: 'openRequests', label: 'Contatti da gestire', icon: 'inbox', module: 'requests' },
  { key: 'openTasks', label: 'Cose da fare', icon: 'check-square', module: 'tasks' },
];

export default {
  mount(container) {
    let data = null;
    let money; // undefined = in caricamento, null = non disponibile
    let disposed = false;
    sparkAnimated = false; // il grafico si "disegna" solo alla prima apertura, non a ogni aggiornamento

    const draw = () => {
      if (disposed) return;
      render(container, template(appState.get(), data, money));
    };

    const load = async () => {
      // incassi dell'anno: lettura a parte, se la tabella manca la card semplicemente non c'è
      const moneyReq = getMoney().catch(() => null);
      try {
        data = await getDashboardData();
        money = await moneyReq;
        draw();
      } catch (err) {
        console.error('[dashboard]', err);
        toast.error(err?.message || 'Impossibile caricare i dati della dashboard.');
      }
    };

    draw(); // scheletro immediato
    load();

    // Debounce leggero per scritture ravvicinate
    let pending;
    const reload = () => {
      clearTimeout(pending);
      pending = setTimeout(load, 120);
    };
    const offDb = onChange(reload);
    const offApi = onDataChange(reload);
    const offState = appState.subscribe((s, prev) => {
      if (s.profile !== prev.profile || s.studio !== prev.studio) draw();
    });

    // azioni del riquadro "Cosa fare adesso"
    const findTask = (id) => data?.focus?.find((t) => t.id === id);
    const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };
    const offActions = [
      on(container, 'click', '[data-action="edit"]', act((_e, el) => editTask(findTask(el.dataset.id)))),
      on(container, 'click', '[data-action="toggle"]', act(async (_e, el) => {
        const t = findTask(el.dataset.id);
        if (!t) return;
        await completeFx(el);
        await toggleTask(t);
        toast.success(`Fatto: ${t.title} ✔`);
      })),
    ];

    return () => {
      disposed = true;
      clearTimeout(pending);
      offDb();
      offApi();
      offState();
      offActions.forEach((off) => off());
    };
  },
};

/* ---------------- Template ---------------- */

function template(state, data, money) {
  const name = state.profile.name?.split(/\s+/)[0];
  return html`
    <div class="dash view-enter">
      <div class="dash-top" style="${money === null ? 'grid-template-columns:minmax(0,1fr)' : ''}">
        ${hero(state, name, data)}
        ${money === null ? '' : moneyCard(money)}
      </div>
      ${statsGrid(data)}
      ${data ? focusCard(data.focus, { compact: true }) : ''}
      ${data ? onboarding(state, data) : ''}
      <div class="dash-grid">
        ${deadlinesCard(data)}
        ${activityCard(data)}
      </div>
    </div>
  `;
}

function hero(state, name, data) {
  return html`
    <section class="hero" aria-labelledby="dash-title">
      ${heroWinds()}
      ${brandImage(BRAND.symbolDark, { className: 'hero__symbol' })}
      <div class="hero__content">
        <p class="hero__date">${icon('calendar', 'icon--sm')}<span>${formatDateLong()}</span></p>
        <h2 class="hero__title" id="dash-title">${greeting()}${name ? html`, <span>${name}</span>` : ''}</h2>
        <p class="hero__summary">${summary(state, data)}</p>
        ${data ? heroChips(data) : ''}
      </div>
      ${!state.profile.name ? html`
        <div class="hero__actions">
          <a class="btn btn--primary" href="${hrefFor('settings', 'profilo')}">${icon('user', 'icon--sm')}<span>Configura il profilo</span></a>
        </div>` : ''}
    </section>
  `;
}

/** Linee di vento che scorrono nella card principale (solo decorative). */
function heroWinds() {
  const paths = [
    'M-20 150 C 120 90, 240 210, 400 140 S 640 70, 820 150',
    'M-20 205 C 160 150, 300 260, 470 200 S 700 140, 820 210',
    'M-20 95 C 140 50, 280 140, 430 90 S 660 40, 820 100',
  ];
  return html`
    <div class="hero__winds" aria-hidden="true">
      <svg viewBox="0 0 800 260" preserveAspectRatio="none">
        <defs>
          <linearGradient id="zfWindGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#39B8F4" stop-opacity="0"/><stop offset=".5" stop-color="#7FD3FF"/><stop offset="1" stop-color="#39B8F4" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${paths.map((d) => html`<path class="w-base" d="${d}"/>`)}
        ${paths.map((d) => html`<path class="w-flow" d="${d}" pathLength="710"/>`)}
      </svg>
    </div>`;
}

/** Riassunto veloce con i numeri reali della dashboard. */
function heroChips(data) {
  const today = data.deadlines.filter((d) => d.days === 0).length;
  const chips = [];
  if (data.overdue) chips.push(html`<a class="hero__chip hero__chip--danger" href="${hrefFor('calendar')}"><i></i><b>${formatNumber(data.overdue)}</b> ${data.overdue === 1 ? 'scaduta' : 'scadute'}</a>`);
  chips.push(today
    ? html`<a class="hero__chip hero__chip--warn" href="${hrefFor('calendar')}"><i></i><b>${formatNumber(today)}</b> ${today === 1 ? 'scadenza oggi' : 'scadenze oggi'}</a>`
    : html`<span class="hero__chip"><i></i>Nessuna scadenza oggi</span>`);
  if (data.counts.openRequests) chips.push(html`<a class="hero__chip" href="${hrefFor('requests')}"><i></i><b>${formatNumber(data.counts.openRequests)}</b> ${data.counts.openRequests === 1 ? 'contatto da gestire' : 'contatti da gestire'}</a>`);
  return html`<div class="hero__chips">${chips}</div>`;
}

/* ---------------- Incassi dell'anno (tabella incassi) ---------------- */

const euro = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(n || 0);
let sparkAnimated = false;
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

async function getMoney() {
  const year = new Date().getFullYear();
  const rows = await list('incassi', { select: 'amount,received_on', received_on: `gte.${year}-01-01`, order: 'received_on.asc', limit: '5000' });
  const months = Array(12).fill(0);
  rows.forEach((r) => {
    const d = new Date(`${r.received_on}T12:00:00`);
    if (d.getFullYear() === year) months[d.getMonth()] += Number(r.amount) || 0;
  });
  const total = months.reduce((a, b) => a + b, 0);
  return { year, months, total, count: rows.length, month: new Date().getMonth() };
}

function moneyCard(m) {
  if (m === undefined) {
    return html`
      <div class="dash-money" aria-hidden="true">
        <div class="dash-money__top"><span class="dash-money__label">${icon('activity')}<span>Incassi</span></span></div>
        <span class="skeleton" style="display:block;width:60%;height:34px;margin-top:12px;background-color:rgba(255,255,255,.12)"></span>
        <span class="skeleton" style="display:block;width:40%;height:12px;margin-top:10px;background-color:rgba(255,255,255,.1)"></span>
      </div>`;
  }
  return html`
    <a class="dash-money" href="${hrefFor('quotes')}" aria-label="Incassato nel ${m.year}: ${euro(m.total)}. Apri Preventivi e incassi">
      <div class="dash-money__top">
        <span class="dash-money__label">${icon('activity')}<span>Incassato nel ${m.year}</span></span>
        <span class="dash-money__go">${icon('arrow-up-right', 'icon--sm')}</span>
      </div>
      <div class="dash-money__amount tabular" data-count>${euro(m.total)}</div>
      ${m.count ? html`
        <div class="dash-money__meta">
          <span>${MONTHS[m.month].replace(/^./, (c) => c.toUpperCase())}: <b>${euro(m.months[m.month])}</b></span>
          <span><b>${formatNumber(m.count)}</b> ${m.count === 1 ? 'incasso' : 'incassi'}</span>
        </div>
        ${spark(m.months, m.month)}` : html`<p class="dash-money__empty">Ancora nessun incasso registrato quest'anno.</p>`}
    </a>`;
}

/** Piccolo grafico ad area dei mesi passati dell'anno. */
function spark(months, last) {
  const shown = months.slice(0, last + 1);
  if (shown.length < 2) return '';
  const max = Math.max(...shown, 1);
  const X = (i) => (i / (shown.length - 1)) * 100;
  const Y = (v) => 92 - 76 * (v / max);
  const pts = shown.map((v, i) => [X(i), Y(v)]);
  let d = `M${pts[0][0]},${pts[0][1].toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; const k = (x1 - x0) / 2;
    d += ` C${(x0 + k).toFixed(2)},${y0.toFixed(2)} ${(x1 - k).toFixed(2)},${y1.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}`;
  }
  const out = html`
    <div class="dash-money__spark" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id="zfSparkArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#BDEBFF" stop-opacity=".55"/><stop offset="1" stop-color="#BDEBFF" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <g class="${sparkAnimated ? '' : 'sp-reveal'}">
          <path class="sp-area" d="${d} L100,100 L0,100 Z"/>
          <path class="sp-line" d="${d}"/>
        </g>
      </svg>
    </div>`;
  sparkAnimated = true;
  return out;
}

function summary(state, data) {
  if (!data) return 'Caricamento del riepilogo…';
  const { counts, overdue, deadlines } = data;
  const studio = state.studio.name || 'lo studio';
  const nothing = counts.clients + counts.activeProjects + counts.openRequests + counts.openTasks === 0;
  if (nothing) return `Benvenuto in Studio Manager. Qui troverai il riepilogo del lavoro di ${studio} non appena inizierai a inserire clienti e progetti.`;

  const parts = [];
  parts.push(`Hai ${plural(counts.activeProjects, 'progetto attivo', 'progetti attivi')} e ${plural(counts.openTasks, 'cosa da fare', 'cose da fare')}`);
  if (overdue) parts.push(`${plural(overdue, 'scadenza è già passata', 'scadenze sono già passate')}`);
  else if (deadlines.length) parts.push(`la prossima scadenza è ${dueLabel(deadlines[0].days).toLowerCase()}`);
  return `${parts.join('; ')}.`;
}

function statsGrid(data) {
  return html`
    <section class="stats" aria-label="Indicatori principali">
      ${STATS.map((s) => html`
        <a class="stat" href="${hrefFor(s.module)}">
          <div class="stat__top">
            <span class="stat__icon">${icon(s.icon)}</span>
            <span class="stat__arrow">${icon('arrow-up-right', 'icon--sm')}</span>
          </div>
          <div>
            <div class="stat__value">${data ? formatNumber(data.counts[s.key]) : html`<span class="skeleton" style="display:block"></span>`}</div>
            <div class="stat__label">${s.label}</div>
          </div>
        </a>`)}
    </section>
  `;
}

/** Checklist "Primi passi", basata su dati reali. Sparisce quando completata. */
function onboarding(state, data) {
  const steps = [
    { done: Boolean(state.profile.name), title: 'Configura il tuo profilo', desc: 'Nome e ruolo per personalizzare il gestionale', href: hrefFor('settings', 'profilo') },
    { done: Boolean(state.studio.email || state.studio.vat || state.studio.phone), title: 'Completa i dati dello studio', desc: 'Contatti e dati fiscali di ZEFIRO Digital Studio', href: hrefFor('settings', 'studio') },
    { done: data.counts.clients > 0, title: 'Aggiungi il primo cliente', desc: 'Dal modulo Clienti', href: hrefFor('clients') },
    { done: data.counts.totalProjects > 0, title: 'Crea il primo progetto', desc: 'Dal modulo Progetti', href: hrefFor('projects') },
  ];
  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return '';
  const pct = Math.round((completed / steps.length) * 100);

  return html`
    <section class="card" aria-labelledby="steps-title">
      <div class="card__head">
        <div>
          <h3 class="card__title" id="steps-title">${icon('rocket')}Primi passi</h3>
          <p class="card__subtitle">${completed} di ${steps.length} completati</p>
        </div>
        <span class="badge badge--info tabular">${pct}%</span>
      </div>
      <div class="card__body">
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Avanzamento configurazione">
          <div class="progress__bar" style="width:${pct}%"></div>
        </div>
        <div class="steps" style="margin-top:var(--sp-5)">
          ${steps.map((s) => html`
            <a class="step ${s.done ? 'is-done' : ''}" href="${s.href}">
              <span class="step__check">${icon('check', 'icon--sm')}</span>
              <span class="step__body">
                <span class="step__title" style="display:block">${s.title}</span>
                <span class="step__desc">${s.desc}</span>
              </span>
              <span class="step__go">${icon('chevron-right', 'icon--sm')}</span>
              <span class="sr-only">${s.done ? '(completato)' : '(da fare)'}</span>
            </a>`)}
        </div>
      </div>
    </section>
  `;
}

function deadlinesCard(data) {
  return html`
    <section class="card" aria-labelledby="deadlines-title">
      <div class="card__head">
        <div>
          <h3 class="card__title" id="deadlines-title">${icon('clock')}Prossime scadenze</h3>
          <p class="card__subtitle">Progetti, cose da fare, preventivi e promemoria nei prossimi 30 giorni</p>
        </div>
      </div>
      <div class="card__body">
        ${!data ? skeletonRows() : data.deadlines.length ? html`
          <ul class="list-rows">
            ${data.deadlines.map((d) => {
              const type = ENTITY_TYPES[d.type];
              const date = new Date(d.date);
              return html`
                <li class="list-row">
                  <span class="deadline__date" aria-hidden="true">
                    <span class="deadline__day">${date.getDate()}</span>
                    <span class="deadline__month">${formatMonthShort(date)}</span>
                  </span>
                  <div class="list-row__main">
                    <p class="list-row__title"><a class="dash-link" href="${['project', 'quote'].includes(d.type) ? hrefFor(type.module, d.id) : hrefFor(type.module)}">${d.title}</a></p>
                    <p class="list-row__meta">${type.label}</p>
                  </div>
                  <span class="badge ${badgeFor(d.days)}">${dueLabel(d.days)}</span>
                </li>`;
            })}
          </ul>` : emptyState({
            icon: 'calendar',
            title: 'Nessuna scadenza in programma',
            text: 'Le scadenze di progetti, cose da fare, preventivi e promemoria compariranno qui automaticamente.',
            compact: true,
            actions: [{ label: 'Apri il calendario', href: hrefFor('calendar'), icon: 'calendar' }],
          })}
      </div>
    </section>
  `;
}

function activityCard(data) {
  return html`
    <section class="card" aria-labelledby="activity-title">
      <div class="card__head">
        <div>
          <h3 class="card__title" id="activity-title">${icon('activity')}Ultime operazioni</h3>
          <p class="card__subtitle">Le ultime operazioni registrate nel gestionale</p>
        </div>
      </div>
      <div class="card__body">
        ${!data ? skeletonRows() : data.recent.length ? html`
          <ul class="list-rows">
            ${data.recent.map((a) => {
              const type = ENTITY_TYPES[a.entityType] || { label: 'Elemento', icon: 'info' };
              return html`
                <li class="list-row">
                  <span class="list-row__icon">${icon(type.icon, 'icon--sm')}</span>
                  <div class="list-row__main">
                    <p class="list-row__title">${a.title}</p>
                    <p class="list-row__meta">${type.label} ${ACTIVITY_ACTIONS[a.action] || a.action}</p>
                  </div>
                  <time class="list-row__meta" datetime="${a.createdAt}">${formatRelative(a.createdAt)}</time>
                </li>`;
            })}
          </ul>` : emptyState({
            icon: 'activity',
            title: 'Ancora nessuna operazione',
            text: 'Ogni operazione su clienti, progetti e preventivi verrà registrata qui, così avrai sempre sotto controllo cosa è cambiato.',
            compact: true,
            actions: [{ label: 'Vai alla timeline', href: hrefFor('timeline'), icon: 'arrow-right' }],
          })}
      </div>
    </section>
  `;
}

function skeletonRows() {
  return html`
    <div class="list-rows" aria-hidden="true">
      ${[1, 2, 3].map(() => html`
        <div class="list-row">
          <span class="skeleton" style="width:36px;height:36px"></span>
          <div class="list-row__main">
            <span class="skeleton" style="display:block;width:60%;height:12px"></span>
            <span class="skeleton" style="display:block;width:35%;height:10px;margin-top:8px"></span>
          </div>
        </div>`)}
    </div>
  `;
}

function dueLabel(days) {
  if (days < -1) return `Scaduta da ${-days} giorni`;
  if (days === -1) return 'Scaduta ieri';
  if (days === 0) return 'Oggi';
  if (days === 1) return 'Domani';
  return `Tra ${days} giorni`;
}

function badgeFor(days) {
  if (days < 0) return 'badge--danger';
  if (days <= 2) return 'badge--warning';
  return 'badge--info';
}
