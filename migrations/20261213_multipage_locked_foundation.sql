-- Multi-page foundation. All workspaces remain locked until developer rollout approval.
create table private.multipage_entitlements (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 enabled boolean not null default false,
 max_pages integer not null default 10 check(max_pages between 1 and 100),
 changed_at timestamptz not null default now()
);
alter table private.multipage_entitlements enable row level security;
revoke all on private.multipage_entitlements from public,anon,authenticated;
create table public.business_pages (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 150),
 logo_data text,
 archived_at timestamptz,
 is_default boolean not null default false,
 created_at timestamptz not null default now(),
 unique(workspace_id,id)
);
create unique index business_pages_name_unique on public.business_pages(workspace_id,lower(btrim(name)));
create unique index business_pages_default_unique on public.business_pages(workspace_id) where is_default;
alter table public.business_pages enable row level security;
revoke all on public.business_pages from public,anon,authenticated;
grant select on public.business_pages to authenticated;
create policy business_pages_read on public.business_pages for select to authenticated using(public.team_access_active(workspace_id) and public.is_workspace_member(workspace_id));
create or replace function public.workspace_multipage_enabled(w uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.team_access_active(w) and coalesce((select enabled from private.multipage_entitlements where workspace_id=w),false)
$$;
revoke all on function public.workspace_multipage_enabled(uuid) from public,anon,authenticated;
grant execute on function public.workspace_multipage_enabled(uuid) to authenticated;
create or replace function public.workspace_multipage_context(w uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active membership required';end if;
 return jsonb_build_object('enabled',public.workspace_multipage_enabled(w),'max_pages',coalesce((select max_pages from private.multipage_entitlements where workspace_id=w),0));
end $$;
revoke all on function public.workspace_multipage_context(uuid) from public,anon,authenticated;
grant execute on function public.workspace_multipage_context(uuid) to authenticated;
alter table public.players add column page_id uuid;
alter table public.loads add column page_id uuid;
alter table public.cashouts add column page_id uuid;
alter table public.expenses add column page_id uuid;
alter table public.players add constraint players_business_page_fk foreign key(workspace_id,page_id) references public.business_pages(workspace_id,id);
create index players_business_page_idx on public.players(workspace_id,page_id);
alter table public.loads add constraint loads_business_page_fk foreign key(workspace_id,page_id) references public.business_pages(workspace_id,id);
create index loads_business_page_idx on public.loads(workspace_id,page_id);
alter table public.cashouts add constraint cashouts_business_page_fk foreign key(workspace_id,page_id) references public.business_pages(workspace_id,id);
create index cashouts_business_page_idx on public.cashouts(workspace_id,page_id);
alter table public.expenses add constraint expenses_business_page_fk foreign key(workspace_id,page_id) references public.business_pages(workspace_id,id);
create index expenses_business_page_idx on public.expenses(workspace_id,page_id);

-- Preserve the existing single-business uniqueness rule, and allow distinct names across pages.
drop index public.players_normalized_name_per_workspace;
create unique index players_normalized_name_single on public.players(workspace_id,lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))) where page_id is null;
create unique index players_normalized_name_page on public.players(workspace_id,page_id,lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))) where page_id is not null;
-- Page creation is Owner-only and is subject to developer entitlement and quota.
create or replace function public.save_business_page(w uuid,p_id uuid,p_name text,p_archive boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare result_id uuid; cap integer;
begin
 if not public.workspace_owner_access(w) or not public.workspace_multipage_enabled(w) then raise exception 'Multi-page Owner access required';end if;
 if length(btrim(coalesce(p_name,''))) not between 1 and 150 then raise exception 'Invalid page name';end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||':business-pages',0));
 select max_pages into cap from private.multipage_entitlements where workspace_id=w;
 if p_id is null then
  if (select count(*) from public.business_pages where workspace_id=w)>=cap then raise exception 'Page limit reached';end if;
  insert into public.business_pages(workspace_id,name) values(w,btrim(p_name)) returning id into result_id;
 else
  update public.business_pages set name=btrim(p_name),archived_at=case when p_archive then coalesce(archived_at,now()) else null end where workspace_id=w and id=p_id and (not is_default or not p_archive) returning id into result_id;
  if result_id is null then raise exception 'Page not found or default page cannot be archived';end if;
 end if;
 return result_id;
end $$;
revoke all on function public.save_business_page(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.save_business_page(uuid,uuid,text,boolean) to authenticated;

-- Row-level consistency; historic transactions are not silently moved on player reassignment.
create or replace function private.validate_business_page_record() returns trigger
language plpgsql security definer set search_path='' as $$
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
  if TG_OP='INSERT' and enabled and new.page_id is null then raise exception 'Select a business page';end if;
  if new.page_id is not null and (TG_OP='INSERT' or new.page_id is distinct from old.page_id) and (not enabled or not exists(select 1 from public.business_pages b where b.id=new.page_id and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';end if;
  if TG_OP='UPDATE' and auth.uid() is not null and new.page_id is distinct from old.page_id then raise exception 'Player transfer requires audited transfer workflow';end if;
 elsif new.page_id is not null and (TG_OP='INSERT' or new.page_id is distinct from old.page_id) and (not enabled or not exists(select 1 from public.business_pages b where b.id=new.page_id and b.workspace_id=new.workspace_id and b.archived_at is null)) then raise exception 'Page is locked or archived';
 end if;
 return new;
end $$;
revoke all on function private.validate_business_page_record() from public,anon,authenticated;
create trigger business_page_validate before insert or update on public.players for each row execute function private.validate_business_page_record();
create trigger business_page_validate before insert or update on public.loads for each row execute function private.validate_business_page_record();
create trigger business_page_validate before insert or update on public.cashouts for each row execute function private.validate_business_page_record();
create trigger business_page_validate before insert or update on public.expenses for each row execute function private.validate_business_page_record();
create or replace view public.loads_role_view with (security_barrier=true) as  SELECT id,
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
    g.page_id
   FROM loads g
  WHERE team_access_active(workspace_id) AND is_workspace_member(workspace_id);
create or replace view public.cashouts_visible with (security_barrier=true) as  SELECT id,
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
    c.page_id
   FROM cashouts c
  WHERE auth.uid() IS NOT NULL AND team_access_active(workspace_id) AND (EXISTS ( SELECT 1
           FROM memberships m
          WHERE m.user_id = auth.uid() AND m.workspace_id = c.workspace_id));

grant select(page_id) on public.loads,public.cashouts to authenticated;
grant update(page_id) on public.expenses to authenticated;
create trigger master_activity_capture after insert or update or delete on public.business_pages for each row execute function private.capture_workspace_activity();
-- Deliberately no entitlement activation or legacy data rewrite in this migration.
