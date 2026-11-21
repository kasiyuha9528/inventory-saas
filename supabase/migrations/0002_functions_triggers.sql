-- =====================================================================
-- フェーズ1 / 0002: 権限判定ヘルパー・RPC 関数・トリガー
--   RPC 関数 = DB 内に置いた「決まった手順の窓口」。
--   security definer で動かし、権限チェックは関数内で自分で行う。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 権限判定ヘルパー（RLS ポリシーからも使う）
--   security definer にするのは、store_members を読む際に RLS が
--   再帰してしまうのを避けるため
-- ---------------------------------------------------------------------
create or replace function public.is_store_member(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.store_members
    where store_id = p_store_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_store_owner(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.store_members
    where store_id = p_store_id and user_id = auth.uid() and role = 'owner'
  );
$$;

-- 商品マスタを編集できる人（owner、または can_edit_products = true）
create or replace function public.can_edit_products_in(p_store_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.store_members
    where store_id = p_store_id and user_id = auth.uid()
      and (role = 'owner' or can_edit_products)
  );
$$;

-- 他人のプロフィール（表示名）を見てよいか
--   ・自分自身
--   ・同じ店舗のメンバー
--   ・自分が所属する店舗の履歴に操作者として載っている人
--     （メンバー削除後も過去の履歴の操作者名を表示し続けるため）
create or replace function public.can_view_profile(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = public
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

-- ---------------------------------------------------------------------
-- 新規ユーザー作成時に profiles を自動作成
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      '名称未設定'
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 招待コード生成（内部用。アルファベット32文字 = 256 の約数なので偏りなし）
--   0・O・1・I は使わない
-- ---------------------------------------------------------------------
create or replace function public.new_invite_code()
returns text
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code  text;
  i       integer;
begin
  loop
    v_bytes := gen_random_bytes(16);
    v_code := '';
    for i in 0..15 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.store_invites where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 店舗の作成
--   初めての人（所属ゼロ）は誰でも可。以降は「いずれかの店舗の owner」
--   または「can_create_store = true の所属がある人」のみ
-- ---------------------------------------------------------------------
create or replace function public.create_store(p_name text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_name     text := btrim(coalesce(p_name, ''));
  v_store_id uuid;
  v_email    text;
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;
  if v_name = '' or char_length(v_name) > 100 then
    raise exception '店舗名は1〜100文字で入力してください';
  end if;

  if exists (select 1 from public.store_members where user_id = v_uid)
     and not exists (
       select 1 from public.store_members
       where user_id = v_uid and (role = 'owner' or can_create_store)
     )
  then
    raise exception '店舗を作成する権限がありません。管理者に依頼してください';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into public.stores (name, notification_email, created_by)
  values (v_name, v_email, v_uid)
  returning id into v_store_id;

  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, v_uid, 'owner');

  insert into public.store_invites (store_id, code)
  values (v_store_id, public.new_invite_code());

  update public.profiles set last_store_id = v_store_id where id = v_uid;

  return v_store_id;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 招待コードで店舗に staff として参加
--   「存在しない」と「失効した」は区別しない（推測対策）
-- ---------------------------------------------------------------------
create or replace function public.join_store(p_code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_code     text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_store_id uuid;
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;

  select store_id into v_store_id from public.store_invites where code = v_code;
  if v_store_id is null then
    raise exception '招待コードが正しくないか、無効です';
  end if;

  -- すでに所属している場合は役割を変えずにその店舗を返す
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, v_uid, 'staff')
  on conflict (store_id, user_id) do nothing;

  update public.profiles set last_store_id = v_store_id where id = v_uid;

  return v_store_id;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 招待コードの再発行（owner のみ。旧コードは即時失効）
-- ---------------------------------------------------------------------
create or replace function public.regenerate_invite_code(p_store_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if not public.is_store_owner(p_store_id) then
    raise exception 'この操作を行う権限がありません';
  end if;

  v_code := public.new_invite_code();

  update public.store_invites
     set code = v_code, updated_at = now()
   where store_id = p_store_id;

  return v_code;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 商品の新規登録（初期在庫の stock_logs 記録を同一トランザクションで）
--   全スタッフが実行可。登録時はアラートメールを送らない
-- ---------------------------------------------------------------------
create or replace function public.create_product(
  p_store_id  uuid,
  p_sku       text,
  p_name      text,
  p_stock     integer,
  p_threshold integer
)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid        uuid := auth.uid();
  v_sku        text := btrim(coalesce(p_sku, ''));
  v_name       text := btrim(coalesce(p_name, ''));
  v_product_id uuid;
  v_deleted    timestamptz;
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;
  if not public.is_store_member(p_store_id) then
    raise exception 'この操作を行う権限がありません';
  end if;
  if v_sku = '' then raise exception 'SKUコードを入力してください'; end if;
  if v_name = '' then raise exception '商品名を入力してください'; end if;
  if p_stock is null or p_stock < 0 then
    raise exception '初期在庫数は0以上の整数で入力してください';
  end if;
  if p_threshold is null or p_threshold < 0 then
    raise exception '発注点は0以上の整数で入力してください';
  end if;

  -- SKU 重複（削除済みを含む）を分かりやすいメッセージで返す
  select deleted_at into v_deleted
    from public.products
   where store_id = p_store_id and sku = v_sku;
  if found then
    if v_deleted is not null then
      raise exception 'このSKUは削除済みの商品で使われているため登録できません';
    end if;
    raise exception 'このSKUは既に使われています';
  end if;

  begin
    insert into public.products (store_id, sku, name, stock, threshold, created_by)
    values (p_store_id, v_sku, v_name, p_stock, p_threshold, v_uid)
    returning id into v_product_id;
  exception when unique_violation then
    -- 同時登録の競合時
    raise exception 'このSKUは既に使われています';
  end;

  insert into public.stock_logs (store_id, product_id, user_id, change_type, quantity, stock_after, note)
  values (p_store_id, v_product_id, v_uid, 'initial', p_stock, p_stock, null);

  return v_product_id;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 在庫の増減（入庫 / 出庫 / 棚卸し調整）
--   p_type = 'inbound'    : p_amount = 入庫数量（1以上）
--            'outbound'   : p_amount = 出庫数量（1以上）
--            'adjustment' : p_amount = 実在庫数（0以上）。p_note 必須
--   対象行を FOR UPDATE でロックし、在庫更新と stock_logs 記録を同一トランザクションで実行。
--   戻り値 should_notify = 閾値割れ通知を送るべきか（Resend 送信はアプリ側。フェーズ5）
-- ---------------------------------------------------------------------
create or replace function public.change_stock(
  p_product_id uuid,
  p_type       text,
  p_amount     integer,
  p_note       text default null
)
returns table (new_stock integer, product_threshold integer, should_notify boolean)
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_p     public.products%rowtype;
  v_delta integer;
  v_after integer;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;
  if p_type is null or p_type not in ('inbound', 'outbound', 'adjustment') then
    raise exception '操作区分が正しくありません';
  end if;
  if p_amount is null then
    raise exception '数量を入力してください';
  end if;

  -- 排他ロック: 同時に最後の1個を出庫しようとしても、後続はここで待たされる
  select * into v_p
    from public.products p
   where p.id = p_product_id
     and p.deleted_at is null
     and public.is_store_member(p.store_id)
   for update;

  if not found then
    raise exception '商品が見つかりません';
  end if;

  if p_type = 'inbound' then
    if p_amount <= 0 then raise exception '入庫数量は1以上の整数で入力してください'; end if;
    if v_p.stock::bigint + p_amount > 2147483647 then raise exception '在庫数の上限を超えます'; end if;
    v_delta := p_amount;

  elsif p_type = 'outbound' then
    if p_amount <= 0 then raise exception '出庫数量は1以上の整数で入力してください'; end if;
    if v_p.stock < p_amount then
      raise exception '在庫が不足しています（現在庫: %）', v_p.stock;
    end if;
    v_delta := -p_amount;

  else -- adjustment
    if p_amount < 0 then raise exception '実在庫数は0以上の整数で入力してください'; end if;
    if v_note is null then raise exception '調整理由を入力してください'; end if;
    v_delta := p_amount - v_p.stock;
    if v_delta = 0 then raise exception '現在庫と同じため、調整は不要です'; end if;
  end if;

  v_after := v_p.stock + v_delta;

  -- 閾値以上に回復したら通知済みフラグをリセット
  update public.products p
     set stock = v_after,
         low_stock_notified = case when v_after >= p.threshold then false else p.low_stock_notified end
   where p.id = v_p.id;

  insert into public.stock_logs (store_id, product_id, user_id, change_type, quantity, stock_after, note)
  values (v_p.store_id, v_p.id, v_uid, p_type, v_delta, v_after, v_note);

  return query
    select v_after,
           v_p.threshold,
           (v_delta < 0 and v_after < v_p.threshold and not v_p.low_stock_notified);
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 商品の論理削除（owner のみ）。編集履歴はトリガーが記録
-- ---------------------------------------------------------------------
create or replace function public.soft_delete_product(p_product_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_store_id uuid;
begin
  select p.store_id into v_store_id
    from public.products p
   where p.id = p_product_id and p.deleted_at is null
   for update;

  -- 存在しない場合も権限がない場合も同じメッセージ（他店舗の商品の存在を漏らさない）
  if v_store_id is null or not public.is_store_owner(v_store_id) then
    raise exception '商品が見つからないか、削除する権限がありません';
  end if;

  update public.products set deleted_at = now() where id = p_product_id;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: 通知済みフラグの更新（サーバー専用。service_role のみ実行可）
--   Resend の送信成功後に true、失敗時は何もしない（フェーズ5）
-- ---------------------------------------------------------------------
create or replace function public.mark_low_stock_notified(p_product_id uuid)
returns void
language sql security definer
set search_path = public
as $$
  update public.products set low_stock_notified = true where id = p_product_id;
$$;

-- ---------------------------------------------------------------------
-- トリガー: products 更新前（SKU 重複の分かりやすいエラー・更新日時）
--   画面を通らない直接更新でも日本語メッセージになる
-- ---------------------------------------------------------------------
create or replace function public.products_before_update()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  new.sku  := btrim(new.sku);
  new.name := btrim(new.name);

  if new.sku is distinct from old.sku then
    if exists (
      select 1 from public.products p
      where p.store_id = new.store_id and p.sku = new.sku and p.id <> new.id and p.deleted_at is not null
    ) then
      raise exception 'このSKUは削除済みの商品で使われているため保存できません';
    end if;
    if exists (
      select 1 from public.products p
      where p.store_id = new.store_id and p.sku = new.sku and p.id <> new.id
    ) then
      raise exception 'このSKUは既に使われています';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger products_before_update
  before update on public.products
  for each row execute function public.products_before_update();

-- ---------------------------------------------------------------------
-- トリガー: products 更新後（編集履歴・削除履歴の自動記録）
--   sku / name / threshold の変化と論理削除だけを記録。
--   stock・low_stock_notified だけの変化、変更なしの保存は記録しない
-- ---------------------------------------------------------------------
create or replace function public.log_product_edit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_changes jsonb := '{}'::jsonb;
begin
  if new.sku is distinct from old.sku then
    v_changes := v_changes || jsonb_build_object('sku', jsonb_build_object('from', old.sku, 'to', new.sku));
  end if;
  if new.name is distinct from old.name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  if new.threshold is distinct from old.threshold then
    v_changes := v_changes || jsonb_build_object('threshold', jsonb_build_object('from', old.threshold, 'to', new.threshold));
  end if;

  if v_changes <> '{}'::jsonb then
    insert into public.product_edit_logs (store_id, product_id, user_id, action, changes)
    values (new.store_id, new.id, auth.uid(), 'edit', v_changes);
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    insert into public.product_edit_logs (store_id, product_id, user_id, action, changes)
    values (
      new.store_id, new.id, auth.uid(), 'delete',
      jsonb_build_object('deleted_at', jsonb_build_object('from', null, 'to', new.deleted_at))
    );
  end if;

  return new;
end;
$$;

create trigger log_product_edit
  after update on public.products
  for each row execute function public.log_product_edit();

-- ---------------------------------------------------------------------
-- トリガー: store_members（管理者自身の降格・削除を DB 層で拒否）
-- ---------------------------------------------------------------------
create or replace function public.store_members_guard()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.user_id = auth.uid() and old.role = 'owner' then
      raise exception '管理者自身を削除することはできません';
    end if;
    return old;
  end if;

  if old.user_id = auth.uid() and old.role = 'owner' and new.role <> 'owner' then
    raise exception '管理者自身を降格することはできません';
  end if;
  return new;
end;
$$;

create trigger store_members_guard
  before update or delete on public.store_members
  for each row execute function public.store_members_guard();

-- メンバー削除時、その店舗を「前回の店舗」にしていた人の設定をクリア
create or replace function public.store_members_after_delete()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  update public.profiles
     set last_store_id = null
   where id = old.user_id and last_store_id = old.store_id;
  return old;
end;
$$;

create trigger store_members_after_delete
  after delete on public.store_members
  for each row execute function public.store_members_after_delete();
