/**
 * Prospect (#/prospect): aziende da contattare per proporre un sito.
 * Si possono aggiungere a mano o importare da un file CSV (es. il foglio
 * "Prospect siti Lombardia" scaricato come CSV).
 */

import { html, render, on } from '../utils/dom.js';
import { hrefFor } from '../config/modules.js';
import { list, insertMany, onDataChange } from '../core/api.js';
import { PROSPECT_STATUS, OPEN_PROSPECTS, WEBSITE_STATUS, PRIORITY } from '../config/crm.js';
import {
  editProspect, setProspectStatus, convertProspectToClient, deleteRow, normalizeInstagram,
} from '../services/crm-service.js';
import { confirmDialog } from '../components/modal.js';
import { emptyState } from '../components/empty-state.js';
import { toast } from '../components/toast.js';
import { icon } from '../components/icons.js';
import { formatNumber } from '../utils/format.js';
import { contactButtons, openComposer, bindContactLog } from '../components/contact.js';
import { badge, pageHead, button, toolbar, row, loadingList, errorBox, due } from './crm-ui.js';

const STATUS_FILTER = [
  { value: 'aperti', label: 'Da lavorare' },
  ...PROSPECT_STATUS.map((o) => ({ value: o.value, label: o.label })),
  { value: 'tutti', label: 'Tutti' },
];

const STATS = [
  { key: 'da_contattare', label: 'Da contattare', icon: 'flag' },
  { key: 'contattato', label: 'Contattati / demo', icon: 'phone', also: ['demo_inviata'] },
  { key: 'interessato', label: 'Interessati', icon: 'rocket' },
  { key: 'cliente', label: 'Diventati clienti', icon: 'users' },
];

