-- Key changes are written in the same transaction as the operation that causes them.

create or replace function public.apply_guest_key_changes(p_key_changes jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.guests g
  set key_status = c.key_status
  from jsonb_to_recordset(coalesce(p_key_changes, '[]'::jsonb)) as c(id bigint, key_status text)
  where g.id = c.id;
$$;

drop function if exists public.update_guest_with_status(bigint, jsonb, jsonb);
drop function if exists public.swap_guest_rooms(bigint, jsonb, jsonb, bigint, jsonb, jsonb);

create or replace function public.update_guest_with_status(
  p_id bigint,
  p_changes jsonb,
  p_status jsonb,
  p_key_changes jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_guest public.guests;
begin
  update public.guests
  set
    retreat_id = case
      when p_changes ? 'retreat_id' then (p_changes->>'retreat_id')::bigint
      else retreat_id
    end,
    name = case
      when p_changes ? 'name' then p_changes->>'name'
      else name
    end,
    is_organizer = case
      when p_changes ? 'is_organizer' then (p_changes->>'is_organizer')::boolean
      else is_organizer
    end,
    arrival_date = case
      when p_changes ? 'arrival_date' then (p_changes->>'arrival_date')::date
      else arrival_date
    end,
    diet_notes = case
      when p_changes ? 'diet_notes' then p_changes->>'diet_notes'
      else diet_notes
    end,
    room_id = case
      when p_changes ? 'room_id' then (p_changes->>'room_id')::bigint
      else room_id
    end,
    key_status = case
      when p_changes ? 'key_status' then p_changes->>'key_status'
      else key_status
    end
  where id = p_id
  returning * into v_guest;

  if jsonb_typeof(p_status) = 'object' then
    insert into public.guest_statuses (
      retreat_id,
      guest_id,
      status,
      room,
      updated_by
    )
    values (
      (p_status->>'retreat_id')::bigint,
      (p_status->>'guest_id')::bigint,
      p_status->>'status',
      p_status->>'room',
      (p_status->>'updated_by')::bigint
    );
  end if;

  perform public.apply_guest_key_changes(p_key_changes);

  return to_jsonb(v_guest);
end;
$$;

create or replace function public.swap_guest_rooms(
  p_first_guest_id bigint,
  p_first_guest_changes jsonb,
  p_first_status jsonb,
  p_second_guest_id bigint,
  p_second_guest_changes jsonb,
  p_second_status jsonb,
  p_key_changes jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_first_guest public.guests;
  v_second_guest public.guests;
begin
  update public.guests
  set
    room_id = (p_first_guest_changes->>'room_id')::bigint,
    key_status = case
      when p_first_guest_changes ? 'key_status' then p_first_guest_changes->>'key_status'
      else key_status
    end
  where id = p_first_guest_id
  returning * into v_first_guest;

  update public.guests
  set
    room_id = (p_second_guest_changes->>'room_id')::bigint,
    key_status = case
      when p_second_guest_changes ? 'key_status' then p_second_guest_changes->>'key_status'
      else key_status
    end
  where id = p_second_guest_id
  returning * into v_second_guest;

  insert into public.guest_statuses (
    retreat_id,
    guest_id,
    status,
    room,
    updated_by
  )
  values (
    (p_first_status->>'retreat_id')::bigint,
    (p_first_status->>'guest_id')::bigint,
    p_first_status->>'status',
    p_first_status->>'room',
    (p_first_status->>'updated_by')::bigint
  );

  insert into public.guest_statuses (
    retreat_id,
    guest_id,
    status,
    room,
    updated_by
  )
  values (
    (p_second_status->>'retreat_id')::bigint,
    (p_second_status->>'guest_id')::bigint,
    p_second_status->>'status',
    p_second_status->>'room',
    (p_second_status->>'updated_by')::bigint
  );

  perform public.apply_guest_key_changes(p_key_changes);

  return jsonb_build_object(
    'firstGuest', to_jsonb(v_first_guest),
    'secondGuest', to_jsonb(v_second_guest)
  );
end;
$$;

create or replace function public.set_guest_keys(p_key_changes jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  select public.apply_guest_key_changes(p_key_changes);
$$;

create or replace function public.delete_guest_with_keys(p_id bigint, p_key_changes jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.guests where id = p_id;
  perform public.apply_guest_key_changes(p_key_changes);
end;
$$;

create or replace function public.create_guest_status_with_keys(p_status jsonb, p_key_changes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_status public.guest_statuses;
begin
  insert into public.guest_statuses (retreat_id, guest_id, status, room, updated_by)
  values (
    (p_status->>'retreat_id')::bigint,
    (p_status->>'guest_id')::bigint,
    p_status->>'status',
    p_status->>'room',
    (p_status->>'updated_by')::bigint
  )
  returning * into v_status;

  perform public.apply_guest_key_changes(p_key_changes);

  return to_jsonb(v_status);
end;
$$;

notify pgrst, 'reload schema';
