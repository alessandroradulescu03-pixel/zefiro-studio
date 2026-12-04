-- =====================================================================
--  ZEFIRO Studio Manager — ALLEGATI (Supabase Storage)
--  Progetto Supabase "zefiro-gestionale".
--
--  Come si usa: Supabase → SQL Editor → New query → incolla tutto → Run.
--  È ripetibile: crea il bucket se non c'è e ricrea le regole.
--
--  Sicurezza:
--  - bucket "allegati" PRIVATO: nessun link pubblico, si scarica solo da loggati
--  - ogni file sta in una cartella col nome dell'utente:
--      <id utente>/<tabella>/<id elemento>/<data>-<nome file>
--    e ogni utente vede, carica ed elimina SOLO nella propria cartella
--  - massimo 25 MB per file (il piano gratuito ne consente fino a 50)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('allegati', 'allegati', false, 26214400)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

drop policy if exists "allegati_select" on storage.objects;
drop policy if exists "allegati_insert" on storage.objects;
drop policy if exists "allegati_update" on storage.objects;
drop policy if exists "allegati_delete" on storage.objects;

create policy "allegati_select" on storage.objects for select to authenticated
  using (bucket_id = 'allegati' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "allegati_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'allegati' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "allegati_update" on storage.objects for update to authenticated
  using (bucket_id = 'allegati' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'allegati' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "allegati_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'allegati' and (storage.foldername(name))[1] = (select auth.uid())::text);
