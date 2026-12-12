/**
 * Sidebar "a pillola" (stile assets/css/sidebar.css)
 * ------------------------------------------------------------------------
 * - Barra flottante col gradiente ZEFIRO, voci a pillola.
 * - Aperta (desktop): la voce attiva diventa bianca e si fonde con la striscia
 *   bianca a destra, che mostra il nome della sezione e tre azioni rapide.
 * - Chiusa (rail): icone tonde, quella attiva è un cerchio bianco; passando
 *   col mouse le icone vicine si ingrandiscono (effetto "dock").
 * - Pallini/numeri: contatti da gestire, cose da fare in scadenza, promemoria di oggi.
 * - In fondo: anello con le cose da fare di oggi completate e scheda profilo.
 * Modalità (full / rail / drawer) decise da js/app.js come prima.
 */

import { html, render, on } from '../utils/dom.js';
import { SECTIONS, MODULES, hrefFor, getModuleById } from '../config/modules.js';
import { appState } from '../core/state.js';
import { count, onDataChange } from '../core/api.js';
import { OPEN_REQUESTS } from '../config/crm.js';
import { updatePreferences } from '../services/settings-service.js';
import { editTask, editReminder } from '../services/crm-service.js';
import { icon, brandImage, BRAND } from './icons.js';
import { toast } from './toast.js';
import { initials } from '../utils/format.js';

export const DESKTOP_QUERY = '(min-width: 1101px)';

/** Numeri sulle voci: modulo → chiave dei conteggi. */
const BADGES = { requests: 'requests', tasks: 'tasks', reminders: 'reminders' };

