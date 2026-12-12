/**
 * Contattare un cliente: chiamata, WhatsApp, email e messaggi pronti.
 *
 * contactButtons(client)            → pulsanti rapidi (scheda cliente, elenco)
 * openComposer(client, { quote })   → finestra "Scrivi al cliente" con modelli
 * openComposer(prospect, { kind: 'prospect' }) → modelli per proporre il sito
 *
 * Non manda nulla da solo: apre WhatsApp o il programma di posta con il
 * testo già scritto, e segna il contatto nella timeline.
 */

import { html } from '../utils/dom.js';
import { dismissOverlay } from '../utils/motion.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { appState } from '../core/state.js';
import { logActivity } from '../services/activity-service.js';
import { formatDate } from '../utils/format.js';

/* ---------- numeri e link ---------- */

/** Numero per wa.me: solo cifre, con prefisso internazionale (Italia di default). */
export function waNumber(phone = '') {
  let p = String(phone).trim().replace(/[^\d+]/g, '');
  if (!p) return '';
  if (p.startsWith('+')) p = p.slice(1);
  else if (p.startsWith('00')) p = p.slice(2);
  else if (/^(3\d{8,9}|0\d{5,10})$/.test(p)) p = `39${p}`; // cellulare o fisso italiano
  return p.length >= 8 ? p : '';
}

export const telHref = (phone = '') => (phone ? `tel:${String(phone).replace(/[^\d+]/g, '')}` : '');
export const waHref = (phone, text = '') => {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '';
};
export const mailHref = (email, subject = '', body = '') => {
  if (!email) return '';
  const q = [subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean).join('&');
  return `mailto:${email}${q ? `?${q}` : ''}`;
};

const CHANNEL_LABEL = { phone: 'chiamata', whatsapp: 'WhatsApp', email: 'email', instagram: 'Instagram' };

/** Account Instagram dello studio da cui scrivere i messaggi diretti. */
export const STUDIO_INSTAGRAM = 'zefiro.web';

const igHandle = (v = '') => String(v).trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
/** Chat Instagram diretta con il profilo (il testo non si può precompilare: va incollato). */
export const igDmHref = (v) => (igHandle(v) ? `https://ig.me/m/${encodeURIComponent(igHandle(v))}` : '');

/** Telefono o tablet: lì il link ig.me va aperto nella stessa scheda, così iOS/Android passano all'app Instagram. */
const isPhone = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); // iPad con iPadOS

/** Segna il contatto nella timeline (non blocca se fallisce). */
export function logContact(client, channel, what = '', entityType = 'client') {
  if (!client?.id) return;
  logActivity({
    entityType, entityId: client.id, action: 'contacted',
    title: `${client.name} — ${CHANNEL_LABEL[channel] || channel}${what ? ` · ${what}` : ''}`,
  }).catch(() => {});
}

/* ---------- pulsanti rapidi ---------- */

/**
 * Pulsanti Chiama / WhatsApp / Email / Scrivi.
 * compact: solo icone (per le righe dell'elenco).
 */
export function contactButtons(c, { compact = false } = {}) {
  const tel = telHref(c.phone);
  const wa = waHref(c.phone);
  const mail = mailHref(c.email);
  const items = [
    tel && { href: tel, channel: 'phone', label: 'Chiama', ic: 'phone', title: `Chiama ${c.phone}` },
    wa && { href: wa, channel: 'whatsapp', label: 'WhatsApp', ic: 'message', title: `Scrivi su WhatsApp a ${c.phone}`, blank: true },
    mail && { href: mail, channel: 'email', label: 'Email', ic: 'mail', title: `Scrivi a ${c.email}` },
  ].filter(Boolean);
  if (compact) {
    return html`<span class="contact-mini">${items.map((it) => html`
      <a class="icon-btn contact-mini__btn contact-mini__btn--${it.channel}" href="${it.href}" data-contact="${it.channel}" data-id="${c.id}"
         title="${it.title}" aria-label="${it.title}" ${it.blank ? html`target="_blank" rel="noopener noreferrer"` : ''}>${icon(it.ic, 'icon--sm')}</a>`)}</span>`;
  }
  return html`
    <div class="contact-bar">
      ${items.map((it) => html`
        <a class="contact-bar__btn contact-bar__btn--${it.channel}" href="${it.href}" data-contact="${it.channel}" data-id="${c.id}" title="${it.title}"
           ${it.blank ? html`target="_blank" rel="noopener noreferrer"` : ''}>
          <span class="contact-bar__icon">${icon(it.ic)}</span><span>${it.label}</span>
        </a>`)}
      <button type="button" class="contact-bar__btn contact-bar__btn--write" data-action="compose" ${items.length ? '' : 'disabled'}>
        <span class="contact-bar__icon">${icon('sparkles')}</span><span>Messaggio pronto</span>
      </button>
    </div>
    ${items.length ? '' : html`<p class="contact-bar__empty">${icon('info', 'icon--sm')}Aggiungi telefono o email nella scheda (Modifica) per contattarlo da qui.</p>`}`;
}

