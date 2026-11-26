-- =====================================================================
-- フェーズ1 / 0005: 改訂版の要件定義書・技術メモ（2026/11/24）に合わせる差分
--   実行順: 0001 → 0002 → 0003 → 0005（→ 0004 は確認用）
--   ・全体が1つのトランザクション。途中で失敗したら何も変わらない
--   ・データが1件でもあれば中止する（履歴テーブルを作り直すため）
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. 安全確認
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.profiles)
     or exists (select 1 from public.stores)
     or exists (select 1 from public.store_members)
     or exists (select 1 from public.store_invites)
     or exists (select 1 from public.products)
     or exists (select 1 from public.stock_logs)
     or exists (select 1 from public.product_edit_logs)
  then
    raise exception 'データがあるため 0005 を中止しました。変換方法を決めてから実行してください';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. 古い RLS ポリシー・トリガー・関数を外す
--    （on_auth_user_created は残し、中の関数だけ後で置き換える）
-- ---------------------------------------------------------------------
drop policy profiles_select            on public.profiles;
drop policy profiles_update_own        on public.profiles;
drop policy stores_select              on public.stores;
drop policy stores_update_owner        on public.stores;
drop policy store_members_select       on public.store_members;
drop policy store_members_update_owner on public.store_members;
drop policy store_members_delete_owner on public.store_members;
drop policy store_invites_select_owner on public.store_invites;
drop policy products_select            on public.products;
drop policy products_update_editor     on public.products;
drop policy stock_logs_select          on public.stock_logs;
drop policy product_edit_logs_select   on public.product_edit_logs;

drop trigger products_before_update     on public.products;
drop trigger log_product_edit           on public.products;
drop trigger store_members_guard        on public.store_members;
drop trigger store_members_after_delete on public.store_members;

drop function public.products_before_update();
drop function public.log_product_edit();
drop function public.store_members_guard();
drop function public.store_members_after_delete();
drop function public.create_store(text);
drop function public.join_store(text);
drop function public.regenerate_invite_code(uuid);
drop function public.create_product(uuid, text, text, integer, integer);
drop function public.change_stock(uuid, text, integer, text);
drop function public.soft_delete_product(uuid);
drop function public.mark_low_stock_notified(uuid);
drop function public.new_invite_code();
drop function public.is_store_member(uuid);
drop function public.is_store_owner(uuid);
drop function public.can_edit_products_in(uuid);
drop function public.can_view_profile(uuid);

-- ---------------------------------------------------------------------
-- 2. テーブルの変更
-- ---------------------------------------------------------------------
-- profiles: NULL の人だけが、許可なしで最初の店舗を作れる
alter table public.profiles add column onboarded_at timestamptz;

-- stores: 文字数や形式の確認はアプリ側（src/config/limits.ts）で行う
alter table public.stores drop constraint stores_name_length;
alter table public.stores drop constraint stores_notification_email_format;
alter table public.stores alter column notification_email set not null;

alter table public.store_members rename column created_at to joined_at;

alter table public.products drop column created_by;

-- 履歴テーブルは列の型・名前が変わるので作り直す（0件であることは確認済み）
drop table public.stock_logs;
drop table public.product_edit_logs;

create table public.stock_logs (
  id          bigint generated always as identity primary key,
  store_id    uuid not null,
  product_id  uuid not null,
  user_id     uuid not null references public.profiles (id),
  type        text not null
                constraint stock_logs_type_check
                check (type in ('initial', 'inbound', 'outbound', 'adjustment')),
  delta       integer not null,
  stock_after integer not null
                constraint stock_logs_stock_after_nonnegative check (stock_after >= 0),
  memo        text,
  created_at  timestamptz not null default now(),
  -- 履歴の店舗と商品の店舗が食い違わないようにする
  constraint stock_logs_product_store_fkey
    foreign key (product_id, store_id) references public.products (id, store_id),
  -- 棚卸しは理由が必須。CHECK は結果が NULL だと通るので coalesce で空文字にする
  constraint stock_logs_adjustment_memo_required
    check (type <> 'adjustment' or length(trim(coalesce(memo, ''))) > 0),
  -- 変化がない履歴は作らない（初期在庫0個の「商品登録」だけは記録する）
  constraint stock_logs_delta_nonzero
    check (delta <> 0 or type = 'initial')
);

