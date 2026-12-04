/**
 * Barra "Sei offline": compare quando manca la rete o quando
 * i dati mostrati sono la copia salvata sul dispositivo.
 */

import { html, render } from '../utils/dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';

export function mountOfflineBar(el) {
  if (!el) return;
  let usingCopy = false;
  let wasOffline = !navigator.onLine;

  const draw = () => {
    const off = !navigator.onLine || usingCopy;
    el.hidden = !off;
    document.documentElement.classList.toggle('is-offline', off);
    if (off) {
      render(el, html`${icon('wifi-off', 'icon--sm')}<span><strong>Sei offline.</strong> Vedi gli ultimi dati salvati; per modificare serve la connessione.</span>`);
    }
  };

  window.addEventListener('zefiro:connection', (event) => {
    usingCopy = event.detail.offline;
    draw();
  });
  window.addEventListener('offline', () => { wasOffline = true; draw(); });
  window.addEventListener('online', () => {
    draw();
    if (wasOffline) {
      wasOffline = false;
      toast.success('Connessione tornata: dati di nuovo aggiornati.');
      // ricarica la vista corrente con i dati freschi
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  });
  draw();
}
