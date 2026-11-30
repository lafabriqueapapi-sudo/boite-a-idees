-- Boîte à idées – à coller une seule fois dans Supabase : SQL Editor > New query > Run.
-- Crée la table des idées, le dossier privé des photos et les règles :
-- chaque personne connectée ne voit et ne modifie que ses propres idées et photos.

create table if not exists public.idees (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  titre    text not null default '',
  lien     text not null default '',
  source   text not null default '',
  compte   text not null default '',
  format   text not null default 'Pas encore décidé',
  statut   text not null default 'todo' check (statut in ('todo','doing','done')),
  note     text not null default '',
  prevu    date,
  photos   text[] not null default '{}',
  exemple  boolean not null default false,
  cree     timestamptz not null default now(),
  modifie  timestamptz not null default now()
);
create index if not exists idees_user_cree on public.idees (user_id, cree desc);

alter table public.idees enable row level security;
drop policy if exists "mes idees" on public.idees;
create policy "mes idees" on public.idees
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Dossier privé pour les photos (10 Mo maximum par photo, images seulement)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

drop policy if exists "mes photos lire" on storage.objects;
drop policy if exists "mes photos ajouter" on storage.objects;
drop policy if exists "mes photos supprimer" on storage.objects;
create policy "mes photos lire" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "mes photos ajouter" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "mes photos supprimer" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Donner l'accès à la table aux personnes connectées (certains projets récents ne le font plus tout seuls)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.idees to authenticated;
notify pgrst, 'reload schema';
