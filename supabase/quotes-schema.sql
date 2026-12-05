-- =====================================================================
--  ZEFIRO Studio Manager — Preventivi (progetto Supabase "zefiro-gestionale")
--
--  Preventivi da inviare ai clienti: voci, sconto, IVA, validità e stato.
--  Le voci stanno nella colonna "items" (jsonb), il totale viene salvato
--  anche in "total" per elenchi e statistiche.
--
--  DA APPROVARE PRIMA DI ESEGUIRE.
--  Supabase → SQL Editor → New query → incolla tutto → Run.
--  Richiede che crm-schema.sql sia già stato eseguito (usa clients,
--  projects e le funzioni set_updated_at e owns).
--  Ripetibile: non cancella tabelle né dati.
-- =====================================================================

create table if not exists public.quotes (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id      uuid references public.clients(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,   -- progetto nato dal preventivo
  number         text not null check (length(btrim(number)) between 1 and 30),  -- es. 2026-001
  title          text not null default '' check (length(title) <= 200),
  recipient      text not null default '' check (length(recipient) <= 1000),     -- destinatario se non è ancora cliente
  status         text not null default 'bozza'
                 check (status in ('bozza', 'inviato', 'accettato', 'rifiutato')),
  issue_date     date not null default current_date,
  valid_until    date,
  items          jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  discount       numeric(5,2) not null default 0 check (discount between 0 and 100),   -- sconto in %
  vat_rate       numeric(5,2) not null default 22 check (vat_rate between 0 and 100),
  total          numeric(12,2) not null default 0,                                    -- totale IVA inclusa
  intro          text not null default '' check (length(intro) <= 5000),
  payment_terms  text not null default '' check (length(payment_terms) <= 2000),
  notes          text not null default '' check (length(notes) <= 10000),
  sent_at        timestamptz,
  decided_at     timestamptz,                                                         -- accettato o rifiutato il
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists quotes_number_uidx on public.quotes (owner_id, number);
create index if not exists quotes_owner_idx   on public.quotes (owner_id, created_at desc);
create index if not exists quotes_status_idx  on public.quotes (owner_id, status);
create index if not exists quotes_client_idx  on public.quotes (client_id);
create index if not exists quotes_project_idx on public.quotes (project_id);

drop trigger if exists quotes_set_updated_at on public.quotes;
create trigger quotes_set_updated_at before update on public.quotes
  for each row execute function public.set_updated_at();

alter table public.quotes enable row level security;

drop policy if exists "quotes_select" on public.quotes;
drop policy if exists "quotes_insert" on public.quotes;
drop policy if exists "quotes_update" on public.quotes;
drop policy if exists "quotes_delete" on public.quotes;
create policy "quotes_select" on public.quotes for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "quotes_insert" on public.quotes for insert to authenticated
  with check (owner_id = (select auth.uid())
              and public.owns('clients', client_id) and public.owns('projects', project_id));
create policy "quotes_update" on public.quotes for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
              and public.owns('clients', client_id) and public.owns('projects', project_id));
create policy "quotes_delete" on public.quotes for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.quotes from anon;
grant select, insert, update, delete on public.quotes to authenticated;

-- Fine. Verifica: Table Editor → "quotes" con il lucchetto "RLS enabled".
