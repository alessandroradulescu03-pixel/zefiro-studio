/**
 * Operazioni del CRM condivise tra le viste: moduli di creazione/modifica,
 * eliminazione con conferma, conversione delle richieste.
 * Ogni operazione importante viene anche registrata nella timeline locale.
 */

import { list, insert, update, remove } from '../core/api.js';
import { formDialog } from '../components/form-dialog.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { logActivity } from './activity-service.js';
import { attachmentsSection } from '../components/attachments.js';
import { deleteAllFiles } from '../core/storage.js';
import {
  CLIENT_KIND, CLIENT_STATUS, REQUEST_STATUS, REQUEST_SOURCE, PRIORITY, PROJECT_STATUS, TASK_STATUS,
  PROSPECT_STATUS, WEBSITE_STATUS,
} from '../config/crm.js';

/* ---------------- Opzioni per le tendine ---------------- */

export async function clientOptions() {
  const rows = await list('clients', { select: 'id,name,status,contact_name,city', order: 'name.asc', limit: '1000' });
  // gli archiviati in fondo
  rows.sort((a, b) => (a.status === 'archiviato') - (b.status === 'archiviato'));
  return rows.map((c) => ({
    value: c.id,
    label: c.status === 'archiviato' ? `${c.name} (archiviato)` : c.name,
    hint: [c.contact_name, c.city].filter(Boolean).join(' · '),
  }));
}

export async function projectOptions() {
  const rows = await list('projects', { select: 'id,name,status,client_id,client:clients(name)', order: 'created_at.desc', limit: '1000' });
  // prima i progetti in corso, poi quelli chiusi
  const closed = (p) => ['completato', 'annullato'].includes(p.status);
  rows.sort((a, b) => closed(a) - closed(b));
  return rows.map((p) => ({
    value: p.id,
    label: p.name,
    hint: [p.client?.name, closed(p) ? 'chiuso' : ''].filter(Boolean).join(' · '),
    clientId: p.client_id || null,
    clientName: p.client?.name || '',
  }));
}

/** Campo Cliente con ricerca. */
const clientField = (clients, extra = {}) => ({
  name: 'client_id', label: 'Cliente', type: 'select', options: clients, nullable: true, searchable: true,
  placeholder: 'Cerca cliente…', ...extra,
});

/** Campo Progetto con ricerca: scegliendolo si compila da solo il cliente. */
const projectField = (projects, extra = {}) => ({
  name: 'project_id', label: 'Progetto', type: 'select', options: projects, nullable: true, searchable: true,
  placeholder: 'Cerca progetto o cliente…',
  onPick: (_value, api, opt) => {
    if (opt?.clientId && api.get('client_id') !== opt.clientId) api.set('client_id', opt.clientId, `Cliente impostato dal progetto: ${opt.clientName}`);
  },
  ...extra,
});

const log = (entityType, entityId, action, title) =>
  logActivity({ entityType, entityId, action, title }).catch((err) => console.warn('[timeline]', err));

/* ---------------- Campi dei moduli ---------------- */

const clientFields = () => [
  { name: 'name', label: 'Ragione sociale o nome', required: true, maxLength: 160, full: true, placeholder: 'Es. Rossi Srl' },
  { name: 'kind', label: 'Tipo', type: 'select', options: CLIENT_KIND, default: 'azienda' },
  { name: 'status', label: 'Stato', type: 'select', options: CLIENT_STATUS, default: 'lead' },
  { name: 'contact_name', label: 'Referente', maxLength: 160 },
  { name: 'email', label: 'Email', type: 'email', maxLength: 200 },
  { name: 'phone', label: 'Telefono', type: 'tel', maxLength: 40, inputmode: 'tel' },
  { name: 'website', label: 'Sito web', type: 'url', maxLength: 300, placeholder: 'https://…' },
  { name: 'vat_number', label: 'Partita IVA', maxLength: 30 },
  { name: 'tax_code', label: 'Codice fiscale', maxLength: 30 },
  { name: 'address', label: 'Indirizzo', maxLength: 300, full: true },
  { name: 'city', label: 'Città', maxLength: 120 },
  { name: 'province', label: 'Provincia', maxLength: 10, placeholder: 'BG' },
  { name: 'zip', label: 'CAP', maxLength: 12 },
  { name: 'source', label: 'Provenienza', maxLength: 60, placeholder: 'Sito, Instagram, passaparola…' },
  { name: 'notes', label: 'Note', type: 'textarea', maxLength: 10000, bullets: true },
];

