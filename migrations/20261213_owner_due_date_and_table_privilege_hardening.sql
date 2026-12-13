grant update(due_date) on public.expenses to authenticated;
revoke truncate,trigger on all tables in schema public from public,anon,authenticated;