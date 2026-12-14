-- 四年級第十二課《說一則意想不到的故事》寫作平台資料表
create table if not exists public.unexpected_stories (
  seat integer primary key check (seat between 1 and 29),
  twist_version text not null default 'A',
  title text not null default '',
  is_support boolean not null default false,
  draft jsonb not null default '{}'::jsonb,
  assembled_text text not null default '',
  feedback_text text not null default '',
  rule_report jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.unexpected_stories enable row level security;

-- 最小權限原則：禁止前端匿名或一般帳號直接讀寫，統一由 Edge Function 驗證後存取
revoke all on table public.unexpected_stories from public, anon, authenticated;
grant select, insert, update, delete on table public.unexpected_stories to service_role;

drop policy if exists "deny_direct_client_access" on public.unexpected_stories;
create policy "deny_direct_client_access"
  on public.unexpected_stories
  for all
  to anon, authenticated
  using (false)
  with check (false);

create or replace function public.set_unexpected_stories_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_unexpected_stories_updated_at on public.unexpected_stories;
create trigger trg_unexpected_stories_updated_at
  before update on public.unexpected_stories
  for each row
  execute function public.set_unexpected_stories_updated_at();