const requestFields = (clients, projects) => [
  { name: 'title', label: 'Cosa chiede', required: true, maxLength: 200, full: true, placeholder: 'Es. Nuovo sito vetrina' },
  clientField(clients, { emptyLabel: '— Non ancora cliente —' }),
  { name: 'source', label: 'Provenienza', type: 'select', options: REQUEST_SOURCE, default: 'altro' },
  { name: 'contact_name', label: 'Nome contatto', maxLength: 160, hint: 'Se chi scrive non è ancora un cliente' },
  { name: 'contact_email', label: 'Email contatto', type: 'email', maxLength: 200 },
  { name: 'contact_phone', label: 'Telefono contatto', type: 'tel', maxLength: 40 },
  { name: 'budget', label: 'Budget indicato', maxLength: 80, placeholder: 'Es. 1.500 – 3.000 €' },
  { name: 'status', label: 'Stato', type: 'select', options: REQUEST_STATUS, default: 'nuova' },
  { name: 'priority', label: 'Priorità', type: 'select', options: PRIORITY, default: 'media' },
  { name: 'received_at', label: 'Ricevuta il', type: 'datetime' },
  projectField(projects, { label: 'Progetto collegato' }),
  { name: 'description', label: 'Descrizione', type: 'textarea', maxLength: 10000, bullets: true },
];

const projectFields = (clients) => [
  { name: 'name', label: 'Nome progetto', required: true, maxLength: 160, full: true, placeholder: 'Es. Sito Rossi Srl' },
  clientField(clients),
  { name: 'status', label: 'Stato', type: 'select', options: PROJECT_STATUS, default: 'da_iniziare' },
  { name: 'start_date', label: 'Inizio', type: 'date' },
  { name: 'due_date', label: 'Scadenza', type: 'date' },
  { name: 'amount', label: 'Importo (€)', type: 'number', min: 0, step: '0.01', inputmode: 'decimal' },
  { name: 'description', label: 'Descrizione', type: 'textarea', maxLength: 10000, bullets: true },
];

const taskFields = (projects, clients) => [
  { name: 'title', label: 'Cosa devi fare', required: true, maxLength: 200, full: true, placeholder: 'Es. Inviare bozza home page' },
  projectField(projects),
  clientField(clients),
  { name: 'status', label: 'Stato', type: 'select', options: TASK_STATUS, default: 'da_fare' },
  { name: 'priority', label: 'Priorità', type: 'select', options: PRIORITY, default: 'media' },
  { name: 'due_date', label: 'Scadenza', type: 'date' },
  { name: 'description', label: 'Dettagli', type: 'textarea', maxLength: 10000, rows: 5, bullets: true,
    placeholder: 'Cosa c’è da fare? Scrivi qui i dettagli…' },
];

const reminderFields = (projects, clients) => [
  { name: 'title', label: 'Promemoria', required: true, maxLength: 200, full: true, placeholder: 'Es. Richiamare per il preventivo' },
  { name: 'remind_at', label: 'Data e ora', type: 'datetime', required: true },
  projectField(projects),
  clientField(clients),
  { name: 'notes', label: 'Note', type: 'textarea', maxLength: 5000, rows: 3, bullets: true },
];

/* ---------------- Salvataggio generico ---------------- */

