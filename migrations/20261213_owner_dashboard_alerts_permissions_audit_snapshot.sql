-- Owner dashboard enhancements: additive schema, no change to existing accounting amounts.
alter table public.expenses add column due_date date;
create table public.backend_alert_thresholds (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 game_id uuid not null references public.games(id) on delete cascade,
 threshold numeric not null check(threshold>=0 and threshold<=100000000000 and round(threshold,2)=threshold),
 updated_at timestamptz not null default now(),
 primary key(workspace_id,game_id)
);
create table public.workspace_role_permissions (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 role text not null check(role in ('manager','worker')),
 permission text not null check(permission in ('create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts')),
 enabled boolean not null,
 updated_at timestamptz not null default now(),
 primary key(workspace_id,role,permission),
 constraint role_permission_scope check(role='manager' or permission in ('create_player','record_load','record_cashout','correct_load'))
);
create table public.workspace_activity_log (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid, entity text not null, action text not null check(action in ('INSERT','UPDATE','DELETE')), record_id text not null,
 changed_fields text[] not null default '{}', created_at timestamptz not null default clock_timestamp()
);
create index workspace_activity_log_date on public.workspace_activity_log(workspace_id,created_at desc,id desc);
alter table public.backend_alert_thresholds enable row level security;
alter table public.workspace_role_permissions enable row level security;
alter table public.workspace_activity_log enable row level security;
revoke all on public.backend_alert_thresholds,public.workspace_role_permissions,public.workspace_activity_log from public,anon,authenticated;
grant select on public.backend_alert_thresholds,public.workspace_role_permissions,public.workspace_activity_log to authenticated;
create or replace function public.workspace_owner_access(p_workspace uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.team_access_active(p_workspace) and exists(select 1 from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid() and m.role='owner')
$$;
revoke all on function public.workspace_owner_access(uuid) from public,anon;
grant execute on function public.workspace_owner_access(uuid) to authenticated;
create policy owner_threshold_read on public.backend_alert_thresholds for select to authenticated using(public.workspace_owner_access(workspace_id));
create policy owner_role_permissions_read on public.workspace_role_permissions for select to authenticated using(public.workspace_owner_access(workspace_id));
create policy owner_activity_read on public.workspace_activity_log for select to authenticated using(public.workspace_owner_access(workspace_id));

create or replace function public.workspace_permission_allowed(p_workspace uuid,p_permission text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare r text;
begin
 if p_permission is null or p_permission not in ('create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts') or not public.team_access_active(p_workspace) then return false;end if;
 select m.role into r from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid();
 if r='owner' then return true;end if;
 if r is null or r not in ('manager','worker') then return false;end if;
 if r='worker' and p_permission not in ('create_player','record_load','record_cashout','correct_load') then return false;end if;
 return coalesce((select v.enabled from public.workspace_role_permissions v where v.workspace_id=p_workspace and v.role=r and v.permission=p_permission),true);
end $$;
revoke all on function public.workspace_permission_allowed(uuid,text) from public,anon;
grant execute on function public.workspace_permission_allowed(uuid,text) to authenticated;
create or replace function public.workspace_my_permissions(p_workspace uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_object_agg(k,public.workspace_permission_allowed(p_workspace,k)) from unnest(array['create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts']) k
$$;
revoke all on function public.workspace_my_permissions(uuid) from public,anon;
grant execute on function public.workspace_my_permissions(uuid) to authenticated;
create or replace function public.set_workspace_role_permissions(p_workspace uuid,p_role text,p_permissions jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare x record; expected integer;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 if p_role is null or p_role not in ('manager','worker') or p_permissions is null or jsonb_typeof(p_permissions)<>'object' then raise exception 'Invalid role permissions';end if;
 expected:=case when p_role='manager' then 9 else 4 end;
 if (select count(*) from jsonb_each(p_permissions))<>expected then raise exception 'Submit complete permission set';end if;
 for x in select * from jsonb_each(p_permissions) loop
  if jsonb_typeof(x.value)<>'boolean' or x.key not in ('create_player','record_load','record_cashout','correct_load','review_load','correct_cashout','finalize_closing','reconcile_payment','manage_shifts') or (p_role='worker' and x.key not in ('create_player','record_load','record_cashout','correct_load')) then raise exception 'Invalid permission';end if;
  insert into public.workspace_role_permissions(workspace_id,role,permission,enabled) values(p_workspace,p_role,x.key,(x.value::text)::boolean)
  on conflict(workspace_id,role,permission) do update set enabled=excluded.enabled,updated_at=now() where public.workspace_role_permissions.enabled is distinct from excluded.enabled;
 end loop;
end $$;
create or replace function public.set_backend_alert_threshold(p_workspace uuid,p_game uuid,p_threshold numeric) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 if not exists(select 1 from public.games g where g.id=p_game and g.workspace_id=p_workspace) then raise exception 'Invalid backend';end if;
 if p_threshold is null then delete from public.backend_alert_thresholds where workspace_id=p_workspace and game_id=p_game;return;end if;
 if p_threshold<0 or p_threshold>100000000000 or round(p_threshold,2)<>p_threshold then raise exception 'Invalid threshold';end if;
 insert into public.backend_alert_thresholds(workspace_id,game_id,threshold) values(p_workspace,p_game,p_threshold)
 on conflict(workspace_id,game_id) do update set threshold=excluded.threshold,updated_at=now();
end $$;
revoke all on function public.set_workspace_role_permissions(uuid,text,jsonb),public.set_backend_alert_threshold(uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.set_workspace_role_permissions(uuid,text,jsonb),public.set_backend_alert_threshold(uuid,uuid,numeric) to authenticated;
alter policy players_insert on public.players with check(public.is_workspace_member(workspace_id) and created_by=(select auth.uid()) and public.workspace_permission_allowed(workspace_id,'create_player'));

CREATE OR REPLACE FUNCTION public.correct_cashout(p_cashout uuid, p_points numeric, p_gross numeric, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_row public.cashouts%rowtype; new_row public.cashouts%rowtype; revised_paid numeric;
begin
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Correction reason required'; end if;
 if p_points is null or p_gross is null or p_points<=0 or p_gross<=0 then raise exception 'Invalid cash-out values'; end if;
 select * into old_row from public.cashouts where id=p_cashout for update;
 if old_row.id is null or not public.team_access_active(old_row.workspace_id) or not exists(select 1 from public.memberships m where m.workspace_id=old_row.workspace_id and m.user_id=auth.uid() and m.role in ('owner','manager')) then raise exception 'Manager/Owner access required'; end if;
 if not public.workspace_permission_allowed(old_row.workspace_id,'correct_cashout') then raise exception 'Action disabled by Owner (correct_cashout)';end if;
 revised_paid:=case when old_row.fee_bearer='player' then p_gross-round(p_gross*old_row.fee_rate/100+old_row.fee_fixed,2) else p_gross end;
 if revised_paid<0 then raise exception 'Cash-out fee exceeds payout'; end if;
 update public.cashouts set points=p_points,gross_amount=p_gross,net_paid=revised_paid,
 review_status='review_required',review_reason='Manager/Owner correction requires owner review',
 reviewed_by=null,reviewed_at=null,approval_reason=null where id=p_cashout returning * into new_row;
 insert into public.cashout_audit(cashout_id,workspace_id,action,reason,old_record,new_record)
 values(p_cashout,old_row.workspace_id,'corrected',trim(p_reason),to_jsonb(old_row),to_jsonb(new_row));
 insert into public.cashout_notifications(workspace_id,cashout_id,kind)
 values(old_row.workspace_id,p_cashout,'review_required');
end $function$;

CREATE OR REPLACE FUNCTION public.end_loader_shift(p_workspace uuid, p_shift uuid, p_handover text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sid uuid;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_manager(p_workspace) then raise exception 'Manager/Owner access required';end if;
 if not public.workspace_permission_allowed(p_workspace,'manage_shifts') then raise exception 'Action disabled by Owner (manage_shifts)';end if;
 if length(btrim(coalesce(p_handover,''))) not between 3 and 2000 then raise exception 'Handover note required (3–2000 characters)';end if;
 update public.loader_shifts set ended_at=clock_timestamp(),ended_by=auth.uid(),handover_note=btrim(p_handover)
 where id=p_shift and workspace_id=p_workspace and ended_at is null returning id into sid;
 if sid is null then raise exception 'Open shift not found or already ended';end if;
 return sid;
end $function$;

CREATE OR REPLACE FUNCTION public.finalize_backend_closing(p_game uuid, p_balance numeric, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; prev public.closings%rowtype; ws public.workspaces%rowtype;
 local_clock timestamp; scheduled_at timestamptz; measured_at timestamptz;
 rp numeric; lp numeric; cp numeric; used numeric; diff numeric; late boolean; review text; id_out uuid;
begin
 select g.workspace_id into w from public.games g where g.id=p_game;
 if w is null or not public.team_access_active(w) or not exists(
  select 1 from public.memberships m where m.workspace_id=w and m.user_id=auth.uid() and m.role='manager')
 then raise exception 'Only an active Manager can finalize closing';end if;
 if not public.workspace_permission_allowed(w,'finalize_closing') then raise exception 'Action disabled by Owner (finalize_closing)';end if;
 if p_balance is null or p_balance<0 or p_balance>100000000000 then raise exception 'Invalid backend balance';end if;
 if length(btrim(coalesce(p_note,'')))<3 then raise exception 'Manager notes required';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_game::text,0));
 select * into ws from public.workspaces where id=w;
 select * into prev from public.closings c where c.game_id=p_game order by c.created_at desc,c.id desc limit 1;
 measured_at:=now();
 if prev.id is null then
  insert into public.closings(workspace_id,game_id,balance,created_by,period_start,period_end,manager_note,review_status)
  values(w,p_game,p_balance,auth.uid(),measured_at,measured_at,p_note,'approved') returning id into id_out;
  return id_out;
 end if;
 local_clock:=measured_at at time zone ws.closing_timezone;
 scheduled_at:=(date_trunc('day',local_clock)+ws.closing_time) at time zone ws.closing_timezone;
 if scheduled_at>measured_at then
  scheduled_at:=(date_trunc('day',local_clock)-interval '1 day'+ws.closing_time) at time zone ws.closing_timezone;
 end if;
 if scheduled_at<=coalesce(prev.period_end,prev.created_at) then
  raise exception 'Next daily cutoff has not been reached yet';end if;
 late:=measured_at>scheduled_at+interval '30 minutes';
 select coalesce(sum(r.points),0) into rp from public.reloads r
  where r.workspace_id=w and r.game_id=p_game and r.created_at>coalesce(prev.period_end,prev.created_at) and r.created_at<=measured_at;
 select coalesce(sum(l.points),0) into lp from public.loads l
  where l.workspace_id=w and l.game_id=p_game and l.created_at>coalesce(prev.period_end,prev.created_at) and l.created_at<=measured_at;
 select coalesce(sum(x.points),0) into cp from public.cashouts x
  where x.workspace_id=w and x.game_id=p_game and x.created_at>coalesce(prev.period_end,prev.created_at) and x.created_at<=measured_at;
 used:=prev.balance+rp+cp-p_balance;
 diff:=used-lp;
 review:=case when abs(diff)>0.001 and late then 'Late closing and backend mismatch'
              when abs(diff)>0.001 then 'Backend balance mismatch'
              when late then 'Closing submitted beyond 30-minute grace period'
              else null end;
 if review is not null and length(btrim(p_note))<10 then raise exception 'Please explain late closing or mismatch (at least 10 characters)';end if;
 insert into public.closings(
  workspace_id,game_id,balance,created_by,period_start,period_end,previous_balance,reload_points,recorded_load_points,
  cashout_points,actual_used_points,difference,manager_note,scheduled_cutoff_at,late_closing,review_status,review_reason)
 values(w,p_game,p_balance,auth.uid(),coalesce(prev.period_end,prev.created_at),measured_at,prev.balance,rp,lp,
  cp,used,diff,p_note,scheduled_at,late,case when review is null then 'approved' else 'review_required' end,review)
 returning id into id_out;
 return id_out;
end $function$;

CREATE OR REPLACE FUNCTION public.record_cashout_ticket(p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_request_id uuid, p_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; previous private.ticket_submission_keys%rowtype; body jsonb; tid uuid; ref text;
begin
 select workspace_id into w from public.games where id=p_game;
 if w is null or not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active workspace membership required';end if;
 if not public.workspace_permission_allowed(w,'record_cashout') then raise exception 'Action disabled by Owner (record_cashout)';end if;
 if p_request_id is null then raise exception 'Submission ID required';end if;
 ref:=nullif(btrim(coalesce(p_reference,'')),'');
 if length(ref)>160 then raise exception 'Payment reference is too long';end if;
 body:=jsonb_build_array(p_player,p_game,p_provider,p_points,p_gross,coalesce(p_note,''),ref);
 perform pg_advisory_xact_lock(hashtextextended(w::text||auth.uid()::text||'cashout'||p_request_id::text,0));
 select * into previous from private.ticket_submission_keys k where k.workspace_id=w and k.actor_id=auth.uid() and k.kind='cashout' and k.request_id=p_request_id;
 if found then if previous.payload<>body then raise exception 'Submission ID reused for different details';end if;return previous.ticket_id;end if;
 tid:=public.record_cashout(p_player,p_game,p_provider,p_points,p_gross,p_note);
 if ref is not null then update public.cashouts set payment_reference=ref where id=tid;end if;
 insert into private.ticket_submission_keys(workspace_id,actor_id,kind,request_id,payload,ticket_id) values(w,auth.uid(),'cashout',p_request_id,body,tid);
 return tid;
exception when unique_violation then raise exception 'Duplicate payment reference: this cash-out is already recorded';
end $function$;

CREATE OR REPLACE FUNCTION public.record_load_ticket(p_player uuid, p_game uuid, p_provider uuid, p_payment numeric, p_points numeric, p_note text, p_request_id uuid, p_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; g public.games%rowtype; previous private.ticket_submission_keys%rowtype; body jsonb; tid uuid; ref text;
begin
 select workspace_id into w from public.players where id=p_player;
 if w is null or not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active workspace membership required';end if;
 if not public.workspace_permission_allowed(w,'record_load') then raise exception 'Action disabled by Owner (record_load)';end if;
 if p_request_id is null then raise exception 'Submission ID required';end if;
 ref:=nullif(btrim(coalesce(p_reference,'')),'');
 if length(ref)>160 then raise exception 'Payment reference is too long';end if;
 body:=jsonb_build_array(p_player,p_game,p_provider,p_payment,p_points,coalesce(p_note,''),ref);
 perform pg_advisory_xact_lock(hashtextextended(w::text||auth.uid()::text||'load'||p_request_id::text,0));
 select * into previous from private.ticket_submission_keys k where k.workspace_id=w and k.actor_id=auth.uid() and k.kind='load' and k.request_id=p_request_id;
 if found then if previous.payload<>body then raise exception 'Submission ID reused for different details';end if;return previous.ticket_id;end if;
 if p_payment=0 then
  if p_provider is not null or ref is not null or p_points is null or p_points<=0 or p_points>200000000 or round(p_points,2)<>p_points then raise exception 'Free Play requires positive points and no payment provider/reference';end if;
  select * into g from public.games where id=p_game and workspace_id=w;
  if g.id is null then raise exception 'Invalid backend';end if;
  insert into public.loads(workspace_id,player_id,game_id,provider_id,payment,points,rate,fixed_fee,purchase_rate,note,created_by) values(w,p_player,p_game,null,0,p_points,0,0,g.purchase_rate,nullif(btrim(coalesce(p_note,'')),''),auth.uid()) returning id into tid;
 else
  tid:=public.record_load_points(p_player,p_game,p_provider,p_payment,p_points,p_note);
  if ref is not null then update public.loads set payment_reference=ref where id=tid;end if;
 end if;
 insert into private.ticket_submission_keys(workspace_id,actor_id,kind,request_id,payload,ticket_id) values(w,auth.uid(),'load',p_request_id,body,tid);
 return tid;
exception when unique_violation then raise exception 'Duplicate payment reference: this payment is already recorded';
end $function$;

CREATE OR REPLACE FUNCTION public.record_payment_reconciliation(p_provider uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_actual numeric, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; expected numeric; rid uuid;
begin
 select workspace_id into w from public.providers where id=p_provider;
 if w is null or not public.team_access_active(w) or not public.is_workspace_manager(w) then raise exception 'Manager/Owner required';end if;
 if not public.workspace_permission_allowed(w,'reconcile_payment') then raise exception 'Action disabled by Owner (reconcile_payment)';end if;
 if p_start is null or p_end is null or p_end<=p_start or p_end>now()+interval '1 day' then raise exception 'Invalid reconciliation period';end if;
 if p_actual is null or length(btrim(coalesce(p_note,'')))<3 then raise exception 'Actual amount and notes required';end if;
 select coalesce(sum(l.payment-l.payment*l.rate/100-l.fixed_fee),0) into expected
 from public.loads l where l.provider_id=p_provider and l.workspace_id=w and l.created_at>=p_start and l.created_at<p_end;
 expected:=expected-coalesce((select sum(c.gross_amount+case when c.fee_bearer='owner' then round(c.gross_amount*c.fee_rate/100+c.fee_fixed,2) else 0 end) from public.cashouts c
 where c.provider_id=p_provider and c.workspace_id=w and c.created_at>=p_start and c.created_at<p_end),0);
 insert into public.payment_reconciliations(workspace_id,provider_id,period_start,period_end,actual_net,expected_net,note,created_by,review_status)
 values(w,p_provider,p_start,p_end,p_actual,round(expected,2),p_note,auth.uid(),
  case when abs(round(expected,2)-p_actual)>0.01 then 'mismatch' else 'matched' end)
 returning id into rid;
 return rid;
end $function$;

CREATE OR REPLACE FUNCTION public.review_load_correction(p_request uuid, p_approve boolean, p_review_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.load_correction_requests%rowtype;
begin
 select * into r from public.load_correction_requests where id=p_request for update;
 if r.id is null or not public.team_access_active(r.workspace_id) or not public.is_workspace_manager(r.workspace_id)
 then raise exception 'Manager/Owner required';end if;
 if not public.workspace_permission_allowed(r.workspace_id,'review_load') then raise exception 'Action disabled by Owner (review_load)';end if;
 if r.status<>'pending' then raise exception 'Already reviewed';end if;
 if length(btrim(coalesce(p_review_note,'')))<3 then raise exception 'Review notes required';end if;
 if p_approve then
  perform private.apply_load_points_change(r.load_id,r.requested_player_id,r.requested_game_id,r.requested_provider_id,r.requested_payment,r.requested_note,r.reason||' | Approved: '||p_review_note,r.requested_points);
 end if;
 update public.load_correction_requests
 set status=case when p_approve then 'approved' else 'rejected' end,
 reviewed_by=auth.uid(),reviewed_at=now(),review_note=p_review_note
 where id=p_request;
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
 if not public.workspace_permission_allowed(p_workspace,'manage_shifts') then raise exception 'Action disabled by Owner (manage_shifts)';end if;
 if not exists(select 1 from public.memberships m left join public.team_accounts t on t.workspace_id=m.workspace_id and t.user_id=m.user_id where m.workspace_id=p_workspace and m.user_id=p_worker and m.role='worker' and coalesce(t.active,true)) then raise exception 'Select an active Loader';end if;
 if length(coalesce(p_note,''))>2000 then raise exception 'Shift note is too long';end if;
 insert into public.loader_shifts(workspace_id,worker_id,started_by,start_note) values(p_workspace,p_worker,auth.uid(),btrim(coalesce(p_note,''))) returning id into sid;
 return sid;
exception when unique_violation then raise exception 'This Loader already has an open shift';
end $function$;

CREATE OR REPLACE FUNCTION public.submit_load_points_correction(p_load uuid, p_player uuid, p_game uuid, p_provider uuid, p_payment numeric, p_points numeric, p_note text, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_load public.loads%rowtype; actor_role text;
begin
 select * into old_load from public.loads where id=p_load for update;
 if old_load.id is null or not public.team_access_active(old_load.workspace_id)
 then raise exception 'Load missing or account disabled';end if;
 select role into actor_role from public.memberships where workspace_id=old_load.workspace_id and user_id=auth.uid();
 if not public.workspace_permission_allowed(old_load.workspace_id,'correct_load') then raise exception 'Action disabled by Owner (correct_load)';end if;
 if actor_role is null then raise exception 'Not a workspace member';end if;
 if actor_role='worker' and old_load.created_by<>auth.uid() then raise exception 'Only your own loads may be corrected';end if;
 if p_payment is null or p_payment<0 or p_payment>100000000 or round(p_payment,2)<>p_payment
 or length(btrim(coalesce(p_reason,'')))<3 then raise exception 'Valid payment and reason required';end if;
 if p_points is null or p_points<=0 or p_points<p_payment or p_points>200000000 or round(p_points,2)<>p_points
 then raise exception 'Loaded points cannot be lower than payment received';end if;
 if (old_load.payment=0)<>(p_payment=0) then raise exception 'Paid and Free Play ticket types cannot be changed';end if;
 if p_payment=0 and p_provider is not null then raise exception 'Free Play has no provider';end if;
 if not exists(select 1 from public.players p where p.id=p_player and p.workspace_id=old_load.workspace_id)
 or not exists(select 1 from public.games g where g.id=p_game and g.workspace_id=old_load.workspace_id)
 or (p_payment>0 and not exists(select 1 from public.providers p where p.id=p_provider and p.workspace_id=old_load.workspace_id and p.receive_enabled))
 then raise exception 'Invalid player, backend or provider';end if;
 if actor_role in('owner','manager') or now()<=old_load.created_at+interval '15 minutes' then
  perform private.apply_load_points_change(p_load,p_player,p_game,p_provider,p_payment,p_note,p_reason,p_points);
  return 'applied';
 end if;
 insert into public.load_correction_requests(workspace_id,load_id,requested_by,requested_player_id,requested_game_id,requested_provider_id,requested_payment,requested_points,requested_note,reason)
 values(old_load.workspace_id,p_load,auth.uid(),p_player,p_game,p_provider,p_payment,p_points,p_note,p_reason);
 return 'pending_approval';
end $function$;

-- Metadata-only master activity log. No passwords, receipt content, or old/new financial payloads.
create or replace function private.capture_workspace_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare row_data jsonb; w uuid; ident text; changed text[]:='{}';
begin
 if TG_OP='DELETE' then row_data:=to_jsonb(old);else row_data:=to_jsonb(new);end if;
 if TG_TABLE_NAME='workspaces' then w:=(row_data->>'id')::uuid;else w:=(row_data->>'workspace_id')::uuid;end if;
 if w is null or not exists(select 1 from public.workspaces x where x.id=w) then if TG_OP='DELETE' then return old;else return new;end if;end if;
 ident:=coalesce(row_data->>'id',row_data->>'user_id',row_data->>'game_id',row_data->>'company_key',row_data->>'role','workspace');
 if TG_TABLE_NAME='workspace_role_permissions' then ident:=(row_data->>'role')||':'||(row_data->>'permission');end if;
 if TG_OP='UPDATE' then
  select coalesce(array_agg(k order by k),'{}') into changed from jsonb_object_keys(to_jsonb(new)) k where to_jsonb(old)->k is distinct from to_jsonb(new)->k;
  if cardinality(changed)=0 then return new;end if;
 end if;
 insert into public.workspace_activity_log(workspace_id,actor_id,entity,action,record_id,changed_fields) values(w,auth.uid(),TG_TABLE_NAME,TG_OP,ident,changed);
 if TG_OP='DELETE' then return old;else return new;end if;
end $$;
revoke all on function private.capture_workspace_activity() from public,anon,authenticated;
create trigger master_activity_capture after insert or update or delete on public.players for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.loads for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.cashouts for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.games for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.providers for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.provider_company_logos for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.reloads for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.expenses for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.closings for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.payment_reconciliations for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.load_correction_requests for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.loader_shifts for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.team_accounts for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.memberships for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.platform_cashout_rules for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.workspaces for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.workspace_role_permissions for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.backend_alert_thresholds for each row execute function private.capture_workspace_activity();

-- Workspace-only data snapshot. Consistent single SQL statement snapshot, not an Auth/schema/server backup.
create or replace function public.workspace_data_snapshot(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare data jsonb:='{}'; t text; rows jsonb; result jsonb;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(x)),''[]''::jsonb) from public.%I x where x.workspace_id=$1',t) into rows using p_workspace;
  data:=data||jsonb_build_object(t,rows);
 end loop;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into rows from public.workspaces x where x.id=p_workspace;
 data:=data||jsonb_build_object('workspaces',rows);
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into rows from private.ticket_submission_keys x where x.workspace_id=p_workspace;
 data:=data||jsonb_build_object('ticket_submission_keys',rows);
 result:=jsonb_build_object('format','sweep-workspace-data-v1','exported_at',now(),'workspace_id',p_workspace,'tables',data);
 if octet_length(result::text)>20000000 then raise exception 'Snapshot exceeds 20 MB; use the database backup procedure';end if;
 return result;
end $$;
revoke all on function public.workspace_data_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.workspace_data_snapshot(uuid) to authenticated;
