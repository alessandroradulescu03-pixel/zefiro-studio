/**
 * Effetto "completato": il cerchio si riempie con un piccolo scoppio di scintille,
 * il titolo viene barrato e la riga scivola via e si richiude.
 * Restituisce una Promise che finisce a animazione conclusa (così l'elenco si ricarica dopo).
 */

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function completeFx(checkEl) {
  const rowEl = checkEl?.closest('.crm-row, .focus__item');
  checkEl?.classList.add('is-done', 'fx-pop');
  if (rowEl) rowEl.style.pointerEvents = 'none';   // niente doppi clic durante l'animazione
  if (!rowEl || reduced()) { await wait(150); return; }

  burst(checkEl);
  rowEl.classList.add('fx-done');
  await wait(520);

  // scivola via e si richiude
  const h = rowEl.getBoundingClientRect().height;
  rowEl.style.height = `${h}px`;
  rowEl.style.overflow = 'hidden';
  const anim = rowEl.animate([
    { transform: 'translateX(0)', opacity: 1, height: `${h}px` },
    { transform: 'translateX(40px)', opacity: 0, height: `${h}px`, offset: 0.55 },
    { transform: 'translateX(40px)', opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderWidth: '0px' },
  ], { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  await anim.finished.catch(() => {});
}

/** scintille che partono dal cerchio */
function burst(el) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ring = document.createElement('span');
  ring.className = 'fx-ring';
  ring.style.left = `${x}px`; ring.style.top = `${y}px`;
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 700);
  const colors = ['var(--success)', 'var(--accent)', '#ffffff', '#7fb2ff'];
  for (let i = 0; i < 14; i++) {
    const p = document.createElement('span');
    p.className = 'fx-spark';
    const size = 3 + Math.random() * 4;
    p.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;background:${colors[i % colors.length]}`;
    document.body.appendChild(p);
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4, d = 22 + Math.random() * 26;
    p.animate([
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.3)`, opacity: 0 },
    ], { duration: 550 + Math.random() * 250, easing: 'cubic-bezier(.15,.8,.3,1)', fill: 'forwards' });
    setTimeout(() => p.remove(), 900);
  }
}
