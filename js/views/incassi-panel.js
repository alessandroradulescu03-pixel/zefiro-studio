/**
 * Pannello "Incassi" in cima a Preventivi (#/preventivi).
 * Card blu con l'incassato dell'anno e il grafico dei 12 mesi, confronto col mese scorso,
 * riquadri (questo mese, media al mese, da incassare) e ultimi incassi.
 * Dati: tabella incassi (supabase/incassi-schema.sql) + preventivi accettati.
 */

import { html, render, on } from '../utils/dom.js';
import { list, onDataChange } from '../core/api.js';
import { editIncasso, deleteIncasso, methodLabel, remainingByQuote } from '../services/incassi-service.js';
import { toast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { formatDate } from '../utils/format.js';

const euro = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(n || 0);
const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const AVATAR = ['#3B82F6', '#06B6D4', '#8B5CF6', '#10B981', '#6366F1', '#0EA5E9', '#14B8A6', '#7C3AED'];
const RECENT = 5;

const reduced = () => document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const colorFor = (s) => AVATAR[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];

/* Coordinate del grafico in percentuale (viewBox 0..100): così il pallino e i suggerimenti
   in HTML combaciano con la linea a qualsiasi larghezza. */
const X = (i) => 3 + (i * 94) / 11;
const TOP = 10; const BASE = 96;

/** Curva morbida che non "sfora" mai: tangenti orizzontali a ogni mese (niente valori sotto zero). */
function curve(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; const k = (x1 - x0) / 2;
    d += ` C${(x0 + k).toFixed(2)},${y0.toFixed(2)} ${(x1 - k).toFixed(2)},${y1.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}`;
  }
  return d;
}

function chart(months, lastIndex) {
  const shown = months.slice(0, lastIndex + 1);
  const max = Math.max(...shown, 1);
  const Y = (v) => BASE - (BASE - TOP) * (v / max);
  const pts = shown.map((v, i) => [X(i), Y(v)]);
  const line = curve(pts);
  const area = `${line} L${pts[pts.length - 1][0]},100 L${pts[0][0]},100 Z`;
  const ahead = lastIndex < 11 ? `M${X(lastIndex)},${BASE} L${X(11)},${BASE}` : '';
  const [ex, ey] = pts[pts.length - 1];
  return html`
    <div class="inc-chart">
      <div class="inc-chart__grid" aria-hidden="true"><i></i><i></i><i></i></div>
      <svg class="inc-chart__svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="incArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#9BE3FF" stop-opacity=".55"/><stop offset=".6" stop-color="#5CCBFF" stop-opacity=".12"/><stop offset="1" stop-color="#5CCBFF" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="incLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#9BE3FF"/><stop offset="1" stop-color="#FFFFFF"/>
          </linearGradient>
        </defs>
        ${ahead ? html`<path class="inc-chart__ahead" d="${ahead}"/>` : ''}
        <g class="inc-chart__reveal">
          <path class="inc-chart__area" d="${area}" fill="url(#incArea)"/>
          <path class="inc-chart__glowline" d="${line}"/>
          <path class="inc-chart__line" d="${line}" stroke="url(#incLine)"/>
        </g>
      </svg>
      <span class="inc-chart__dot" style="left:${ex}%;top:${ey}%" aria-hidden="true"></span>
      ${shown.map((v, i) => html`
        <span class="inc-col ${i === lastIndex ? 'is-now' : ''}" style="left:${X(i)}%;--y:${Y(v)}%" tabindex="0" aria-label="${MONTHS[i]}: ${euro(v)}">
          <span class="inc-col__tip"><small>${MONTHS[i]}</small>${euro(v)}</span>
        </span>`)}
      <div class="inc-chart__months" aria-hidden="true">
        ${MONTHS.map((m, i) => html`<span class="${i === lastIndex ? 'is-now' : i > lastIndex ? 'is-future' : ''}" style="left:${X(i)}%">${m.slice(0, 3)}</span>`)}
      </div>
    </div>`;
}

/** Conta da 0 al valore (solo la prima volta). */
function countUp(el, value) {
  if (!el || reduced()) return;
  const start = performance.now(); const ms = 1000;
  const tick = (now) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / ms);
    el.textContent = euro(value * (1 - Math.pow(1 - t, 3)));
    if (t < 1) requestAnimationFrame(tick); else el.textContent = euro(value);
  };
  requestAnimationFrame(tick);
}