/* ---------- modelli di messaggio ---------- */

const money = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
const firstName = (c) => (c.contact_name || (c.kind === 'privato' ? c.name : '') || '').trim().split(/\s+/)[0] || '';

const WEBSITE_LINE = {
  nessuno: 'ho visto che non avete ancora un sito internet',
  solo_social: 'vi ho trovato sui social ma non ho visto un vostro sito',
  vecchio: 'ho visto il vostro sito e credo che si possa rendere molto più moderno e facile da usare da telefono',
  ha_sito: 'ho dato un\'occhiata al vostro sito',
  da_verificare: 'mi sono imbattuto nella vostra attività',
};

function vars(c, { quote, project } = {}) {
  const { profile, studio } = appState.get();
  const me = (profile?.name || '').trim().split(/\s+/)[0];
  return {
    saluto: firstName(c) ? `Ciao ${firstName(c)}` : 'Buongiorno',
    firma: [me, studio?.name || 'ZEFIRO Digital Studio'].filter(Boolean).join(' · '),
    studio: studio?.name || 'ZEFIRO Digital Studio',
    cliente: c.name,
    numero: quote?.number || '',
    oggetto: quote?.title || project?.name || 'il sito',
    totale: quote ? money(quote.total) : '',
    validita: quote?.valid_until ? formatDate(quote.valid_until) : '',
    progetto: project?.name || quote?.title || 'il tuo sito',
    attivita: c.name,
    settore: (c.sector || 'attività').toLowerCase(),
    citta: c.city || '',
    sitoFrase: WEBSITE_LINE[c.website_status] || WEBSITE_LINE.da_verificare,
  };
}

export const TEMPLATES = [
  {
    id: 'primo', label: 'Primo contatto', subject: 'Il tuo nuovo sito — {studio}',
    text: `{saluto}, sono di {studio}.
Ti scrivo per capire insieme come possiamo aiutarti con il sito: quando hai 10 minuti per una chiamata veloce?

Grazie, a presto!
{firma}`,
  },
  {
    id: 'preventivo', label: 'Invio preventivo', needsQuote: true, subject: 'Preventivo {numero} — {oggetto}',
    text: `{saluto},
come d'accordo ti mando il preventivo {numero} per {oggetto}: il totale è {totale}{validitaFrase}.
Te lo allego in PDF: se qualcosa non ti torna o vuoi cambiare qualche voce, scrivimi pure.

Grazie, a presto!
{firma}`,
  },
  {
    id: 'sollecito', label: 'Sollecito preventivo', needsQuote: true, subject: 'Preventivo {numero} — come ti sembra?',
    text: `{saluto}, come stai?
Hai avuto modo di guardare il preventivo {numero} per {oggetto}? Se ti serve qualche modifica o vuoi sentirci per parlarne, dimmi tu.

Un saluto,
{firma}`,
  },
  {
    id: 'materiale', label: 'Richiesta materiale', subject: 'Materiale per {progetto}',
    text: `{saluto}!
Per andare avanti con {progetto} mi servirebbero:
• logo (meglio in alta qualità)
• testi delle pagine
• foto dell'attività
Puoi mandarmeli anche qui, va benissimo.

Grazie!
{firma}`,
  },
  {
    id: 'aggiornamento', label: 'Aggiornamento lavori', subject: 'Aggiornamento su {progetto}',
    text: `{saluto}, ti aggiorno su {progetto}:
•

Appena hai un momento dimmi cosa ne pensi.
{firma}`,
  },
  {
    id: 'pagamento', label: 'Promemoria pagamento', subject: 'Promemoria pagamento — {progetto}',
    text: `{saluto},
ti scrivo per ricordarti il pagamento per {progetto}{totaleFrase}. Se l'hai già fatto, ignora pure questo messaggio.

Grazie mille!
{firma}`,
  },
  { id: 'libero', label: 'Messaggio libero', subject: '', text: '{saluto},\n\n\n{firma}' },
];