export default {
  mount(container) {
    const state = { q: '', status: 'aperti', province: '', rows: null, error: '' };

    render(container, html`
      <div class="view-enter">
        ${pageHead({
          title: 'Prospect',
          text: 'Aziende a cui proporre un sito: chi contattare, chi hai già sentito e come è andata.',
          actions: html`${button('import', 'Importa CSV', { iconName: 'upload' })}${button('new', 'Nuovo prospect', { primary: true })}`,
        })}
        <input type="file" accept=".csv,text/csv" data-role="csv" hidden>
        <div data-slot="stats"></div>
        <div data-slot="toolbar"></div>
        <div class="card"><div class="card__body" data-slot="list"></div></div>
      </div>`);
    const slots = {
      stats: container.querySelector('[data-slot="stats"]'),
      toolbar: container.querySelector('[data-slot="toolbar"]'),
      list: container.querySelector('[data-slot="list"]'),
    };
    const fileInput = container.querySelector('[data-role="csv"]');

    /* ---------- disegno ---------- */

    const countOf = (s) => (state.rows || []).filter((r) => r.status === s.key || s.also?.includes(r.status)).length;

    const drawStats = () => render(slots.stats, html`
      <section class="stats prospect-stats" aria-label="Riepilogo prospect">
        ${STATS.map((s) => html`
          <button type="button" class="stat ${state.status === s.key ? 'is-active' : ''}" data-action="stat" data-status="${s.key}">
            <div class="stat__top"><span class="stat__icon">${icon(s.icon)}</span></div>
            <div>
              <div class="stat__value">${state.rows ? formatNumber(countOf(s)) : html`<span class="skeleton" style="display:block"></span>`}</div>
              <div class="stat__label">${s.label}</div>
            </div>
          </button>`)}
      </section>`);

    const provinces = () => [...new Set((state.rows || []).map((r) => r.province).filter(Boolean))].sort();

    const drawToolbar = () => render(slots.toolbar, toolbar({
      search: state.q,
      placeholder: 'Cerca per nome, settore, città o @instagram…',
      filters: [
        { name: 'status', label: 'Stato', options: STATUS_FILTER, value: state.status },
        { name: 'province', label: 'Provincia', options: [{ value: '', label: 'Tutte le province' }, ...provinces().map((p) => ({ value: p, label: p }))], value: state.province },
      ],
    }));

    const visible = () => {
      const q = state.q.toLowerCase();
      return (state.rows || []).filter((r) => {
        if (state.status === 'aperti' && !OPEN_PROSPECTS.includes(r.status)) return false;
        if (!['aperti', 'tutti'].includes(state.status) && r.status !== state.status
          && !(state.status === 'contattato' && r.status === 'demo_inviata')) return false;
        if (state.province && r.province !== state.province) return false;
        if (!q) return true;
        return [r.name, r.sector, r.city, r.instagram, r.notes].some((v) => (v || '').toLowerCase().includes(q));
      });
    };

    const igUrl = (handle) => `https://www.instagram.com/${encodeURIComponent(handle.replace(/^@/, ''))}/`;

    const quickActions = (p) => html`
      ${contactButtons(p, { compact: true })}
      ${p.phone || p.email || p.instagram ? html`<button type="button" class="icon-btn prospect-write" data-action="compose" data-id="${p.id}" aria-label="Scrivi a ${p.name}" title="Messaggio pronto (WhatsApp o email)">${icon('sparkles', 'icon--sm')}</button>` : ''}
      ${p.instagram ? html`<a class="icon-btn" href="${igUrl(p.instagram)}" target="_blank" rel="noopener noreferrer" aria-label="Apri Instagram di ${p.name}" title="Instagram">${icon('instagram', 'icon--sm')}</a>` : ''}
      ${p.status === 'da_contattare' ? html`<button type="button" class="btn btn--sm" data-action="contacted" data-id="${p.id}">${icon('check', 'icon--sm')}<span>Contattato</span></button>` : ''}
      ${['contattato', 'demo_inviata', 'interessato'].includes(p.status) ? html`<button type="button" class="btn btn--sm" data-action="convert" data-id="${p.id}">${icon('users', 'icon--sm')}<span>Fai cliente</span></button>` : ''}
      ${p.status === 'cliente' && p.client_id ? html`<a class="btn btn--sm" href="${hrefFor('clients', p.client_id)}">${icon('arrow-up-right', 'icon--sm')}<span>Scheda</span></a>` : ''}
      <button type="button" class="icon-btn" data-action="delete" data-id="${p.id}" aria-label="Elimina ${p.name}" title="Elimina">${icon('trash', 'icon--sm')}</button>`;

    const drawList = () => {
      if (state.error) return render(slots.list, errorBox(state.error));
      if (!state.rows) return render(slots.list, loadingList());
      const rows = visible();
      if (!rows.length) {
        return render(slots.list, emptyState(state.rows.length
          ? { icon: 'search', title: 'Nessun prospect trovato', text: 'Prova a cambiare la ricerca o i filtri.', compact: true }
          : {
            icon: 'flag', title: 'Ancora nessun prospect',
            text: 'Aggiungi un\'azienda a mano oppure importa un elenco da un file CSV (Attività, Città, Settore, Telefono, Instagram, Sito, Stato, Note).',
            actions: [{ label: 'Importa CSV', action: 'import', icon: 'upload' }, { label: 'Nuovo prospect', action: 'new', primary: true, icon: 'plus' }],
          }));
      }
      render(slots.list, html`<ul class="crm-list prospect-list">${rows.map((p) => row({
        id: p.id, action: 'edit',
        title: html`${p.name}${p.priority === 'alta' ? html` ${badge(PRIORITY, 'alta')}` : ''}`,
        meta: [p.sector, [p.city, p.province && !p.city.includes(`(${p.province})`) ? `(${p.province})` : ''].filter(Boolean).join(' '), p.phone, p.instagram].filter(Boolean).join(' · ') || 'Nessun dato di contatto',
        aside: html`
          ${OPEN_PROSPECTS.includes(p.status) && p.follow_up_date ? due(p.follow_up_date) : ''}
          ${badge(WEBSITE_STATUS, p.website_status)}
          ${badge(PROSPECT_STATUS, p.status)}
          ${quickActions(p)}`,
        muted: ['non_interessato', 'cliente'].includes(p.status),
      }))}</ul>`);
    };

    const draw = () => { drawStats(); drawList(); };

    /* ---------- dati ---------- */

    const load = async () => {
      state.error = '';
      try { state.rows = await list('prospects', { order: 'created_at.asc', limit: '2000' }); } catch (err) {
        state.error = ['PGRST205', '42P01'].includes(err.code)
          ? 'La tabella dei prospect non esiste ancora: esegui supabase/prospects-schema.sql in Supabase.'
          : err.message;
      }
      drawToolbar();
      draw();
    };

    const find = (id) => state.rows?.find((r) => r.id === id);
    const act = (fn) => async (...args) => { try { await fn(...args); } catch (err) { toast.error(err.message); } };

    /* ---------- importazione CSV ---------- */

    const importCsv = async (file) => {
      const text = await file.text();
      const parsed = parseProspectsCsv(text);
      if (!parsed.length) { toast.error('Nel file non ho trovato righe valide: serve almeno la colonna "Attività" (o "Nome").'); return; }
      const known = new Set((state.rows || []).map((r) => r.name.trim().toLowerCase()));
      const fresh = parsed.filter((p) => !known.has(p.name.toLowerCase()));
      const skipped = parsed.length - fresh.length;
      if (!fresh.length) { toast.success('Erano già tutti in elenco: nessun prospect aggiunto.'); return; }
      const ok = await confirmDialog({
        title: `Importare ${fresh.length} prospect?`,
        message: skipped ? `${skipped} ${skipped === 1 ? 'è già' : 'sono già'} in elenco con lo stesso nome e ${skipped === 1 ? 'verrà saltato' : 'verranno saltati'}.` : 'Verranno aggiunti tutti all\'elenco.',
        confirmLabel: 'Importa',
      });
      if (!ok) return;
      for (let i = 0; i < fresh.length; i += 200) await insertMany('prospects', fresh.slice(i, i + 200));
      toast.success(`Importati ${fresh.length} prospect.`);
    };

    const offs = [
      on(container, 'click', '[data-action="new"]', act(() => editProspect())),
      on(container, 'click', '[data-action="import"]', () => fileInput.click()),
      on(container, 'change', '[data-role="csv"]', act(async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (file) await importCsv(file);
      })),
      on(container, 'click', '[data-action="reload"]', load),
      on(container, 'click', '[data-action="edit"]', act((_e, el) => editProspect(find(el.dataset.id)))),
      on(container, 'click', '[data-action="compose"]', (_e, el) => {
        const p = find(el.dataset.id);
        const first = p.status === 'da_contattare';
        openComposer(p, {
          kind: 'prospect',
          template: first ? 'proposta' : p.status === 'contattato' ? 'demo' : 'ricontatto',
          log: !first,
          onSent: act(async (_ch, tpl) => {
            if (tpl === 'demo' && ['da_contattare', 'contattato'].includes(p.status)) { await setProspectStatus(p, 'demo_inviata'); toast.success('Segnato come "Demo inviata".'); }
            else if (first) { await setProspectStatus(p, 'contattato'); toast.success('Segnato come contattato.'); }
          }),
        });
      }),
      bindContactLog(container, (pid) => find(pid), 'prospect'),
      on(container, 'click', '[data-action="contacted"]', act(async (_e, el) => { await setProspectStatus(find(el.dataset.id), 'contattato'); toast.success('Segnato come contattato.'); })),
      on(container, 'click', '[data-action="convert"]', act(async (_e, el) => {
        const client = await convertProspectToClient(find(el.dataset.id));
        if (client) location.hash = hrefFor('clients', client.id);
      })),
      on(container, 'click', '[data-action="delete"]', act((_e, el) => { const p = find(el.dataset.id); return deleteRow('prospects', p, p.name); })),
      on(container, 'click', '[data-action="stat"]', (_e, el) => {
        state.status = state.status === el.dataset.status ? 'aperti' : el.dataset.status;
        drawToolbar();
        draw();
      }),
      on(container, 'input', '[data-role="search"]', (_e, el) => { state.q = el.value.trim(); drawList(); }),
      on(container, 'change', '[data-role="filter"]', (_e, el) => { state[el.dataset.name] = el.value; draw(); }),
      onDataChange((d) => { if (['prospects', 'clients'].includes(d.table)) load(); }),
    ];

    draw();
    load();
    return () => offs.forEach((off) => off());
  },
};

