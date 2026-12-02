create table if not exists public.checkout_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.checkout_rate_limits enable row level security;
revoke all on table public.checkout_rate_limits from anon, authenticated, public;
grant all on table public.checkout_rate_limits to service_role;

create or replace function public.consume_checkout_rate_limit(
  p_user_id uuid,
  p_limit integer default 5,
  p_window_seconds integer default 600
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_started timestamptz;
  v_count integer;
begin
  if p_user_id is null or p_limit < 1 or p_limit > 20 or p_window_seconds < 60 or p_window_seconds > 3600 then
    raise exception 'invalid rate limit arguments';
  end if;

  insert into public.checkout_rate_limits(user_id, window_started_at, request_count, updated_at)
  values (p_user_id, now(), 1, now())
  on conflict (user_id) do update
    set window_started_at = case
          when public.checkout_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now()
            then now()
          else public.checkout_rate_limits.window_started_at
        end,
        request_count = case
          when public.checkout_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now()
            then 1
          else public.checkout_rate_limits.request_count + 1
        end,
        updated_at = now()
  returning checkout_rate_limits.window_started_at, checkout_rate_limits.request_count
  into v_started, v_count;

  return query select
    v_count <= p_limit,
    greatest(0, p_limit - v_count),
    v_started + make_interval(secs => p_window_seconds);
end;
$$;

revoke all on function public.consume_checkout_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_checkout_rate_limit(uuid, integer, integer) to service_role;
