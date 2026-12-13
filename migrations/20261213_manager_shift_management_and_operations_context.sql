create table public.loader_shifts (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 worker_id uuid not null, started_at timestamptz not null default clock_timestamp(), started_by uuid not null, start_note text not null default '',
 ended_at timestamptz, ended_by uuid, handover_note text, created_at timestamptz not null default now(),
 constraint loader_shift_end_shape check ((ended_at is null and ended_by is null and handover_note is null) or (ended_at is not null and ended_at>=started_at and ended_by is not null and length(btrim(handover_note))>=3)),
 constraint loader_shift_note_limit check(length(start_note)<=2000 and coalesce(length(handover_note),0)<=2000));
create unique index loader_shifts_one_open on public.loader_shifts(workspace_id,worker_id) where ended_at is null;
create index loader_shifts_workspace_time on public.loader_shifts(workspace_id,started_at desc);
alter table public.loader_shifts enable row level security;
revoke all on public.loader_shifts from public,anon,authenticated;
grant select on public.loader_shifts to authenticated;
create policy loader_shifts_operations_read on public.loader_shifts for select to authenticated using(public.team_access_active(workspace_id) and public.is_workspace_manager(workspace_id));
CREATE OR REPLACE FUNCTION public.end_loader_shift(p_workspace uuid, p_shift uuid, p_handover text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sid uuid;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_manager(p_workspace) then raise exception 'Manager/Owner access required';end if;
 if length(btrim(coalesce(p_handover,''))) not between 3 and 2000 then raise exception 'Handover note required (3–2000 characters)';end if;
 update public.loader_shifts set ended_at=clock_timestamp(),ended_by=auth.uid(),handover_note=btrim(p_handover)
 where id=p_shift and workspace_id=p_workspace and ended_at is null returning id into sid;
 if sid is null then raise exception 'Open shift not found or already ended';end if;
 return sid;
end $function$;
CREATE OR REPLACE FUNCTION public.start_loader_shift(p_workspace uuid, p_worker uuid, p_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sid uuid;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_manager(p_workspace) then raise exception 'Manager/Owner access required';end if;
 if not exists(select 1 from public.memberships m left join public.team_accounts t on t.workspace_id=m.workspace_id and t.user_id=m.user_id where m.workspace_id=p_workspace and m.user_id=p_worker and m.role='worker' and coalesce(t.active,true)) then raise exception 'Select an active Loader';end if;
 if length(coalesce(p_note,''))>2000 then raise exception 'Shift note is too long';end if;
 insert into public.loader_shifts(workspace_id,worker_id,started_by,start_note) values(p_workspace,p_worker,auth.uid(),btrim(coalesce(p_note,''))) returning id into sid;
 return sid;
exception when unique_violation then raise exception 'This Loader already has an open shift';
end $function$;
CREATE OR REPLACE FUNCTION public.workspace_operations_context(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ws public.workspaces%rowtype; local_now timestamp; local_cutoff timestamp; cutoff timestamptz; prior timestamptz; roster jsonb;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_manager(p_workspace) then raise exception 'Manager/Owner access required';end if;
 select * into ws from public.workspaces where id=p_workspace;
 local_now:=now() at time zone coalesce(ws.closing_timezone,'UTC');
 local_cutoff:=local_now::date+coalesce(ws.closing_time,'11:00'::time);
 if local_cutoff>local_now then local_cutoff:=local_cutoff-interval '1 day';end if;
 cutoff:=local_cutoff at time zone coalesce(ws.closing_timezone,'UTC');
 prior:=(local_cutoff-interval '1 day') at time zone coalesce(ws.closing_timezone,'UTC');
 select coalesce(jsonb_agg(jsonb_build_object('worker_id',m.user_id,'login_label',coalesce(t.login_id,'User '||left(m.user_id::text,8)),'active',coalesce(t.active,true)) order by t.login_id,m.user_id),'[]'::jsonb)
 into roster from public.memberships m left join public.team_accounts t on t.workspace_id=m.workspace_id and t.user_id=m.user_id
 where m.workspace_id=p_workspace and m.role='worker';
 return jsonb_build_object('roster',roster,'cutoff',cutoff,'previous_cutoff',prior,'grace_end',cutoff+interval '30 minutes','server_now',now(),'business_date',(local_cutoff::date-1)::text);
end $function$;
revoke all on function public.workspace_operations_context(uuid),public.start_loader_shift(uuid,uuid,text),public.end_loader_shift(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.workspace_operations_context(uuid),public.start_loader_shift(uuid,uuid,text),public.end_loader_shift(uuid,uuid,text) to authenticated;