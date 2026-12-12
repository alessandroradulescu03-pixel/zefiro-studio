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
const STAGGER_MS = 30;            // ritardo tra un elemento e il successivo
const MAX_STAGGER = 8;            // oltre questo numero entrano tutti insieme (l'ultima riga arriva entro ~0,5 s)
const COUNT_MS = 900;             // durata del conteggio dei numeri

/** Blocchi che entrano a cascata. */
const BLOCKS = '.hero, .stat, .card, .crm-row, .list-row, .focus__item, .cal-day, .tl-item, .attach__item, .empty';

let openedAt = 0;
let observer = null;

export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const inWindow = () => performance.now() - openedAt < WINDOW_MS;

/* ---------- numeri che contano ---------- */

function countUp(el) {
  if (el.dataset.counted) return;
  const text = el.textContent.trim();
  // solo numeri "puliti" (es. 12, 1.250, 3,5): niente date, valute strane o testo
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(text)) return;
  const decimals = (text.split(',')[1] || '').length;
  const target = Number(text.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(target) || target === 0) return;
  el.dataset.counted = '1';
  // stesso aspetto del numero finale: stessi decimali, separatore delle migliaia solo se c'era
  const fmt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: text.includes('.') });
  const start = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const tick = (now) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / COUNT_MS);
    el.textContent = fmt.format(target * ease(t));
    if (t < 1) requestAnimationFrame(tick);
    else el.textContent = text; // valore originale, esattamente com'era
  };
  el.textContent = fmt.format(0);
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
    if (el.parentElement?.closest('.mo-in') && !el.matches('.crm-row, .list-row, .focus__item, .cal-day, .tl-item')) return;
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
  root.querySelectorAll?.('.stat__value').forEach(countUp);
  if (root.matches?.('.stat__value')) countUp(root);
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
