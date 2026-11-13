create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  owner_id uuid not null references auth.users(id)
);

create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.household_invites (
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null,
  expires_at timestamptz not null default now() + interval '7 days',
  primary key (household_id, email)
);
create index household_invites_email_idx on public.household_invites(email);

create table public.inventory (
  household_id uuid not null references public.households(id) on delete cascade,
  id uuid not null,
  parent_id uuid,
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null check (kind in ('space', 'container', 'item')),
  type text not null default '' check (length(type) <= 60),
  description text not null default '' check (length(description) <= 3000),
  keywords text not null default '' check (length(keywords) <= 500),
  flag text check (flag in ('Keep', 'Review', 'Donate', 'Discard')),
  photo_key text,
  food jsonb check (food is null or kind = 'item'),
  revision integer not null default 1 check (revision > 0),
  primary key (household_id, id),
  foreign key (household_id, parent_id) references public.inventory(household_id, id) on delete cascade,
  check (parent_id is not null or kind = 'space')
);
create index inventory_parent_idx on public.inventory(household_id, parent_id);

create table public.push_preferences (
  user_id uuid primary key references public.household_members(user_id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  timezone text not null,
  delivery_time time not null,
  check (length(endpoint) <= 2048 and length(timezone) <= 80 and octet_length(subscription::text) <= 4096)
);

create table public.push_deliveries (
  user_id uuid not null references public.household_members(user_id) on delete cascade,
  local_day date not null,
  primary key (user_id, local_day)
);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.inventory enable row level security;
alter table public.push_preferences enable row level security;
alter table public.push_deliveries enable row level security;

revoke all on public.households, public.household_members, public.household_invites, public.inventory,
  public.push_preferences, public.push_deliveries from anon, authenticated;
grant select on public.inventory, public.households, public.household_members to authenticated;
grant select, insert, update, delete on public.push_preferences to authenticated;
grant select on public.push_preferences to service_role;
grant select, delete on public.push_deliveries to service_role;
grant delete on public.push_preferences to service_role;

create function public.current_household_id() returns uuid language sql stable security definer
set search_path = '' as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

revoke all on function public.current_household_id() from public, anon;
grant execute on function public.current_household_id() to authenticated;

create policy read_own_household on public.households for select to authenticated using (id = public.current_household_id());
create policy read_own_members on public.household_members for select to authenticated using (household_id = public.current_household_id());
create policy read_own_inventory on public.inventory for select to authenticated using (household_id = public.current_household_id());
create policy own_push_preferences on public.push_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.current_household_id() is not null);

create function public.create_household(household_name text) returns uuid language plpgsql security definer
set search_path = '' as $$
declare
  member uuid := auth.uid();
  created uuid;
  kitchen uuid;
  bedroom uuid;
begin
  if member is null then raise exception 'Sign in first.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member::text, 0));
  if public.current_household_id() is not null then raise exception 'You already belong to a household.'; end if;
  insert into public.households(name, owner_id) values (trim(household_name), member) returning id into created;
  insert into public.household_members values (created, member);
  insert into public.inventory(household_id, id, name, kind, type)
    select created, gen_random_uuid(), name, 'space', 'Room'
    from unnest(array['Living Room', 'Kitchen', 'Living Room Entrance', 'Common Bathroom', 'Master Bedroom', 'Master Bathroom', 'Other Bedroom', 'Pantry', 'Patio']) as rooms(name);
  select id into kitchen from public.inventory where household_id = created and name = 'Kitchen';
  select id into bedroom from public.inventory where household_id = created and name = 'Master Bedroom';
  insert into public.inventory(household_id, id, parent_id, name, kind, type) values
    (created, gen_random_uuid(), bedroom, 'Wardrobe', 'container', 'Cabinet'),
    (created, gen_random_uuid(), bedroom, 'Study Table', 'container', 'Area'),
    (created, gen_random_uuid(), bedroom, 'Under Bed', 'container', 'Area'),
    (created, gen_random_uuid(), kitchen, 'Refrigerator', 'container', 'Appliance');
  return created;
end;
$$;

create function public.invite_household_member(invited_email text) returns void language plpgsql security definer
set search_path = '' as $$
declare
  home uuid := public.current_household_id();
  address text := lower(trim(invited_email));
begin
  if not exists (select 1 from public.households where id = home and owner_id = auth.uid()) then
    raise exception 'Only the household owner can invite members.';
  end if;
  if address is null or length(address) > 254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid email address.';
  end if;
  insert into public.household_invites(household_id, email) values (home, address)
    on conflict (household_id, email) do update set expires_at = excluded.expires_at;
end;
$$;

create function public.cancel_household_invite(invited_email text) returns void language plpgsql security definer
set search_path = '' as $$
begin
  delete from public.household_invites i using public.households h
    where h.id = i.household_id and h.id = public.current_household_id()
      and h.owner_id = auth.uid() and i.email = lower(trim(invited_email));
