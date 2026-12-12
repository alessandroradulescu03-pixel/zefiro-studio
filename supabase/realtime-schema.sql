-- =========================================================
-- ZEFIRO Studio Manager · aggiornamento in tempo reale tra dispositivi
-- Incolla nel SQL Editor del progetto del gestionale e premi "Run".
-- Si può rieseguire senza problemi (anche dopo aver aggiunto tabelle nuove).
-- =========================================================
-- Mette tutte le tabelle del gestionale nella pubblicazione "supabase_realtime":
-- così Supabase avvisa il gestionale aperto sugli altri dispositivi quando cambia qualcosa.
-- La Row Level Security resta valida: ognuno riceve solo le righe che può leggere.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t.tablename);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- Controllo: elenco delle tabelle in tempo reale
select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1;
