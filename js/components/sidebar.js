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
import { count, onDataChange, isShowingOfflineCopy } from '../core/api.js';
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
          <span class="sb__logo">${brandImage('assets/img/brand/zefiro-simbolo-trasparente.svg', { className: 'sb__symbol', width: 30, height: 24 })}<span class="sb__logo-open">${icon('chevrons-right', 'icon--sm')}</span></span>
          <span class="sb__brand-text"><strong>ZEFIRO</strong><small>Studio Manager</small></span>
        </a>
        <button type="button" class="sb__round sb__toggle" data-action="collapse-sidebar" aria-label="Riduci barra" title="Riduci barra">${icon('chevrons-left', 'icon--sm')}</button>
        <button type="button" class="sb__round sb__close" data-action="close-nav" aria-label="Chiudi menu">${icon('x', 'icon--sm')}</button>
      </div>

      <nav class="sb__nav" aria-label="Moduli">
        <span class="sb__pill" aria-hidden="true"></span>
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
          <span class="sb__orb" data-slot="ring" style="--p:0" role="progressbar" aria-label="Cose da fare di oggi completate" aria-valuemin="0" aria-valuemax="100">
            <svg class="sb__arc" viewBox="0 0 56 56" aria-hidden="true">
              <defs><linearGradient id="sbArc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FD3FF"/><stop offset=".55" stop-color="#39B8F4"/><stop offset="1" stop-color="#1D63E6"/></linearGradient></defs>
              <circle class="sb__arc-track" cx="28" cy="28" r="25.5"/>
              <circle class="sb__arc-fill" cx="28" cy="28" r="25.5" pathLength="100"/>
            </svg>
            <span class="sb__ring"><span class="sb__wave"></span><span class="sb__wave sb__wave--2"></span><img class="sb__ring-logo" src="assets/img/brand/zefiro-simbolo-trasparente.svg" alt="" aria-hidden="true"><span class="sb__ring-gloss" aria-hidden="true"></span><span class="sb__ring-pct" data-slot="ring-pct">–</span></span>
          </span>
          <span class="sb__today-text"><strong>Oggi</strong><small data-slot="today-label">Caricamento…</small><span class="sb__today-bar" aria-hidden="true"><i data-slot="today-bar"></i></span></span>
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

  const reduced = () => document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const act = (fn) => async () => { try { await fn(); } catch (err) { toast.error(err.message); } };
  on(el, 'click', '[data-action="close-nav"]', () => appState.set({ navOpen: false }));
  // riduci / espandi: prima le etichette sfumano, poi la barra cambia larghezza (niente salti)
  const appEl = el.closest('.app') || document.getElementById('app');
  let morph = null;
  on(el, 'click', '[data-action="collapse-sidebar"]', () => {
    if (reduced()) { updatePreferences({ sidebarCompact: true }); return; }
    appEl?.classList.add('is-sb-collapsing');
    clearTimeout(morph);
    morph = setTimeout(() => { appEl?.classList.remove('is-sb-collapsing'); updatePreferences({ sidebarCompact: true }); }, 150);
  });
  on(el, 'click', '.sb__brand.is-expander', (e) => {
    e.preventDefault();
    if (!reduced()) {
      appEl?.classList.add('is-sb-expanding');
      clearTimeout(morph);
      morph = setTimeout(() => appEl?.classList.remove('is-sb-expanding'), 900);
    }
    updatePreferences({ sidebarCompact: false });
  });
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

  /* ---------- voci sempre cliccabili ----------
     Nessuna voce viene nascosta: se l'elenco è più lungo della barra si scorre in modo
     fluido e le voci al bordo sfumano (assets/css/sidebar.css). */
  const updateMore = () => {
    nav.classList.toggle('has-more-below', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 4);
    nav.classList.toggle('has-more-above', nav.scrollTop > 4);
  };
  nav.addEventListener('scroll', updateMore, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(updateMore).observe(nav);
  requestAnimationFrame(updateMore);

  /* ---------- pillola blu che scorre sulla voce attiva ----------
     Un solo elemento che si sposta: durante il passaggio si allunga tra la voce di partenza
     e quella di arrivo (effetto "liquido"), poi si stringe sulla nuova. */
  const pill = nav.querySelector('.sb__pill');
  let pillRect = null;
  let pillAnim = null;
  let lastLink = null;
  const placePill = (animate) => {
    const link = nav.querySelector('.sb__item[aria-current="page"]');
    if (!link || link.offsetParent === null) { pill.classList.remove('is-on'); pillRect = null; return; }
    const n = nav.getBoundingClientRect();
    const r = link.getBoundingClientRect();
    const mode = appState.get().navMode;
    const next = {
      top: r.top - n.top + nav.scrollTop,
      left: r.left - n.left,
      width: r.width + (mode === 'full' ? 13 : 0), // barra aperta: arriva fino alla colonna
      height: r.height,
    };
    const px = (o) => ({ top: `${o.top}px`, left: `${o.left}px`, width: `${o.width}px`, height: `${o.height}px` });
    pillAnim?.cancel();
    Object.assign(pill.style, px(next));
    pill.classList.add('is-on');
    if (animate && pillRect && pill.animate && !reduced() && Math.abs(pillRect.top - next.top) > 2 && Math.abs(pillRect.left - next.left) < 2) {
      // "cometa": la pillola parte, la testa corre avanti e la coda la segue,
      // poi supera di un soffio la voce e si assesta. La scia è limitata: anche sui salti lunghi
      // resta una capsula, non una macchia che copre tutto il menu.
      const dist = next.top - pillRect.top;
      const dir = Math.sign(dist);
      const h = next.height;
      const trail = Math.min(Math.abs(dist) * 0.5, h * 0.85);
      const lerp = (t) => pillRect.top + dist * t;
      const mid = dir > 0
        ? { ...next, top: lerp(0.6) - trail, height: h + trail }
        : { ...next, top: lerp(0.6), height: h + trail };
      const settle = { ...next, top: next.top + dir * 3, height: h - 2 };
      const duration = Math.round(Math.min(620, Math.max(380, 340 + Math.abs(dist) * 0.45)));
      pillAnim = pill.animate([
        { ...px(pillRect), easing: 'cubic-bezier(0.55, 0, 0.45, 1)' },
        { ...px(mid), offset: 0.55, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
        { ...px(settle), offset: 0.84, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' },
        px(next),
      ], { duration });
      // la voce che lascia si spegne con dolcezza
      const leaving = lastLink !== link ? lastLink : null;
      nav.querySelectorAll('.sb__item.was-current').forEach((el) => el.classList.remove('was-current'));
      leaving?.classList.add('was-current');
      setTimeout(() => leaving?.classList.remove('was-current'), duration);
      link.classList.add('is-arriving');
      pill.classList.add('is-moving');
      const done = () => { link.classList.remove('is-arriving'); pill.classList.remove('is-moving'); };
      pillAnim.finished.then(done).catch(done);
    }
    pillRect = next;
    lastLink = link;
  };
  if ('ResizeObserver' in window) new ResizeObserver(() => placePill(false)).observe(nav);
  document.fonts?.ready.then(() => placePill(false));

  /* ---------- nomi nella barra chiusa ----------
     Il nome compare accanto all'icona, centrato in altezza, anche se l'elenco è scorso. */
  const tip = document.createElement('div');
  tip.className = 'sb-tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  let tipFor = null;
  const showTip = (target) => {
    if (appState.get().navMode !== 'rail' || !target) return;
    const text = target.dataset.tooltip;
    if (!text) return;
    tipFor = target;
    const r = target.getBoundingClientRect();
    const sb = el.querySelector('.sb').getBoundingClientRect();
    tip.textContent = text;
    tip.style.left = `${sb.right + 12}px`;
    tip.style.top = `${r.top + r.height / 2}px`;
    tip.classList.add('is-on');
  };
  const hideTip = () => { tipFor = null; tip.classList.remove('is-on'); };
  el.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-tooltip]'); if (t && t !== tipFor) showTip(t); });
  el.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !el.contains(e.relatedTarget) || !e.relatedTarget.closest('[data-tooltip]')) hideTip(); });
  el.addEventListener('focusin', (e) => showTip(e.target.closest('[data-tooltip]')));
  el.addEventListener('focusout', hideTip);
  nav.addEventListener('scroll', hideTip, { passive: true });
  window.addEventListener('hashchange', hideTip);

  /* ---------- numeri e anello di oggi ---------- */
  // la percentuale nell'anello conta fino al nuovo valore (solo quando cambia davvero)
  let shownPct = null; let pctRaf = 0;
  const setPct = (target) => {
    const out = el.querySelector('[data-slot="ring-pct"]');
    cancelAnimationFrame(pctRaf);
    if (target === null) { shownPct = null; out.textContent = '–'; return; }
    const from = shownPct ?? 0;
    shownPct = target;
    if (reduced() || from === target) { out.textContent = `${target}%`; return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 1100);
      out.textContent = `${Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3)))}%`;
      if (t < 1) pctRaf = requestAnimationFrame(step);
    };
    pctRaf = requestAnimationFrame(step);
  };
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
      const orb = el.querySelector('[data-slot="ring"]');
      orb.style.setProperty('--p', String(pct));
      orb.setAttribute('aria-valuenow', String(pct));
      orb.classList.toggle('is-empty', !todayAll);
      orb.classList.toggle('is-complete', Boolean(todayAll) && todayDone === todayAll);
      setPct(todayAll ? pct : null);
      el.querySelector('[data-slot="today-bar"]').style.transform = `scaleX(${pct / 100})`;
      el.querySelector('.sb__today').style.setProperty('--glow', String(pct / 100));
      el.querySelector('.sb__today').dataset.tooltip = todayAll ? `Oggi: ${todayDone}/${todayAll} fatte (${pct}%)` : 'Oggi: niente in scadenza';
      el.querySelector('[data-slot="today-label"]').textContent = !todayAll ? 'Niente in scadenza'
        : todayDone === todayAll ? `${todayDone} di ${todayAll} · tutto fatto`
        : `${todayDone} di ${todayAll} fatte`;
    } catch { /* offline o tabella mancante: niente numeri */ }
    loading = false;
  };
  const scheduleCounts = () => { clearTimeout(timer); timer = setTimeout(loadCounts, 700); };
  onDataChange(scheduleCounts);

  /* ---------- stato ---------- */
  let lastDb = null;
  let lastRoute = null;
  let lastMode = null;
  const update = (state) => {
    el.querySelectorAll('.nav-link').forEach((link) => {
      if (link.dataset.module === state.route?.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (state.route?.id !== lastRoute || state.navMode !== lastMode) {
      const animate = state.navMode === lastMode && lastRoute !== null;
      lastRoute = state.route?.id; lastMode = state.navMode;
      // la modalità cambia larghezza con una transizione: si aspetta che finisca
      requestAnimationFrame(() => placePill(animate));
      if (!animate) setTimeout(() => placePill(false), 360);
    }
    el.querySelector('[data-slot="strip-label"]').textContent = getModuleById(state.route?.id)?.label || '';
    // barra chiusa su computer: il logo riapre la barra
    const canExpand = state.navMode === 'rail' && window.matchMedia(DESKTOP_QUERY).matches;
    const brand = el.querySelector('.sb__brand');
    brand.classList.toggle('is-expander', canExpand);
    brand.dataset.tooltip = canExpand ? 'Espandi la barra' : '';
    brand.setAttribute('aria-label', canExpand ? 'Espandi la barra laterale' : 'ZEFIRO Studio Manager — Dashboard');
    el.querySelector('.sb__toggle').hidden = state.navMode !== 'full';

    const name = state.profile.name || 'Profilo da configurare';
    const ini = initials(state.profile.name);
    const avatar = el.querySelector('[data-slot="avatar"]');
    avatar.textContent = ini || '';
    if (!ini) avatar.innerHTML = String(icon('user', 'icon--sm'));
    el.querySelector('[data-slot="user-name"]').textContent = name;

    paintSync(state);

    if (state.dbStatus === 'ready' && lastDb !== 'ready') loadCounts();
    lastDb = state.dbStatus;
  };

  /* ---------- stato di sincronizzazione ----------
     "Sincronizzato" solo se il database ha risposto E c'è la rete E non si stanno
     mostrando i dati salvati sul dispositivo. */
  function paintSync(state = appState.get()) {
    const offline = !navigator.onLine || isShowingOfflineCopy();
    const sync = state.dbStatus === 'error' ? 'error'
      : state.dbStatus !== 'ready' ? 'connecting'
      : offline ? 'offline' : 'online';
    const user = el.querySelector('.sb__user');
    user.dataset.sync = sync;
    el.querySelector('[data-slot="db-dot"]').className = `dot sb__sync-dot ${{ online: 'dot--success', offline: 'dot--warning', connecting: 'dot--warning', error: 'dot--danger' }[sync]}`;
    el.querySelector('[data-slot="db-label"]').textContent = {
      online: 'Sincronizzato online', offline: 'Offline · ultimi dati salvati', connecting: 'Connessione…', error: 'Database non disponibile',
    }[sync];
  }
  window.addEventListener('online', () => paintSync());
  window.addEventListener('offline', () => paintSync());
  window.addEventListener('zefiro:connection', () => paintSync());

  update(appState.get());
  appState.subscribe(update);
  // a mezzanotte "oggi" cambia; e tornando sull'app i numeri si aggiornano
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleCounts(); });
}
