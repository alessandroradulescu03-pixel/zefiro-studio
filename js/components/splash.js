/**
 * Splash di avvio (markup e stile inline in index.html).
 * hideSplash() lo toglie svelando il gestionale con un cerchio che si allarga
 * dall'angolo (assets/css/motion.css); con "animazioni ridotte" sparisce in dissolvenza.
 * Si può chiamare più volte.
 */

import { revealFromSplash } from '../utils/motion.js';

let hidden = false;

export function hideSplash() {
  if (hidden) return;
  const el = document.getElementById('splash');
  if (!el) return;
  hidden = true;
  // un frame di respiro: il contenuto sotto viene disegnato prima dell'uscita
  requestAnimationFrame(() => {
    const ms = revealFromSplash(el);
    setTimeout(() => el.remove(), ms);
  });
}

// Paracadute: se qualcosa va storto all'avvio, non resta bloccato sullo splash
setTimeout(hideSplash, 12000);
