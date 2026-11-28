-- =====================================================================
-- 0007: フェーズ5(通知メール・店舗設定・メンバー管理)
--   1. 通知の判定の修正: 発注点を下げる編集のあとに改めて下回った場合も通知する
--   2. メンバー一覧を返す RPC 関数 list_store_members の追加
--      (メールアドレスは auth.users にあり、画面からは直接読めないため)
--   0006 の実行後に実行する(2回実行しても結果は同じ)。
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 通知の判定の修正(v_notify の条件だけを 0005 から変える)
--    create or replace は、関数の実行権限を引き継ぐ
-- ---------------------------------------------------------------------
create or replace function public.change_stock(p_product_id uuid, p_type text, p_qty integer)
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
  -- 未通知か、直前が発注点以上だった(発注点を編集したあと、改めて下回った)場合に通知する
  v_notify := v_delta < 0 and v_after < v_p.threshold
              and (not v_p.low_stock_notified or v_p.stock >= v_p.threshold);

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
create or replace function public.adjust_stock(p_product_id uuid, p_actual integer, p_memo text)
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

  v_notify := v_delta < 0 and p_actual < v_p.threshold
              and (not v_p.low_stock_notified or v_p.stock >= v_p.threshold);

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

-- ---------------------------------------------------------------------
-- 2. メンバー一覧(3-22)。その店舗のメンバーだけが呼べる
-- ---------------------------------------------------------------------
create or replace function public.list_store_members(p_store_id uuid)
returns table (
  user_id           uuid,
  display_name      text,
  email             text,
  role              text,
  can_edit_products boolean,
  can_create_store  boolean,
  joined_at         timestamptz
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_member(p_store_id) then
    raise exception 'FORBIDDEN';
  end if;

  return query
    select m.user_id, p.display_name, u.email::text, m.role,
           m.can_edit_products, m.can_create_store, m.joined_at
      from public.store_members m
      join public.profiles p on p.id = m.user_id
      join auth.users u      on u.id = m.user_id
     where m.store_id = p_store_id
     order by m.joined_at, m.user_id;
end;
$$;

-- 作った直後の関数は誰でも実行できるので、閉じてから必要な相手にだけ開ける
revoke all on function public.list_store_members(uuid) from public, anon, authenticated;
grant execute on function public.list_store_members(uuid) to authenticated;

-- API に新しい定義を読み直させる
notify pgrst, 'reload schema';

commit;

-- 確認: 下の3行が表示され、すべて true / false が次のとおりなら成功
--   adjust_stock        anon_can_run=false  login_user_can_run=true
--   change_stock        anon_can_run=false  login_user_can_run=true
--   list_store_members  anon_can_run=false  login_user_can_run=true
select p.proname as function_name,
       has_function_privilege('anon', p.oid, 'execute')          as anon_can_run,
       has_function_privilege('authenticated', p.oid, 'execute') as login_user_can_run
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('change_stock', 'adjust_stock', 'list_store_members')
 order by p.proname;
