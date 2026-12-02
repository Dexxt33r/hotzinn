create policy checkout_rate_limits_service_role_only
on public.checkout_rate_limits
for all
to service_role
using (true)
with check (true);
