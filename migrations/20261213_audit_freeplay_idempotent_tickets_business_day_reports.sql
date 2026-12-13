-- Free play is an accounting-only zero-receipt load, without a payment provider.
alter table public.loads alter column provider_id drop not null;
alter table public.loads drop constraint loads_payment_check;
alter table public.loads add constraint loads_payment_check check(payment>=0);
alter table public.loads add constraint loads_freeplay_shape check((payment=0 and provider_id is null and rate=0 and fixed_fee=0 and points>0) or (payment>0 and provider_id is not null));
alter table public.load_correction_requests alter column requested_provider_id drop not null;
alter table public.load_correction_requests drop constraint load_correction_requests_requested_payment_check;
alter table public.load_correction_requests add constraint load_correction_requests_requested_payment_check check(requested_payment>=0);
alter table public.loads add column if not exists payment_reference text;
alter table public.cashouts add column if not exists payment_reference text;
create unique index if not exists loads_unique_payment_reference on public.loads(workspace_id,provider_id,lower(btrim(payment_reference))) where payment_reference is not null;
create unique index if not exists cashouts_unique_payment_reference on public.cashouts(workspace_id,provider_id,lower(btrim(payment_reference))) where payment_reference is not null;
create table if not exists private.ticket_submission_keys(workspace_id uuid not null,actor_id uuid not null,kind text not null,request_id uuid not null,payload jsonb not null,ticket_id uuid not null,created_at timestamptz not null default now(),primary key(workspace_id,actor_id,kind,request_id));
alter table private.ticket_submission_keys enable row level security;
revoke all on private.ticket_submission_keys from public,anon,authenticated;

