-- =====================================================================
--  ZEFIRO Studio Manager — Timeline (progetto Supabase "zefiro-gestionale")
--
--  Registro di tutte le operazioni fatte nel gestionale (creato,
--  modificato, completato, eliminato…), uguale su tutti i dispositivi.
--
--  DA APPROVARE PRIMA DI ESEGUIRE.
--  Supabase → SQL Editor → New query → incolla tutto → Run.
--  Richiede crm-schema.sql. Se hai già eseguito notes-schema.sql e
--  prospects-schema.sql, riempie la timeline anche con note e prospect.
--  Ripetibile: non cancella dati e non crea doppioni.
-- =====================================================================

create table if not exists public.activity_log (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entity_type  text not null
               check (entity_type in ('client', 'request', 'project', 'task', 'reminder', 'note', 'prospect', 'quote')),
  entity_id    uuid,                                   -- l'elemento può essere stato eliminato: niente vincolo
  action       text not null
               check (action in ('created', 'updated', 'deleted', 'completed', 'archived', 'contacted', 'converted')),
  title        text not null default '' check (length(title) <= 300),
  created_at   timestamptz not null default now()
);
create index if not exists activity_log_owner_idx  on public.activity_log (owner_id, created_at desc);
create index if not exists activity_log_type_idx   on public.activity_log (owner_id, entity_type, created_at desc);
create index if not exists activity_log_entity_idx on public.activity_log (entity_id);

alter table public.activity_log enable row level security;

-- Si può leggere, aggiungere ed eliminare (per pulire la cronologia), mai modificare.
drop policy if exists "activity_log_select" on public.activity_log;
drop policy if exists "activity_log_insert" on public.activity_log;
drop policy if exists "activity_log_delete" on public.activity_log;
create policy "activity_log_select" on public.activity_log for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "activity_log_insert" on public.activity_log for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "activity_log_delete" on public.activity_log for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.activity_log from anon;
grant select, insert, delete on public.activity_log to authenticated;

-- ---------------------------------------------------------------------
-- Prima compilazione: la data di creazione di quello che esiste già
-- (solo se non è già in timeline, quindi si può rieseguire)
-- ---------------------------------------------------------------------
do $$
declare
  src record;
begin
  for src in
    select * from (values
      ('clients',   'client',   's.name'),
      ('requests',  'request',  's.title'),
      ('projects',  'project',  's.name'),
      ('tasks',     'task',     's.title'),
      ('reminders', 'reminder', 's.title'),
      ('notes',     'note',     'coalesce(nullif(btrim(s.title), ''''), left(s.body, 60))'),
      ('prospects', 'prospect', 's.name')
    ) as t(tbl, kind, label)
  loop
    if to_regclass('public.' || src.tbl) is not null then
      execute format(
        'insert into public.activity_log (owner_id, entity_type, entity_id, action, title, created_at)
         select s.owner_id, %L, s.id, ''created'', left(%s, 300), s.created_at
           from public.%I s
          where not exists (select 1 from public.activity_log a
                             where a.entity_id = s.id and a.action = ''created'')',
        src.kind, src.label, src.tbl);
    end if;
  end loop;
end $$;

-- Fine. Verifica: Table Editor → "activity_log" con il lucchetto "RLS enabled".
