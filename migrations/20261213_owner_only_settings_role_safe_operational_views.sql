-- Owner-only configuration, preserving operational fee calculations and audit metadata.
CREATE OR REPLACE FUNCTION public.save_provider_methods(p_workspace uuid, p_company text, p_methods text[], p_direction text, p_rate numeric, p_fixed numeric)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare method_name text; method_key text; company_name text; existing_id uuid; existing_receive boolean; changed_count integer:=0; actor_role text; seen text[]:='{}';
begin
 select m.role into actor_role from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid();
 if auth.uid() is null or actor_role is null or not public.team_access_active(p_workspace) or actor_role <> 'owner' then raise exception 'Owner access required';end if;
 if p_direction is null or p_direction not in ('receive','cashout') then raise exception 'Invalid payment direction';end if;
 if p_direction='cashout' and actor_role<>'owner' then raise exception 'Owner access required';end if;
 company_name:=btrim(coalesce(p_company,''));
 if length(company_name) not between 1 and 100 or p_methods is null or cardinality(p_methods) not between 1 and 50 then raise exception 'Enter a company and select at least one payment method (maximum 50)';end if;
 if p_rate is null or p_rate<0 or p_rate>100 or round(p_rate,3)<>p_rate or p_fixed is null or p_fixed<0 or p_fixed>100000000 or round(p_fixed,2)<>p_fixed then raise exception 'Enter valid percentage and fixed fee';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace::text||':'||lower(company_name),0));
 select p.company into company_name from public.providers p where p.workspace_id=p_workspace and lower(btrim(p.company))=lower(btrim(p_company)) order by p.created_at,p.id limit 1;
 company_name:=coalesce(company_name,btrim(p_company));
 foreach method_name in array p_methods loop
  method_name:=btrim(coalesce(method_name,''));
  if length(method_name) not between 1 and 80 then raise exception 'Payment method names must be 1–80 characters';end if;
  method_key:=private.payment_method_key(method_name);
  if method_key=any(seen) then continue;end if;
  seen:=array_append(seen,method_key);
  select p.id,p.receive_enabled into existing_id,existing_receive from public.providers p where p.workspace_id=p_workspace and lower(btrim(p.company))=lower(btrim(company_name)) and private.payment_method_key(p.method)=method_key for update;
  if existing_id is not null then
   if p_direction='cashout' then
    update public.providers set cashout_rate=p_rate,cashout_fixed_fee=p_fixed where id=existing_id;
   else
    if not existing_receive and actor_role<>'owner' then raise exception 'Owner must enable receiving payments for an existing cash-out-only method';end if;
    update public.providers set rate=p_rate,fixed_fee=p_fixed,receive_enabled=true where id=existing_id;
   end if;
  else
   method_name:=case method_key when 'cash app' then 'Cash App' when 'apple pay' then 'Apple Pay' when 'google pay' then 'Google Pay' when 'paypal' then 'PayPal' when 'zelle' then 'Zelle' when 'chime' then 'Chime' when 'crypto payment' then 'Crypto Payment' when 'card payment' then 'Card Payment' else method_name end;
   insert into public.providers(workspace_id,company,method,rate,fixed_fee,receive_enabled,cashout_rate,cashout_fixed_fee)
   values(p_workspace,company_name,method_name,case when p_direction='receive' then p_rate else 0 end,case when p_direction='receive' then p_fixed else 0 end,p_direction='receive',case when p_direction='cashout' then p_rate else null end,case when p_direction='cashout' then p_fixed else 0 end);
  end if;
  changed_count:=changed_count+1;
 end loop;
 return changed_count;