async function saveDialog({ table, entityType, titleNew, titleEdit, fields, existing, defaults = {}, labelOf, fix, attachments = false, secondary = null }) {
  const isEdit = Boolean(existing?.id);
  const statusBefore = existing?.status;
  const saved = await formDialog({
    title: isEdit ? titleEdit : titleNew,
    submitLabel: isEdit ? 'Salva modifiche' : 'Crea',
    fields,
    values: { ...defaults, ...(existing || {}) },
    extra: attachments ? attachmentsSection({ table, id: existing?.id || null }) : null,
    secondary,
    onSubmit: async (values) => {
      const row = fix ? fix(values, existing) : values;
      return isEdit ? update(table, existing.id, row) : insert(table, row);
    },
  });
  if (saved) {
    const finished = isEdit && saved.status === 'fatto' && statusBefore !== 'fatto';
    toast.success(finished ? `Fatto: ${labelOf(saved)} ✓` : isEdit ? 'Modifiche salvate.' : `Salvato: ${labelOf(saved)}.`);
    log(entityType, saved.id, finished ? 'completed' : isEdit ? 'updated' : 'created', labelOf(saved));
  }
  return saved;
}

/** Imposta/azzera la data di completamento in base allo stato. */
const stamp = (done, existingAt) => (done ? existingAt || new Date().toISOString() : null);

/* ---------------- Clienti ---------------- */

export function editClient(existing = null, defaults = {}) {
  return saveDialog({
    table: 'clients', entityType: 'client', titleNew: 'Nuovo cliente', titleEdit: 'Modifica cliente',
    fields: clientFields(), existing, defaults, labelOf: (c) => c.name, attachments: true,
  });
}

/* ---------------- Richieste ---------------- */

export async function editRequest(existing = null, defaults = {}) {
  const [clients, projects] = await Promise.all([clientOptions(), projectOptions()]);
  return saveDialog({
    table: 'requests', entityType: 'request', titleNew: 'Nuovo contatto in arrivo', titleEdit: 'Modifica contatto',
    fields: requestFields(clients, projects), existing,
    defaults: { received_at: new Date().toISOString(), ...defaults },
    labelOf: (r) => r.title, attachments: true,
    fix: (v) => ({ ...v, received_at: v.received_at || new Date().toISOString() }),
  });
}

/** Crea un cliente dai dati di contatto della richiesta e lo collega. */
export async function convertRequestToClient(req) {
  const client = await editClient(null, {
    name: req.contact_name || req.title,
    contact_name: req.contact_name,
    email: req.contact_email,
    phone: req.contact_phone,
    status: 'lead',
    source: labelSource(req.source),
  });
  if (!client) return null;
  await update('requests', req.id, { client_id: client.id });
  return client;
}

/** Crea un progetto dalla richiesta, la collega e la segna come accettata. */
export async function convertRequestToProject(req) {
  const project = await editProject(null, {
    name: req.title,
    client_id: req.client_id,
    description: req.description,
  });
  if (!project) return null;
  await update('requests', req.id, { project_id: project.id, status: 'accettata' });
  return project;
}

const labelSource = (v) => ({ sito: 'Sito', email: 'Email', telefono: 'Telefono', whatsapp: 'WhatsApp', instagram: 'Instagram', passaparola: 'Passaparola' }[v] || '');

/* ---------------- Progetti ---------------- */

export async function editProject(existing = null, defaults = {}) {
  const clients = await clientOptions();
  return saveDialog({
    table: 'projects', entityType: 'project', titleNew: 'Nuovo progetto', titleEdit: 'Modifica progetto',
    fields: projectFields(clients), existing, defaults, labelOf: (p) => p.name, attachments: true,
    fix: (v, ex) => {
      if (v.start_date && v.due_date && v.due_date < v.start_date) throw new Error('La scadenza non può essere prima della data di inizio.');
      return { ...v, completed_at: stamp(v.status === 'completato', ex?.completed_at) };
    },
  });
}

/* ---------------- Attività ---------------- */

export async function editTask(existing = null, defaults = {}) {
  const [projects, clients] = await Promise.all([projectOptions(), clientOptions()]);
  return saveDialog({
    table: 'tasks', entityType: 'task', titleNew: 'Nuova cosa da fare', titleEdit: 'Modifica cosa da fare',
    fields: taskFields(projects, clients), existing, defaults, labelOf: (t) => t.title, attachments: true,
    // nel dettaglio di una cosa ancora aperta: "Chiudi" la segna come fatta (salvando anche le modifiche)
    secondary: existing?.id && existing.status !== 'fatto'
      ? { label: 'Chiudi', icon: 'check-square', values: { status: 'fatto' } } : null,
    fix: (v, ex) => ({ ...v, completed_at: stamp(v.status === 'fatto', ex?.completed_at) }),
  });
}