end;
$$;

create function public.accept_household_invite(invited_household uuid) returns void language plpgsql security definer
set search_path = '' as $$
declare
  member uuid := auth.uid();
  address text;
  home uuid;
begin
  if member is null then raise exception 'Sign in first.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member::text, 0));
  if public.current_household_id() is not null then raise exception 'You already belong to a household.'; end if;
  select lower(email) into address from auth.users where id = member and email_confirmed_at is not null;
  delete from public.household_invites where household_id = invited_household and email = address
    and expires_at > now() returning household_id into home;
  if home is null then raise exception 'No active invitation for this verified email.'; end if;
  insert into public.household_members values (home, member);
end;
$$;

create function public.household_snapshot() returns jsonb language sql stable security definer
set search_path = '' as $$
  select jsonb_build_object(
    'household', (select to_jsonb(h) from public.households h where h.id = home),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email) order by u.email)
      from public.household_members m join auth.users u on u.id = m.user_id where m.household_id = home), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(i.email order by i.email)
      from public.household_invites i join public.households h on h.id = i.household_id
      where i.household_id = home and h.owner_id = auth.uid() and i.expires_at > now()), '[]'::jsonb),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'owner_email', inviter.email) order by h.name)
      from public.household_invites i
      join public.households h on h.id = i.household_id
      join auth.users inviter on inviter.id = h.owner_id
      join auth.users recipient on recipient.id = auth.uid() and recipient.email_confirmed_at is not null
      where home is null and i.email = lower(recipient.email) and i.expires_at > now()), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(to_jsonb(e) - 'household_id' order by case e.name
      when 'Living Room' then 1 when 'Kitchen' then 2 when 'Living Room Entrance' then 3
      when 'Common Bathroom' then 4 when 'Master Bedroom' then 5 when 'Master Bathroom' then 6
      when 'Other Bedroom' then 7 when 'Pantry' then 8 when 'Patio' then 9 else 10 end, e.name, e.id)
      from public.inventory e where e.household_id = home), '[]'::jsonb)
  ) from public.current_household_id() as home
$$;

create function public.save_entry(body jsonb, replace_photo boolean, new_photo text) returns text language plpgsql security definer
set search_path = '' as $$
declare
  home uuid := public.current_household_id();
  target uuid := (body->>'id')::uuid;
  parent uuid := (body->>'parent_id')::uuid;
  kind_value text := body->>'kind';
  expected integer := (body->>'revision')::integer;
  previous public.inventory;
  food_value jsonb := nullif(body->'food', 'null'::jsonb);
  date_value text;
  selected_photo text;
begin
  if home is null then raise exception 'Join a household first.'; end if;
  -- Serialize all hierarchy mutations in the same household to rule out concurrent cycles.
  perform 1 from public.households where id = home for update;
  select * into previous from public.inventory where household_id = home and id = target;
  if coalesce(previous.revision, 0) is distinct from expected then raise exception 'This record changed. Reopen it and try again.'; end if;
  if parent is not null then
    if not exists (select 1 from public.inventory where household_id = home and id = parent and kind <> 'item') then
      raise exception 'Choose an existing storage location.';
    end if;
    if exists (
      with recursive ancestry(id, parent_id) as (
        select id, parent_id from public.inventory where household_id = home and id = parent
        union
        select i.id, i.parent_id from public.inventory i join ancestry a on i.id = a.parent_id where i.household_id = home
      ) select 1 from ancestry where id = target
    ) then raise exception 'Choose a location outside this entry.'; end if;
  end if;
  if kind_value = 'item' and exists (select 1 from public.inventory where household_id = home and parent_id = target) then
    raise exception 'Move the contents out before changing this to an item.';
  end if;
  if food_value is not null then
    if jsonb_typeof(food_value) <> 'object'
      or not (food_value ?& array['quantity','date','dateType','remind','lead','status','snooze'])
      or food_value->>'dateType' is null or food_value->>'dateType' not in ('Best Before','Use By','Custom')
      or food_value->>'status' is null or food_value->>'status' not in ('Active','Used','Discarded')
      or jsonb_typeof(food_value->'quantity') <> 'string' or length(food_value->>'quantity') > 120
      or jsonb_typeof(food_value->'date') <> 'string' or jsonb_typeof(food_value->'snooze') <> 'string'
      or jsonb_typeof(food_value->'remind') <> 'boolean'
      or jsonb_typeof(food_value->'lead') <> 'number' or food_value->>'lead' !~ '^[0-9]{1,3}$'
      or (food_value->>'lead')::int > 365 then raise exception 'Check the food reminder fields.'; end if;
    foreach date_value in array array[food_value->>'date', food_value->>'snooze'] loop
      if date_value <> '' and (date_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or date_value::date < date '1900-01-01') then
        raise exception 'Enter a valid date.';
      end if;
    end loop;
    food_value := jsonb_build_object('quantity', food_value->'quantity', 'date', food_value->'date',
      'dateType', food_value->'dateType', 'remind', food_value->'remind', 'lead', food_value->'lead',
      'status', food_value->'status', 'snooze', food_value->'snooze');
  end if;
  selected_photo := case when replace_photo then new_photo else previous.photo_key end;
  if replace_photo and new_photo is not null and (
      split_part(new_photo, '/', 1) <> home::text or split_part(new_photo, '/', 2) <> target::text
      or not exists (select 1 from storage.objects where bucket_id = 'household-photos' and name = new_photo)
    ) then raise exception 'Invalid photo.'; end if;
  insert into public.inventory(household_id, id, parent_id, name, kind, type, description, keywords, flag, food, photo_key, revision)
    values (home, target, parent, trim(body->>'name'), kind_value, body->>'type', body->>'description', body->>'keywords',
      body->>'flag', food_value, selected_photo, expected + 1)
    on conflict (household_id, id) do update set parent_id = excluded.parent_id, name = excluded.name, kind = excluded.kind,
      type = excluded.type, description = excluded.description, keywords = excluded.keywords, flag = excluded.flag,
      food = excluded.food, photo_key = excluded.photo_key, revision = excluded.revision;
  return case when previous.photo_key is distinct from selected_photo then previous.photo_key else null end;
