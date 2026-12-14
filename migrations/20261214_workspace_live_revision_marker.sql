-- Opaque change marker for authenticated workspace members.
-- No financial data or audit content is exposed.
create or replace function public.workspace_live_revision(p_workspace uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare marker text;
begin
 if auth.uid() is null or not public.team_access_active(p_workspace) or not public.is_workspace_member(p_workspace) then raise exception 'Active workspace membership required';end if;
 select a.id::text into marker from public.workspace_activity_log a where a.workspace_id=p_workspace order by a.created_at desc,a.id desc limit 1;
 return coalesce(marker,'initial');
end $$;
revoke all on function public.workspace_live_revision(uuid) from public,anon,authenticated;
grant execute on function public.workspace_live_revision(uuid) to authenticated;