/** Modelli per i prospect: aziende a cui proporre il sito. */
export const PROSPECT_TEMPLATES = [
  {
    id: 'proposta', label: 'Proposta sito', subject: 'Un sito per {attivita}',
    text: `Buongiorno, sono di {studio}: realizziamo siti web per attività della zona.
Cercando {settore} {cittaFrase}{sitoFrase}, e mi piacerebbe proporvi un sito su misura: moderno, veloce e fatto per farvi trovare su Google.

Se vi va, vi preparo una piccola demo gratuita per farvi vedere come potrebbe venire, senza impegno.{igRiga}

Buona giornata!
{firma}`,
  },
  {
    id: 'demo', label: 'Invio demo', subject: 'La demo del sito per {attivita}',
    text: `Buongiorno! Come promesso vi ho preparato una demo del sito per {attivita}:
[incolla qui il link della demo]

È solo una bozza: colori, testi e foto si possono cambiare come preferite. Fatemi sapere cosa ne pensate!

{firma}`,
  },
  {
    id: 'ricontatto', label: 'Ricontatto', subject: 'Il sito per {attivita}',
    text: `Buongiorno, vi riscrivo per il sito di cui vi avevo parlato.
Avete avuto modo di pensarci? Se volete possiamo sentirci 5 minuti al telefono, oppure vi mando qualche esempio dei nostri lavori.{igRiga}

Grazie e buona giornata,
{firma}`,
  },
  { id: 'libero', label: 'Messaggio libero', subject: '', text: 'Buongiorno,\n\n\n{firma}' },
];

function fill(str, v, channel = '') {
  const extra = {
    igRiga: channel === 'instagram' ? '' : `\nQualche nostro lavoro lo trovate su Instagram: @${STUDIO_INSTAGRAM}`,
    validitaFrase: v.validita ? ` (valido fino al ${v.validita})` : '',
    totaleFrase: v.totale ? ` (${v.totale})` : '',
    cittaFrase: v.citta ? `a ${v.citta}, ` : '',
  };
  return str.replace(/\{(\w+)\}/g, (_m, k) => (k in extra ? extra[k] : (v[k] ?? '')));
}

/* ---------- finestra "Scrivi al cliente" ---------- */

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea, select, [href], [tabindex]:not([tabindex="-1"])';

/**
 * Apre la finestra con i modelli. Si chiude da sola dopo l'invio.
 * opts.quote / opts.project: per compilare numero, totale, nome progetto.
 * opts.template: modello da selezionare all'apertura.
 * opts.onSent(channel, templateId): chiamata dopo l'apertura di WhatsApp / email.
 * opts.kind: 'client' (default) o 'prospect'; opts.log: false se il contatto lo registra chi chiama.
 */
