-- To-do app schema: each signed-in user sees and changes only their own to-dos.
-- Run once in the Supabase SQL editor (or via the Supabase MCP) on an empty project.

create table if not exists public.todos (
  id          bigint generated always as identity primary key,
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  title       text        not null check (char_length(title) between 1 and 500),
  is_done     boolean     not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists todos_user_id_idx on public.todos (user_id);

alter table public.todos enable row level security;

-- This project doesn't grant new public tables to the API roles automatically.
-- Only signed-in users get table access; signed-out visitors (anon) get none.
revoke all on table public.todos from anon;
grant select, insert, update, delete on table public.todos to authenticated;

-- Row-level security: a user can only touch rows where user_id is their own id.
drop policy if exists "todos: owner read"   on public.todos;
drop policy if exists "todos: owner insert" on public.todos;
drop policy if exists "todos: owner update" on public.todos;
drop policy if exists "todos: owner delete" on public.todos;

create policy "todos: owner read"   on public.todos for select to authenticated using ((select auth.uid()) = user_id);
create policy "todos: owner insert" on public.todos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "todos: owner update" on public.todos for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "todos: owner delete" on public.todos for delete to authenticated using ((select auth.uid()) = user_id);
