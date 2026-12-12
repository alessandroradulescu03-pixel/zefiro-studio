/**
 * Animazioni del gestionale (senza librerie)
 * ------------------------------------------------------------------------
 * - Cambio pagina: la nuova sezione entra da una leggera sfocatura.
 * - Le card e le righe entrano una dopo l'altra (effetto "a cascata").
 * - I numeri dei riquadri contano da zero fino al valore.
 * - Le barre di avanzamento si riempiono da sinistra.
 *
 * Tutto parte SOLO quando si apre una sezione (per ~2 secondi): i ridisegni
 * successivi (es. un clic nel calendario) non rifanno l'animazione.
 * Con "animazioni ridotte" (Impostazioni o sistema) non si anima niente.
 */

const WINDOW_MS = 2000;           // dopo l'apertura di una sezione, per quanto si anima ciò che compare (i dati arrivano dal server)
const STAGGER_MS = 35;            // ritardo tra un elemento e il successivo
const MAX_STAGGER = 10;           // oltre questo numero entrano tutti insieme
const MAX_ANIMATED = 16;          // oltre questo numero non si anima più niente
const COUNT_MS = 1100;             // durata del conteggio dei numeri

/** Blocchi che entrano a cascata. */
const BLOCKS = '.hero, .dash-money, .stat, .card, .crm-row, .list-row, .focus__item, .cal-day, .tl-item, .attach__item, .empty, .note, .arch-stat, .inc-tile';

/** Numeri che contano da zero quando la sezione si apre. */
const COUNTERS = '.stat__value, .arch-stat__n, .kv__value, .quote-list__total, [data-count]';

let openedAt = 0;
let observer = null;

export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const inWindow = () => performance.now() - openedAt < WINDOW_MS;

/* ---------- numeri che contano ---------- */

/** Riconosce numeri "puliti" e importi in euro (12 · 1.250 · 3,5 · 9.344,00 € · € 980). */
const NUM_RE = /^(€\s?)?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?(\s?€)?$/;

function countUp(el) {
  if (el.dataset.counted) return;
  const text = el.textContent.trim();
  // niente date, percentuali o testo: solo numeri e importi in formato italiano
  const m = text.replace(/\u00a0/g, ' ').match(NUM_RE);
  if (!m) return;
  const [, pre = '', intPart, , dec = '', post = ''] = m;
  const decimals = dec ? dec.length - 1 : 0;
  const target = Number(intPart.replace(/\./g, '') + (dec ? `.${dec.slice(1)}` : ''));
  if (!Number.isFinite(target) || target === 0) return;
  el.dataset.counted = '1';
  // stesso aspetto del numero finale: stessi decimali, separatore delle migliaia solo se c'era
  const fmt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: intPart.includes('.') ? 'always' : false });
  const nbsp = text.includes('\u00a0') ? '\u00a0' : ' ';
  const wrap = (n) => `${pre ? pre.trim() + nbsp : ''}${fmt.format(n)}${post ? nbsp + post.trim() : ''}`;
  const start = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  // larghezza fissa durante il conteggio: niente "saltelli" del testo accanto
  el.style.minWidth = `${el.getBoundingClientRect().width}px`;
  if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
  const tick = (now) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / COUNT_MS);
    el.textContent = wrap(target * ease(t));
    if (t < 1) requestAnimationFrame(tick);
    else { el.textContent = text; el.style.minWidth = ''; } // valore originale, esattamente com'era
  };
  el.textContent = wrap(0);
  requestAnimationFrame(tick);
}

/* ---------- barre che si riempiono ---------- */

function fillBar(bar) {
  if (bar.dataset.filled) return;
  bar.dataset.filled = '1';
  const width = bar.style.width;
  if (!width) return;
  bar.style.transition = 'none';
  bar.style.width = '0%';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    bar.style.transition = 'width 900ms cubic-bezier(0.16, 1, 0.3, 1)';
    bar.style.width = width;
  }));
}

/* ---------- cascata ---------- */

let order = 0;

