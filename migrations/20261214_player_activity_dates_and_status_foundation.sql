-- Player status dates store exact timestamps; the latest recorded Load is a proxy for play, not game telemetry.
create table public.player_activity_dates (
 id uuid primary key references public.players(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 joined_date timestamptz not null,
 last_played_date timestamptz
);
alter table public.player_activity_dates enable row level security;
revoke all on public.player_activity_dates from public,anon,authenticated;
grant select on public.player_activity_dates to authenticated;
create policy player_activity_dates_read on public.player_activity_dates for select to authenticated
using(exists(select 1 from public.players p where p.id=player_activity_dates.id and p.workspace_id=player_activity_dates.workspace_id));
create index player_activity_dates_workspace on public.player_activity_dates(workspace_id,id);
create index loads_player_activity_date on public.loads(workspace_id,player_id,created_at desc);
-- Prevent missing activity rows during the initial backfill.
lock table public.players,public.loads in share row exclusive mode;
insert into public.player_activity_dates(id,workspace_id,joined_date,last_played_date)
select p.id,p.workspace_id,p.created_at,(select max(l.created_at) from public.loads l where l.workspace_id=p.workspace_id and l.player_id=p.id)
from public.players p;
create or replace function private.init_player_activity_dates() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.player_activity_dates(id,workspace_id,joined_date) values(new.id,new.workspace_id,new.created_at)
 on conflict(id) do update set joined_date=excluded.joined_date;
 return new;
end $$;
revoke all on function private.init_player_activity_dates() from public,anon,authenticated;
create trigger player_activity_dates_init after insert or update of created_at on public.players for each row execute function private.init_player_activity_dates();
create or replace function private.refresh_player_activity_dates() returns trigger
language plpgsql security definer set search_path='' as $$
declare ids uuid[]; pid uuid; w uuid;
begin
 if TG_OP='INSERT' then ids:=array[new.player_id];
 elsif TG_OP='DELETE' then ids:=array[old.player_id];
 else ids:=array[old.player_id,new.player_id];end if;
 -- Serialize changes to derived records, not financial/player rows.
 for pid in select distinct x from unnest(ids) x where x is not null order by x loop
  select a.workspace_id into w from public.player_activity_dates a where a.id=pid for update;
  if found then
   update public.player_activity_dates a set last_played_date=(select max(l.created_at) from public.loads l where l.workspace_id=w and l.player_id=pid) where a.id=pid;
  end if;
 end loop;
 if TG_OP='DELETE' then return old;else return new;end if;
end $$;
revoke all on function private.refresh_player_activity_dates() from public,anon,authenticated;
create trigger player_activity_dates_refresh after insert or delete or update of player_id,created_at on public.loads for each row execute function private.refresh_player_activity_dates();
CREATE OR REPLACE FUNCTION public.workspace_data_snapshot(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb:='{}'; t text; rows jsonb; result jsonb;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log','business_pages','business_page_transfers','business_page_access_modes','business_page_assignments','player_activity_dates'] loop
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
