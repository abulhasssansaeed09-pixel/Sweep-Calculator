-- Receipt bytes and metadata are linked one-to-one with a cash-out ticket.
create table public.cashout_receipts (
 id uuid primary key references public.cashouts(id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 original_filename text not null check(length(original_filename) between 1 and 512),
 file_type text not null check(length(file_type) between 1 and 255),
 file_size integer not null check(file_size between 1 and 5242880),
 receipt_base64 text not null,
 created_at timestamptz not null default clock_timestamp()
);
create index cashout_receipts_workspace on public.cashout_receipts(workspace_id,id);
alter table public.cashout_receipts enable row level security;
revoke all on public.cashout_receipts from public,anon,authenticated;
grant select on public.cashout_receipts to authenticated;
create policy cashout_receipts_manager_read on public.cashout_receipts for select to authenticated using(
 auth.uid() is not null and public.team_access_active(workspace_id) and public.is_workspace_manager(workspace_id)
 and exists(select 1 from public.cashouts c where c.id=cashout_receipts.id and c.workspace_id=cashout_receipts.workspace_id)
);
CREATE OR REPLACE FUNCTION public.record_cashout_ticket_v3(p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_request_id uuid, p_reference text, p_fee_payer text, p_confirmed_amount numeric, p_receipt_name text, p_receipt_type text, p_receipt_base64 text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; previous private.ticket_submission_keys%rowtype; body jsonb; tid uuid; ref text; bytes bytea; mime text;
begin
 select workspace_id into w from public.games where id=p_game;
 if w is null or not public.team_access_active(w) or not public.is_workspace_member(w) then raise exception 'Active workspace membership required';end if;
 if not public.workspace_permission_allowed(w,'record_cashout') then raise exception 'Action disabled by Owner (record_cashout)';end if;
 if not exists(select 1 from public.players p where p.id=p_player and p.workspace_id=w and public.business_page_access(w,p.page_id)) then raise exception 'Player page access denied';end if;
 if p_request_id is null then raise exception 'Submission ID required';end if;
 ref:=nullif(btrim(coalesce(p_reference,'')),'');
 if length(ref)>160 then raise exception 'Payment reference is too long';end if;
 if p_receipt_base64 is null or length(p_receipt_base64)=0 or p_receipt_name is null or length(btrim(p_receipt_name))=0 then raise exception 'Payment receipt is required';end if;
 if length(p_receipt_name)>512 or p_receipt_name ~ '[[:cntrl:]]' then raise exception 'Invalid receipt filename';end if;
 mime:=coalesce(nullif(btrim(p_receipt_type),''),'application/octet-stream');
 if length(mime)>255 or mime ~ '[[:cntrl:]]' then raise exception 'Invalid receipt file type';end if;
 if length(p_receipt_base64)>6990508 then raise exception 'Receipt exceeds 5 MB';end if;
 begin bytes:=decode(p_receipt_base64,'base64');exception when invalid_parameter_value or invalid_text_representation then raise exception 'Invalid receipt file data';end;
 if octet_length(bytes)=0 or octet_length(bytes)>5242880 then raise exception 'Receipt must be between 1 byte and 5 MB';end if;
 body:=jsonb_build_array(p_player,p_game,p_provider,p_points,p_gross,coalesce(p_note,''),ref,p_fee_payer,p_confirmed_amount,p_receipt_name,mime,encode(extensions.digest(bytes,'sha256'),'hex'));
 perform pg_advisory_xact_lock(hashtextextended(w::text||auth.uid()::text||'cashout'||p_request_id::text,0));
 select * into previous from private.ticket_submission_keys k where k.workspace_id=w and k.actor_id=auth.uid() and k.kind='cashout' and k.request_id=p_request_id;
 if found then if previous.payload<>body then raise exception 'Submission ID reused for different details';end if;if not exists(select 1 from public.cashout_receipts z where z.id=previous.ticket_id and z.workspace_id=w) then raise exception 'Receipt record missing; contact the Owner';end if;return previous.ticket_id;end if;
 tid:=private.record_cashout_with_payer(p_player,p_game,p_provider,p_points,p_gross,p_note,p_fee_payer,p_confirmed_amount);
 if ref is not null then update public.cashouts set payment_reference=ref where id=tid;end if;
 insert into public.cashout_receipts(id,workspace_id,original_filename,file_type,file_size,receipt_base64) values(tid,w,p_receipt_name,mime,octet_length(bytes),replace(encode(bytes,'base64'),E'\n',''));
 insert into private.ticket_submission_keys(workspace_id,actor_id,kind,request_id,payload,ticket_id) values(w,auth.uid(),'cashout',p_request_id,body,tid);
 return tid;
exception when unique_violation then raise exception 'Duplicate payment reference: this cash-out is already recorded';
end $function$;
CREATE OR REPLACE FUNCTION public.record_page_cashout_ticket_v3(p_page uuid, p_player uuid, p_game uuid, p_provider uuid, p_points numeric, p_gross numeric, p_note text, p_request_id uuid, p_reference text, p_fee_payer text, p_confirmed_amount numeric, p_receipt_name text, p_receipt_type text, p_receipt_base64 text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w uuid; actual uuid;
begin
 select workspace_id,page_id into w,actual from public.players where id=p_player for share;
 if w is null or not public.workspace_multipage_enabled(w) or actual is null or actual is distinct from p_page then raise exception 'Player page mismatch or multi-page locked';end if;
 return public.record_cashout_ticket_v3(p_player,p_game,p_provider,p_points,p_gross,p_note,p_request_id,p_reference,p_fee_payer,p_confirmed_amount,p_receipt_name,p_receipt_type,p_receipt_base64);
end $function$;
revoke all on function public.record_cashout_ticket_v3(uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.record_cashout_ticket_v3(uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric,text,text,text) to authenticated;
revoke all on function public.record_page_cashout_ticket_v3(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.record_page_cashout_ticket_v3(uuid,uuid,uuid,uuid,numeric,numeric,text,uuid,text,text,numeric,text,text,text) to authenticated;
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
 select coalesce(jsonb_agg(to_jsonb(x)-'receipt_base64'),'[]'::jsonb) into rows from public.cashout_receipts x where x.workspace_id=p_workspace;
 data:=data||jsonb_build_object('cashout_receipts',rows);
 result:=jsonb_build_object('format','sweep-workspace-data-v1','exported_at',now(),'workspace_id',p_workspace,'tables',data);
 if octet_length(result::text)>20000000 then raise exception 'Snapshot exceeds 20 MB; use the database backup procedure';end if;
 return result;
end $function$;