function animateTree(root) {
  if (!(root instanceof Element)) return;
  const blocks = root.matches?.(BLOCKS) ? [root] : [];
  blocks.push(...root.querySelectorAll(BLOCKS));
  blocks.forEach((el) => {
    // dentro un blocco che sta già entrando non serve animare di nuovo (es. righe dentro una card)
    if (el.parentElement?.closest('.mo-in') && !el.matches('.crm-row, .list-row, .focus__item, .cal-day, .tl-item, .note')) return;
    // solo i primi elementi entrano a cascata: sugli elenchi lunghi il resto compare subito (fluidità)
    if (order >= MAX_ANIMATED) return;
    el.style.setProperty('--mo-delay', `${Math.min(order++, MAX_STAGGER) * STAGGER_MS}ms`);
    el.classList.add('mo-in');
    const done = (e) => {
      if (e.target !== el) return; // l'evento arriva anche dalle righe dentro la card: si aspetta il proprio
      el.removeEventListener('animationend', done);
      el.classList.remove('mo-in');
      el.style.removeProperty('--mo-delay');
    };
    el.addEventListener('animationend', done);
  });
  root.querySelectorAll?.(COUNTERS).forEach(countUp);
  if (root.matches?.(COUNTERS)) countUp(root);
  root.querySelectorAll?.('.progress__bar').forEach(fillBar);
}

/** Da chiamare ogni volta che si apre una sezione. */
export function pageOpened(container) {
  if (reducedMotion()) return;
  openedAt = performance.now();
  order = 0;
  container.classList.remove('mo-page');
  void container.offsetWidth; // fa ripartire l'animazione
  container.classList.add('mo-page');
  animateTree(container);
}

/** Avvia l'osservatore sul contenitore principale (una volta sola). */
export function setupMotion(container) {
  if (observer || !('MutationObserver' in window)) return;
  container.addEventListener('animationend', (e) => { if (e.target === container) container.classList.remove('mo-page'); });
  // le viste disegnano i dati quando arrivano dal server: anche quelli entrano a cascata
  observer = new MutationObserver((list) => {
    if (reducedMotion() || !inWindow()) return;
    list.forEach((m) => m.addedNodes.forEach(animateTree));
  });
  observer.observe(container, { childList: true, subtree: true });
  setupPointerLight(container);
}

/* ---------- luce che segue il puntatore + leggera prospettiva ----------
 * Imposta --mx/--my (posizione del riflesso) e --rx/--ry (inclinazione) sulla card
 * sotto il mouse. Solo con mouse vero: sui touch non serve. */
const LIGHT = 'a.card, .stat, .arch-stat, .inc-tile, .note, .dash-money'; // card piccole: il riflesso si ridisegna poco
const TILT = 'a.stat, button.stat';
const TILT_MAX = 3; // gradi

function setupPointerLight(container) {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let raf = 0; let last = null; let current = null;
  const apply = () => {
    raf = 0;
    if (!last) return;
    const el = last.target.closest?.(LIGHT);
    if (current && current !== el) { current.style.removeProperty('--rx'); current.style.removeProperty('--ry'); }
    current = el;
    if (!el || reducedMotion()) return;
    const r = el.getBoundingClientRect();
    const x = last.clientX - r.left; const y = last.clientY - r.top;
    el.style.setProperty('--mx', `${x.toFixed(0)}px`);
    el.style.setProperty('--my', `${y.toFixed(0)}px`);
    if (el.matches(TILT)) {
      el.style.setProperty('--ry', `${(((x / r.width) - 0.5) * 2 * TILT_MAX).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${(((0.5 - y / r.height)) * 2 * TILT_MAX).toFixed(2)}deg`);
    }
  };
  container.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    last = e;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  container.addEventListener('pointerleave', () => {
    if (current) { current.style.removeProperty('--rx'); current.style.removeProperty('--ry'); }
    current = null; last = null;
  });
}

/**
 * Chiusura elegante di una finestra (modali, pannelli): l'elemento esce subito dal
 * suo contenitore (la logica lo considera già chiuso) e sparisce con un'animazione.
 */
export function dismissOverlay(el) {
  if (!el?.isConnected) return;
  if (reducedMotion() || !el.classList.contains('modal-backdrop')) { el.remove(); return; }
  // fuori da #modal-root: chi controlla le finestre aperte non la vede più
  document.body.appendChild(el);
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 280);
}

/**
 * Uscita dello splash: il gestionale si "svela" con un cerchio che si allarga dall'angolo in basso a sinistra.
 * Restituisce i millisecondi dopo cui lo splash si può togliere.
 */
export function revealFromSplash(splash) {
  if (reducedMotion() || !CSS.supports('(mask-image: radial-gradient(black, black)) or (-webkit-mask-image: radial-gradient(black, black))')) {
    splash.classList.add('is-done');
    return 480;
  }
  splash.classList.add('is-revealing');
  return 900;
}