/* ======================= CSV ======================= */

/** Legge un CSV (separatore , oppure ;) con virgolette e a capo nei campi. */
export function parseCsv(text) {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let rowBuf = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { rowBuf.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      rowBuf.push(cell); rows.push(rowBuf); rowBuf = []; cell = '';
    } else cell += ch;
  }
  if (cell || rowBuf.length) { rowBuf.push(cell); rows.push(rowBuf); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADERS = {
  name: ['attività', 'attivita', 'nome', 'azienda', 'name', 'ragione sociale'],
  city: ['città', 'citta', 'comune', 'city'],
  province: ['provincia', 'prov', 'province'],
  sector: ['settore', 'categoria', 'sector'],
  phone: ['telefono', 'tel', 'cellulare', 'phone'],
  email: ['email', 'e-mail', 'mail'],
  instagram: ['instagram', 'ig'],
  website: ['sito', 'sito web', 'website', 'web'],
  status: ['stato', 'status'],
  source: ['fonte', 'provenienza', 'source'],
  notes: ['note', 'notes'],
};

const norm = (s) => String(s || '').trim().toLowerCase();

function websiteFrom(value) {
  const v = norm(value);
  if (/^https?:\/\/|\.[a-z]{2,}(\/|$)/.test(v)) return { website: String(value).trim(), website_status: 'ha_sito' };
  if (!v || v.includes('verific')) return { website: '', website_status: 'da_verificare' };
  if (v.includes('nessun') || v === 'no') return { website: '', website_status: 'nessuno' };
  if (v.includes('social') || v.includes('instagram')) return { website: '', website_status: 'solo_social' };
  if (v.includes('vecchio')) return { website: '', website_status: 'vecchio' };
  if (v.startsWith('s') || v.includes('ha ')) return { website: '', website_status: 'ha_sito' };
  return { website: '', website_status: 'da_verificare' };
}

function statusFrom(value) {
  const v = norm(value);
  const hit = PROSPECT_STATUS.find((o) => norm(o.label) === v || o.value === v);
  if (hit) return hit.value;
  if (v.startsWith('non')) return 'non_interessato';
  if (v.startsWith('contatt')) return 'contattato';
  if (v.includes('demo')) return 'demo_inviata';
  if (v.startsWith('interess')) return 'interessato';
  if (v.includes('client')) return 'cliente';
  return 'da_contattare';
}

/** Trasforma il CSV in righe pronte per la tabella "prospects". */
export function parseProspectsCsv(text) {
  const [head, ...body] = parseCsv(text);
  if (!head) return [];
  const col = {};
  head.forEach((h, i) => {
    const key = Object.keys(HEADERS).find((k) => HEADERS[k].includes(norm(h)));
    if (key && col[key] === undefined) col[key] = i;
  });
  if (col.name === undefined) return [];
  const get = (r, k) => (col[k] === undefined ? '' : String(r[col[k]] ?? '').trim());

  const seen = new Set();
  return body.map((r) => {
    const name = get(r, 'name').slice(0, 160);
    if (!name || seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    let city = get(r, 'city');
    let province = get(r, 'province').toUpperCase();
    const m = city.match(/\(([A-Za-z]{2})\)\s*$/);
    if (m) { province = province || m[1].toUpperCase(); city = city.replace(m[0], '').trim(); }
    const instagram = normalizeInstagram(get(r, 'instagram'));
    const site = websiteFrom(get(r, 'website'));
    if (site.website_status === 'nessuno' && instagram) site.website_status = 'solo_social';
    return {
      name,
      city: city.slice(0, 120),
      province: province.slice(0, 10),
      sector: get(r, 'sector').slice(0, 80),
      phone: get(r, 'phone').replace(/^'/, '').slice(0, 40),
      email: get(r, 'email').slice(0, 200),
      instagram: instagram.slice(0, 120),
      ...site,
      status: statusFrom(get(r, 'status')),
      source: (get(r, 'source') || 'Importazione CSV').slice(0, 60),
      notes: get(r, 'notes').slice(0, 10000),
    };
  }).filter(Boolean);
}
