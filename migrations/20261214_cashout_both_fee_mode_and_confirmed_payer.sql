alter table public.platform_cashout_rules drop constraint platform_cashout_rules_fee_bearer_check;
alter table public.platform_cashout_rules add constraint platform_cashout_rules_fee_bearer_check check(fee_bearer in ('player','owner','both'));
CREATE OR REPLACE FUNCTION public.update_platform_cashout_rules(p_workspace uuid, p_min_multiplier numeric, p_max_points numeric, p_fee_rate numeric, p_fee_fixed numeric, p_fee_bearer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.team_access_active(p_workspace) or not exists(select 1 from public.memberships m where m.workspace_id=p_workspace and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner access required'; end if;
 if p_min_multiplier is null or p_min_multiplier<0 or p_max_points is null or p_max_points<0 or p_fee_rate is null or p_fee_rate<0 or p_fee_rate>100 or p_fee_fixed is null or p_fee_fixed<0 or p_fee_bearer is null or p_fee_bearer not in ('owner','player','both') then raise exception 'Invalid cash-out rule'; end if;
 insert into public.platform_cashout_rules(workspace_id,min_multiplier,max_points,fee_rate,fee_fixed,fee_bearer)
 values(p_workspace,p_min_multiplier,nullif(p_max_points,0),0,0,p_fee_bearer)
 on conflict(workspace_id) do update set min_multiplier=excluded.min_multiplier,max_points=excluded.max_points,fee_rate=excluded.fee_rate,fee_fixed=excluded.fee_fixed,fee_bearer=excluded.fee_bearer;
end $function$;
create or replace function private.resolve_cashout_payer(p_mode text,p_selected text) returns text language plpgsql immutable set search_path='' as $$
begin
 if p_selected is null or p_selected not in ('player','owner') then raise exception 'Select who pays the cash-out fee';end if;
 if coalesce(p_mode,'player') not in ('player','owner','both') then raise exception 'Invalid platform fee mode';end if;
 if coalesce(p_mode,'player')<>'both' and p_selected<>coalesce(p_mode,'player') then raise exception 'Fee settings changed. Refresh and confirm the correct payer';end if;
 return p_selected;
end $$;
revoke all on function private.resolve_cashout_payer(text,text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.record_cashout_with_payer(p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_fee_payer text, p_confirmed_amount numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; p public.providers%rowtype; g public.games%rowtype; rules public.platform_cashout_rules%rowtype; r public.cashouts%rowtype; last_points numeric; minimum numeric; fee numeric; paid numeric; suspicious boolean; why text; bearer text;
begin
 select gg.workspace_id into w from public.games gg where gg.id=p_game;
 if w is null or not public.team_access_active(w) or not exists(select 1 from public.memberships m where m.workspace_id=w and m.user_id=auth.uid()) then raise exception 'Not a workspace member'; end if;
 if not exists(select 1 from public.players x where x.id=p_player and x.workspace_id=w) then raise exception 'Invalid player'; end if;
 select * into g from public.games where id=p_game and workspace_id=w;
 select * into p from public.providers where id=p_provider and workspace_id=w for share;
 select * into rules from public.platform_cashout_rules where workspace_id=w for share;
 bearer:=private.resolve_cashout_payer(rules.fee_bearer,p_fee_payer);
 if g.id is null or p.id is null or p_points is null or p_gross is null or p_points<=0 or p_gross<=0 then raise exception 'Invalid cash-out details'; end if;
 select l.points into last_points from public.loads l where l.workspace_id=w and l.player_id=p_player and l.game_id=p_game and l.payment>0 order by l.created_at desc limit 1;
 if p.cashout_rate is null then raise exception 'Owner must configure fees for this cash-out merchant';end if;
 if p_gross>100000000 or round(p_gross,2)<>p_gross or round(p_points,2)<>p_points then raise exception 'Enter valid amounts with up to two decimals';end if;
 minimum:=coalesce(last_points,0)*coalesce(rules.min_multiplier,3);
 fee:=round((p_gross*p.cashout_rate/100+p.cashout_fixed_fee)::numeric,2);
 paid:=case when bearer='player' then p_gross-fee else p_gross end;
 if paid<0 then raise exception 'Cash-out fee exceeds payout'; end if;
 if p_confirmed_amount is null or p_confirmed_amount<>paid then raise exception 'Please confirm the sent amount: expected %',paid;end if;
 suspicious:=last_points is null or p_points<minimum or (rules.max_points is not null and p_points>rules.max_points);
 why:=case when last_points is null then 'No prior load found for this player/backend' when p_points<minimum then 'Redeemed points below configured minimum' when rules.max_points is not null and p_points>rules.max_points then 'Redeemed points exceed configured maximum' else null end;
 insert into public.cashouts(workspace_id,player_id,game_id,provider_id,points,gross_amount,fee_rate,fee_fixed,fee_bearer,net_paid,note,review_status,review_reason,backend_purchase_rate)
 values(w,p_player,p_game,p_provider,p_points,p_gross,p.cashout_rate,p.cashout_fixed_fee,bearer,paid,coalesce(p_note,''),case when suspicious then 'review_required' else 'clear' end,why,g.purchase_rate) returning * into r;
 insert into public.cashout_audit(cashout_id,workspace_id,action,reason,new_record) values(r.id,w,'created','Cash-out recorded',to_jsonb(r));
 if suspicious then insert into public.cashout_notifications(workspace_id,cashout_id,kind) values(w,r.id,'review_required'); end if;
 return r.id;
end $function$;
revoke all on function private.record_cashout_with_payer(uuid,uuid,uuid,numeric,numeric,text,text,numeric) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.record_cashout_ticket_v2(p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_request_id uuid, p_reference text, p_fee_payer text, p_confirmed_amount numeric)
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
 body:=jsonb_build_array(p_player,p_game,p_provider,p_points,p_gross,coalesce(p_note,''),ref,p_fee_payer,p_confirmed_amount);
 perform pg_advisory_xact_lock(hashtextextended(w::text||auth.uid()::text||'cashout'||p_request_id::text,0));
 select * into previous from private.ticket_submission_keys k where k.workspace_id=w and k.actor_id=auth.uid() and k.kind='cashout' and k.request_id=p_request_id;
 if found then if previous.payload<>body then raise exception 'Submission ID reused for different details';end if;return previous.ticket_id;end if;
 tid:=private.record_cashout_with_payer(p_player,p_game,p_provider,p_points,p_gross,p_note,p_fee_payer,p_confirmed_amount);
 if ref is not null then update public.cashouts set payment_reference=ref where id=tid;end if;
 insert into private.ticket_submission_keys(workspace_id,actor_id,kind,request_id,payload,ticket_id) values(w,auth.uid(),'cashout',p_request_id,body,tid);
 return tid;
exception when unique_violation then raise exception 'Duplicate payment reference: this cash-out is already recorded';
end $function$;
CREATE OR REPLACE FUNCTION public.record_page_cashout_ticket_v2(p_page uuid, p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_request_id uuid, p_reference text, p_fee_payer text, p_confirmed_amount numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; actual uuid;
begin
 select workspace_id,page_id into w,actual from public.players where id=p_player for share;
 if w is null or not public.workspace_multipage_enabled(w) or actual is null or actual is distinct from p_page then raise exception 'Player page mismatch or multi-page locked';end if;
 return public.record_cashout_ticket_v2(p_player,p_game,p_provider,p_points,p_gross,p_note,p_request_id,p_reference,p_fee_payer,p_confirmed_amount);
end $function$;
CREATE OR REPLACE FUNCTION public.workspace_cashout_quote_v2(p_workspace uuid, p_provider uuid, p_gross numeric, p_fee_payer text)
 RETURNS TABLE(processing_fee numeric, net_paid numeric, processor_debit numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.providers%rowtype; bearer text; fee numeric;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_member(p_workspace) then raise exception 'Active workspace membership required'; end if;
 select * into p from public.providers where id=p_provider and workspace_id=p_workspace;
 if p.id is null or p.cashout_rate is null then raise exception 'Cash-out merchant not configured';end if;
 if p_gross is null or p_gross<=0 or p_gross>100000000 or round(p_gross,2)<>p_gross then raise exception 'Enter a valid cash-out amount';end if;
 bearer:=private.resolve_cashout_payer((select r.fee_bearer from public.platform_cashout_rules r where r.workspace_id=p_workspace),p_fee_payer);
 fee:=round(p_gross*p.cashout_rate/100+p.cashout_fixed_fee,2);
 if bearer='player' and fee>p_gross then raise exception 'Cash-out fee exceeds payout';end if;
 return query select fee,case when bearer='player' then p_gross-fee else p_gross end,case when bearer='owner' then p_gross+fee else p_gross end;
end $function$;
revoke all on function public.record_cashout_ticket_v2(uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.record_cashout_ticket_v2(uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric) to authenticated;
revoke all on function public.record_page_cashout_ticket_v2(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.record_page_cashout_ticket_v2(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric) to authenticated;
revoke all on function public.workspace_cashout_quote_v2(uuid,uuid,numeric,text) from public,anon,authenticated;
grant execute on function public.workspace_cashout_quote_v2(uuid,uuid,numeric,text) to authenticated;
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
 if rules.fee_bearer='both' then raise exception 'Refresh the app to select who pays the fee';end if;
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
CREATE OR REPLACE FUNCTION public.workspace_cashout_quote(p_workspace uuid, p_provider uuid, p_gross numeric)
 RETURNS TABLE(processing_fee numeric, net_paid numeric, processor_debit numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.providers%rowtype; bearer text; fee numeric;
begin
 if not public.team_access_active(p_workspace) or not public.is_workspace_member(p_workspace) then raise exception 'Active workspace membership required'; end if;
 select * into p from public.providers where id=p_provider and workspace_id=p_workspace;
 if p.id is null or p.cashout_rate is null then raise exception 'Cash-out merchant not configured';end if;
 if p_gross is null or p_gross<=0 or p_gross>100000000 or round(p_gross,2)<>p_gross then raise exception 'Enter a valid cash-out amount';end if;
 bearer:=coalesce((select r.fee_bearer from public.platform_cashout_rules r where r.workspace_id=p_workspace),'player');
 if bearer='both' then raise exception 'Refresh the app to select who pays the fee';end if;
 fee:=round(p_gross*p.cashout_rate/100+p.cashout_fixed_fee,2);
 if bearer='player' and fee>p_gross then raise exception 'Cash-out fee exceeds payout';end if;
 return query select fee,case when bearer='player' then p_gross-fee else p_gross end,case when bearer='owner' then p_gross+fee else p_gross end;
end $function$;