export async function toggleTask(task) {
  const done = task.status !== 'fatto';
  const saved = await update('tasks', task.id, { status: done ? 'fatto' : 'da_fare', completed_at: done ? new Date().toISOString() : null });
  if (done) log('task', task.id, 'completed', task.title);
  return saved;
}

/* ---------------- Promemoria ---------------- */

export async function editReminder(existing = null, defaults = {}) {
  const [projects, clients] = await Promise.all([projectOptions(), clientOptions()]);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return saveDialog({
    table: 'reminders', entityType: 'reminder', titleNew: 'Nuovo promemoria', titleEdit: 'Modifica promemoria',
    fields: reminderFields(projects, clients), existing,
    defaults: { remind_at: tomorrow.toISOString(), ...defaults },
    labelOf: (r) => r.title,
  });
}

export async function toggleReminder(rem) {
  const done = !rem.done;
  const saved = await update('reminders', rem.id, { done, done_at: done ? new Date().toISOString() : null });
  if (done) log('reminder', rem.id, 'completed', rem.title);
  return saved;
}

/* ---------------- Note ---------------- */

export async function editNote(existing = null, defaults = {}) {
  const [clients, projects] = await Promise.all([clientOptions(), projectOptions()]);
  return saveDialog({
    table: 'notes', entityType: 'note', titleNew: 'Nuova nota', titleEdit: 'Modifica nota',
    fields: [
      { name: 'title', label: 'Titolo', maxLength: 200, full: true, placeholder: 'Facoltativo' },
      { name: 'body', label: 'Testo', type: 'textarea', maxLength: 20000, rows: 10, placeholder: 'Scrivi qui…' },
      projectField(projects),
      clientField(clients),
      { name: 'pinned', label: 'In evidenza', type: 'checkbox', checkLabel: '📌 Tienila in evidenza (sempre in cima)', full: true },
    ],
    existing, defaults, attachments: true,
    labelOf: (n) => n.title || n.body.slice(0, 40) || 'Nota',
    fix: (v) => {
      if (!v.title.trim() && !v.body.trim()) throw new Error('Scrivi almeno un titolo o un testo.');
      return v;
    },
  });
}

export const toggleNotePin = (note) => update('notes', note.id, { pinned: !note.pinned });

/* ---------------- Prospect ---------------- */

const prospectFields = () => [
  { name: 'name', label: 'Nome attività', required: true, maxLength: 160, full: true, placeholder: 'Es. Carrozzeria Rossi' },
  { name: 'sector', label: 'Settore', maxLength: 80, placeholder: 'Officina, estetista, barbiere…' },
  { name: 'status', label: 'Stato', type: 'select', options: PROSPECT_STATUS, default: 'da_contattare' },
  { name: 'city', label: 'Città', maxLength: 120 },
  { name: 'province', label: 'Provincia', maxLength: 10, placeholder: 'BG' },
  { name: 'phone', label: 'Telefono', type: 'tel', maxLength: 40, inputmode: 'tel' },
  { name: 'instagram', label: 'Instagram', maxLength: 120, placeholder: '@profilo' },
  { name: 'email', label: 'Email', type: 'email', maxLength: 200 },
  { name: 'website_status', label: 'Sito attuale', type: 'select', options: WEBSITE_STATUS, default: 'da_verificare' },
  { name: 'website', label: 'Indirizzo sito (se c\'è)', type: 'url', maxLength: 300, placeholder: 'https://…' },
  { name: 'priority', label: 'Priorità', type: 'select', options: PRIORITY, default: 'media' },
  { name: 'follow_up_date', label: 'Ricontattare il', type: 'date' },
  { name: 'source', label: 'Dove l\'hai trovato', maxLength: 60, placeholder: 'Google Maps, Instagram…' },
  { name: 'notes', label: 'Note', type: 'textarea', maxLength: 10000, rows: 3 },
];

