-- Optional Loader-specific Page access. No override means all pages, preserving existing access.
create table public.business_page_access_modes (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 worker_id uuid not null,
 limited boolean not null default true,
 primary key(workspace_id,worker_id)
);
create table public.business_page_assignments (
 workspace_id uuid not null,
 worker_id uuid not null,
 page_id uuid not null,
 primary key(workspace_id,worker_id,page_id),
 foreign key(workspace_id,worker_id) references public.business_page_access_modes(workspace_id,worker_id) on delete cascade,
 foreign key(workspace_id,page_id) references public.business_pages(workspace_id,id) on delete cascade
);
alter table public.business_page_access_modes enable row level security;
alter table public.business_page_assignments enable row level security;
revoke all on public.business_page_access_modes,public.business_page_assignments from public,anon,authenticated;
grant select on public.business_page_access_modes,public.business_page_assignments to authenticated;
create policy page_access_mode_owner on public.business_page_access_modes for select to authenticated using(public.workspace_owner_access(workspace_id));
create policy page_assignment_owner on public.business_page_assignments for select to authenticated using(public.workspace_owner_access(workspace_id));
create or replace function public.business_page_access(w uuid,p_page uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.team_access_active(w) and public.is_workspace_member(w) and
 (public.is_workspace_manager(w) or not exists(select 1 from public.business_page_access_modes m where m.workspace_id=w and m.worker_id=auth.uid() and m.limited)
 or exists(select 1 from public.business_page_assignments a where a.workspace_id=w and a.worker_id=auth.uid() and a.page_id=p_page))
$$;
revoke all on function public.business_page_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.business_page_access(uuid,uuid) to authenticated;
create or replace function public.set_loader_page_access(w uuid,p_worker uuid,p_limited boolean,p_pages uuid[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.workspace_owner_access(w) or not public.workspace_multipage_enabled(w) then raise exception 'Multi-page Owner access required';end if;
 if p_limited is null or not exists(select 1 from public.memberships m where m.workspace_id=w and m.user_id=p_worker and m.role='worker') then raise exception 'Invalid Loader';end if;
 if exists(select 1 from unnest(coalesce(p_pages,'{}'::uuid[])) p where p is null or not exists(select 1 from public.business_pages b where b.workspace_id=w and b.id=p)) then raise exception 'Invalid assigned Page';end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||p_worker::text||':page-access',0));
 insert into public.business_page_access_modes(workspace_id,worker_id,limited) values(w,p_worker,p_limited)
 on conflict(workspace_id,worker_id) do update set limited=excluded.limited;
 delete from public.business_page_assignments where workspace_id=w and worker_id=p_worker;
 if p_limited then insert into public.business_page_assignments(workspace_id,worker_id,page_id) select w,p_worker,p from (select distinct unnest(coalesce(p_pages,'{}'::uuid[])) p) q;end if;
end $$;
revoke all on function public.set_loader_page_access(uuid,uuid,boolean,uuid[]) from public,anon,authenticated;
grant execute on function public.set_loader_page_access(uuid,uuid,boolean,uuid[]) to authenticated;
create policy page_scope_players on public.players as restrictive for select to authenticated using(public.business_page_access(workspace_id,page_id));
create policy page_scope_player_insert on public.players as restrictive for insert to authenticated with check(public.business_page_access(workspace_id,page_id));
create policy page_scope_loads on public.loads as restrictive for select to authenticated using(public.business_page_access(workspace_id,page_id));
create policy page_scope_cashouts on public.cashouts as restrictive for select to authenticated using(public.business_page_access(workspace_id,page_id));
create policy page_scope_pages on public.business_pages as restrictive for select to authenticated using(public.business_page_access(workspace_id,id));
create or replace function public.business_load_access(w uuid,p_load uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.loads l where l.workspace_id=w and l.id=p_load and public.business_page_access(w,l.page_id))
$$;
revoke all on function public.business_load_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.business_load_access(uuid,uuid) to authenticated;
create policy page_scope_corrections on public.load_correction_requests as restrictive for select to authenticated using(public.business_load_access(workspace_id,load_id));
create trigger master_activity_capture after insert or update or delete on public.business_page_access_modes for each row execute function private.capture_workspace_activity();
create trigger master_activity_capture after insert or update or delete on public.business_page_assignments for each row execute function private.capture_workspace_activity();
create or replace view public.loads_role_view with (security_barrier=true) as SELECT id,
    workspace_id,
    player_id,
    game_id,
    provider_id,
    payment,
    points,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN rate
            ELSE NULL::numeric
        END AS rate,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN fixed_fee
            ELSE NULL::numeric
        END AS fixed_fee,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN purchase_rate
            ELSE NULL::numeric
        END AS purchase_rate,
    created_by,
    created_at,
    updated_at,
    correction_reason,
    note,
    payment * rate / 100::numeric + fixed_fee AS incoming_fee,
    payment_reference,
    page_id
   FROM loads g
  WHERE team_access_active(workspace_id) AND is_workspace_member(workspace_id) AND public.business_page_access(g.workspace_id,g.page_id);
create or replace view public.cashouts_visible with (security_barrier=true) as SELECT id,
    workspace_id,
    player_id,
    game_id,
    provider_id,
    points,
    gross_amount,
    net_paid,
    note,
    created_by,
    created_at,
    review_status,
    review_reason,
    reviewed_by,
    reviewed_at,
    approval_reason,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = c.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN fee_rate
            ELSE NULL::numeric
        END AS fee_rate,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = c.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN fee_fixed
            ELSE NULL::numeric
        END AS fee_fixed,
    fee_bearer,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = c.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN backend_purchase_rate
            ELSE NULL::numeric
        END AS backend_purchase_rate,
    round(gross_amount * fee_rate / 100::numeric + fee_fixed, 2) AS processing_fee,
        CASE
            WHEN fee_bearer = 'owner'::text THEN round(gross_amount * fee_rate / 100::numeric + fee_fixed, 2)
            ELSE 0::numeric
        END AS owner_fee,
        CASE
            WHEN fee_bearer = 'player'::text THEN gross_amount - net_paid
            ELSE 0::numeric
        END AS player_fee,
    gross_amount +
        CASE
            WHEN fee_bearer = 'owner'::text THEN round(gross_amount * fee_rate / 100::numeric + fee_fixed, 2)
            ELSE 0::numeric
        END AS processor_debit,
    payment_reference,
    page_id
   FROM cashouts c
  WHERE auth.uid() IS NOT NULL AND team_access_active(workspace_id) AND (EXISTS ( SELECT 1
           FROM memberships m
          WHERE m.user_id = auth.uid() AND m.workspace_id = c.workspace_id)) AND public.business_page_access(c.workspace_id,c.page_id);

CREATE OR REPLACE FUNCTION private.validate_business_page_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare enabled boolean; pid uuid;
begin
 select coalesce(e.enabled,false) into enabled from private.multipage_entitlements e where e.workspace_id=new.workspace_id;
 enabled:=coalesce(enabled,false);
 if TG_TABLE_NAME in ('loads','cashouts') then
  if TG_OP='INSERT' then
   select p.page_id into pid from public.players p where p.id=new.player_id and p.workspace_id=new.workspace_id for share;
   if not found then raise exception 'Invalid workspace player';end if;
   if enabled and pid is null then raise exception 'Player page is required';end if;
   if new.page_id is not null and new.page_id is distinct from pid then raise exception 'Player page mismatch';end if;
   new.page_id:=pid;
   if auth.uid() is not null and not public.business_page_access(new.workspace_id,pid) then raise exception 'Page access denied';end if;
   if pid is not null and (not enabled or not exists(select 1 from public.business_pages b where b.id=pid and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';end if;
  elsif auth.uid() is not null then
   if not public.business_page_access(new.workspace_id,old.page_id) then raise exception 'Page access denied';end if;
   if new.page_id is distinct from old.page_id then raise exception 'Historical ticket page is immutable';end if;
   if new.player_id is distinct from old.player_id and not exists(select 1 from public.players p where p.id=new.player_id and p.workspace_id=new.workspace_id and p.page_id is not distinct from old.page_id) then raise exception 'Cross-page ticket correction is not allowed';end if;
  end if;
 elsif TG_TABLE_NAME='players' then
  if TG_OP='INSERT' and not enabled and exists(select 1 from public.business_pages where workspace_id=new.workspace_id) then raise exception 'Multi-page workspace locked by developer';end if;
  if TG_OP='INSERT' and enabled and new.page_id is null then raise exception 'Select a business page';end if;
  if new.page_id is not null and (TG_OP='INSERT' or new.page_id is distinct from old.page_id) and (not enabled or not exists(select 1 from public.business_pages b where b.id=new.page_id and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';end if;
  if TG_OP='UPDATE' and auth.uid() is not null and new.page_id is distinct from old.page_id and not public.workspace_owner_access(new.workspace_id) then raise exception 'Owner transfer access required';end if;
 elsif new.page_id is not null and (TG_OP='INSERT' or new.page_id is distinct from old.page_id) and (not enabled or not exists(select 1 from public.business_pages b where b.id=new.page_id and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.workspace_player_wallet_totals(p_workspace uuid)
 RETURNS TABLE(player_id uuid, extra_bonus_points numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id as player_id,
         coalesce(sum(greatest(l.points - l.payment, 0)), 0)::numeric as extra_bonus_points
  from public.players p
  left join public.loads l
    on l.workspace_id = p.workspace_id and l.player_id = p.id and public.business_page_access(p_workspace,l.page_id)
  where p.workspace_id = p_workspace
    and public.team_access_active(p_workspace)
    and public.is_workspace_member(p_workspace) and public.business_page_access(p_workspace,p.page_id)
  group by p.id
$function$;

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
 if not public.business_page_access(old_load.workspace_id,old_load.page_id) then raise exception 'Page access denied';end if;
 if p_player is distinct from old_load.player_id and not exists(select 1 from public.players p where p.id=p_player and p.workspace_id=old_load.workspace_id and p.page_id is not distinct from old_load.page_id and public.business_page_access(p.workspace_id,p.page_id)) then raise exception 'Cross-page correction is not allowed';end if;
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
 if not exists(select 1 from public.players p where p.id=p_player and p.workspace_id=w and public.business_page_access(w,p.page_id)) then raise exception 'Player page access denied';end if;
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
 if not exists(select 1 from public.players p where p.id=p_player and p.workspace_id=w and public.business_page_access(w,p.page_id)) then raise exception 'Player page access denied';end if;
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

CREATE OR REPLACE FUNCTION public.workspace_data_snapshot(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb:='{}'; t text; rows jsonb; result jsonb;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log','business_pages','business_page_transfers','business_page_access_modes','business_page_assignments'] loop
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
end $function$;
