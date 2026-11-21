-- =====================================================================
-- フェーズ1 / 0001: テーブル・制約・インデックス
-- 実行順: 0001 → 0002 → 0003（→ 0004 は確認用）
-- =====================================================================

-- 招待コードの乱数生成（gen_random_bytes）に使用
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- profiles: ユーザーの表示名・前回開いた店舗
--   履歴の操作者名はここから表示する（メンバー削除後も残る）
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null default '',
  last_store_id uuid,  -- stores 作成後に外部キーを追加
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- stores: 店舗
-- ---------------------------------------------------------------------
create table public.stores (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null
                       constraint stores_name_length check (char_length(btrim(name)) between 1 and 100),
  notification_email text
                       constraint stores_notification_email_format
                       check (notification_email is null
                              or notification_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now()
);

alter table public.profiles
  add constraint profiles_last_store_id_fkey
  foreign key (last_store_id) references public.stores (id) on delete set null;

-- ---------------------------------------------------------------------
-- store_members: 店舗 × ユーザー（店舗ごとの役割と2つの許可フラグ）
-- ---------------------------------------------------------------------
create table public.store_members (
  store_id          uuid not null references public.stores (id) on delete cascade,
  user_id           uuid not null references public.profiles (id) on delete cascade,
  role              text not null default 'staff'
                      constraint store_members_role_check check (role in ('owner', 'staff')),
  can_edit_products boolean not null default false,
  can_create_store  boolean not null default false,
  created_at        timestamptz not null default now(),
  primary key (store_id, user_id)
);

create index store_members_user_id_idx on public.store_members (user_id);

-- ---------------------------------------------------------------------
-- store_invites: 招待コード（owner だけが読める。stores と分離する理由は
--   RLS が行単位で、stores に置くと staff にも見えてしまうため）
--   1店舗1コード。再発行は同じ行の code を差し替える＝旧コード即時失効
-- ---------------------------------------------------------------------
create table public.store_invites (
  store_id   uuid primary key references public.stores (id) on delete cascade,
  code       text not null unique
               constraint store_invites_code_format check (code ~ '^[A-HJ-NP-Z2-9]{16}$'),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- products: 商品マスタ
-- ---------------------------------------------------------------------
create table public.products (
  id                 uuid primary key default gen_random_uuid(),
  store_id           uuid not null references public.stores (id) on delete cascade,
  sku                text not null constraint products_sku_not_blank check (btrim(sku) <> ''),
  name               text not null constraint products_name_not_blank check (btrim(name) <> ''),
  stock              integer not null default 0
                       constraint products_stock_nonnegative check (stock >= 0),  -- マイナス在庫の物理的防止
  threshold          integer not null default 0
                       constraint products_threshold_nonnegative check (threshold >= 0),
  low_stock_notified boolean not null default false,
  deleted_at         timestamptz,  -- NULL = 有効商品（論理削除）
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- 削除済みを含めて店舗内で SKU を一意にする
  constraint products_store_sku_key unique (store_id, sku),
  -- 履歴テーブルから「商品と店舗の組」を参照するため
  constraint products_id_store_key unique (id, store_id)
);

create index products_store_deleted_sku_idx on public.products (store_id, deleted_at, sku);

-- ---------------------------------------------------------------------
-- stock_logs: 在庫変動履歴（書き込みは RPC のみ）
-- ---------------------------------------------------------------------
create table public.stock_logs (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores (id) on delete cascade,
  product_id  uuid not null,
  user_id     uuid references public.profiles (id) on delete set null,
  change_type text not null
                constraint stock_logs_change_type_check
                check (change_type in ('initial', 'inbound', 'outbound', 'adjustment')),
  quantity    integer not null,  -- 変動数量（+10, -3）
  stock_after integer not null constraint stock_logs_stock_after_nonnegative check (stock_after >= 0),
  note        text,
  created_at  timestamptz not null default now(),
  -- 商品と store_id の食い違いを DB で防ぐ
  constraint stock_logs_product_store_fkey
    foreign key (product_id, store_id) references public.products (id, store_id),
  constraint stock_logs_quantity_sign check (
       (change_type = 'initial'    and quantity >= 0)
    or (change_type = 'inbound'    and quantity > 0)
    or (change_type = 'outbound'   and quantity < 0)
    or (change_type = 'adjustment' and quantity <> 0)
  )
);

create index stock_logs_store_created_idx   on public.stock_logs (store_id, created_at desc);
create index stock_logs_product_created_idx on public.stock_logs (product_id, created_at desc);

-- ---------------------------------------------------------------------
-- product_edit_logs: 商品マスタの編集・削除履歴（書き込みはトリガーのみ）
--   changes 例: {"threshold": {"from": 3, "to": 5}}
-- ---------------------------------------------------------------------
create table public.product_edit_logs (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null,
  user_id    uuid references public.profiles (id) on delete set null,
  action     text not null constraint product_edit_logs_action_check check (action in ('edit', 'delete')),
  changes    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint product_edit_logs_product_store_fkey
    foreign key (product_id, store_id) references public.products (id, store_id)
);

create index product_edit_logs_store_created_idx   on public.product_edit_logs (store_id, created_at desc);
create index product_edit_logs_product_created_idx on public.product_edit_logs (product_id, created_at desc);
