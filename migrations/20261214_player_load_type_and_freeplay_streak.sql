-- Derived activity history, never a manually editable counter.
alter table public.player_activity_dates
 add column last_load_type text check(last_load_type in ('deposit','freeplay')),
 add column consecutive_freeplay_count bigint not null default 0 check(consecutive_freeplay_count>=0),
 add column lifetime_deposit_count bigint not null default 0 check(lifetime_deposit_count>=0);
lock table public.players,public.loads in share row exclusive mode;
create or replace function private.player_load_activity(p_workspace uuid,p_player uuid)
returns table(last_played_date timestamptz,last_load_type text,consecutive_freeplay_count bigint,lifetime_deposit_count bigint)
language sql stable set search_path='' as $$
 with ranked as (
  select l.created_at,l.payment,row_number() over(order by l.created_at desc,l.id desc) as seq
  from public.loads l where l.workspace_id=p_workspace and l.player_id=p_player
 )
 select max(created_at),
 max(case when payment>0 then 'deposit' else 'freeplay' end) filter(where seq=1),
 coalesce((min(seq) filter(where payment>0))-1,count(*)),
 count(*) filter(where payment>0)
 from ranked
$$;
revoke all on function private.player_load_activity(uuid,uuid) from public,anon,authenticated;
update public.player_activity_dates a
set (last_played_date,last_load_type,consecutive_freeplay_count,lifetime_deposit_count)=
(select x.last_played_date,x.last_load_type,x.consecutive_freeplay_count,x.lifetime_deposit_count from private.player_load_activity(a.workspace_id,a.id) x);
create or replace function private.refresh_player_activity_dates() returns trigger
language plpgsql security definer set search_path='' as $$
declare ids uuid[]; pid uuid; w uuid;
begin
 if TG_OP='INSERT' then ids:=array[new.player_id];
 elsif TG_OP='DELETE' then ids:=array[old.player_id];
 else ids:=array[old.player_id,new.player_id];end if;
 for pid in select distinct x from unnest(ids) x where x is not null order by x loop
  select a.workspace_id into w from public.player_activity_dates a where a.id=pid for update;
  if found then
   update public.player_activity_dates a
    set (last_played_date,last_load_type,consecutive_freeplay_count,lifetime_deposit_count)=
    (select x.last_played_date,x.last_load_type,x.consecutive_freeplay_count,x.lifetime_deposit_count from private.player_load_activity(w,pid) x)
    where a.id=pid;
  end if;
 end loop;
 if TG_OP='DELETE' then return old;else return new;end if;
end $$;
revoke all on function private.refresh_player_activity_dates() from public,anon,authenticated;
drop trigger player_activity_dates_refresh on public.loads;
create trigger player_activity_dates_refresh after insert or delete or update of player_id,created_at,payment on public.loads for each row execute function private.refresh_player_activity_dates();
