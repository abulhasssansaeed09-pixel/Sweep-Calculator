CREATE OR REPLACE FUNCTION public.workspace_permission_allowed(p_workspace uuid, p_permission text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text;
begin
 if p_permission is null or p_permission not in ('create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts') or not public.team_access_active(p_workspace) then return false;end if;
 select m.role into r from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid();
 if r='owner' then return true;end if;
 if r='manager' and p_permission in ('create_player','record_load','record_cashout') then return false;end if;
 if r is null or r not in ('manager','worker') then return false;end if;
 if r='worker' and p_permission not in ('create_player','record_load','record_cashout','correct_load') then return false;end if;
 return coalesce((select v.enabled from public.workspace_role_permissions v where v.workspace_id=p_workspace and v.role=r and v.permission=p_permission),true);
end $function$;
CREATE OR REPLACE FUNCTION public.set_workspace_role_permissions(p_workspace uuid, p_role text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x record; expected integer;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 if p_role is null or p_role not in ('manager','worker') or p_permissions is null or jsonb_typeof(p_permissions)<>'object' then raise exception 'Invalid role permissions';end if;
 expected:=case when p_role='manager' then 9 else 4 end;
 if (select count(*) from jsonb_each(p_permissions))<>expected then raise exception 'Submit complete permission set';end if;
 for x in select * from jsonb_each(p_permissions) loop
  if jsonb_typeof(x.value)<>'boolean' or x.key not in ('create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts') or (p_role='worker' and x.key not in ('create_player','record_load','record_cashout','correct_load')) then raise exception 'Invalid permission';end if;
  insert into public.workspace_role_permissions(workspace_id,role,permission,enabled) values(p_workspace,p_role,x.key,case when p_role='manager' and x.key in ('create_player','record_load','record_cashout') then false else (x.value::text)::boolean end)
  on conflict(workspace_id,role,permission) do update set enabled=excluded.enabled,updated_at=now() where public.workspace_role_permissions.enabled is distinct from excluded.enabled;
 end loop;
end $function$;
