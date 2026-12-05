/**
 * Maiuscola automatica: la prima lettera di ogni campo di testo (e di ogni riga / punto elenco
 * nei campi lunghi) diventa maiuscola mentre scrivi. Vale in tutto il gestionale.
 * Esclusi: email, siti, telefoni, numeri, password, ricerche e Instagram.
 * Per escludere un campo: attributo data-no-caps.
 */

const SKIP_TYPES = new Set(['email', 'url', 'tel', 'password', 'number', 'search', 'date', 'datetime-local', 'time', 'hidden', 'checkbox', 'radio']);
const SKIP_NAMES = /(e-?mail|url|website|sito|instagram|user|password|iban)/i;

function eligible(el) {
  if (!el || el.closest?.('[data-no-caps]')) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  if (SKIP_TYPES.has(el.type)) return false;
  if (el.classList.contains('combo__input') || el.dataset.role === 'search') return false;
  return !SKIP_NAMES.test(el.name || el.id || '');
}

export function setupAutoCaps() {
  // tastiere di telefono: maiuscola a inizio frase già dalla tastiera
  document.addEventListener('focusin', (e) => {
    if (eligible(e.target) && !e.target.hasAttribute('autocapitalize')) e.target.setAttribute('autocapitalize', 'sentences');
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!eligible(el)) return;
    const type = e.inputType || '';
    if (type !== 'insertText' && type !== 'insertReplacementText') return;   // non tocco la composizione delle tastiere
    if (el.selectionStart !== el.selectionEnd) return;
    const pos = el.selectionStart;
    const ch = el.value[pos - 1];
    if (!ch || ch === ch.toUpperCase()) return;   // non è una lettera minuscola
    // inizio del campo, inizio riga o subito dopo il punto elenco "• "
    if (/(^|\n)[ \t]*(?:•[ \t]*)?$/.test(el.value.slice(0, pos - 1))) el.setRangeText(ch.toUpperCase(), pos - 1, pos, 'end');
  }, true);
}
