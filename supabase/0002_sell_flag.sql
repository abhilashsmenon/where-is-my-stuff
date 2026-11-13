alter table public.inventory
  drop constraint inventory_flag_check,
  add constraint inventory_flag_check check (flag in ('Keep', 'Review', 'Donate', 'Sell', 'Discard'));
