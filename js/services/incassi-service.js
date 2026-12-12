/**
 * Incassi: i soldi che ti entrano (supabase/incassi-schema.sql).
 * Per ora solo incassi, senza IVA né fatture.
 *
 *   await editIncasso();                                  // nuovo
 *   await editIncasso(null, { quote_id, client_id, amount }); // da un preventivo accettato
 *   await editIncasso(incasso);                           // modifica
 */

import { list, insert, update, remove } from '../core/api.js';
import { formDialog } from '../components/form-dialog.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { clientOptions } from './crm-service.js';

export const INCASSO_METHODS = Object.freeze([
  { value: 'bonifico', label: 'Bonifico' },
  { value: 'contanti', label: 'Contanti' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'satispay', label: 'Satispay' },
  { value: 'carta', label: 'Carta / POS' },
  { value: 'altro', label: 'Altro' },
]);
export const methodLabel = (v) => INCASSO_METHODS.find((m) => m.value === v)?.label || 'Altro';

const euro = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n || 0);
const pad = (n) => String(n).padStart(2, '0');
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Quanto manca da incassare su ogni preventivo (totale − incassi collegati). */
export function remainingByQuote(quotes, incassi) {
  const paid = new Map();
  incassi.forEach((i) => { if (i.quote_id) paid.set(i.quote_id, (paid.get(i.quote_id) || 0) + Number(i.amount)); });
  const out = new Map();
  quotes.forEach((q) => out.set(q.id, Math.max(0, Math.round((Number(q.total) - (paid.get(q.id) || 0)) * 100) / 100)));
  return out;
}

async function quoteOptions() {
  const [quotes, incassi] = await Promise.all([
    list('quotes', { select: 'id,number,title,total,status,client_id,client:clients(name)', status: 'in.(accettato,inviato)', order: 'issue_date.desc', limit: '500' }),
    list('incassi', { select: 'quote_id,amount', quote_id: 'not.is.null', limit: '5000' }),
  ]);
  const rest = remainingByQuote(quotes, incassi);
  return quotes.map((q) => ({
    value: q.id,
    label: `${q.number}${q.title ? ` · ${q.title}` : ''}`,
    hint: [q.client?.name, rest.get(q.id) ? `da incassare ${euro(rest.get(q.id))}` : 'già incassato tutto', q.status === 'inviato' ? 'in attesa di risposta' : ''].filter(Boolean).join(' · '),
    clientId: q.client_id, clientName: q.client?.name, remaining: rest.get(q.id),
  }));
}

export async function editIncasso(existing = null, defaults = {}) {
  const [clients, quotes] = await Promise.all([clientOptions(), quoteOptions().catch(() => [])]);
  const isEdit = Boolean(existing?.id);
  // aperto da un preventivo: importo = quanto manca da incassare
  if (!isEdit && defaults.quote_id) {
    const o = quotes.find((q) => q.value === defaults.quote_id);
    if (o && defaults.amount == null && o.remaining) defaults = { ...defaults, amount: o.remaining };
    if (o && !defaults.client_id && o.clientId) defaults = { ...defaults, client_id: o.clientId };
  }
  const fields = [
    { name: 'amount', label: 'Importo incassato (€)', type: 'number', required: true, min: 0.01, step: '0.01', inputmode: 'decimal', placeholder: 'Es. 250' },
    { name: 'received_on', label: 'Giorno', type: 'date', required: true },
    { name: 'description', label: 'Per cosa', maxLength: 200, full: true, placeholder: 'Es. Acconto sito vetrina, Saldo logo…' },
    {
      name: 'quote_id', label: 'Preventivo (facoltativo)', type: 'select', options: quotes, nullable: true, searchable: true,
      placeholder: 'Cerca preventivo…',
      onPick: (_v, api, opt) => {
        if (!opt) return;
        if (opt.clientId && api.get('client_id') !== opt.clientId) api.set('client_id', opt.clientId, `Cliente dal preventivo: ${opt.clientName}`);
        if (!api.get('amount') && opt.remaining) api.set('amount', String(opt.remaining), `Quanto manca da incassare: ${euro(opt.remaining)}`);
        if (!api.get('description')) api.set('description', opt.label.split(' · ').slice(1).join(' · ') || opt.label);
      },
    },
    { name: 'client_id', label: 'Cliente (facoltativo)', type: 'select', options: clients, nullable: true, searchable: true, placeholder: 'Cerca cliente…' },
    { name: 'method', label: 'Come', type: 'select', options: INCASSO_METHODS, default: 'bonifico' },
    { name: 'notes', label: 'Note', type: 'textarea', maxLength: 2000, rows: 2 },
  ];
  const saved = await formDialog({
    title: isEdit ? 'Modifica incasso' : 'Registra incasso',
    subtitle: isEdit ? '' : 'Solo i soldi che ti sono entrati: niente IVA né fattura.',
    submitLabel: isEdit ? 'Salva modifiche' : 'Registra',
    fields,
    values: { received_on: todayIso(), method: 'bonifico', ...defaults, ...(existing || {}) },
    onSubmit: async (values) => {
      if (!(Number(values.amount) > 0)) throw new Error('Scrivi un importo maggiore di zero.');
      const row = { ...values, amount: Math.round(Number(values.amount) * 100) / 100 };
      return isEdit ? update('incassi', existing.id, row) : insert('incassi', row);
    },
  });
  if (saved) toast.success(isEdit ? 'Incasso aggiornato.' : `Incasso di ${euro(saved.amount)} registrato 💶`);
  return saved;
}

export async function deleteIncasso(row) {
  const ok = await confirmDialog({
    title: `Eliminare l'incasso di ${euro(row.amount)}?`,
    message: 'L\'operazione non si può annullare.',
    confirmLabel: 'Elimina', danger: true,
  });
  if (!ok) return false;
  await remove('incassi', row.id);
  toast.success('Incasso eliminato.');
  return true;
}