end;
$$;

create function public.delete_entry(entry_id uuid, expected_revision integer, confirmed_descendants integer) returns text[] language plpgsql security definer
set search_path = '' as $$
declare
  home uuid := public.current_household_id();
  photo_keys text[];
  child_count integer;
begin
  if home is null then raise exception 'Join a household first.'; end if;
  perform 1 from public.households where id = home for update;
  if not exists (select 1 from public.inventory where household_id = home and id = entry_id and revision = expected_revision) then
    raise exception 'This record changed. Reopen it and try again.';
  end if;
  with recursive tree(id, photo_key) as (
    select id, photo_key from public.inventory where household_id = home and id = entry_id
    union all
    select i.id, i.photo_key from public.inventory i join tree t on i.parent_id = t.id where i.household_id = home
  ) select count(*) - 1, coalesce(array_agg(photo_key) filter (where photo_key is not null), '{}') into child_count, photo_keys from tree;
  if child_count is distinct from confirmed_descendants then raise exception 'The contents changed. Review them before deleting.'; end if;
  delete from public.inventory where household_id = home and id = entry_id;
  return photo_keys;
end;
$$;

revoke all on function public.create_household(text), public.invite_household_member(text), public.cancel_household_invite(text),
  public.accept_household_invite(uuid), public.household_snapshot(), public.save_entry(jsonb, boolean, text), public.delete_entry(uuid, integer, integer) from public, anon;
grant execute on function public.create_household(text), public.invite_household_member(text), public.cancel_household_invite(text),
  public.accept_household_invite(uuid), public.household_snapshot(), public.save_entry(jsonb, boolean, text), public.delete_entry(uuid, integer, integer) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('household-photos', 'household-photos', false, 2000000, array['image/jpeg']);

create policy photo_read on storage.objects for select to authenticated using (
  bucket_id = 'household-photos' and split_part(name, '/', 1) = public.current_household_id()::text
);
create policy photo_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'household-photos' and split_part(name, '/', 1) = public.current_household_id()::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$'
);
create policy photo_cleanup on storage.objects for delete to authenticated using (
  bucket_id = 'household-photos' and split_part(name, '/', 1) = public.current_household_id()::text
    and not exists (select 1 from public.inventory i where i.household_id = public.current_household_id() and i.photo_key = storage.objects.name)
);

create function public.claim_daily_reminder(recipient uuid, local_date date, expected_endpoint text,
  expected_timezone text, expected_time time) returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  home uuid;
begin
  select household_id into home from public.household_members where user_id = recipient;
  if home is null then return false; end if;
  perform 1 from public.households where id = home for update;
  if exists (select 1 from public.push_deliveries where user_id = recipient and local_day = local_date) then return false; end if;
  perform 1 from public.push_preferences where user_id = recipient and endpoint = expected_endpoint
    and timezone = expected_timezone and delivery_time = expected_time for update;
  if not found then return false; end if;
  if not exists (
    select 1 from public.inventory where household_id = home
      and food->>'status' = 'Active' and food->>'remind' = 'true'
      and (food->>'snooze' = '' or food->>'snooze' <= to_char(local_date, 'YYYY-MM-DD'))
      and nullif(food->>'date', '')::date <= local_date + (food->>'lead')::integer
  ) then return false; end if;
  insert into public.push_deliveries(user_id, local_day) values (recipient, local_date) on conflict do nothing;
  return found;
end;
$$;

revoke all on function public.claim_daily_reminder(uuid, date, text, text, time) from public, anon, authenticated;
grant execute on function public.claim_daily_reminder(uuid, date, text, text, time) to service_role;
