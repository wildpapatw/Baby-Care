-- ============================================================
-- BabyCare 育兒幫手 — Supabase 資料庫設定
-- 到 Supabase 專案 → SQL Editor → 貼入本檔案 → Run
-- ============================================================

-- ---------- 資料表 ----------

create table if not exists public.families (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.babies (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  name            text not null,
  birth_date      date,
  birth_time      time,
  due_date        date,
  premature_weeks int, -- 出生時妊娠週數（可留空，用於校正年齡）
  created_at      timestamptz not null default now()
);

create table if not exists public.feed_logs (
  id        uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  baby_id   uuid not null references public.babies(id) on delete cascade,
  kind      text not null check (kind in ('breast_milk','formula','probiotics','solids')),
  amount_ml int,
  note      text,
  created_at timestamptz not null default now()
);

create table if not exists public.diaper_logs (
  id        uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  baby_id   uuid not null references public.babies(id) on delete cascade,
  kind      text not null check (kind in ('wet','dirty','dry')),
  note      text,
  created_at timestamptz not null default now()
);

create index if not exists idx_feed_family   on public.feed_logs (family_id, created_at desc);
create index if not exists idx_diaper_family on public.diaper_logs (family_id, created_at desc);
create index if not exists idx_baby_family  on public.babies (family_id);

-- ---------- 安全設定 ----------
-- 所有存取都透過下方函式（用家庭代碼當密碼），
-- 資料表本身關閉 anon / authenticated 的直接存取。

revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

alter table public.families   enable row level security;
alter table public.babies    enable row level security;
alter table public.feed_logs enable row level security;
alter table public.diaper_logs enable row level security;

-- ---------- 函式 ----------

-- 取得整個家庭的全部資料（前端初始載入用）
create or replace function public.tracker_summary(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'family', jsonb_build_object('id', f.id, 'code', f.code),
    'babies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name,
        'birth_date', b.birth_date, 'birth_time', b.birth_time,
        'due_date', b.due_date, 'premature_weeks', b.premature_weeks,
        'created_at', b.created_at
      ) order by b.created_at)
      from public.babies b where b.family_id = f.id
    ), '[]'::jsonb),
    'feeds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'baby_id', x.baby_id, 'kind', x.kind,
        'amount_ml', x.amount_ml, 'note', x.note, 'created_at', x.created_at
      ) order by x.created_at desc)
      from (select * from public.feed_logs fl
            where fl.family_id = f.id
            order by fl.created_at desc limit 500) x
    ), '[]'::jsonb),
    'diapers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'baby_id', x.baby_id, 'kind', x.kind,
        'note', x.note, 'created_at', x.created_at
      ) order by x.created_at desc)
      from (select * from public.diaper_logs dl
            where dl.family_id = f.id
            order by dl.created_at desc limit 500) x
    ), '[]'::jsonb)
  )
  from public.families f
  where f.code = upper(trim(p_code));
$$;

-- 輸入家庭代碼：不存在就建立新家庭，存在就加入
create or replace function public.tracker_connect(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(p_code));
begin
  if v_code = '' or char_length(v_code) < 4 then
    raise exception '家庭代碼至少需要 4 個字元';
  end if;
  insert into public.families(code) values (v_code)
  on conflict (code) do nothing;
  return public.tracker_summary(v_code);
end $$;

-- 新增／編輯資料表單（p_id 為 null 時建立新寶寶）
create or replace function public.tracker_save_baby(
  p_code text,
  p_id uuid,
  p_name text,
  p_birth_date date,
  p_birth_time time,
  p_due_date date,
  p_premature_weeks int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(p_code));
  v_family_id uuid;
begin
  select id into v_family_id from public.families where code = v_code;
  if v_family_id is null then
    insert into public.families(code) values (v_code) returning id into v_family_id;
  end if;

  if p_id is null then
    insert into public.babies (family_id, name, birth_date, birth_time, due_date, premature_weeks)
    values (v_family_id, p_name, p_birth_date, p_birth_time, p_due_date, p_premature_weeks);
  else
    update public.babies set
      name = p_name,
      birth_date = p_birth_date,
      birth_time = p_birth_time,
      due_date = p_due_date,
      premature_weeks = p_premature_weeks
    where id = p_id and family_id = v_family_id;
  end if;

  return public.tracker_summary(v_code);
end $$;

create or replace function public.tracker_add_feed(
  p_code text,
  p_baby_id uuid,
  p_kind text,
  p_amount_ml int,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(p_code));
  v_family_id uuid;
begin
  if p_kind not in ('breast_milk','formula','probiotics','solids') then
    raise exception '未知的餵奶類型';
  end if;

  select id into v_family_id from public.families where code = v_code;
  if v_family_id is null then
    raise exception '家庭代碼不存在';
  end if;

  insert into public.feed_logs (family_id, baby_id, kind, amount_ml, note)
  values (v_family_id, p_baby_id, p_kind, p_amount_ml, p_note);

  return public.tracker_summary(v_code);
end $$;

create or replace function public.tracker_add_diaper(
  p_code text,
  p_baby_id uuid,
  p_kind text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(p_code));
  v_family_id uuid;
begin
  if p_kind not in ('wet','dirty','dry') then
    raise exception '未知的尿布類型';
  end if;

  select id into v_family_id from public.families where code = v_code;
  if v_family_id is null then
    raise exception '家庭代碼不存在';
  end if;

  insert into public.diaper_logs (family_id, baby_id, kind, note)
  values (v_family_id, p_baby_id, p_kind, p_note);

  return public.tracker_summary(v_code);
end $$;

create or replace function public.tracker_delete_log(p_code text, p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(p_code));
  v_family_id uuid;
begin
  select id into v_family_id from public.families where code = v_code;
  if v_family_id is null then
    raise exception '家庭代碼不存在';
  end if;

  if p_kind = 'feed' then
    delete from public.feed_logs where id = p_id and family_id = v_family_id;
  elsif p_kind = 'diaper' then
    delete from public.diaper_logs where id = p_id and family_id = v_family_id;
  else
    raise exception '未知類型';
  end if;

  return public.tracker_summary(v_code);
end $$;

-- ---------- 權限 ----------

grant execute on all functions in schema public to anon, authenticated;

-- ============================================================
-- 完成！回到 App 輸入家庭代碼即可開始使用。
-- 建議：把代碼告訴家人（例如「SKY-7K9Q」），他們在 App 裡輸入同一組代碼，
-- 所有人就會看到同一份紀錄，即時同步。
-- ============================================================
