-- =====================================================================
--  ZEFIRO Studio Manager — Prospect (progetto Supabase "zefiro-gestionale")
--
--  Aziende da contattare per proporre un sito (non ancora clienti).
--
--  DA APPROVARE PRIMA DI ESEGUIRE.
--  Supabase → SQL Editor → New query → incolla tutto → Run.
--  Richiede che crm-schema.sql sia già stato eseguito (usa clients
--  e le funzioni set_updated_at e owns).
--  Ripetibile: non cancella tabelle né dati.
-- =====================================================================

create table if not exists public.prospects (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id       uuid references public.clients(id) on delete set null,      -- cliente nato da questo prospect
  name            text not null check (length(btrim(name)) between 1 and 160),
  sector          text not null default '' check (length(sector) <= 80),      -- officina, estetista, barbiere…
  city            text not null default '' check (length(city) <= 120),
  province        text not null default '' check (length(province) <= 10),
  phone           text not null default '' check (length(phone) <= 40),
  email           text not null default '' check (length(email) <= 200),
  instagram       text not null default '' check (length(instagram) <= 120),  -- @profilo
  website         text not null default '' check (length(website) <= 300),
  website_status  text not null default 'da_verificare'
                  check (website_status in ('nessuno', 'solo_social', 'vecchio', 'ha_sito', 'da_verificare')),
  status          text not null default 'da_contattare'
                  check (status in ('da_contattare', 'contattato', 'demo_inviata', 'interessato', 'non_interessato', 'cliente')),
  priority        text not null default 'media' check (priority in ('bassa', 'media', 'alta')),
  source          text not null default '' check (length(source) <= 60),     -- Google Maps, Instagram…
  contacted_at    timestamptz,
  follow_up_date  date,                                                        -- quando ricontattarlo
  notes           text not null default '' check (length(notes) <= 10000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists prospects_owner_idx    on public.prospects (owner_id);
create index if not exists prospects_status_idx   on public.prospects (owner_id, status);
create index if not exists prospects_province_idx on public.prospects (owner_id, province);
create index if not exists prospects_name_idx     on public.prospects (owner_id, lower(name));
create index if not exists prospects_client_idx   on public.prospects (client_id);

drop trigger if exists prospects_set_updated_at on public.prospects;
create trigger prospects_set_updated_at before update on public.prospects
  for each row execute function public.set_updated_at();

alter table public.prospects enable row level security;

drop policy if exists "prospects_select" on public.prospects;
drop policy if exists "prospects_insert" on public.prospects;
drop policy if exists "prospects_update" on public.prospects;
drop policy if exists "prospects_delete" on public.prospects;
create policy "prospects_select" on public.prospects for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "prospects_insert" on public.prospects for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.owns('clients', client_id));
create policy "prospects_update" on public.prospects for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and public.owns('clients', client_id));
create policy "prospects_delete" on public.prospects for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.prospects from anon;
grant select, insert, update, delete on public.prospects to authenticated;

-- Fine. Verifica: Table Editor → "prospects" con il lucchetto "RLS enabled".