export function openComposer(c, { quote = null, project = null, template = '', onSent = null, kind = 'client', log = true } = {}) {
  const canWa = Boolean(waNumber(c.phone));
  const canMail = Boolean(c.email);
  const canIg = Boolean(igHandle(c.instagram));
  if (!canWa && !canMail && !canIg) { toast.error(`${kind === 'prospect' ? 'Questo prospect' : 'Questo cliente'} non ha telefono, email o Instagram: aggiungili nella scheda.`); return; }

  const v = vars(c, { quote, project });
  const available = kind === 'prospect' ? PROSPECT_TEMPLATES : TEMPLATES.filter((t) => !t.needsQuote || quote);
  let current = available.find((t) => t.id === template) || available[0];
  let channel = canWa ? 'whatsapp' : canIg ? 'instagram' : 'email';
  let edited = false; // se scrivi tu nel testo, cambiare canale non lo sovrascrive

  const root = document.getElementById('modal-root');
  const before = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = String(html`
    <div class="modal composer" role="dialog" aria-modal="true" aria-labelledby="composer-title">
      <header class="composer__head">
        <div>
          <p class="composer__eyebrow">Scrivi a</p>
          <h2 class="modal__title" id="composer-title">${c.name}</h2>
          <p class="composer__to">${[c.contact_name, c.phone, c.email].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" class="icon-btn" data-action="close" aria-label="Chiudi">${icon('x', 'icon--sm')}</button>
      </header>

      <div class="composer__body">
        <div class="composer__channels" role="radiogroup" aria-label="Come vuoi scrivere">
          <button type="button" role="radio" class="composer__channel composer__channel--whatsapp" data-channel="whatsapp" ${canWa ? '' : 'disabled'}>
            ${icon('message', 'icon--sm')}<span>WhatsApp</span>${canWa ? '' : html`<small>manca il telefono</small>`}
          </button>
          <button type="button" role="radio" class="composer__channel composer__channel--instagram" data-channel="instagram" ${canIg ? '' : 'disabled'}>
            ${icon('instagram', 'icon--sm')}<span>Instagram</span>${canIg ? '' : html`<small>manca il profilo</small>`}
          </button>
          <button type="button" role="radio" class="composer__channel composer__channel--email" data-channel="email" ${canMail ? '' : 'disabled'}>
            ${icon('mail', 'icon--sm')}<span>Email</span>${canMail ? '' : html`<small>manca l'email</small>`}
          </button>
        </div>

        <div class="composer__templates" aria-label="Messaggi pronti">
          ${available.map((t) => html`<button type="button" class="composer__tpl" data-tpl="${t.id}">${t.label}</button>`)}
        </div>

        <div class="field composer__subject">
          <label class="field__label" for="composer-subject">Oggetto</label>
          <input class="input" id="composer-subject" type="text" maxlength="200">
        </div>
        <div class="field">
          <label class="field__label" for="composer-text">Messaggio</label>
          <textarea class="textarea composer__text" id="composer-text" rows="9"></textarea>
          <span class="field__hint" data-slot="hint"></span>
        </div>
      </div>

      <footer class="modal__foot composer__foot">
        <button type="button" class="btn btn--ghost" data-action="copy">${icon('copy', 'icon--sm')}<span>Copia testo</span></button>
        <button type="button" class="btn btn--primary" data-action="send"></button>
      </footer>
    </div>`);

  const $ = (s) => backdrop.querySelector(s);
  const subject = $('#composer-subject');
  const text = $('#composer-text');

  const applyTemplate = (t) => {
    current = t;
    subject.value = fill(t.subject, v, channel);
    text.value = fill(t.text, v, channel);
    edited = false;
    backdrop.querySelectorAll('.composer__tpl').forEach((b) => b.classList.toggle('is-active', b.dataset.tpl === t.id));
    const caret = text.value.indexOf('• \n');
    text.focus({ preventScroll: true });
    if (caret >= 0) text.setSelectionRange(caret + 2, caret + 2);
    else { text.setSelectionRange(0, 0); text.scrollTop = 0; }
  };

  const applyChannel = (ch) => {
    const changed = ch !== channel;
    channel = ch;
    if (changed && !edited) applyTemplate(current);
    backdrop.querySelectorAll('.composer__channel').forEach((b) => {
      const on = b.dataset.channel === ch;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    });
    $('.composer__subject').style.display = ch === 'email' ? '' : 'none';
    $('[data-action="send"]').innerHTML = String({
      whatsapp: html`${icon('message', 'icon--sm')}<span>Apri WhatsApp</span>`,
      email: html`${icon('mail', 'icon--sm')}<span>Apri email</span>`,
      instagram: html`${icon('instagram', 'icon--sm')}<span>Copia e apri Instagram</span>`,
    }[ch]);
    $('[data-slot="hint"]').textContent = {
      whatsapp: 'Si apre WhatsApp con il messaggio già scritto: controlla e premi invia.',
      email: `Si apre il tuo programma di posta con oggetto e testo pronti.${current.id === 'preventivo' ? ' Ricordati di allegare il PDF del preventivo.' : ''}`,
      instagram: isPhone()
        ? `Il testo viene copiato e si apre l'app Instagram sulla chat con @${igHandle(c.instagram)}: tieni premuto, Incolla e invia. Controlla di essere entrato con @${STUDIO_INSTAGRAM}.`
        : `Il testo viene copiato e si apre la chat con @${igHandle(c.instagram)}: incollalo (Cmd+V) e invia. Controlla di essere entrato con @${STUDIO_INSTAGRAM}.`,
    }[ch];
  };

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    dismissOverlay(backdrop); // esce con un'animazione (js/utils/motion.js)
    document.body.style.overflow = '';
    if (before instanceof HTMLElement) before.focus();
  };

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...backdrop.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  backdrop.addEventListener('click', async (e) => {
    if (e.target === backdrop) return close();
    const el = e.target.closest('button');
    if (!el) return;
    if (el.dataset.action === 'close') return close();
    if (el.dataset.channel) return applyChannel(el.dataset.channel);
    if (el.dataset.tpl) { applyTemplate(available.find((t) => t.id === el.dataset.tpl)); applyChannel(channel); return; }
    if (el.dataset.action === 'copy') {
      const body = channel === 'email' && subject.value ? `${subject.value}\n\n${text.value}` : text.value;
      try { await navigator.clipboard.writeText(body); toast.success('Testo copiato.'); } catch { text.select(); toast.info('Selezionato: premi Cmd+C per copiare.'); }
      return;
    }
    if (el.dataset.action === 'send') {
      const body = text.value.trim();
      if (!body) { text.focus(); return; }
      if (channel === 'instagram') {
        // copia subito (prima di aprire la nuova scheda, poi il browser non lo permette più)
        text.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        if (!copied) navigator.clipboard?.writeText(body).catch(() => {});
        toast.success(`Testo copiato: incollalo nella chat di @${igHandle(c.instagram)}.`);
        if (isPhone()) {
          // stessa scheda + tocco dell'utente = il sistema apre direttamente l'app sulla chat
          if (log) logContact(c, channel, current.id === 'libero' ? '' : current.label.toLowerCase(), kind);
          close();
          onSent?.(channel, current.id);
          window.location.href = igDmHref(c.instagram);
          return;
        }
        window.open(igDmHref(c.instagram), '_blank', 'noopener');
      } else {
        const url = channel === 'whatsapp' ? waHref(c.phone, body) : mailHref(c.email, subject.value.trim(), body);
        if (channel === 'whatsapp') window.open(url, '_blank', 'noopener');
        else window.location.href = url;
      }
      if (log) logContact(c, channel, current.id === 'libero' ? '' : current.label.toLowerCase(), kind);
      close();
      onSent?.(channel, current.id);
    }
  });
  document.addEventListener('keydown', onKey, true);
  text.addEventListener('input', () => { edited = true; });
  subject.addEventListener('input', () => { edited = true; });

  root.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  applyTemplate(current);
  applyChannel(channel);
}

/** Collega i click sui pulsanti rapidi al registro dei contatti. */
export function bindContactLog(container, findClient, entityType = 'client') {
  const handler = (e) => {
    const el = e.target.closest('[data-contact]');
    if (!el || !container.contains(el)) return;
    const c = findClient(el.dataset.id);
    if (c) logContact(c, el.dataset.contact, '', entityType);
  };
  container.addEventListener('click', handler);
  return () => container.removeEventListener('click', handler);
}
