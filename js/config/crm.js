/**
 * Valori ammessi dal database (supabase/crm-schema.sql) con etichette e colori.
 * Se cambi uno stato nel database, aggiornalo anche qui.
 */

const opts = (entries) => Object.freeze(entries.map(([value, label, tone = '']) => Object.freeze({ value, label, tone })));

export const CLIENT_KIND = opts([['azienda', 'Azienda'], ['privato', 'Privato']]);

export const CLIENT_STATUS = opts([
  ['lead', 'Lead', 'info'],
  ['attivo', 'Attivo', 'success'],
  ['inattivo', 'Inattivo', ''],
  ['archiviato', 'Archiviato', ''],
]);

export const REQUEST_STATUS = opts([
  ['nuova', 'Nuovo', 'info'],
  ['in_valutazione', 'In valutazione', 'warning'],
  ['preventivo_inviato', 'Preventivo inviato', 'warning'],
  ['accettata', 'Accettato', 'success'],
  ['rifiutata', 'Non interessato', 'danger'],
  ['archiviata', 'Archiviato', ''],
]);
export const OPEN_REQUESTS = ['nuova', 'in_valutazione', 'preventivo_inviato'];

export const REQUEST_SOURCE = opts([
  ['sito', 'Sito'], ['email', 'Email'], ['telefono', 'Telefono'], ['whatsapp', 'WhatsApp'],
  ['instagram', 'Instagram'], ['passaparola', 'Passaparola'], ['altro', 'Altro'],
]);

export const PRIORITY = opts([['bassa', 'Bassa', ''], ['media', 'Media', 'info'], ['alta', 'Alta', 'danger']]);

export const PROJECT_STATUS = opts([
  ['da_iniziare', 'Da iniziare', 'info'],
  ['in_corso', 'In corso', 'success'],
  ['in_revisione', 'In revisione', 'warning'],
  ['in_pausa', 'In pausa', ''],
  ['completato', 'Completato', 'success'],
  ['annullato', 'Annullato', 'danger'],
]);
export const ACTIVE_PROJECTS = ['da_iniziare', 'in_corso', 'in_revisione'];

export const TASK_STATUS = opts([
  ['da_fare', 'Da fare', 'info'],
  ['in_corso', 'In corso', 'warning'],
  ['fatto', 'Fatto', 'success'],
]);

export const PROSPECT_STATUS = opts([
  ['da_contattare', 'Da contattare', 'info'],
  ['contattato', 'Contattato', 'warning'],
  ['demo_inviata', 'Demo inviata', 'warning'],
  ['interessato', 'Interessato', 'success'],
  ['non_interessato', 'Non interessato', 'danger'],
  ['cliente', 'Diventato cliente', 'success'],
]);
export const OPEN_PROSPECTS = ['da_contattare', 'contattato', 'demo_inviata', 'interessato'];

export const WEBSITE_STATUS = opts([
  ['nessuno', 'Nessun sito', 'success'],
  ['solo_social', 'Solo social', 'success'],
  ['vecchio', 'Sito vecchio', 'warning'],
  ['ha_sito', 'Ha già un sito', ''],
  ['da_verificare', 'Da verificare', ''],
]);

export const QUOTE_STATUS = opts([
  ['bozza', 'Bozza', ''],
  ['inviato', 'Inviato', 'info'],
  ['accettato', 'Accettato', 'success'],
  ['rifiutato', 'Rifiutato', 'danger'],
  ['scaduto', 'Scaduto', 'warning'], // non salvato: inviato con validità passata
]);

export const QUOTE_VAT = opts([
  ['22', 'IVA 22%'],
  ['10', 'IVA 10%'],
  ['4', 'IVA 4%'],
  ['0', 'Senza IVA (regime forfettario)'],
]);

export const QUOTE_UNITS = ['a corpo', 'ore', 'giorni', 'mesi', 'anni', 'pz'];

/** Etichetta e colore di un valore. */
export function labelOf(list, value) {
  return list.find((o) => o.value === value) || { value, label: value || '—', tone: '' };
}
