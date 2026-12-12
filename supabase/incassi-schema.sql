-- =====================================================================
--  ZEFIRO Studio Manager — Incassi (progetto Supabase "zefiro-gestionale")
--
--  I soldi che ti entrano: importo, giorno, cliente e preventivo (facoltativi),
--  metodo di pagamento. Per ora niente IVA né fatture (senza partita IVA):
--  solo incassi. Le statistiche (anno, mese, media, da incassare) le calcola
--  la pagina Preventivi.
--
--  Supabase → SQL Editor → New query → incolla tutto → Run.
--  Richiede crm-schema.sql e quotes-schema.sql (usa clients, quotes e owns()).
--  owns() accetta solo clients/projects/tasks: il preventivo si controlla qui sotto.
--  Ripetibile: non cancella tabelle né dati.
-- =====================================================================

create table if not exists public.incassi (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount       numeric(12,2) not null check (amount > 0),
  received_on  date not null default current_date,
  description  text not null default '' check (length(description) <= 200),
  client_id    uuid references public.clients(id) on delete set null,
  quote_id     uuid references public.quotes(id) on delete set null,
  method       text not null default 'bonifico'
               check (method in ('bonifico', 'contanti', 'paypal', 'satispay', 'carta', 'altro')),
  notes        text not null default '' check (length(notes) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists incassi_owner_idx on public.incassi (owner_id, received_on desc);
create index if not exists incassi_client_idx on public.incassi (client_id);
create index if not exists incassi_quote_idx on public.incassi (quote_id);

drop trigger if exists incassi_set_updated_at on public.incassi;
create trigger incassi_set_updated_at before update on public.incassi
  for each row execute function public.set_updated_at();

alter table public.incassi enable row level security;

drop policy if exists "incassi_select" on public.incassi;
drop policy if exists "incassi_insert" on public.incassi;
drop policy if exists "incassi_update" on public.incassi;
drop policy if exists "incassi_delete" on public.incassi;
create policy "incassi_select" on public.incassi for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "incassi_insert" on public.incassi for insert to authenticated
  with check (owner_id = (select auth.uid())
              and public.owns('clients', client_id)
              and (quote_id is null or exists (select 1 from public.quotes q where q.id = quote_id and q.owner_id = (select auth.uid()))));
create policy "incassi_update" on public.incassi for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
              and public.owns('clients', client_id)
              and (quote_id is null or exists (select 1 from public.quotes q where q.id = quote_id and q.owner_id = (select auth.uid()))));
create policy "incassi_delete" on public.incassi for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.incassi from anon;
grant select, insert, update, delete on public.incassi to authenticated;

-- Aggiornamento in tempo reale tra telefono e computer
do $$
begin
  alter publication supabase_realtime add table public.incassi;
exception when duplicate_object then null;
end $$;

-- Fine. Verifica: Table Editor → "incassi" con il lucchetto "RLS enabled".
