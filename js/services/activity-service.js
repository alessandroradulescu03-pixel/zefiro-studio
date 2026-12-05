/**
 * Registro attività (timeline) su Supabase, tabella "activity_log".
 * È lo stesso su tutti i dispositivi. Schema: supabase/timeline-schema.sql.
 * Le viste chiamano logActivity() dopo ogni operazione rilevante;
 * la dashboard e il modulo Timeline leggono da qui.
 */

import { list, insert, remove, count } from '../core/api.js';
import { ENTITY_TYPES } from '../config/domain.js';

const TABLE = 'activity_log';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Riga del database → oggetto usato dalle viste. */
const toEntry = (r) => ({
  id: r.id,
  entityType: r.entity_type,
  entityId: r.entity_id,
  action: r.action,
  title: r.title,
  createdAt: r.created_at,
});

/**
 * @param {{ entityType: keyof ENTITY_TYPES, entityId?: string, action: string, title: string }} entry
 */
export async function logActivity({ entityType, entityId, action, title }) {
  if (!ENTITY_TYPES[entityType]) throw new Error(`Tipo di entità non valido: ${entityType}`);
  const saved = await insert(TABLE, {
    entity_type: entityType,
    entity_id: UUID.test(String(entityId || '')) ? entityId : null,
    action,
    title: String(title || '').slice(0, 300),
  }, { silent: true });
  return saved ? toEntry(saved) : null;
}

/** Ultime attività registrate, dalla più recente. */
export async function getRecentActivity(limit = 6) {
  const rows = await list(TABLE, { order: 'created_at.desc', limit: String(limit) });
  return rows.map(toEntry);
}

/**
 * Pagina della timeline con filtri.
 * @param {{ type?: string, since?: string, q?: string, limit?: number, offset?: number }} opts
 */
function activityFilters({ type = '', since = '', q = '' } = {}) {
  const query = {};
  if (type) query.entity_type = `eq.${type}`;
  if (since) query.created_at = `gte.${since}`;
  if (q) query.title = `ilike.*${q.replace(/[,()*%\\]/g, ' ').trim()}*`;
  return query;
}

export async function getActivity({ type = '', since = '', q = '', limit = 100, offset = 0 } = {}) {
  const query = { order: 'created_at.desc', limit: String(limit), offset: String(offset), ...activityFilters({ type, since, q }) };
  const rows = await list(TABLE, query);
  return rows.map(toEntry);
}

/** Quante operazioni rispettano i filtri (per "le più recenti su N"). */
export const countActivity = (filters = {}) => count(TABLE, activityFilters(filters));

export const deleteActivity = (id) => remove(TABLE, id);
