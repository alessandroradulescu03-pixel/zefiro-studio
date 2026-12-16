/**
 * Effetto "Chiudi" nella finestra di una cosa da fare — il soffio di ZEFIRO.
 * 1. Il pulsante si riempie di verde e la spunta si disegna.
 * 2. La finestra si allontana (sfocata) e al centro dello schermo appare il distintivo:
 *    un cerchio luminoso con onde e scintille, la spunta che si disegna, «Chiusa!» e il titolo.
 *    Raffiche di vento attraversano lo schermo.
 * 3. Il vento porta via il distintivo verso destra e la finestra si chiude.
 * Il livello è fisso su tutto lo schermo: il distintivo è sempre al centro, anche su telefono.
 * Con "animazioni ridotte" (Impostazioni o sistema) resta solo la spunta sul pulsante.
 */

const reduced = () => document.documentElement.dataset.motion === 'reduced'
  || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" pathLength="1"/></svg>';

export async function closeFx({ modal, button, title = '' } = {}) {
  button?.classList.remove('is-busy');
  button?.classList.add('is-done');
  if (reduced() || !modal) { await wait(260); return; }
  await wait(320);   // la spunta sul pulsante si disegna

  const layer = document.createElement('div');
  layer.className = 'zf-close-fx';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = `
    <i class="zf-close-fx__gust" style="--y:28%;--d:0ms"></i>
    <i class="zf-close-fx__gust" style="--y:52%;--d:90ms"></i>
    <i class="zf-close-fx__gust" style="--y:74%;--d:180ms"></i>
    <div class="zf-close-fx__card">
      <span class="zf-close-fx__badge">
        <span class="zf-close-fx__ring"></span>
        <span class="zf-close-fx__ring zf-close-fx__ring--2"></span>
        <span class="zf-close-fx__disc">${CHECK}</span>
      </span>
      <p class="zf-close-fx__title">Chiusa!</p>
      <p class="zf-close-fx__text"></p>
    </div>`;
  const text = layer.querySelector('.zf-close-fx__text');
  if (String(title).trim()) text.textContent = String(title).trim(); else text.remove();
  document.body.appendChild(layer);

  modal.classList.add('is-closing-fx');
  requestAnimationFrame(() => layer.classList.add('is-in'));
  await wait(420);
  sparks(layer.querySelector('.zf-close-fx__disc'));
  await wait(1150);

  // il vento porta via il distintivo
  layer.classList.add('is-out');
  dust(layer.querySelector('.zf-close-fx__card'));
  setTimeout(() => layer.remove(), 700);
  await wait(260);
}

/** Corona di scintille attorno al cerchio. */
function sparks(disc) {
  if (!disc) return;
  const r = disc.getBoundingClientRect();
  const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  const colors = ['#5BE0A8', '#BDEBFF', '#7FD3FF', '#FFFFFF', '#39B8F4'];
  for (let i = 0; i < 18; i++) {
    const p = document.createElement('span');
    p.className = 'zf-close-fx__spark';
    const c = colors[i % colors.length];
    p.style.cssText = `left:${x}px;top:${y}px;background:${c};box-shadow:0 0 8px ${c}`;
    document.body.appendChild(p);
    const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
    const d = r.width * (0.75 + (i % 3) * 0.18);
    p.animate([
      { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d * 0.6}px), calc(-50% + ${Math.sin(a) * d * 0.6}px)) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.2)`, opacity: 0 },
    ], { duration: 900, delay: (i % 3) * 40, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'both' });
    setTimeout(() => p.remove(), 1100);
  }
}

/** Polvere luminosa che si stacca dal distintivo e vola a destra col vento. */
function dust(card) {
  if (!card) return;
  const r = card.getBoundingClientRect();
  const colors = ['#BDEBFF', '#7FD3FF', '#39B8F4', '#FFFFFF', '#5BE0A8'];
  for (let i = 0; i < 26; i++) {
    const p = document.createElement('span');
    p.className = 'zf-close-fx__spark';
    const size = 2 + Math.random() * 3;
    const x = r.left + Math.random() * r.width; const y = r.top + r.height * (0.15 + Math.random() * 0.7);
    const c = colors[i % colors.length];
    p.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;background:${c};box-shadow:0 0 6px ${c}`;
    document.body.appendChild(p);
    const dx = 80 + Math.random() * 160; const dy = -20 - Math.random() * 40;
    p.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0 },
    ], { duration: 650 + Math.random() * 350, delay: (x - r.left) / r.width * 120, easing: 'cubic-bezier(.3, .1, .3, 1)', fill: 'both' });
    setTimeout(() => p.remove(), 1200);
  }
}