create or replace function public.record_load_ticket(p_player uuid,p_game uuid,p_provider uuid,p_payment numeric,p_points numeric,p_note text,p_request_id uuid,p_reference text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare w uuid; g public.games%rowtype; previous private.ticket_submission_keys%rowtype; body jsonb; tid uuid; ref text;
begin
 select workspace_id into w from public.players where id=p_player;
 if w is null or not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active workspace membership required';end if;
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
end $$;

create or replace function public.record_cashout_ticket(p_player uuid,p_game uuid,p_provider uuid,p_points numeric,p_gross numeric,p_note text,p_request_id uuid,p_reference text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare w uuid; previous private.ticket_submission_keys%rowtype; body jsonb; tid uuid; ref text;
begin
 select workspace_id into w from public.games where id=p_game;
 if w is null or not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active workspace membership required';end if;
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
end $$;
revoke all on function public.record_load_ticket(uuid,uuid,uuid,numeric,numeric,text,uuid,text),public.record_cashout_ticket(uuid,uuid,uuid,numeric,numeric,text,uuid,text) from public,anon;
grant execute on function public.record_load_ticket(uuid,uuid,uuid,numeric,numeric,text,uuid,text),public.record_cashout_ticket(uuid,uuid,uuid,numeric,numeric,text,uuid,text) to authenticated;

CREATE OR REPLACE FUNCTION private.apply_load_points_change(p_load uuid, p_player uuid, p_game uuid, p_provider uuid, p_payment numeric, p_note text, p_reason text, p_points numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_load public.loads%rowtype; new_load public.loads%rowtype;
 pr public.players%rowtype; g public.games%rowtype; provider public.providers%rowtype;
begin
 select * into old_load from public.loads where id=p_load for update;
 if old_load.id is null then raise exception 'Load not found';end if;
 if p_payment is null or p_payment<0 or p_payment>100000000 or round(p_payment,2)<>p_payment
 then raise exception 'Payment must be a positive amount with up to two decimals';end if;
 if p_points is null or p_points<=0 or p_points<p_payment or p_points>200000000 or round(p_points,2)<>p_points
 then raise exception 'Points loaded must be at least payment received (up to two decimals)';end if;
 select * into pr from public.players where id=p_player and workspace_id=old_load.workspace_id;
 select * into g from public.games where id=p_game and workspace_id=old_load.workspace_id;
 select * into provider from public.providers where id=p_provider and workspace_id=old_load.workspace_id;
 if (old_load.payment=0)<>(p_payment=0) then raise exception 'Paid and Free Play ticket types cannot be changed';end if;
 if p_payment=0 and p_provider is not null then raise exception 'Free Play has no provider';end if;
 if pr.id is null or g.id is null or (p_payment>0 and (provider.id is null or not provider.receive_enabled)) then raise exception 'Invalid player, backend or provider';end if;
 update public.loads set player_id=p_player,game_id=p_game,provider_id=p_provider,
 payment=p_payment,points=p_points,
 rate=case when p_payment=0 then 0 when old_load.provider_id=p_provider then old_load.rate else provider.rate end,
 fixed_fee=case when p_payment=0 then 0 when old_load.provider_id=p_provider then old_load.fixed_fee else provider.fixed_fee end,
 purchase_rate=case when old_load.game_id=p_game then old_load.purchase_rate else g.purchase_rate end,
 note=p_note,updated_at=now(),correction_reason=p_reason
 where id=p_load returning * into new_load;
 insert into public.load_correction_audit(workspace_id,load_id,actor_id,reason,old_record,new_record)
 values(old_load.workspace_id,p_load,auth.uid(),p_reason,to_jsonb(old_load),to_jsonb(new_load));
 update public.closings c set
  recorded_load_points=(select coalesce(sum(l.points),0) from public.loads l where l.workspace_id=c.workspace_id and l.game_id=c.game_id and l.created_at>c.period_start and l.created_at<=c.period_end),
  difference=c.actual_used_points-(select coalesce(sum(l.points),0) from public.loads l where l.workspace_id=c.workspace_id and l.game_id=c.game_id and l.created_at>c.period_start and l.created_at<=c.period_end),
  review_status='review_required',review_reason='Historical load correction changed closed-period totals'
 where c.workspace_id=old_load.workspace_id and c.actual_used_points is not null
 and c.game_id in(old_load.game_id,p_game) and old_load.created_at>c.period_start and old_load.created_at<=c.period_end;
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

CREATE OR REPLACE FUNCTION public.record_cashout(p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; p public.providers%rowtype; g public.games%rowtype; rules public.platform_cashout_rules%rowtype; r public.cashouts%rowtype; last_points numeric; minimum numeric; fee numeric; paid numeric; suspicious boolean; why text;
begin
 select gg.workspace_id into w from public.games gg where gg.id=p_game;
 if w is null or not public.team_access_active(w) or not exists(select 1 from public.memberships m where m.workspace_id=w and m.user_id=auth.uid()) then raise exception 'Not a workspace member'; end if;
 if not exists(select 1 from public.players x where x.id=p_player and x.workspace_id=w) then raise exception 'Invalid player'; end if;
 select * into g from public.games where id=p_game and workspace_id=w;
 select * into p from public.providers where id=p_provider and workspace_id=w;
 select * into rules from public.platform_cashout_rules where workspace_id=w;
 if g.id is null or p.id is null or p_points is null or p_gross is null or p_points<=0 or p_gross<=0 then raise exception 'Invalid cash-out details'; end if;
 select l.points into last_points from public.loads l where l.workspace_id=w and l.player_id=p_player and l.game_id=p_game and l.payment>0 order by l.created_at desc limit 1;
 if p.cashout_rate is null then raise exception 'Owner must configure fees for this cash-out merchant';end if;
 if p_gross>100000000 or round(p_gross,2)<>p_gross or round(p_points,2)<>p_points then raise exception 'Enter valid amounts with up to two decimals';end if;
 minimum:=coalesce(last_points,0)*coalesce(rules.min_multiplier,3);
 fee:=round((p_gross*p.cashout_rate/100+p.cashout_fixed_fee)::numeric,2);
 paid:=case when coalesce(rules.fee_bearer,'player')='player' then p_gross-fee else p_gross end;
 if paid<0 then raise exception 'Cash-out fee exceeds payout'; end if;
 suspicious:=last_points is null or p_points<minimum or (rules.max_points is not null and p_points>rules.max_points);
 why:=case when last_points is null then 'No prior load found for this player/backend' when p_points<minimum then 'Redeemed points below configured minimum' when rules.max_points is not null and p_points>rules.max_points then 'Redeemed points exceed configured maximum' else null end;
 insert into public.cashouts(workspace_id,player_id,game_id,provider_id,points,gross_amount,fee_rate,fee_fixed,fee_bearer,net_paid,note,review_status,review_reason,backend_purchase_rate)
 values(w,p_player,p_game,p_provider,p_points,p_gross,p.cashout_rate,p.cashout_fixed_fee,coalesce(rules.fee_bearer,'player'),paid,coalesce(p_note,''),case when suspicious then 'review_required' else 'clear' end,why,g.purchase_rate) returning * into r;
 insert into public.cashout_audit(cashout_id,workspace_id,action,reason,new_record) values(r.id,w,'created','Cash-out recorded',to_jsonb(r));
 if suspicious then insert into public.cashout_notifications(workspace_id,cashout_id,kind) values(w,r.id,'review_required'); end if;
 return r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.workspace_report_summary(p_workspace uuid, p_bucket text)
 RETURNS TABLE(period_label text, loads_count bigint, gross numeric, provider_fees numeric, points numeric, bonus_points numeric, cashouts_paid numeric, reload_cost numeric, expense_cost numeric, estimated_point_cost numeric, estimated_margin numeric, cash_flow numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.team_access_active(p_workspace) or not exists(select 1 from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner access required';end if;
 if p_bucket not in ('day','week','month') then raise exception 'Invalid report interval';end if;
 return query
 with settings as (select coalesce(closing_timezone,'UTC') as tz,coalesce(closing_time,'11:00'::time)-time '00:00' as shift from public.workspaces where id=p_workspace),
 facts as (
 select l.created_at,1::bigint n,l.payment as g,(l.payment*l.rate/100+l.fixed_fee) as fees,l.points as pts,
  (l.points-l.payment) as bonus,0::numeric as co,0::numeric as rc,0::numeric as ex,
  (l.points*l.purchase_rate/100) as point_cost,0::numeric as paid_ex
 from public.loads l where l.workspace_id=p_workspace
 union all
 select c.created_at,0::bigint,0::numeric,round(c.gross_amount*c.fee_rate/100+c.fee_fixed,2),0::numeric,0::numeric,c.net_paid,0::numeric,0::numeric,
  -(c.points*coalesce(c.backend_purchase_rate,g.purchase_rate,0)/100),0::numeric as paid_ex
 from public.cashouts c join public.games g on g.id=c.game_id where c.workspace_id=p_workspace
 union all
 select r.created_at,0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,r.points*r.rate/100,0::numeric,0::numeric,0::numeric as paid_ex
 from public.reloads r where r.workspace_id=p_workspace
 union all
 select ((x.expense_date::timestamp+(select shift from settings)) at time zone (select tz from settings)),0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,x.amount,0::numeric,0::numeric
 from public.expenses x where x.workspace_id=p_workspace and x.voided_at is null
 union all
 select ((x.payment_date::timestamp+(select shift from settings)) at time zone (select tz from settings)),0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,x.amount
 from public.expenses x where x.workspace_id=p_workspace and x.voided_at is null and x.payment_status='paid' and x.payment_date is not null
 ),
 agg as (
 select (date_trunc(p_bucket,(f.created_at at time zone (select tz from settings))-(select shift from settings)))::date as bucket,
  sum(f.n)::bigint as cnt,sum(f.g) gross,sum(f.fees) fees,sum(f.pts) pts,sum(f.bonus) bonus,
  sum(f.co) co,sum(f.rc) rc,sum(f.ex) ex,sum(f.paid_ex) paid_ex,sum(f.point_cost) cost
 from facts f group by 1
 )
 select a.bucket::text,a.cnt,round(a.gross,2),round(a.fees,2),round(a.pts,2),round(a.bonus,2),
  round(a.co,2),round(a.rc,2),round(a.ex,2),round(a.cost,2),
  round(a.gross-a.fees-a.co-a.ex-a.cost,2),
  round(a.gross-a.fees-a.co-a.rc-a.paid_ex,2)
 from agg a order by a.bucket desc;
end $function$;

CREATE OR REPLACE FUNCTION public.workspace_report_summary_v2(p_workspace uuid, p_bucket text)
 RETURNS TABLE(period_label text, loads_count bigint, gross numeric, provider_fees numeric, points numeric, bonus_points numeric, cashouts_paid numeric, reload_cost numeric, expense_cost numeric, estimated_point_cost numeric, estimated_margin numeric, cash_flow numeric, cashout_owner_fees numeric, cashout_player_fees numeric, cashout_processor_debit numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.team_access_active(p_workspace) or not exists(select 1 from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner access required';end if;
 if p_bucket not in ('day','week','month') then raise exception 'Invalid report interval';end if;
 return query
 with settings as (select coalesce(closing_timezone,'UTC') as tz,coalesce(closing_time,'11:00'::time)-time '00:00' as shift from public.workspaces where id=p_workspace),
 facts as (
 select l.created_at,1::bigint n,l.payment as g,(l.payment*l.rate/100+l.fixed_fee) as fees,l.points as pts,
  (l.points-l.payment) as bonus,0::numeric as co,0::numeric as rc,0::numeric as ex,
  (l.points*l.purchase_rate/100) as point_cost,0::numeric owner_fee,0::numeric player_fee,0::numeric debit,0::numeric as paid_ex
 from public.loads l where l.workspace_id=p_workspace
 union all
 select c.created_at,0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,c.net_paid,0::numeric,0::numeric,
  -(c.points*coalesce(c.backend_purchase_rate,g.purchase_rate,0)/100),case when c.fee_bearer='owner' then round(c.gross_amount*c.fee_rate/100+c.fee_fixed,2) else 0 end,case when c.fee_bearer='player' then c.gross_amount-c.net_paid else 0 end,c.gross_amount+case when c.fee_bearer='owner' then round(c.gross_amount*c.fee_rate/100+c.fee_fixed,2) else 0 end,0::numeric as paid_ex
 from public.cashouts c join public.games g on g.id=c.game_id where c.workspace_id=p_workspace
 union all
 select r.created_at,0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,r.points*r.rate/100,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric as paid_ex
 from public.reloads r where r.workspace_id=p_workspace
 union all
 select ((x.expense_date::timestamp+(select shift from settings)) at time zone (select tz from settings)),0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,x.amount,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric
 from public.expenses x where x.workspace_id=p_workspace and x.voided_at is null
 union all
 select ((x.payment_date::timestamp+(select shift from settings)) at time zone (select tz from settings)),0::bigint,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,x.amount
 from public.expenses x where x.workspace_id=p_workspace and x.voided_at is null and x.payment_status='paid' and x.payment_date is not null
 ),
 agg as (
 select (date_trunc(p_bucket,(f.created_at at time zone (select tz from settings))-(select shift from settings)))::date as bucket,
  sum(f.n)::bigint as cnt,sum(f.g) gross,sum(f.fees) fees,sum(f.pts) pts,sum(f.bonus) bonus,
  sum(f.co) co,sum(f.rc) rc,sum(f.ex) ex,sum(f.paid_ex) paid_ex,sum(f.point_cost) cost,sum(f.owner_fee) owner_fee,sum(f.player_fee) player_fee,sum(f.debit) debit
 from facts f group by 1
 )
 select a.bucket::text,a.cnt,round(a.gross,2),round(a.fees,2),round(a.pts,2),round(a.bonus,2),
  round(a.co,2),round(a.rc,2),round(a.ex,2),round(a.cost,2),
  round(a.gross-a.fees-a.debit-a.ex-a.cost,2),
  round(a.gross-a.fees-a.debit-a.rc-a.paid_ex,2),round(a.owner_fee,2),round(a.player_fee,2),round(a.debit,2)
 from agg a order by a.bucket desc;
end $function$;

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
    g.payment_reference
   FROM loads g
  WHERE team_access_active(workspace_id) AND is_workspace_member(workspace_id);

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
    c.payment_reference
   FROM cashouts c
  WHERE auth.uid() IS NOT NULL AND team_access_active(workspace_id) AND (EXISTS ( SELECT 1
           FROM memberships m
          WHERE m.user_id = auth.uid() AND m.workspace_id = c.workspace_id));
