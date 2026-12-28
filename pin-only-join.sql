-- OUR LITTLE DRIVES: JOIN A ROOM USING ONLY ITS PIN
-- Run this once in Supabase SQL Editor. It keeps the existing room_code
-- internally, but Gabi no longer needs to see or enter it.

create or replace function public.join_room_by_pin(
  p_pin text,
  p_nickname text
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room_code text;
  v_matches integer;
  v_room_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in before joining a room.';
  end if;
  if p_nickname is null or length(trim(p_nickname)) < 1 or length(trim(p_nickname)) > 30 then
    raise exception 'Nickname must be between 1 and 30 characters.';
  end if;
  if p_pin is null or length(p_pin) < 6 then
    raise exception 'Enter a PIN with at least 6 characters.';
  end if;

  select count(*), min(room_code)
    into v_matches, v_room_code
    from public.rooms
   where room_pin_hash = crypt(p_pin, room_pin_hash);

  if v_matches = 0 then
    raise exception 'No room was found for that PIN. Check it and try again.';
  elsif v_matches > 1 then
    raise exception 'That PIN matches more than one room. The room owner must use a different PIN.';
  end if;

  v_room_id := public.join_room(v_room_code, p_pin, trim(p_nickname));
  return v_room_id;
end;
$$;

grant execute on function public.join_room_by_pin(text, text) to authenticated;