/** Instagram sempre come @profilo, anche se incolli il link. */
export function normalizeInstagram(value = '') {
  const v = String(value).trim();
  if (!v) return '';
  const m = v.match(/instagram\.com\/([^/?#\s]+)/i);
  return `@${(m ? m[1] : v).replace(/^@+/, '')}`;
}

/** La data di primo contatto si imposta da sola quando esce da "Da contattare". */
const contactedStamp = (status, existingAt) => (status === 'da_contattare' ? null : existingAt || new Date().toISOString());

export function editProspect(existing = null, defaults = {}) {
  return saveDialog({
    table: 'prospects', entityType: 'prospect', titleNew: 'Nuovo prospect', titleEdit: 'Modifica prospect',
    fields: prospectFields(), existing, defaults, labelOf: (p) => p.name,
    fix: (v, ex) => ({ ...v, instagram: normalizeInstagram(v.instagram), contacted_at: contactedStamp(v.status, ex?.contacted_at) }),
  });
}

/** Cambia solo lo stato (dai pulsanti rapidi dell'elenco). */
export async function setProspectStatus(prospect, status) {
  const saved = await update('prospects', prospect.id, { status, contacted_at: contactedStamp(status, prospect.contacted_at) });
  log('prospect', prospect.id, status === 'contattato' ? 'contacted' : 'updated', prospect.name);
  return saved;
}

/** Crea un cliente (lead) dal prospect e li collega. */
export async function convertProspectToClient(p) {
  const client = await editClient(null, {
    name: p.name,
    email: p.email,
    phone: p.phone,
    website: p.website,
    city: p.city,
    province: p.province,
    status: 'lead',
    source: p.source || (p.instagram ? 'Instagram' : 'Prospect'),
    notes: [p.sector && `Settore: ${p.sector}`, p.instagram && `Instagram: ${p.instagram}`, p.notes].filter(Boolean).join('\n'),
  });
  if (!client) return null;
  await update('prospects', p.id, { client_id: client.id, status: 'cliente', contacted_at: p.contacted_at || new Date().toISOString() });
  log('prospect', p.id, 'converted', p.name);
  return client;
}

/* ---------------- Eliminazione ---------------- */

const DELETE_TEXT = {
  clients: (n) => [`Eliminare il cliente "${n}"?`, 'Verranno eliminate anche le sue cose da fare e i suoi promemoria. I contatti in arrivo restano, senza cliente collegato. Se ha progetti non si può eliminare: archivialo.'],
  requests: (n) => [`Eliminare il contatto "${n}"?`, 'L\'operazione non si può annullare.'],
  projects: (n) => [`Eliminare il progetto "${n}"?`, 'Verranno eliminate anche le sue cose da fare e i suoi promemoria. L\'operazione non si può annullare.'],
  tasks: (n) => [`Eliminare "${n}" dalle cose da fare?`, 'L\'operazione non si può annullare.'],
  reminders: (n) => [`Eliminare il promemoria "${n}"?`, 'L\'operazione non si può annullare.'],
  notes: (n) => [`Eliminare la nota "${n}"?`, 'L\'operazione non si può annullare.'],
  prospects: (n) => [`Eliminare il prospect "${n}"?`, 'L\'operazione non si può annullare. Se è già diventato cliente, il cliente resta.'],
  quotes: (n) => [`Eliminare il preventivo "${n}"?`, 'L\'operazione non si può annullare. Se ne è nato un progetto, il progetto resta.'],
};
const WITH_FILES = ['clients', 'requests', 'projects', 'tasks', 'notes'];
const ENTITY = { clients: 'client', requests: 'request', projects: 'project', tasks: 'task', reminders: 'reminder', notes: 'note', prospects: 'prospect', quotes: 'quote' };

/** Chiede conferma ed elimina. Restituisce true se eliminato. */
export async function deleteRow(table, row, name) {
  const [title, message] = DELETE_TEXT[table](name);
  const ok = await confirmDialog({ title, message, confirmLabel: 'Elimina', danger: true });
  if (!ok) return false;
  try {
    await remove(table, row.id);
    toast.success('Eliminato.');
    if (WITH_FILES.includes(table)) deleteAllFiles(table, row.id).catch((err) => console.warn('[allegati]', err));
    log(ENTITY[table], row.id, 'deleted', name);
    return true;
  } catch (err) {
    toast.error(err.message);
    return false;
  }
}
