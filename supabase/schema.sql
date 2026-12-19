-- To-do app schema. Run once in the Supabase SQL editor (or via the Supabase MCP).

create table if not exists public.todos (
  id          bigint generated always as identity primary key,
  title       text        not null check (char_length(title) between 1 and 500),
  is_done     boolean     not null default false,
  created_at  timestamptz not null default now()
);

alter table public.todos enable row level security;

-- This project doesn't grant new public tables to the API roles automatically,
-- so the browser (anon / signed-in users) needs explicit table privileges.
-- Row-level security policies below still decide which rows they can touch.
grant select, insert, update, delete on table public.todos to anon, authenticated;

-- Open access for this test project: anyone holding the project's public
-- (anon) key can read and change every to-do. Replace these with per-user
-- policies (user_id = auth.uid()) before using real data.
drop policy if exists "todos: public read"   on public.todos;
drop policy if exists "todos: public insert" on public.todos;
drop policy if exists "todos: public update" on public.todos;
drop policy if exists "todos: public delete" on public.todos;

create policy "todos: public read"   on public.todos for select to anon, authenticated using (true);
create policy "todos: public insert" on public.todos for insert to anon, authenticated with check (true);
create policy "todos: public update" on public.todos for update to anon, authenticated using (true) with check (true);
create policy "todos: public delete" on public.todos for delete to anon, authenticated using (true);
