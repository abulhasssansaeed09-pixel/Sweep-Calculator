-- Workspace-level Create Player configuration. No existing contact or financial rows are changed.
create table public.player_creation_settings (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 other_socials boolean not null default true,
 number_or_mail boolean not null default true,
 facebook_profile_link boolean not null default true,
 updated_at timestamptz not null default clock_timestamp()
);
alter table public.player_creation_settings enable row level security;
revoke all on public.player_creation_settings from public,anon,authenticated;
grant select on public.player_creation_settings to authenticated;
create policy player_creation_settings_member_read on public.player_creation_settings for select to authenticated
 using(auth.uid() is not null and public.team_access_active(workspace_id) and public.is_workspace_member(workspace_id));
create trigger master_activity_capture after insert or update or delete on public.player_creation_settings for each row execute function private.capture_workspace_activity();
create or replace function public.set_player_creation_settings(p_workspace uuid,p_other_socials boolean,p_number_or_mail boolean,p_facebook_profile_link boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.workspace_owner_access(p_workspace) is not true then raise exception 'Owner access required';end if;
 if p_other_socials is null or p_number_or_mail is null or p_facebook_profile_link is null then raise exception 'All field settings must be true or false';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace::text||':player-creation-settings',0));
 insert into public.player_creation_settings(workspace_id,other_socials,number_or_mail,facebook_profile_link)
 values(p_workspace,p_other_socials,p_number_or_mail,p_facebook_profile_link)
 on conflict(workspace_id) do update set other_socials=excluded.other_socials,number_or_mail=excluded.number_or_mail,facebook_profile_link=excluded.facebook_profile_link,updated_at=clock_timestamp()
 where (player_creation_settings.other_socials,player_creation_settings.number_or_mail,player_creation_settings.facebook_profile_link) is distinct from (excluded.other_socials,excluded.number_or_mail,excluded.facebook_profile_link);
end $$;
revoke all on function public.set_player_creation_settings(uuid,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.set_player_creation_settings(uuid,boolean,boolean,boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.create_player_with_contacts(p_workspace uuid, p_name text, p_page uuid, p_social_platform text, p_social_handle text, p_number_or_mail text, p_facebook_profile_link text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cfg public.player_creation_settings%rowtype; pid uuid; actor uuid:=auth.uid(); nm text:=nullif(btrim(p_name),'');
 platform text:=nullif(lower(btrim(p_social_platform)),''); handle text:=nullif(btrim(p_social_handle),'');
 contact text:=nullif(btrim(p_number_or_mail),''); fb text:=nullif(btrim(p_facebook_profile_link),'');
begin
 if actor is null or public.team_access_active(p_workspace) is not true or public.is_workspace_member(p_workspace) is not true
 or public.workspace_permission_allowed(p_workspace,'create_player') is not true or public.business_page_access(p_workspace,p_page) is not true then
  raise exception 'Player creation permission denied';
 end if;
 if nm is null then raise exception 'Player name is required';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended(p_workspace::text||':player-creation-settings',0));
 select * into cfg from public.player_creation_settings where workspace_id=p_workspace;
 -- Stale clients cannot submit fields disabled by the Owner. The name remains valid.
 if cfg.other_socials is false then platform:=null;handle:=null;end if;
 if cfg.number_or_mail is false then contact:=null;end if;
 if cfg.facebook_profile_link is false then fb:=null;end if;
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
 foreach t in array array['players','loads','cashouts','games','providers','provider_company_logos','reloads','expenses','closings','payment_reconciliations','load_correction_requests','load_correction_audit','cashout_audit','cashout_notifications','closing_audit','expense_audit','loader_shifts','memberships','team_accounts','platform_cashout_rules','cashout_rules','workspace_role_permissions','backend_alert_thresholds','workspace_activity_log','business_pages','business_page_transfers','business_page_access_modes','business_page_assignments','player_activity_dates','player_private_contacts','player_creation_settings'] loop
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
