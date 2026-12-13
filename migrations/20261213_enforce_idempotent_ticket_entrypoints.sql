-- The updated browser uses the idempotent ticket entrypoints.
-- Keep the legacy functions callable internally by the postgres-owned wrappers only.
revoke execute on function public.record_load_points(uuid,uuid,uuid,numeric,numeric,text),public.record_cashout(uuid,uuid,uuid,numeric,numeric,text) from public,anon,authenticated;