-- Store contact data separately from the shared operational player table.
create table public.player_private_contacts (
 id uuid primary key references public.players(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 social_platform text check(social_platform in ('insta','whatsapp','telegram')),
 social_handle text check(length(social_handle) between 1 and 300),
 number_or_mail text check(length(number_or_mail) between 1 and 320),
 facebook_profile_link text check(length(facebook_profile_link) between 1 and 2048),
 created_at timestamptz not null default clock_timestamp(),
 check((social_platform is null)=(social_handle is null))
);
create index player_private_contacts_workspace on public.player_private_contacts(workspace_id,id);
alter table public.player_private_contacts enable row level security;
revoke all on public.player_private_contacts from public,anon,authenticated;
grant select on public.player_private_contacts to authenticated;
create policy player_private_contacts_owner_read on public.player_private_contacts
 for select to authenticated using(auth.uid() is not null and public.workspace_owner_access(workspace_id));
-- Preserve the same permission and Page checks as the current players INSERT policy.
-- No contact data is returned to the caller, or copied into shared player records.
create or replace function public.create_player_with_contacts(
 p_workspace uuid,p_name text,p_page uuid,p_social_platform text,p_social_handle text,p_number_or_mail text,p_facebook_profile_link text
) returns uuid language plpgsql security definer set search_path='' as $$
declare pid uuid; actor uuid:=auth.uid(); nm text:=nullif(btrim(p_name),'');
 platform text:=nullif(lower(btrim(p_social_platform)),''); handle text:=nullif(btrim(p_social_handle),'');
 contact text:=nullif(btrim(p_number_or_mail),''); fb text:=nullif(btrim(p_facebook_profile_link),'');
begin
 if actor is null or public.team_access_active(p_workspace) is not true or public.is_workspace_member(p_workspace) is not true
 or public.workspace_permission_allowed(p_workspace,'create_player') is not true or public.business_page_access(p_workspace,p_page) is not true then
  raise exception 'Player creation permission denied';
 end if;
 if nm is null then raise exception 'Player name is required';end if;
 if (platform is null)<>(handle is null) then raise exception 'Select a social platform and enter its handle, or leave both blank';end if;
 if platform is not null and platform not in ('insta','whatsapp','telegram') then raise exception 'Invalid social platform';end if;
 if length(handle)>300 or length(contact)>320 or length(fb)>2048 then raise exception 'Contact information exceeds the maximum length';end if;
 if handle ~ '[[:cntrl:]]' or contact ~ '[[:cntrl:]]' or fb ~ '[[:cntrl:]]' then raise exception 'Contact fields cannot contain control characters';end if;
 if fb is not null and fb !~* '^https?://[^[:space:]]+$' then raise exception 'Enter a complete Facebook profile URL beginning with https:// or http://';end if;
 insert into public.players(workspace_id,name,created_by,page_id) values(p_workspace,nm,actor,p_page) returning id into pid;
 if handle is not null or contact is not null or fb is not null then
  insert into public.player_private_contacts(id,workspace_id,social_platform,social_handle,number_or_mail,facebook_profile_link)
  values(pid,p_workspace,platform,handle,contact,fb);
 end if;
 return pid;
end $$;
revoke all on function public.create_player_with_contacts(uuid,text,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.create_player_with_contacts(uuid,text,uuid,text,text,text,text) to authenticated;
CREATE OR REPLACE FUNCTION public.workspace_data_snapshot(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb:='{}'; t text; rows jsonb; result jsonb;
begin
 if not public.workspace_owner_access(p_workspace) then raise exception 'Owner access required';end if;
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log','business_pages','business_page_transfers','business_page_access_modes','business_page_assignments','player_activity_dates','player_private_contacts'] loop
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