end $function$;
alter policy games_write on public.games with check (exists(select 1 from public.memberships m where m.workspace_id=games.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') and public.team_access_active(workspace_id));
alter policy providers_write on public.providers with check (exists(select 1 from public.memberships m where m.workspace_id=providers.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') and public.team_access_active(workspace_id));
alter policy company_logo_insert on public.provider_company_logos with check (exists(select 1 from public.memberships m where m.workspace_id=provider_company_logos.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') and public.team_access_active(workspace_id));
alter policy company_logo_update on public.provider_company_logos using (exists(select 1 from public.memberships m where m.workspace_id=provider_company_logos.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') and public.team_access_active(workspace_id)) with check (exists(select 1 from public.memberships m where m.workspace_id=provider_company_logos.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') and public.team_access_active(workspace_id));
create or replace view public.games_role_view with (security_barrier=true) as select id,workspace_id,name,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then purchase_rate else null end as purchase_rate,created_at,logo_data from public.games g where public.team_access_active(g.workspace_id) and public.is_workspace_member(g.workspace_id);
revoke all on public.games_role_view from public,anon,authenticated;
grant select on public.games_role_view to authenticated;
revoke select on public.games from public,anon,authenticated;
grant select (id,workspace_id,name,created_at,logo_data) on public.games to authenticated;
create or replace view public.providers_role_view with (security_barrier=true) as select id,workspace_id,company,method,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then rate else null end as rate,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then fixed_fee else null end as fixed_fee,created_at,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then cashout_rate else null end as cashout_rate,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then cashout_fixed_fee else null end as cashout_fixed_fee,receive_enabled,(cashout_rate is not null) as cashout_configured from public.providers g where public.team_access_active(g.workspace_id) and public.is_workspace_member(g.workspace_id);
revoke all on public.providers_role_view from public,anon,authenticated;
grant select on public.providers_role_view to authenticated;
revoke select on public.providers from public,anon,authenticated;
grant select (id,workspace_id,company,method,created_at,receive_enabled) on public.providers to authenticated;
create or replace view public.loads_role_view with (security_barrier=true) as select id,workspace_id,player_id,game_id,provider_id,payment,points,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then rate else null end as rate,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then fixed_fee else null end as fixed_fee,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then purchase_rate else null end as purchase_rate,created_by,created_at,updated_at,correction_reason,note,(payment*rate/100+fixed_fee) as incoming_fee from public.loads g where public.team_access_active(g.workspace_id) and public.is_workspace_member(g.workspace_id);
revoke all on public.loads_role_view from public,anon,authenticated;
grant select on public.loads_role_view to authenticated;
revoke select on public.loads from public,anon,authenticated;
grant select (id,workspace_id,player_id,game_id,provider_id,payment,points,created_by,created_at,updated_at,correction_reason,note) on public.loads to authenticated;
create or replace view public.load_correction_audit_role_view with (security_barrier=true) as select id,workspace_id,load_id,actor_id,reason,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then old_record else null end as old_record,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then new_record else null end as new_record,created_at from public.load_correction_audit g where public.team_access_active(g.workspace_id) and public.is_workspace_member(g.workspace_id) and public.is_workspace_manager(g.workspace_id);
revoke all on public.load_correction_audit_role_view from public,anon,authenticated;
grant select on public.load_correction_audit_role_view to authenticated;
revoke select on public.load_correction_audit from public,anon,authenticated;
grant select (id,workspace_id,load_id,actor_id,reason,created_at) on public.load_correction_audit to authenticated;
create or replace view public.cashout_audit_role_view with (security_barrier=true) as select id,cashout_id,workspace_id,actor_id,action,reason,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then old_record else null end as old_record,case when exists(select 1 from public.memberships m where m.workspace_id=g.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then new_record else null end as new_record,created_at from public.cashout_audit g where public.team_access_active(g.workspace_id) and public.is_workspace_member(g.workspace_id) and public.is_workspace_manager(g.workspace_id);
revoke all on public.cashout_audit_role_view from public,anon,authenticated;
grant select on public.cashout_audit_role_view to authenticated;
revoke select on public.cashout_audit from public,anon,authenticated;
grant select (id,cashout_id,workspace_id,actor_id,action,reason,created_at) on public.cashout_audit to authenticated;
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
    case when exists(select 1 from public.memberships m where m.workspace_id=c.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then fee_rate else null end as fee_rate, case when exists(select 1 from public.memberships m where m.workspace_id=c.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then fee_fixed else null end as fee_fixed, fee_bearer, case when exists(select 1 from public.memberships m where m.workspace_id=c.workspace_id and m.user_id=(select auth.uid()) and m.role='owner') then backend_purchase_rate else null end as backend_purchase_rate,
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
        END AS processor_debit
   FROM cashouts c
  WHERE auth.uid() IS NOT NULL AND team_access_active(workspace_id) AND (EXISTS ( SELECT 1
           FROM memberships m
          WHERE m.user_id = auth.uid() AND m.workspace_id = c.workspace_id));
create or replace function public.workspace_cashout_quote(p_workspace uuid,p_provider uuid,p_gross numeric) returns table(processing_fee numeric,net_paid numeric,processor_debit numeric) language plpgsql stable security definer set search_path='' as $$
declare p public.providers%rowtype; bearer text; fee numeric;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_member(p_workspace) then raise exception 'Active workspace membership required'; end if;
 select * into p from public.providers where id=p_provider and workspace_id=p_workspace;
 if p.id is null or p.cashout_rate is null then raise exception 'Cash-out merchant not configured';end if;
 if p_gross is null or p_gross<=0 or p_gross>100000000 or round(p_gross,2)<>p_gross then raise exception 'Enter a valid cash-out amount';end if;
 bearer:=coalesce((select r.fee_bearer from public.platform_cashout_rules r where r.workspace_id=p_workspace),'player');
 fee:=round(p_gross*p.cashout_rate/100+p.cashout_fixed_fee,2);
 if bearer='player' and fee>p_gross then raise exception 'Cash-out fee exceeds payout';end if;
 return query select fee,case when bearer='player' then p_gross-fee else p_gross end,case when bearer='owner' then p_gross+fee else p_gross end;
end $$;
revoke all on function public.workspace_cashout_quote(uuid,uuid,numeric) from public,anon;
grant execute on function public.workspace_cashout_quote(uuid,uuid,numeric) to authenticated;