create index stock_logs_store_created_idx   on public.stock_logs (store_id, created_at desc);
create index stock_logs_product_created_idx on public.stock_logs (product_id, created_at desc);

--   changes 例: [{"field":"threshold","before":"3","after":"5"}]
create table public.product_edit_logs (
  id         bigint generated always as identity primary key,
  store_id   uuid not null,
  product_id uuid not null,
  user_id    uuid not null references public.profiles (id),
  kind       text not null
               constraint product_edit_logs_kind_check check (kind in ('edit', 'delete')),
  changes    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint product_edit_logs_product_store_fkey
    foreign key (product_id, store_id) references public.products (id, store_id)
);

create index product_edit_logs_store_created_idx   on public.product_edit_logs (store_id, created_at desc);
create index product_edit_logs_product_created_idx on public.product_edit_logs (product_id, created_at desc);

-- ログインの失敗回数。API に公開しない private スキーマに置く
create schema if not exists private;

create table private.login_failures (
  email        text primary key
                 constraint login_failures_email_lowercase check (email = lower(email)),
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);

revoke all on schema private               from public, anon, authenticated;
revoke all on table private.login_failures from public, anon, authenticated;
grant usage on schema private to service_role, supabase_auth_admin;
grant select, insert, update, delete on table private.login_failures
  to service_role, supabase_auth_admin;

-- ---------------------------------------------------------------------
-- 3. 権限の判定関数
--    security definer: store_members の RLS が自分自身を参照して
--    無限ループになるのを防ぐ
-- ---------------------------------------------------------------------
create function public.is_member(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = auth.uid()
  );
$$;

create function public.is_owner(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

create function public.can_edit_products(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_edit_products)
  );
$$;

create function public.can_create_store()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_members m
    where m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_create_store)
  );
$$;

-- 自分・同じ店舗のメンバー・自分の店舗の履歴に載っている人の名前は参照できる
create function public.can_view_profile(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_user_id = auth.uid()
    or exists (
      select 1
      from public.store_members me
      join public.store_members other on other.store_id = me.store_id
      where me.user_id = auth.uid() and other.user_id = p_user_id
    )
    or exists (
      select 1
      from public.stock_logs l
      join public.store_members me on me.store_id = l.store_id
      where me.user_id = auth.uid() and l.user_id = p_user_id
    )
    or exists (
      select 1
      from public.product_edit_logs l
      join public.store_members me on me.store_id = l.store_id
      where me.user_id = auth.uid() and l.user_id = p_user_id
    );
$$;

-- 利用者の名前は、登録したメールアドレスの @ より前（入力はさせない）
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), '名称未設定')
  );
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. RPC 関数
--    失敗はエラーコードを message で返し、画面側で日本語にする。
--    日本語の文章に必要な値は detail に JSON で添える。
--    INVALID_INPUT は空欄・負の数など、画面を通さない呼び出し向け
-- ---------------------------------------------------------------------

-- 招待コード生成（内部用）。32文字は 256 の約数なので偏りがない。0・O・1・I は使わない
create function public.new_invite_code()
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code  text;
  i       integer;
begin
  loop
    v_bytes := extensions.gen_random_bytes(16);
    v_code := '';
    for i in 0..15 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.store_invites s where s.code = v_code);
  end loop;
  return v_code;
end;
$$;

-- 店舗を作る共通処理（内部用。権限の確認は呼び出し元で行う）
create function public.insert_store(p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_name     text := btrim(coalesce(p_name, ''));
  v_store_id uuid;
  v_email    text;
begin
  if v_name = '' then
    raise exception 'INVALID_INPUT';
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;

  insert into public.stores (name, notification_email, created_by)
  values (v_name, v_email, v_uid)
  returning id into v_store_id;

  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, v_uid, 'owner');

  insert into public.store_invites (store_id, code)
  values (v_store_id, public.new_invite_code());

  update public.profiles p
     set last_store_id = v_store_id,
         onboarded_at  = coalesce(p.onboarded_at, now())
   where p.id = v_uid;

  return v_store_id;
