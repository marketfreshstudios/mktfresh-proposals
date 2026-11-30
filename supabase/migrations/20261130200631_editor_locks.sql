-- Who is editing a proposal, template or saved block right now (owner, 30 Nov).
-- A soft lock: the editor renews it every ~20 seconds; it expires on its own
-- when the tab closes or the computer sleeps. Taking over is a deliberate
-- request from the person who wants to edit. Presence only, no document data.
create table public.editor_locks (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  doc_kind text not null check (doc_kind in ('proposal', 'template', 'saved_block')),
  doc_id text not null check (length(doc_id) between 1 and 100),
  session text not null check (length(session) between 8 and 100),
  user_id text not null check (length(user_id) between 1 and 200),
  user_name text not null check (length(user_name) between 1 and 200),
  since timestamptz not null,
  seen_at timestamptz not null,
  taken_from text,
  primary key (workspace_id, doc_kind, doc_id)
);
alter table public.editor_locks enable row level security;
revoke all on public.editor_locks from public, anon, authenticated;
grant select, insert, update, delete on public.editor_locks to service_role;

-- Claim or renew. Returns the lock as it stands afterwards; the caller holds
-- it when session matches. An expired lock, your own session or p_force
-- takes it; otherwise the current holder is returned unchanged.
create function public.claim_editor_lock(
  p_workspace uuid, p_kind text, p_doc text, p_session text,
  p_user text, p_name text, p_force boolean, p_ttl_seconds integer
) returns public.editor_locks language plpgsql security invoker set search_path = '' as $$
declare
  current_lock public.editor_locks;
  now_at timestamptz := clock_timestamp();
begin
  select * into current_lock from public.editor_locks
    where workspace_id = p_workspace and doc_kind = p_kind and doc_id = p_doc
    for update;
  if not found then
    insert into public.editor_locks
      values (p_workspace, p_kind, p_doc, p_session, p_user, p_name, now_at, now_at, null)
      on conflict (workspace_id, doc_kind, doc_id) do nothing
      returning * into current_lock;
    if found then return current_lock; end if;
    select * into current_lock from public.editor_locks
      where workspace_id = p_workspace and doc_kind = p_kind and doc_id = p_doc
      for update;
  end if;
  if current_lock.session = p_session then
    update public.editor_locks set seen_at = now_at, user_name = p_name
      where workspace_id = p_workspace and doc_kind = p_kind and doc_id = p_doc
      returning * into current_lock;
  elsif p_force or current_lock.seen_at < now_at - make_interval(secs => p_ttl_seconds) then
    update public.editor_locks set
        session = p_session, user_id = p_user, user_name = p_name,
        since = now_at, seen_at = now_at,
        taken_from = case when p_force and current_lock.seen_at >= now_at - make_interval(secs => p_ttl_seconds)
          then current_lock.user_name else null end
      where workspace_id = p_workspace and doc_kind = p_kind and doc_id = p_doc
      returning * into current_lock;
  end if;
  return current_lock;
end $$;

create function public.release_editor_lock(
  p_workspace uuid, p_kind text, p_doc text, p_session text
) returns void language sql security invoker set search_path = '' as $$
  delete from public.editor_locks
    where workspace_id = p_workspace and doc_kind = p_kind and doc_id = p_doc
      and session = p_session;
$$;

revoke all on function public.claim_editor_lock(uuid, text, text, text, text, text, boolean, integer) from public, anon, authenticated;
revoke all on function public.release_editor_lock(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_editor_lock(uuid, text, text, text, text, text, boolean, integer) to service_role;
grant execute on function public.release_editor_lock(uuid, text, text, text) to service_role;
