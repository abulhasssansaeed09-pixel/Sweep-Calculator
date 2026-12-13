-- Developer-only activation, explicit page attribution and audited player transfers.
create table public.business_page_transfers (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 player_id uuid not null references public.players(id),
 from_page uuid not null,
 to_page uuid not null,
 actor_id uuid not null,
 reason text not null check(length(btrim(reason)) between 3 and 2000),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(workspace_id,from_page) references public.business_pages(workspace_id,id),
 foreign key(workspace_id,to_page) references public.business_pages(workspace_id,id),
 check(from_page<>to_page)
);
alter table public.business_page_transfers enable row level security;
revoke all on public.business_page_transfers from public,anon,authenticated;
grant select on public.business_page_transfers to authenticated;
create policy business_page_transfers_owner_read on public.business_page_transfers for select to authenticated using(public.workspace_owner_access(workspace_id));
create trigger master_activity_capture after insert on public.business_page_transfers for each row execute function private.capture_workspace_activity();

create or replace function private.configure_multipage_entitlement(w uuid,p_enabled boolean,p_max integer,p_default_name text default 'Existing business') returns uuid
language plpgsql security definer set search_path='' as $$
declare d uuid;
begin
 if auth.uid() is not null then raise exception 'Developer database access required';end if;
 if p_enabled is null or p_max is null or p_max not between 1 and 100 or length(btrim(coalesce(p_default_name,''))) not between 1 and 150 then raise exception 'Invalid entitlement settings';end if;
 if not exists(select 1 from public.workspaces where id=w) then raise exception 'Invalid workspace';end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||':business-pages',0));
 if (select count(*) from public.business_pages where workspace_id=w)>p_max then raise exception 'Page quota below existing page count';end if;
 insert into private.multipage_entitlements(workspace_id,enabled,max_pages) values(w,p_enabled,p_max)
 on conflict(workspace_id) do update set enabled=excluded.enabled,max_pages=excluded.max_pages,changed_at=now();
 select id into d from public.business_pages where workspace_id=w and is_default;
 if p_enabled and d is null then
  insert into public.business_pages(workspace_id,name,is_default) values(w,btrim(p_default_name),true) returning id into d;
 end if;
 if p_enabled then
  update public.players set page_id=d where workspace_id=w and page_id is null;
  update public.loads set page_id=d where workspace_id=w and page_id is null;
  update public.cashouts set page_id=d where workspace_id=w and page_id is null;
 end if;
 return d;
end $$;
revoke all on function private.configure_multipage_entitlement(uuid,boolean,integer,text) from public,anon,authenticated;

create or replace function public.transfer_business_player(w uuid,p_player uuid,p_page uuid,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare previous uuid; tid uuid;
begin
 if not public.workspace_owner_access(w) or not public.workspace_multipage_enabled(w) then raise exception 'Multi-page Owner access required';end if;
 if length(btrim(coalesce(p_reason,''))) not between 3 and 2000 then raise exception 'Transfer reason required';end if;
 select page_id into previous from public.players where id=p_player and workspace_id=w for update;
 if previous is null or previous=p_page then raise exception 'Choose another page for an existing player';end if;
 if not exists(select 1 from public.business_pages where id=p_page and workspace_id=w and archived_at is null) then raise exception 'Select an active page';end if;
 if exists(select 1 from public.load_correction_requests r where r.workspace_id=w and r.status='pending' and (r.requested_player_id=p_player or exists(select 1 from public.loads l where l.id=r.load_id and l.player_id=p_player))) then raise exception 'Resolve pending player corrections before transfer';end if;
 update public.players set page_id=p_page where id=p_player and workspace_id=w;
 insert into public.business_page_transfers(workspace_id,player_id,from_page,to_page,actor_id,reason) values(w,p_player,previous,p_page,auth.uid(),btrim(p_reason)) returning id into tid;
 return tid;
end $$;
revoke all on function public.transfer_business_player(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.transfer_business_player(uuid,uuid,uuid,text) to authenticated;

create or replace function public.save_business_page_profile(w uuid,p_id uuid,p_name text,p_archive boolean,p_logo text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare pid uuid;
begin
 if p_logo is not null and (length(p_logo)>100000 or p_logo !~ '^data:image/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$') then raise exception 'Invalid page logo';end if;
 pid:=public.save_business_page(w,p_id,p_name,p_archive);
 if p_logo is not null then update public.business_pages set logo_data=p_logo where workspace_id=w and id=pid;end if;
 return pid;
end $$;
revoke all on function public.save_business_page_profile(uuid,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.save_business_page_profile(uuid,uuid,text,boolean,text) to authenticated;

-- Explicit selected page is checked while the player is locked against concurrent transfer.
create or replace function public.record_page_load_ticket(p_page uuid,p_player uuid,p_game uuid,p_provider uuid,p_payment numeric,p_points numeric,p_note text,p_request_id uuid,p_reference text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare w uuid; actual uuid;
begin
 select workspace_id,page_id into w,actual from public.players where id=p_player for share;
 if w is null or not public.workspace_multipage_enabled(w) or actual is null or actual is distinct from p_page then raise exception 'Player page mismatch or multi-page locked';end if;
 return public.record_load_ticket(p_player,p_game,p_provider,p_payment,p_points,p_note,p_request_id,p_reference);
end $$;
create or replace function public.record_page_cashout_ticket(p_page uuid,p_player uuid,p_game uuid,p_provider uuid,p_points numeric,p_gross numeric,p_note text,p_request_id uuid,p_reference text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare w uuid; actual uuid;
begin
 select workspace_id,page_id into w,actual from public.players where id=p_player for share;
 if w is null or not public.workspace_multipage_enabled(w) or actual is null or actual is distinct from p_page then raise exception 'Player page mismatch or multi-page locked';end if;
 return public.record_cashout_ticket(p_player,p_game,p_provider,p_points,p_gross,p_note,p_request_id,p_reference);
end $$;
revoke all on function public.record_page_load_ticket(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text),public.record_page_cashout_ticket(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text) from public,anon,authenticated;
grant execute on function public.record_page_load_ticket(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text),public.record_page_cashout_ticket(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text) to authenticated;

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
   if pid is not null and (not enabled or not exists(select 1 from public.business_pages b where b.id=pid and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';end if;
  elsif auth.uid() is not null then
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

CREATE OR REPLACE FUNCTION public.workspace_multipage_context(w uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active membership required';end if;
 return jsonb_build_object('enabled',public.workspace_multipage_enabled(w),'has_pages',exists(select 1 from public.business_pages where workspace_id=w),'max_pages',coalesce((select max_pages from private.multipage_entitlements where workspace_id=w),0));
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
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log','business_pages','business_page_transfers'] loop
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