const pad = (n) => String(n).padStart(2, '0');
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function mountSidebar(el) {
  render(el, html`
    <div class="sb">
      <div class="sb__head">
        <a class="sb__brand" href="${hrefFor('dashboard')}" aria-label="ZEFIRO Studio Manager — Dashboard">
          <span class="sb__logo">${brandImage('assets/img/brand/zefiro-simbolo-trasparente.svg', { className: 'sb__symbol', width: 30, height: 24 })}</span>
          <span class="sb__brand-text"><strong>ZEFIRO</strong><small>Studio Manager</small></span>
        </a>
        <button type="button" class="sb__round sb__toggle" data-action="collapse-sidebar" aria-label="Riduci barra" title="Riduci barra">${icon('chevrons-left', 'icon--sm')}</button>
        <button type="button" class="sb__round sb__close" data-action="close-nav" aria-label="Chiudi menu">${icon('x', 'icon--sm')}</button>
      </div>

      <nav class="sb__nav" aria-label="Moduli">
        <button type="button" class="sb__item sb__expand" data-action="expand-sidebar" aria-label="Espandi barra laterale" data-tooltip="Espandi">
          <span class="sb__ico">${icon('chevrons-right', 'icon--sm')}</span>
        </button>
        ${SECTIONS.map((section) => html`
          <div class="sb__section">
            <p class="sb__section-title" id="nav-${section.id}">${section.label}</p>
            <ul class="sb__list" aria-labelledby="nav-${section.id}">
              ${MODULES.filter((m) => m.section === section.id).map((m) => html`
                <li>
                  <a class="sb__item nav-link" href="${hrefFor(m.id)}" data-module="${m.id}" data-tooltip="${m.label}">
                    <span class="sb__ico">${icon(m.icon)}</span>
                    <span class="sb__label">${m.label}</span>
                    ${BADGES[m.id] ? html`<span class="sb__badge" data-badge="${BADGES[m.id]}" hidden></span>` : ''}
                    ${m.status === 'planned' ? html`<span class="sb__tag">Presto</span>` : ''}
                  </a>
                </li>`)}
            </ul>
          </div>`)}
      </nav>

      <div class="sb__foot">
        <a class="sb__today" href="${hrefFor('tasks')}" data-tooltip="Da fare oggi">
          <span class="sb__ring" data-slot="ring" style="--p:0"><span class="sb__ring-ico">${icon('target', 'icon--sm')}</span></span>
          <span class="sb__today-text"><strong>Oggi</strong><small data-slot="today-label">Caricamento…</small></span>
          <span class="sb__today-go">Vai</span>
        </a>
        <a class="sb__user user-chip" href="${hrefFor('settings', 'profilo')}" data-tooltip="Profilo">
          <span class="sb__avatar" data-slot="avatar"></span>
          <span class="sb__user-text">
            <strong data-slot="user-name"></strong>
            <small><span class="dot" data-slot="db-dot"></span><span data-slot="db-label"></span></small>
          </span>
          <span class="sb__more">${icon('more', 'icon--sm')}</span>
        </a>
      </div>

      <aside class="sb__strip" aria-label="Azioni rapide">
        <button type="button" class="sb__strip-main" data-action="quick-task" title="Nuova cosa da fare" aria-label="Nuova cosa da fare">${icon('plus')}</button>
        <span class="sb__strip-line"></span>
        <button type="button" class="sb__strip-btn" data-action="quick-reminder" title="Nuovo promemoria" aria-label="Nuovo promemoria">${icon('bell', 'icon--sm')}</button>
        <a class="sb__strip-btn" href="${hrefFor('calendar')}" title="Calendario" aria-label="Calendario">${icon('calendar', 'icon--sm')}</a>
        <span class="sb__strip-label" data-slot="strip-label"></span>
      </aside>
    </div>
  `);

  const act = (fn) => async () => { try { await fn(); } catch (err) { toast.error(err.message); } };
  on(el, 'click', '[data-action="close-nav"]', () => appState.set({ navOpen: false }));
  on(el, 'click', '[data-action="collapse-sidebar"]', () => updatePreferences({ sidebarCompact: true }));
  on(el, 'click', '[data-action="expand-sidebar"]', () => updatePreferences({ sidebarCompact: false }));
  on(el, 'click', '[data-action="quick-task"]', act(() => editTask(null, { due_date: todayKey() })));
  on(el, 'click', '[data-action="quick-reminder"]', act(() => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return editReminder(null, { remind_at: d.toISOString() }); }));

  // Nel drawer, la scelta di una voce chiude il menu
  on(el, 'click', '.nav-link, .user-chip, .sb__brand, .sb__today', () => {
    if (appState.get().navMode === 'drawer') appState.set({ navOpen: false });
  });

  /* ---------- effetto "dock" nella barra chiusa ---------- */
  const nav = el.querySelector('.sb__nav');
  let raf = 0;
  const dock = (y) => {
    nav.querySelectorAll('.sb__ico').forEach((ico) => {
      const r = ico.getBoundingClientRect();
      const d = Math.abs(y - (r.top + r.height / 2));
      const s = 1 + 0.32 * Math.max(0, 1 - d / 95);
      ico.style.setProperty('--dock', s.toFixed(3));
    });
  };
  const undock = () => nav.querySelectorAll('.sb__ico').forEach((ico) => ico.style.removeProperty('--dock'));
  nav.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || appState.get().navMode !== 'rail' || document.documentElement.dataset.motion === 'reduced') return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => dock(e.clientY));
  });
  nav.addEventListener('pointerleave', () => { cancelAnimationFrame(raf); undock(); });

  /* ---------- numeri e anello di oggi ---------- */
  let loading = false;
  let timer = null;
  const loadCounts = async () => {
    if (loading || appState.get().dbStatus !== 'ready') return;
    loading = true;
    try {
      const today = todayKey();
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const [requests, tasks, reminders, todayAll, todayDone] = await Promise.all([
        count('requests', { status: `in.(${OPEN_REQUESTS.join(',')})` }),
        count('tasks', { status: 'neq.fatto', due_date: `lte.${today}` }),
        count('reminders', { done: 'eq.false', remind_at: `lte.${end.toISOString()}` }),
        count('tasks', { due_date: `eq.${today}` }),
        count('tasks', { due_date: `eq.${today}`, status: 'eq.fatto' }),
      ]);
      const values = { requests, tasks, reminders };
      el.querySelectorAll('[data-badge]').forEach((b) => {
        const n = values[b.dataset.badge] || 0;
        b.hidden = !n;
        b.textContent = n > 99 ? '99+' : String(n);
      });
      const pct = todayAll ? Math.round((todayDone / todayAll) * 100) : 0;
      el.querySelector('[data-slot="ring"]').style.setProperty('--p', String(pct));
      el.querySelector('[data-slot="today-label"]').textContent = todayAll
        ? `${todayDone}/${todayAll} fatte · ${pct}%`
        : 'Niente in scadenza';
    } catch { /* offline o tabella mancante: niente numeri */ }
    loading = false;
  };
  const scheduleCounts = () => { clearTimeout(timer); timer = setTimeout(loadCounts, 700); };
  onDataChange(scheduleCounts);

  /* ---------- stato ---------- */
  let lastDb = null;
  const update = (state) => {
    el.querySelectorAll('.nav-link').forEach((link) => {
      if (link.dataset.module === state.route?.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    el.querySelector('[data-slot="strip-label"]').textContent = getModuleById(state.route?.id)?.label || '';
    el.querySelector('.sb__expand').hidden = !(state.navMode === 'rail' && window.matchMedia(DESKTOP_QUERY).matches);
    el.querySelector('.sb__toggle').hidden = state.navMode !== 'full';

    const name = state.profile.name || 'Profilo da configurare';
    const ini = initials(state.profile.name);
    const avatar = el.querySelector('[data-slot="avatar"]');
    avatar.textContent = ini || '';
    if (!ini) avatar.innerHTML = String(icon('user', 'icon--sm'));
    el.querySelector('[data-slot="user-name"]').textContent = name;

    const dot = el.querySelector('[data-slot="db-dot"]');
    dot.className = `dot ${state.dbStatus === 'ready' ? 'dot--success' : state.dbStatus === 'error' ? 'dot--danger' : 'dot--warning'}`;
    el.querySelector('[data-slot="db-label"]').textContent = state.dbStatus === 'ready' ? 'Sincronizzato online'
      : state.dbStatus === 'error' ? 'Database non disponibile' : 'Connessione…';

    if (state.dbStatus === 'ready' && lastDb !== 'ready') loadCounts();
    lastDb = state.dbStatus;
  };

  update(appState.get());
  appState.subscribe(update);
  // a mezzanotte "oggi" cambia; e tornando sull'app i numeri si aggiornano
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleCounts(); });
}
