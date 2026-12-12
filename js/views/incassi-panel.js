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

/** Linea morbida che passa per i punti (Catmull-Rom → curve di Bézier). */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function chart(months, lastIndex) {
  const W = 640; const H = 130; const top = 14; const bottom = 22;
  const shown = months.slice(0, lastIndex + 1);
  const max = Math.max(...shown, 1);
  const x = (i) => 8 + (i * (W - 16)) / 11;
  const y = (v) => top + (H - top - bottom) * (1 - v / max);
  const pts = shown.map((v, i) => [x(i), y(v)]);
  const line = smoothPath(pts);
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1][0]},${H - bottom} L${pts[0][0]},${H - bottom} Z` : '';
  const end = pts[pts.length - 1];
  return html`
    <svg class="inc-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Incassi mese per mese">
      <defs>
        <linearGradient id="incArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${area ? html`<path class="inc-chart__area" d="${area}" fill="url(#incArea)"/>` : ''}
      ${line ? html`<path class="inc-chart__line" d="${line}" pathLength="1"/>` : ''}
      ${shown.map((v, i) => html`<circle class="inc-chart__hit" cx="${x(i)}" cy="${y(v)}" r="14"><title>${MONTHS[i]}: ${euro(v)}</title></circle>`)}
      ${end ? html`<circle class="inc-chart__glow" cx="${end[0]}" cy="${end[1]}" r="9"/><circle class="inc-chart__dot" cx="${end[0]}" cy="${end[1]}" r="5"/>` : ''}
      ${MONTHS.map((m, i) => html`<text class="inc-chart__m ${i === lastIndex ? 'is-now' : ''}" x="${x(i)}" y="${H - 5}" text-anchor="middle">${m[0]}</text>`)}
    </svg>`;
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
          <div class="inc-hero__top">
            <span class="inc-hero__label">Incassato nel</span>
            <span class="inc-year">
              <button type="button" class="inc-year__btn" data-action="inc-year" data-d="-1" aria-label="Anno precedente" ${state.year <= years[0] ? 'disabled' : ''}>${icon('chevron-right', 'icon--sm')}</button>
              <strong>${state.year}</strong>
              <button type="button" class="inc-year__btn" data-action="inc-year" data-d="1" aria-label="Anno successivo" ${state.year >= now.getFullYear() ? 'disabled' : ''}>${icon('chevron-right', 'icon--sm')}</button>
            </span>
            <span class="inc-hero__cur">EUR</span>
          </div>
          <div class="inc-hero__amount" data-slot="inc-total">${state.rows ? euro(total) : '…'}</div>
          ${state.rows ? chart(months, lastIndex) : html`<div class="inc-chart inc-chart--loading"></div>`}
          <div class="inc-hero__bottom">
            <span class="inc-hero__meta">${yearRows.length ? `${yearRows.length} ${yearRows.length === 1 ? 'incasso' : 'incassi'} · mese migliore: ${MONTHS[best]}` : 'Nessun incasso registrato quest\'anno'}</span>
            ${isCurrent && delta !== null ? html`
              <span class="inc-pill ${delta < 0 ? 'is-down' : ''}">${delta < 0 ? '↓' : '↑'} ${Math.abs(delta)}% rispetto a ${prevName}</span>`
              : isCurrent && thisMonth > 0 ? html`<span class="inc-pill">Primo incasso di ${MONTHS[now.getMonth()].toLowerCase()} 🎉</span>` : ''}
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
