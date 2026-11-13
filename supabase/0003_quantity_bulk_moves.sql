begin;

alter table public.inventory add column quantity text not null default '' check (length(quantity) <= 120);
update public.inventory set quantity = coalesce(food->>'quantity', '') where food is not null;

alter function public.save_entry(jsonb, boolean, text) rename to save_entry_v1;
revoke all on function public.save_entry_v1(jsonb, boolean, text) from public, anon, authenticated;

create function public.save_entry(body jsonb, replace_photo boolean, new_photo text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  home uuid := public.current_household_id();
  amount text;
  old_photo text;
begin
  if home is null then raise exception 'Join a household first.'; end if;
  perform 1 from public.households where id = home for update;
  if body ? 'quantity' then
    if jsonb_typeof(body->'quantity') is distinct from 'string' then raise exception 'Enter a quantity as text.'; end if;
    amount := body->>'quantity';
  elsif jsonb_typeof(body->'food') = 'object' then
    amount := coalesce(body#>>'{food,quantity}', '');
  else
    select quantity into amount from public.inventory where household_id = home and id = (body->>'id')::uuid;
  end if;
  amount := coalesce(amount, '');
  if length(amount) > 120 then raise exception 'Keep the quantity under 120 characters.'; end if;
  if jsonb_typeof(body->'food') = 'object' then
    body := jsonb_set(body, '{food,quantity}', to_jsonb(amount));
  end if;
  old_photo := public.save_entry_v1(body, replace_photo, new_photo);
  update public.inventory set quantity = amount where household_id = home and id = (body->>'id')::uuid;
  return old_photo;
end;
$$;
revoke all on function public.save_entry(jsonb, boolean, text) from public, anon;
grant execute on function public.save_entry(jsonb, boolean, text) to authenticated;

create function public.bulk_move_entries(selection jsonb, destination uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  home uuid := public.current_household_id();
  chosen uuid[];
begin
  if home is null then raise exception 'Join a household first.'; end if;
  if jsonb_typeof(selection) is distinct from 'array' then raise exception 'Select the records to move.'; end if;
  if jsonb_array_length(selection) not between 1 and 500 then raise exception 'Select between 1 and 500 records.'; end if;
  perform 1 from public.households where id = home for update;
  select array_agg(distinct id) into chosen from jsonb_to_recordset(selection) as s(id uuid, revision integer);
  if cardinality(chosen) <> jsonb_array_length(selection) or exists (
    select 1 from jsonb_to_recordset(selection) as s(id uuid, revision integer)
    left join public.inventory i on i.household_id = home and i.id = s.id
    where i.id is null or i.revision is distinct from s.revision
  ) then raise exception 'A selected record changed. Select the records again.'; end if;
  if not exists (select 1 from public.inventory where household_id = home and id = destination and kind <> 'item') then
    raise exception 'Choose an existing storage location.';
  end if;
  if exists (
    with recursive tree(id) as (
      select id from public.inventory where household_id = home and id = any(chosen)
      union
      select i.id from public.inventory i join tree t on i.parent_id = t.id where i.household_id = home
    ) select 1 from tree where id = destination
  ) then raise exception 'Choose a location outside all selected records.'; end if;
  -- Selected descendants keep their relationship to a selected ancestor.
  with recursive tree(root, id) as (
    select id, id from public.inventory where household_id = home and id = any(chosen)
    union all
    select t.root, i.id from public.inventory i join tree t on i.parent_id = t.id where i.household_id = home
  )
  update public.inventory i set parent_id = destination, revision = i.revision + 1
    where i.household_id = home and i.id = any(chosen)
      and not exists (select 1 from tree t where t.id = i.id and t.root <> i.id);
end;
$$;
revoke all on function public.bulk_move_entries(jsonb, uuid) from public, anon;
grant execute on function public.bulk_move_entries(jsonb, uuid) to authenticated;

commit;
