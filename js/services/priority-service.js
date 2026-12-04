/**
 * Ordine consigliato delle cose da fare.
 * ---------------------------------------
 * Ogni attività aperta riceve un punteggio da:
 *   - scadenza (in ritardo > oggi > domani > questa settimana…)
 *   - priorità (alta / media / bassa)
 *   - testo della richiesta (parole come "urgente", "non funziona", "errore"…)
 *   - progetto che scade a breve
 *   - già iniziata (meglio chiuderla) e da quanto tempo aspetta
 * Più alto il punteggio, prima va fatta. Ogni consiglio ha anche il "perché".
 * Tutto calcolato nel browser, nessun servizio esterno.
 */

import { daysFromToday } from '../utils/format.js';

/** Parole nel titolo o nei dettagli che indicano urgenza. */
const URGENT = /\b(urgent[ei]?|subito|asap|immediat\w*|bloccant\w*|blocca\w*|non funziona\w*|rott[oaie]|down|offline|errore|errori|bug|crash|problema|scadut\w*|entro oggi|oggi stesso|prima possibile)\b/i;
/** Parole che indicano qualcosa di veloce. */
const QUICK = /\b(veloce|rapid\w*|piccol\w*|solo|cambiare|sostituire|aggiornare|correggere|refuso|typo|testo|colore|link|foto)\b/i;

const bulletCount = (text) => (text || '').split('\n').filter((l) => l.trim().replace(/^•\s*/, '')).length;

/**
 * @param {object} t  attività con { status, priority, due_date, created_at, title, description, project:{due_date} }
 * @returns {{ score:number, reasons:string[], tone:'danger'|'warning'|'info'|'' }}
 */
export function scoreTask(t) {
  let score = 0;
  const reasons = [];
  let tone = '';

  // 1. Scadenza
  const d = t.due_date ? daysFromToday(t.due_date) : null;
  if (d === null) { score += 6; }
  else if (d < 0) { score += 100 + Math.min(-d, 10) * 4; reasons.push(d === -1 ? 'scaduta ieri' : `in ritardo di ${-d} giorni`); tone = 'danger'; }
  else if (d === 0) { score += 90; reasons.push('scade oggi'); tone = 'danger'; }
  else if (d === 1) { score += 72; reasons.push('scade domani'); tone = 'warning'; }
  else if (d <= 3) { score += 56; reasons.push(`scade tra ${d} giorni`); tone = 'warning'; }
  else if (d <= 7) { score += 40; reasons.push('scade questa settimana'); }
  else if (d <= 14) { score += 24; }
  else { score += 12; }

  // 2. Priorità
  if (t.priority === 'alta') { score += 45; reasons.unshift('priorità alta'); if (!tone) tone = 'warning'; }
  else if (t.priority === 'media') score += 18;

  // 3. Testo della richiesta
  const text = `${t.title || ''}\n${t.description || ''}`;
  if (URGENT.test(text)) { score += 22; reasons.push('sembra urgente'); }

  // 4. Progetto in scadenza
  const pd = t.project?.due_date ? daysFromToday(t.project.due_date) : null;
  if (pd !== null && pd <= 7) { score += pd < 0 ? 18 : 12; reasons.push(pd < 0 ? 'progetto già scaduto' : 'il progetto scade a breve'); }

  // 5. Già iniziata
  if (t.status === 'in_corso') { score += 14; reasons.push('già iniziata: chiudila'); }

  // 6. Aspetta da tanto
  if (t.created_at) {
    const age = -daysFromToday(t.created_at.slice(0, 10));
    if (age >= 14) { score += Math.min(Math.floor(age / 7) * 3, 12); reasons.push(`aspetta da ${age} giorni`); }
  }

  // 7. Lavoretto veloce: piccolo vantaggio a parità del resto
  const points = bulletCount(t.description);
  if (points <= 2 && QUICK.test(text)) { score += 6; reasons.push('veloce da fare'); }

  if (!reasons.length) reasons.push(t.due_date ? 'scadenza lontana' : 'nessuna scadenza');
  return { score, reasons: reasons.slice(0, 3), tone: tone || 'info' };
}

/** Attività aperte in ordine consigliato, ognuna con { advice }. */
export function rankTasks(tasks) {
  return tasks
    .filter((t) => t.status !== 'fatto')
    .map((t) => ({ ...t, advice: scoreTask(t) }))
    .sort((a, b) => b.advice.score - a.advice.score
      || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))
      || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

/** Etichetta della posizione: Prima, Poi, Dopo… */
export const stepLabel = (i) => ['Adesso', 'Poi', 'Dopo'][i] || `${i + 1}°`;