end;
$$;

-- 新規登録の画面用: 店舗を作ったことも参加したこともない人だけ
create function public.create_first_store(p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_onboarded timestamptz;
begin
  -- 行をロックして、同時に2回呼ばれても1店舗しか作れないようにする
  select p.onboarded_at into v_onboarded
    from public.profiles p
   where p.id = auth.uid()
     for update;

  if not found or v_onboarded is not null then
    raise exception 'FORBIDDEN';
  end if;

  return public.insert_store(p_name);
end;
$$;

-- ログイン後のメニュー用: どこかの店舗の owner か、作成を許可された人だけ
create function public.create_store(p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.can_create_store() then
    raise exception 'FORBIDDEN';
  end if;

  return public.insert_store(p_name);
end;
$$;

-- 招待コードで staff として参加。「存在しない」と「失効した」は区別しない
create function public.join_store(p_code text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_code     text := upper(btrim(coalesce(p_code, '')));
  v_store_id uuid;
begin
  if v_uid is null then
    raise exception 'FORBIDDEN';
  end if;

  -- for share: 同時に再発行された場合は、その完了を待ってから照合し直す
  select s.store_id into v_store_id
    from public.store_invites s
   where s.code = v_code
     for share;

  if v_store_id is null then
    raise exception 'INVALID_INVITE';
  end if;

  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, v_uid, 'staff')
  on conflict (store_id, user_id) do nothing;

  if not found then
    raise exception using
      message = 'ALREADY_MEMBER',
      detail  = (
        select json_build_object('store_name', s.name)::text
          from public.stores s where s.id = v_store_id
      );
  end if;

  update public.profiles p
     set last_store_id = v_store_id,
         onboarded_at  = coalesce(p.onboarded_at, now())
   where p.id = v_uid;

  return v_store_id;
end;
$$;

-- 招待コードの再発行（owner のみ。古いコードはすぐ使えなくなる）
create function public.regenerate_invite(p_store_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_owner(p_store_id) then
    raise exception 'FORBIDDEN';
  end if;

  v_code := public.new_invite_code();

  update public.store_invites s
     set code = v_code, updated_at = now()
   where s.store_id = p_store_id;

  return v_code;
end;
$$;

-- SKU が使われていたら、削除済みかどうかに応じたエラーを出す（内部用）
create function public.assert_sku_available(p_store_id uuid, p_sku text, p_product_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name    text;
  v_deleted timestamptz;
begin
  select p.name, p.deleted_at into v_name, v_deleted
    from public.products p
   where p.store_id = p_store_id
     and p.sku = p_sku
     and p.id is distinct from p_product_id;

  if not found then
    return;
  end if;

  if v_deleted is not null then
    raise exception using
      message = 'SKU_TAKEN_BY_DELETED',
      detail  = json_build_object('product_name', v_name)::text;
  end if;

  raise exception 'SKU_TAKEN';
end;
$$;

-- 商品の登録と「商品登録」の在庫履歴を、1つのトランザクションで記録（通知はしない）
create function public.create_product(
  p_store_id  uuid,
  p_sku       text,
  p_name      text,
  p_stock     integer,
  p_threshold integer
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sku        text := btrim(coalesce(p_sku, ''));
  v_name       text := btrim(coalesce(p_name, ''));
  v_product_id uuid;
begin
  if not public.is_member(p_store_id) then
    raise exception 'FORBIDDEN';
  end if;
  if v_sku = '' or v_name = ''
     or p_stock is null or p_stock < 0
     or p_threshold is null or p_threshold < 0 then
    raise exception 'INVALID_INPUT';
  end if;

  perform public.assert_sku_available(p_store_id, v_sku, null);

  begin
    insert into public.products (store_id, sku, name, stock, threshold)
    values (p_store_id, v_sku, v_name, p_stock, p_threshold)
    returning id into v_product_id;
  exception when unique_violation then
    -- 同時に同じ SKU が登録された場合
    raise exception 'SKU_TAKEN';
  end;

  insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after)
  values (p_store_id, v_product_id, auth.uid(), 'initial', p_stock, p_stock);

  return v_product_id;
end;
$$;

-- 入庫・出庫
--   should_notify = true のときは、ロック中に low_stock_notified を true にしてある
--   （同時に出庫されてもメールが2通飛ばない）。送信に失敗したらサーバーが false に戻す
create function public.change_stock(p_product_id uuid, p_type text, p_qty integer)
returns table (new_stock integer, product_threshold integer, should_notify boolean)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_p      public.products%rowtype;
  v_delta  integer;
  v_after  integer;
  v_notify boolean;
begin
  -- 対象の行をロック。同じ商品への操作は1件ずつ順番に処理される
  select * into v_p
    from public.products p
   where p.id = p_product_id
     and p.deleted_at is null
     and public.is_member(p.store_id)
     for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;
  if p_type is null or p_type not in ('inbound', 'outbound') then
    raise exception 'INVALID_INPUT';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'INVALID_QTY';
  end if;

  if p_type = 'inbound' then
    if v_p.stock::bigint + p_qty > 2147483647 then
      raise exception 'INVALID_QTY';
    end if;
    v_delta := p_qty;
  else
    if v_p.stock < p_qty then
      raise exception using
        message = 'INSUFFICIENT_STOCK',
        detail  = json_build_object('stock', v_p.stock, 'requested', p_qty)::text;
    end if;
    v_delta := -p_qty;
  end if;

  v_after  := v_p.stock + v_delta;
  v_notify := v_delta < 0 and v_after < v_p.threshold and not v_p.low_stock_notified;

  update public.products p
     set stock = v_after,
         low_stock_notified = case
           when v_notify then true
           when v_after >= p.threshold then false
           else p.low_stock_notified
         end
   where p.id = v_p.id;

  insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after)
  values (v_p.store_id, v_p.id, auth.uid(), p_type, v_delta, v_after);

  return query select v_after, v_p.threshold, v_notify;
end;
$$;

-- 棚卸し。差はロックしたあとの在庫数から計算する
create function public.adjust_stock(p_product_id uuid, p_actual integer, p_memo text)
returns table (new_stock integer, product_threshold integer, should_notify boolean)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_p      public.products%rowtype;
  v_memo   text := btrim(coalesce(p_memo, ''));
  v_delta  integer;
  v_notify boolean;
begin
  select * into v_p
    from public.products p
   where p.id = p_product_id
     and p.deleted_at is null
     and public.is_member(p.store_id)
     for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;
  if p_actual is null or p_actual < 0 then
    raise exception 'INVALID_QTY';
  end if;
  if v_memo = '' then
    raise exception 'MEMO_REQUIRED';
  end if;

  v_delta := p_actual - v_p.stock;
  if v_delta = 0 then
    raise exception 'NO_DIFFERENCE';
  end if;

  v_notify := v_delta < 0 and p_actual < v_p.threshold and not v_p.low_stock_notified;

  update public.products p
     set stock = p_actual,
         low_stock_notified = case
           when v_notify then true
           when p_actual >= p.threshold then false
           else p.low_stock_notified
         end
   where p.id = v_p.id;

  insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after, memo)
  values (v_p.store_id, v_p.id, auth.uid(), 'adjustment', v_delta, p_actual, v_memo);

  return query select p_actual, v_p.threshold, v_notify;
end;
$$;

-- 削除（履歴は残る）。owner のみ。編集履歴はトリガーが記録
create function public.delete_product(p_product_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  -- 存在しない場合も権限がない場合も同じエラー（他店舗の商品の有無を漏らさない）
  perform 1
     from public.products p
    where p.id = p_product_id
      and p.deleted_at is null
      and public.is_owner(p.store_id)
      for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  update public.products p set deleted_at = now() where p.id = p_product_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. ログイン失敗のロック（サーバー専用の窓口。service_role だけが実行できる）
--    回数と分数は src/config/limits.ts の値をサーバーから渡す
-- ---------------------------------------------------------------------
-- ロック中なら解除される日時、そうでなければ NULL
create function public.get_login_lock(p_email text)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select f.locked_until
    from private.login_failures f
   where f.email = lower(btrim(p_email))
     and f.locked_until > now();
$$;

-- 失敗を1回記録する。ロックされた（されている）場合は解除される日時を返す
create function public.record_login_failure(
  p_email        text,
  p_max_failures integer,
  p_lock_minutes integer
)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_row   private.login_failures%rowtype;
  v_count integer;
  v_lock  timestamptz;
begin
  insert into private.login_failures (email) values (v_email)
  on conflict (email) do nothing;

  -- 同時に失敗しても数え漏れがないように行をロックする
  select * into v_row
    from private.login_failures f
   where f.email = v_email
     for update;

  -- ロック中は回数を増やさず、ロックも延長しない
  if v_row.locked_until > now() then
    return v_row.locked_until;
  end if;

  -- 期限切れのロックがあれば、数え直す
  v_count := case when v_row.locked_until is null then v_row.failed_count + 1 else 1 end;
  v_lock  := case when v_count >= p_max_failures
                  then now() + make_interval(mins => p_lock_minutes) end;

  update private.login_failures f
     set failed_count = v_count, locked_until = v_lock, updated_at = now()
   where f.email = v_email;

  return v_lock;
end;
$$;

-- ログインに成功したら回数を 0 に戻す
create function public.reset_login_failures(p_email text)
returns void
language sql security definer
set search_path = ''
as $$
  update private.login_failures f
     set failed_count = 0, locked_until = null, updated_at = now()
   where f.email = lower(btrim(p_email));
$$;

-- ---------------------------------------------------------------------
-- 6. トリガー
-- ---------------------------------------------------------------------
-- SKU・商品名の編集前: 前後の空白を除き、SKU の重複を調べる
--   （画面を通さない編集でも、削除済みの商品との重複かどうかを区別する）
create function public.products_check_sku()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.sku  := btrim(new.sku);
  new.name := btrim(new.name);

  if new.sku is distinct from old.sku then
    perform public.assert_sku_available(new.store_id, new.sku, new.id);
  end if;

  return new;
end;
$$;

create trigger products_check_sku
  before update of sku, name on public.products
  for each row execute function public.products_check_sku();

create function public.products_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.products_set_updated_at();

-- 編集履歴の自動記録。stock・low_stock_notified だけの変化は記録しない
create function public.products_edit_log()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_changes jsonb := '[]'::jsonb;
begin
  if new.sku is distinct from old.sku then
    v_changes := v_changes || jsonb_build_object('field', 'sku', 'before', old.sku, 'after', new.sku);
  end if;
  if new.name is distinct from old.name then
    v_changes := v_changes || jsonb_build_object('field', 'name', 'before', old.name, 'after', new.name);
  end if;
  if new.threshold is distinct from old.threshold then
    v_changes := v_changes || jsonb_build_object(
      'field', 'threshold', 'before', old.threshold::text, 'after', new.threshold::text);
  end if;

  if v_changes <> '[]'::jsonb then
    insert into public.product_edit_logs (store_id, product_id, user_id, kind, changes)
    values (new.store_id, new.id, auth.uid(), 'edit', v_changes);
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    insert into public.product_edit_logs (store_id, product_id, user_id, kind)
    values (new.store_id, new.id, auth.uid(), 'delete');
  end if;

  return new;
end;
$$;

create trigger products_edit_log
  after update on public.products
  for each row execute function public.products_edit_log();

-- 自分自身の行の変更・削除と、店舗の owner が0人になる変更を拒否
create function public.store_members_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_loses_owner boolean;
begin
  if old.user_id = auth.uid() then
    raise exception 'FORBIDDEN';
  end if;

  if tg_op = 'DELETE' then
    v_loses_owner := old.role = 'owner';
  else
    v_loses_owner := old.role = 'owner' and new.role <> 'owner';
  end if;

  if v_loses_owner then
    -- 店舗の行をロックして順番に判定する（2人の owner が同時に互いを降格しても0人にしない）
    perform 1 from public.stores s where s.id = old.store_id for no key update;

    if found and not exists (
      select 1 from public.store_members m
       where m.store_id = old.store_id and m.role = 'owner' and m.user_id <> old.user_id
    ) then
      raise exception 'FORBIDDEN';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger store_members_guard
  before update or delete on public.store_members
  for each row execute function public.store_members_guard();

-- メンバー削除時、その店舗を「前回使った店舗」にしていた人の設定を消す
create function public.store_members_after_delete()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.profiles p
     set last_store_id = null
   where p.id = old.user_id and p.last_store_id = old.store_id;
  return old;
end;
$$;

create trigger store_members_after_delete
  after delete on public.store_members
  for each row execute function public.store_members_after_delete();

-- ---------------------------------------------------------------------
-- 7. テーブル権限と RLS
--    （作り直していないテーブルの権限は 0003 のまま残っている）
-- ---------------------------------------------------------------------
revoke all on table public.stock_logs, public.product_edit_logs from anon, authenticated;
grant select on table public.stock_logs, public.product_edit_logs to authenticated;
-- 履歴は追記のみ。サーバー用の鍵にも変更・削除の権限を与えない
revoke update, delete, truncate on table public.stock_logs, public.product_edit_logs from service_role;

alter table public.stock_logs        enable row level security;
alter table public.product_edit_logs enable row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using (public.can_view_profile(id));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and (last_store_id is null or public.is_member(last_store_id))
  );

create policy stores_select on public.stores
  for select to authenticated
  using (public.is_member(id));

create policy stores_update_owner on public.stores
  for update to authenticated
  using (public.is_owner(id))
  with check (public.is_owner(id));

create policy store_members_select on public.store_members
  for select to authenticated
  using (public.is_member(store_id));

create policy store_members_update_owner on public.store_members
  for update to authenticated
  using (public.is_owner(store_id) and user_id <> auth.uid())
  with check (public.is_owner(store_id) and user_id <> auth.uid());

create policy store_members_delete_owner on public.store_members
  for delete to authenticated
  using (public.is_owner(store_id) and user_id <> auth.uid());

create policy store_invites_select_owner on public.store_invites
  for select to authenticated
  using (public.is_owner(store_id));

-- 削除済みの商品も参照できる（履歴に「商品名（削除済み）」を出すため。一覧側で絞る）
create policy products_select on public.products
  for select to authenticated
  using (public.is_member(store_id));

create policy products_update_editor on public.products
  for update to authenticated
  using (public.can_edit_products(store_id) and deleted_at is null)
  with check (public.can_edit_products(store_id));

create policy stock_logs_select on public.stock_logs
  for select to authenticated
  using (public.is_member(store_id));

create policy product_edit_logs_select on public.product_edit_logs
  for select to authenticated
  using (public.is_member(store_id));

-- ---------------------------------------------------------------------
-- 8. 関数の実行権限（いったん全部閉じてから、必要なものだけ開ける）
--    新しい関数は初期状態だと誰でも実行できるため、必ずこの revoke を行う。
--    今後のマイグレーションで関数を追加するときも同じ
-- ---------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;

-- RLS ポリシーが呼ぶ判定関数
grant execute on function public.is_member(uuid)         to authenticated;
grant execute on function public.is_owner(uuid)          to authenticated;
grant execute on function public.can_edit_products(uuid) to authenticated;
grant execute on function public.can_create_store()      to authenticated;
grant execute on function public.can_view_profile(uuid)  to authenticated;

-- 画面から呼ぶ RPC
grant execute on function public.create_first_store(text)                          to authenticated;
grant execute on function public.create_store(text)                                to authenticated;
grant execute on function public.join_store(text)                                  to authenticated;
grant execute on function public.regenerate_invite(uuid)                           to authenticated;
grant execute on function public.create_product(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.change_stock(uuid, text, integer)                 to authenticated;
grant execute on function public.adjust_stock(uuid, integer, text)                 to authenticated;
grant execute on function public.delete_product(uuid)                              to authenticated;

-- サーバー専用
grant execute on function public.get_login_lock(text)                        to service_role;
grant execute on function public.record_login_failure(text, integer, integer) to service_role;
grant execute on function public.reset_login_failures(text)                  to service_role;

-- API（PostgREST）に新しい定義を読み直させる
notify pgrst, 'reload schema';

commit;

select '0005 の適用が完了しました' as result;
