-- Archive only. Historical accounting tables and rate snapshots are not rewritten.
alter table public.games add column deleted_at timestamptz;
alter table public.providers add column deleted_at timestamptz;
grant select(deleted_at) on public.games,public.providers to authenticated;
create or replace function public.archive_workspace_resource(p_workspace uuid,p_kind text,p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 if p_kind='backend' then
  update public.games set deleted_at=clock_timestamp() where workspace_id=p_workspace and id=p_id and deleted_at is null;
 elsif p_kind='processor' then
  update public.providers set deleted_at=clock_timestamp() where workspace_id=p_workspace and id=p_id and deleted_at is null;
 else raise exception 'Invalid resource type';end if;
 if not found then raise exception 'Active resource not found';end if;
end $$;
revoke all on function public.archive_workspace_resource(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.archive_workspace_resource(uuid,text,uuid) to authenticated;

-- Existing archived rows must not be edited or hard-deleted by app workflows.
create or replace function private.guard_archived_resource() returns trigger
language plpgsql set search_path='' as $$
begin
 if TG_OP='DELETE' then
  if auth.uid() is not null then raise exception 'Use archive instead of hard deletion';end if;
  return old;
 end if;
 if old.deleted_at is not null and auth.uid() is not null and new is distinct from old then raise exception 'This record is archived and cannot be edited';end if;
 return new;
end $$;
revoke all on function private.guard_archived_resource() from public,anon,authenticated;
create trigger archive_resource_guard before update or delete on public.games for each row execute function private.guard_archived_resource();
create trigger archive_resource_guard before update or delete on public.providers for each row execute function private.guard_archived_resource();

-- Lock the selected master record so concurrent archiving and new tickets cannot race.
-- Existing references may remain unchanged during historical correction.
create or replace function private.require_active_resource(p_workspace uuid,p_game uuid,p_provider uuid) returns void
language plpgsql security definer set search_path='' as $$
declare archived timestamptz;
begin
 if p_game is not null then
  select deleted_at into archived from public.games where id=p_game and workspace_id=p_workspace for share;
  if not found or archived is not null then raise exception 'Selected backend is archived or unavailable. Refresh and choose an active backend';end if;
 end if;
 if p_provider is not null then
  select deleted_at into archived from public.providers where id=p_provider and workspace_id=p_workspace for share;
  if not found or archived is not null then raise exception 'Selected payment processor is archived or unavailable. Refresh and choose an active processor';end if;
 end if;
end $$;
revoke all on function private.require_active_resource(uuid,uuid,uuid) from public,anon,authenticated;
create or replace function private.guard_transaction_resource() returns trigger
language plpgsql security definer set search_path='' as $$
declare n jsonb:=to_jsonb(new); o jsonb; gid uuid; pid uuid;
begin
 if TG_OP='UPDATE' then o:=to_jsonb(old);end if;
 if TG_OP='INSERT' or n->>'game_id' is distinct from o->>'game_id' then gid:=(n->>'game_id')::uuid;end if;
 if TG_OP='INSERT' or n->>'provider_id' is distinct from o->>'provider_id' then pid:=(n->>'provider_id')::uuid;end if;
 if gid is not null or pid is not null then perform private.require_active_resource(new.workspace_id,gid,pid);end if;
 return new;
end $$;
revoke all on function private.guard_transaction_resource() from public,anon,authenticated;
create trigger active_resource_guard before insert or update of game_id,provider_id on public.loads for each row execute function private.guard_transaction_resource();
create trigger active_resource_guard before insert or update of game_id,provider_id on public.cashouts for each row execute function private.guard_transaction_resource();
create trigger active_resource_guard before insert or update of game_id on public.reloads for each row execute function private.guard_transaction_resource();
create trigger active_resource_guard before insert or update of game_id on public.closings for each row execute function private.guard_transaction_resource();
create trigger active_resource_guard before insert or update of provider_id on public.payment_reconciliations for each row execute function private.guard_transaction_resource();

create or replace function private.guard_correction_resource() returns trigger
language plpgsql security definer set search_path='' as $$
declare l public.loads%rowtype;
begin
 select * into l from public.loads where id=new.load_id and workspace_id=new.workspace_id;
 if not found then raise exception 'Invalid original load';end if;
 perform private.require_active_resource(new.workspace_id,
  case when new.requested_game_id is distinct from l.game_id then new.requested_game_id else null end,
  case when new.requested_provider_id is distinct from l.provider_id then new.requested_provider_id else null end);
 return new;
end $$;
revoke all on function private.guard_correction_resource() from public,anon,authenticated;
create trigger active_resource_guard before insert or update of requested_game_id,requested_provider_id on public.load_correction_requests for each row execute function private.guard_correction_resource();
create or replace view public.games_role_view with (security_barrier=true) as  SELECT id,
    workspace_id,
    name,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN purchase_rate
            ELSE NULL::numeric
        END AS purchase_rate,
    created_at,
    logo_data,
    g.deleted_at
   FROM games g
  WHERE team_access_active(workspace_id) AND is_workspace_member(workspace_id);
create or replace view public.providers_role_view with (security_barrier=true) as  SELECT id,
    workspace_id,
    company,
    method,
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
    created_at,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN cashout_rate
            ELSE NULL::numeric
        END AS cashout_rate,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM memberships m
              WHERE m.workspace_id = g.workspace_id AND m.user_id = (( SELECT auth.uid() AS uid)) AND m.role = 'owner'::text)) THEN cashout_fixed_fee
            ELSE NULL::numeric
        END AS cashout_fixed_fee,
    receive_enabled,
    cashout_rate IS NOT NULL AS cashout_configured,
    g.deleted_at
   FROM providers g
  WHERE team_access_active(workspace_id) AND is_workspace_member(workspace_id);
