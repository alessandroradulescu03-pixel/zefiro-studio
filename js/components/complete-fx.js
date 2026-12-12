/**
 * Effetto "completato" (ZEFIRO).
 * 1. Il cerchio si riempie di verde dal centro e la spunta si disegna.
 * 2. Un'onda di luce attraversa la riga e il titolo viene barrato con un tratto morbido.
 * 3. La riga esce scivolando e sfumando, poi lo spazio si richiude dolcemente.
 * Restituisce una Promise che finisce ad animazione conclusa (così l'elenco si ricarica dopo).
 * Con "animazioni ridotte" (Impostazioni o sistema) la spunta compare e basta.
 */

const reduced = () => document.documentElement.dataset.motion === 'reduced'
  || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function completeFx(checkEl) {
  const rowEl = checkEl?.closest('.crm-row, .focus__item');
  if (rowEl) rowEl.style.pointerEvents = 'none';   // niente doppi clic durante l'animazione
  if (!checkEl || !rowEl || reduced()) {
    checkEl?.classList.add('is-done');
    await wait(150);
    return;
  }

  // 1. spunta: il percorso del segno si disegna (pathLength 1 = lunghezza normalizzata)
  checkEl.querySelector('svg path')?.setAttribute('pathLength', '1');
  checkEl.classList.add('is-done', 'fx-check');
  sparkle(checkEl);

  // 2. luce sulla riga e titolo barrato
  rowEl.classList.add('fx-done');
  await wait(640);

  // 3. uscita
  const card = rowEl.classList.contains('focus__item');
  if (card) {
    // card della griglia "Cosa fare adesso": si dissolve sul posto (la griglia si ricompone al ricaricamento)
    await rowEl.animate([
      { opacity: 1, transform: 'none', filter: 'blur(0)' },
      { opacity: 0, transform: 'translateY(-6px) scale(.96)', filter: 'blur(3px)' },
    ], { duration: 360, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' }).finished.catch(() => {});
    return;
  }
  const h = rowEl.getBoundingClientRect().height;
  rowEl.style.overflow = 'hidden';
  const slide = rowEl.animate([
    { opacity: 1, transform: 'translateX(0)', filter: 'blur(0)' },
    { opacity: 0, transform: 'translateX(28px)', filter: 'blur(2px)' },
  ], { duration: 300, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
  await slide.finished.catch(() => {});
  const close = rowEl.animate([
    { height: `${h}px` },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px' },
  ], { duration: 300, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'forwards' });
  await close.finished.catch(() => {});
}

/** Poche scintille discrete che sbocciano dal cerchio, nei colori di ZEFIRO. */
function sparkle(el) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  const ring = document.createElement('span');
  ring.className = 'fx-ring';
  ring.style.left = `${x}px`; ring.style.top = `${y}px`;
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 800);
  const colors = ['#5BE0A8', '#39B8F4', '#BDEBFF', '#3CCB8E'];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    p.className = 'fx-spark';
    const size = 3 + (i % 3);
    p.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;background:${colors[i % colors.length]};box-shadow:0 0 6px ${colors[i % colors.length]}`;
    document.body.appendChild(p);
    const a = (i / n) * Math.PI * 2 + 0.3; const d = 20 + (i % 2) * 8;
    p.animate([
      { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d * 0.6}px), calc(-50% + ${Math.sin(a) * d * 0.6}px)) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.2)`, opacity: 0 },
    ], { duration: 620, delay: 90, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'both' });
    setTimeout(() => p.remove(), 800);
  }
}
