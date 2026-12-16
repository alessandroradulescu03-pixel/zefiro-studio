/**
 * Effetto "completato" — il soffio di ZEFIRO.
 * 1. Il cerchio si accende del gradiente ZEFIRO, la spunta si disegna e un'onda di luce si allarga.
 * 2. Raffiche di vento luminose attraversano la riga e il contenuto viene "portato via":
 *    scivola, si sfoca e si sgretola in polvere azzurra che vola verso destra.
 * 3. Al suo posto compare per un attimo la pillola «Completato», poi la riga si richiude.
 * Restituisce una Promise che finisce ad animazione conclusa (così l'elenco si ricarica dopo).
 * Con "animazioni ridotte" (Impostazioni o sistema) la spunta compare e basta.
 */

const reduced = () => document.documentElement.dataset.motion === 'reduced'
  || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" pathLength="1"/></svg>';

/**
 * Dopo il completamento la riga sparisce e quella sotto sale proprio dove c'è il puntatore:
 * il suo cerchio prenderebbe l'effetto :hover (verde) e sembrerebbe già fatto.
 * Spegniamo l'hover dei cerchi finché il puntatore non si muove davvero.
 */
function lockHover() {
  const root = document.documentElement;
  root.classList.add('zf-hover-lock');
  let x0 = null; let y0 = null;
  const unlock = (e) => {
    if (e.type === 'pointermove') {
      if (x0 === null) { x0 = e.clientX; y0 = e.clientY; return; }
      if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 6) return;
    }
    root.classList.remove('zf-hover-lock');
    document.removeEventListener('pointermove', unlock, true);
    document.removeEventListener('pointerdown', unlock, true);
  };
  document.addEventListener('pointermove', unlock, true);
  document.addEventListener('pointerdown', unlock, true);
}

export async function completeFx(checkEl) {
  lockHover();
  const rowEl = checkEl?.closest('.crm-row, .focus__item');
  if (rowEl) rowEl.style.pointerEvents = 'none';   // niente doppi clic durante l'animazione
  if (!checkEl || !rowEl || reduced()) {
    checkEl?.classList.add('is-done');
    await wait(150);
    return;
  }
  const card = rowEl.classList.contains('focus__item');

  /* 1. spunta */
  checkEl.querySelector('svg path')?.setAttribute('pathLength', '1');
  checkEl.classList.add('is-done', 'zf-done-check');
  pulse(checkEl);

  /* 2. vento sulla riga */
  rowEl.classList.add('zf-done');
  const stage = document.createElement('span');
  stage.className = 'zf-done__stage';
  stage.setAttribute('aria-hidden', 'true');
  stage.innerHTML = `
    <i class="zf-done__gust" style="--t:12%;--d:0ms"></i>
    <i class="zf-done__gust" style="--t:46%;--d:70ms"></i>
    <i class="zf-done__gust" style="--t:78%;--d:140ms"></i>
    <span class="zf-done__pill"><b>${CHECK}</b>Completato</span>`;
  rowEl.appendChild(stage);

  await wait(260);
  // il testo si sgretola in polvere che vola via col vento
  const title = rowEl.querySelector('.crm-row__title, .focus__title');
  if (title) dust(title);
  const parts = [...rowEl.querySelectorAll(':scope > .crm-row__link, :scope > .crm-row__aside, :scope > .focus__main, :scope > .focus__step')];
  parts.forEach((el, i) => el.animate([
    { opacity: 1, transform: 'translateX(0) skewX(0)', filter: 'blur(0)' },
    { opacity: 0, transform: 'translateX(70px) skewX(-10deg)', filter: 'blur(8px)' },
  ], { duration: 520, delay: i * 40, easing: 'cubic-bezier(.55, 0, .7, .4)', fill: 'forwards' }));

  await wait(380);
  stage.classList.add('is-pill');          // «Completato» compare al centro
  await wait(card ? 700 : 620);

  /* 3. uscita */
  if (card) {
    await rowEl.animate([
      { opacity: 1, transform: 'none', filter: 'blur(0)' },
      { opacity: 0, transform: 'translateY(-6px) scale(.96)', filter: 'blur(4px)' },
    ], { duration: 340, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' }).finished.catch(() => {});
    return;
  }
  const h = rowEl.getBoundingClientRect().height;
  await rowEl.animate([
    { height: `${h}px`, opacity: 1 },
    { height: `${h}px`, opacity: 1, offset: 0.25 },
    { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px' },
  ], { duration: 440, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'forwards' }).finished.catch(() => {});
}

/** Onda di luce e piccola corona di scintille attorno al cerchio. */
function pulse(el) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  const add = (cls, ms) => {
    const s = document.createElement('span');
    s.className = cls; s.style.left = `${x}px`; s.style.top = `${y}px`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), ms);
    return s;
  };
  add('zf-done-wave', 900);
  add('zf-done-wave zf-done-wave--2', 1100);
  for (let i = 0; i < 10; i++) {
    const p = add('zf-done-spark', 900);
    const a = (i / 10) * Math.PI * 2; const d = 22 + (i % 2) * 10;
    p.animate([
      { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d * 0.55}px), calc(-50% + ${Math.sin(a) * d * 0.55}px)) scale(1)`, opacity: 1, offset: 0.3 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.2)`, opacity: 0 },
    ], { duration: 700, delay: 120, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'both' });
  }
}

/** Polvere azzurra che si stacca dal titolo e vola a destra con un arco morbido. */
function dust(title) {
  const r = title.getBoundingClientRect();
  const w = Math.min(r.width, 360);
  const colors = ['#BDEBFF', '#7FD3FF', '#39B8F4', '#FFFFFF', '#5C9DFF'];
  const n = Math.round(14 + w / 18);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    p.className = 'zf-done-dust';
    const size = 2 + Math.random() * 2.5;
    const x = r.left + Math.random() * w; const y = r.top + r.height * (0.2 + Math.random() * 0.6);
    const c = colors[i % colors.length];
    p.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;background:${c};box-shadow:0 0 6px ${c}`;
    document.body.appendChild(p);
    const dx = 60 + Math.random() * 120; const dy = -10 - Math.random() * 26;
    p.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.3}px) scale(.9)`, opacity: 0.9, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0 },
    ], { duration: 700 + Math.random() * 400, delay: (x - r.left) / w * 180, easing: 'cubic-bezier(.3, .1, .3, 1)', fill: 'both' });
    setTimeout(() => p.remove(), 1400);
  }
}