export function mountIncassi(slot) {
  const now = new Date();
  const state = { year: now.getFullYear(), rows: null, quotes: [], error: '', all: false, counted: false };

  const draw = () => {
    if (state.error) {
      render(slot, html`<div class="inc-setup">${icon('info', 'icon--sm')}<span>${state.error}</span></div>`);
      return;
    }
    const rows = state.rows || [];
    const yearRows = rows.filter((r) => Number(r.received_on.slice(0, 4)) === state.year);
    const months = Array(12).fill(0);
    yearRows.forEach((r) => { months[Number(r.received_on.slice(5, 7)) - 1] += Number(r.amount); });
    const isCurrent = state.year === now.getFullYear();
    const lastIndex = isCurrent ? now.getMonth() : 11;
    const total = months.reduce((a, b) => a + b, 0);
    const thisMonth = isCurrent ? months[now.getMonth()] : 0;
    const prevValue = isCurrent
      ? (now.getMonth() ? months[now.getMonth() - 1] : rows.filter((r) => r.received_on.startsWith(`${state.year - 1}-12`)).reduce((a, r) => a + Number(r.amount), 0))
      : 0;
    const prevName = MONTHS[(now.getMonth() + 11) % 12].toLowerCase();
    const delta = prevValue ? Math.round(((thisMonth - prevValue) / prevValue) * 100) : null;
    const average = total / (lastIndex + 1);
    const best = months.indexOf(Math.max(...months));
    const rest = remainingByQuote(state.quotes, rows);
    const toCollect = [...rest.values()].reduce((a, b) => a + b, 0);
    const openQuotes = [...rest.values()].filter((v) => v > 0).length;
    const years = [...new Set([now.getFullYear(), ...rows.map((r) => Number(r.received_on.slice(0, 4)))])].sort();
    const shownRows = state.all ? yearRows : yearRows.slice(0, RECENT);

    render(slot, html`
      <section class="inc" aria-label="Incassi">
        <div class="inc-hero">
          <span class="inc-hero__winds" aria-hidden="true">
            <svg viewBox="0 0 600 200" preserveAspectRatio="none"><path d="M-20 70 C 80 30, 160 110, 260 70 S 440 30, 620 80"/><path d="M-20 120 C 100 80, 200 160, 320 115 S 500 80, 620 130"/><path d="M-20 160 C 120 130, 220 190, 360 155 S 520 130, 620 170"/></svg>
          </span>
          <img class="inc-hero__mark" src="assets/img/brand/zefiro-simbolo-trasparente.svg" alt="" aria-hidden="true">
          <div class="inc-hero__top">
            <img class="inc-hero__logo" src="assets/img/brand/zefiro-simbolo-trasparente.svg" alt="" aria-hidden="true">
            <span class="inc-hero__label">Incassato nel</span>
            <span class="inc-year">
              <button type="button" class="inc-year__btn" data-action="inc-year" data-d="-1" aria-label="Anno precedente" ${state.year <= years[0] ? 'disabled' : ''}>${icon('chevron-right', 'icon--sm')}</button>
              <strong>${state.year}</strong>
              <button type="button" class="inc-year__btn" data-action="inc-year" data-d="1" aria-label="Anno successivo" ${state.year >= now.getFullYear() ? 'disabled' : ''}>${icon('chevron-right', 'icon--sm')}</button>
            </span>
            <span class="inc-hero__cur">ZEFIRO · EUR</span>
          </div>
          <div class="inc-hero__amount" data-slot="inc-total">${state.rows ? euro(total) : '…'}</div>
          ${state.rows ? chart(months, lastIndex) : html`<div class="inc-chart inc-chart--loading"></div>`}
          <div class="inc-hero__bottom">
            <span class="inc-hero__meta">${yearRows.length ? `${yearRows.length} ${yearRows.length === 1 ? 'incasso' : 'incassi'} · mese migliore: ${MONTHS[best]}` : 'Nessun incasso registrato quest\'anno'}</span>
            ${isCurrent && delta !== null ? html`
              <span class="inc-pill ${delta < 0 ? 'is-down' : ''}"><b>${delta < 0 ? '↓' : '↑'} ${Math.abs(delta)}%</b> rispetto a ${prevName}</span>`
              : isCurrent && thisMonth > 0 ? html`<span class="inc-pill">${icon('sparkles', 'icon--sm')}Primo incasso di ${MONTHS[now.getMonth()].toLowerCase()}</span>` : ''}
          </div>
        </div>

        <div class="inc-tiles">
          <div class="inc-tile">
            <span class="inc-tile__ico">${icon('calendar', 'icon--sm')}</span>
            <span class="inc-tile__label">${isCurrent ? `Questo mese · ${MONTHS[now.getMonth()]}` : 'Totale anno'}</span>
            <strong class="inc-tile__value">${euro(isCurrent ? thisMonth : total)}</strong>
          </div>
          <div class="inc-tile">
            <span class="inc-tile__ico">${icon('activity', 'icon--sm')}</span>
            <span class="inc-tile__label">Media al mese</span>
            <strong class="inc-tile__value">${euro(average)}</strong>
          </div>
          <div class="inc-tile">
            <span class="inc-tile__ico">${icon('clock', 'icon--sm')}</span>
            <span class="inc-tile__label">Da incassare</span>
            <strong class="inc-tile__value">${euro(toCollect)}</strong>
            <small class="inc-tile__sub">${openQuotes ? `da ${openQuotes} ${openQuotes === 1 ? 'preventivo accettato' : 'preventivi accettati'}` : 'tutto incassato'}</small>
          </div>
          <button type="button" class="inc-tile inc-tile--add" data-action="inc-new">
            <span class="inc-tile__plus">${icon('plus')}</span>
            <strong>Registra incasso</strong>
          </button>
        </div>

        <div class="card inc-list">
          <div class="card__head">
            <h3 class="card__title">${icon('activity')}${state.all ? `Incassi del ${state.year}` : 'Ultimi incassi'}</h3>
            ${yearRows.length > RECENT ? html`<button type="button" class="btn btn--sm btn--ghost" data-action="inc-all">${state.all ? 'Mostra meno' : `Vedi tutti (${yearRows.length})`}</button>` : ''}
          </div>
          <div class="card__body">
            ${!state.rows ? html`<p class="crm-empty">Caricamento…</p>` : !shownRows.length ? html`
              <div class="inc-empty">${icon('sparkles', 'icon--sm')}<span>Quando un cliente ti paga, premi <strong>Registra incasso</strong>: qui vedrai tutto il tuo ${state.year}.</span></div>` : html`
              <ul class="inc-rows">
                ${shownRows.map((r) => {
                  const who = r.client?.name || r.description || 'Incasso';
                  return html`
                    <li class="inc-row">
                      <button type="button" class="inc-row__main" data-action="inc-edit" data-id="${r.id}">
                        <span class="inc-row__avatar" style="background:${colorFor(who)}">${who.trim().charAt(0).toUpperCase()}</span>
                        <span class="inc-row__text">
                          <strong>${who}</strong>
                          <small>${[r.client?.name ? r.description : '', r.quote?.number, formatDate(r.received_on), methodLabel(r.method)].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span class="inc-row__amount">+${euro(Number(r.amount))}</span>
                      </button>
                      <button type="button" class="icon-btn" data-action="inc-del" data-id="${r.id}" aria-label="Elimina incasso">${icon('trash', 'icon--sm')}</button>
                    </li>`;
                })}
              </ul>`}
          </div>
        </div>
      </section>`);

    if (state.rows && !state.counted) { state.counted = true; countUp(slot.querySelector('[data-slot="inc-total"]'), total); }
  };

  const load = async () => {
    try {
      const [rows, quotes] = await Promise.all([
        list('incassi', { select: '*,client:clients(id,name),quote:quotes(id,number,title)', order: 'received_on.desc,created_at.desc', limit: '5000' }),
        list('quotes', { select: 'id,total,status', status: 'eq.accettato', limit: '2000' }),
      ]);
      state.rows = rows; state.quotes = quotes; state.error = '';
    } catch (err) {
      state.error = ['PGRST205', '42P01'].includes(err.code)
        ? 'Gli incassi non sono ancora attivi: esegui supabase/incassi-schema.sql nel SQL Editor di Supabase.'
        : err.message;
    }
    draw();
  };

  const find = (id) => state.rows?.find((r) => r.id === id);
  const act = (fn) => async (...a) => { try { await fn(...a); } catch (err) { toast.error(err.message); } };
  const offs = [
    on(slot, 'click', '[data-action="inc-new"]', act(() => editIncasso())),
    on(slot, 'click', '[data-action="inc-edit"]', act((_e, el) => editIncasso(find(el.dataset.id)))),
    on(slot, 'click', '[data-action="inc-del"]', act((_e, el) => deleteIncasso(find(el.dataset.id)))),
    on(slot, 'click', '[data-action="inc-all"]', () => { state.all = !state.all; draw(); }),
    on(slot, 'click', '[data-action="inc-year"]', (_e, el) => { state.year += Number(el.dataset.d); state.all = false; state.counted = false; draw(); }),
    onDataChange((d) => { if (['incassi', 'quotes', 'clients'].includes(d.table)) load(); }),
  ];
  draw();
  load();
  return () => offs.forEach((off) => off());
}
