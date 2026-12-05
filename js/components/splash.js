/**
 * Splash di avvio (markup e stile inline in index.html).
 * hideSplash() lo fa sparire con una dissolvenza: si può chiamare più volte.
 */

let hidden = false;

export function hideSplash() {
  if (hidden) return;
  const el = document.getElementById('splash');
  if (!el) return;
  hidden = true;
  // un frame di respiro: il contenuto sotto viene disegnato prima della dissolvenza
  requestAnimationFrame(() => {
    el.classList.add('is-done');
    setTimeout(() => el.remove(), 480);
  });
}

// Paracadute: se qualcosa va storto all'avvio, non resta bloccato sullo splash
setTimeout(hideSplash, 12000);
