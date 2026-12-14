create or replace function private.guard_archived_resource() returns trigger
language plpgsql set search_path='' as $$
begin
 if TG_OP='DELETE' then
  if auth.uid() is not null then raise exception 'Use archive instead of hard deletion';end if;
  return old;
 end if;
 if old.deleted_at is not null and auth.uid() is not null then raise exception 'This record is archived and cannot be edited';end if;
 return new;
end $$;