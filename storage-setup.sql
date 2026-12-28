-- OUR LITTLE DRIVES: PRIVATE SHARED MEDIA STORAGE
-- Run once in Supabase SQL Editor after the database setup and security correction.

-- Extend scenes so the shared room stores cloud object paths, not temporary device URLs.
alter table public.scenes
  add column if not exists video_path text,
  add column if not exists music_path text,
  add column if not exists date_config jsonb;

-- One editable date scene per private room.
create unique index if not exists scenes_one_per_room
  on public.scenes(room_id);

-- Create a private bucket. Files are not publicly accessible by URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'date-media',
  'date-media',
  false,
  52428800,
  array[
    'video/mp4', 'video/webm', 'video/ogg',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

-- Room members can read files whose first folder is their room UUID.
drop policy if exists "Room members can read date media" on storage.objects;
create policy "Room members can read date media"
on storage.objects for select to authenticated
using (
  bucket_id = 'date-media'
  and (storage.foldername(name))[1] is not null
  and public.is_room_member(((storage.foldername(name))[1])::uuid)
);

-- Only the room owner can upload media into that room.
drop policy if exists "Room owner can upload date media" on storage.objects;
create policy "Room owner can upload date media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'date-media'
  and (storage.foldername(name))[1] is not null
  and public.is_room_owner(((storage.foldername(name))[1])::uuid)
);

-- Only the room owner can replace or delete that room's media.
drop policy if exists "Room owner can update date media" on storage.objects;
create policy "Room owner can update date media"
on storage.objects for update to authenticated
using (
  bucket_id = 'date-media'
  and (storage.foldername(name))[1] is not null
  and public.is_room_owner(((storage.foldername(name))[1])::uuid)
)
with check (
  bucket_id = 'date-media'
  and (storage.foldername(name))[1] is not null
  and public.is_room_owner(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "Room owner can delete date media" on storage.objects;
create policy "Room owner can delete date media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'date-media'
  and (storage.foldername(name))[1] is not null
  and public.is_room_owner(((storage.foldername(name))[1])::uuid)
);
