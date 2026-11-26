-- =====================================================================
-- フェーズ1 / 0004: 確認用テスト（マイグレーションではなく検証スクリプト）
--   Supabase の SQL Editor で 0001〜0003 と 0005 のあとに実行する。
--   最後に ROLLBACK するので、テストデータは一切残らない。
--   失敗すると「TEST FAILED: ...」などのエラーで止まる。
--   最後に ALL TESTS PASSED が出れば合格。
-- =====================================================================
begin;

-- ---------- 道具 ----------
-- 条件が成り立たなければ止める
create function pg_temp.check_true(p_ok boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_ok is not true then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: ' || p_label;
  end if;
end $$;

-- p_sql が、期待したエラーで失敗することを確かめる
--   p_expected: エラーコード（FORBIDDEN など）か、SQLSTATE（42501 = 権限なし, 23514 = CHECK違反）
--   戻り値はエラーの detail
create function pg_temp.expect_error(p_sql text, p_expected text, p_label text)
returns text language plpgsql as $$
declare
  v_message text;
  v_state   text;
  v_detail  text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics
      v_message = message_text,
      v_state   = returned_sqlstate,
      v_detail  = pg_exception_detail;
  end;
  if v_state is null then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: ' || p_label || '（成功してしまった）';
  end if;
  if v_message <> p_expected and v_state <> p_expected then
    raise exception using errcode = 'XX999',
      message = format('TEST FAILED: %s（想定外のエラー %s %s）', p_label, v_state, v_message);
  end if;
  return v_detail;
end $$;

-- p_sql を実行して、変わった行数を返す
create function pg_temp.affected(p_sql text)
returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

-- 指定した利用者としてログインした状態にする（このあと set local role authenticated）
create function pg_temp.login_as(p_user_id text)
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
$$;

-- ---------- 準備: 利用者3人 ----------
-- A = 店舗Aの owner / B = 店舗Bの owner / C = 店舗Aの staff（あとで参加）
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'test-a@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'test-b@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'test-c@example.test');

select pg_temp.check_true(
  (select display_name = 'test-a' and onboarded_at is null
     from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '利用者の名前がメールの @ より前になっていない');

-- ---------- 1. 最初の店舗作成と商品登録 ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.expect_error($q$select public.create_store('店舗A')$q$,
  'FORBIDDEN', '所属がない人が create_store で店舗を作れた');
select set_config('test.store_a', public.create_first_store('店舗A')::text, true);
select pg_temp.expect_error($q$select public.create_first_store('2つ目')$q$,
  'FORBIDDEN', 'create_first_store を2回使えた');
select set_config('test.code_a', (select code from public.store_invites), true);
select set_config('test.prod_a',  public.create_product(current_setting('test.store_a')::uuid, 'SKU-A1', '商品A1', 1, 1)::text, true);
select set_config('test.prod_a2', public.create_product(current_setting('test.store_a')::uuid, 'SKU-A2', '商品A2', 5, 2)::text, true);
reset role;

select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('test.store_b', public.create_first_store('店舗B')::text, true);
select set_config('test.prod_b',  public.create_product(current_setting('test.store_b')::uuid, 'SKU-B1', '商品B1', 3, 1)::text, true);
reset role;

-- ---------- 2. 他店舗のデータは見えない・触れない（受け入れ5） ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000001');
set local role authenticated;
do $$
declare
  v_b      text := current_setting('test.store_b');
  v_prod_b text := current_setting('test.prod_b');
begin
  perform pg_temp.check_true((select count(*) = 1 from public.stores), '店舗Bが見えている');
  perform pg_temp.check_true((select count(*) = 0 from public.products where store_id = v_b::uuid), '店舗Bの商品が見えている');
  perform pg_temp.check_true((select count(*) = 0 from public.stock_logs where store_id = v_b::uuid), '店舗Bの在庫履歴が見えている');
  perform pg_temp.check_true((select count(*) = 0 from public.store_members where store_id = v_b::uuid), '店舗Bのメンバーが見えている');
  perform pg_temp.check_true(
    pg_temp.affected(format($q$update public.products set name = '改ざん' where id = %L$q$, v_prod_b)) = 0,
    '店舗Bの商品を更新できた');
  perform pg_temp.expect_error(format($q$select public.change_stock(%L, 'inbound', 5)$q$, v_prod_b),
    'FORBIDDEN', '店舗Bの在庫を変更できた');
  perform pg_temp.expect_error(format($q$select public.create_product(%L, 'X', 'X', 1, 1)$q$, v_b),
    'FORBIDDEN', '店舗Bに商品を登録できた');
end $$;

-- ---------- 3. 在庫は0未満にならない・直接書き込みは拒否・通知の判定 ----------
do $$
declare
  v_prod   text := current_setting('test.prod_a');
  v_store  text := current_setting('test.store_a');
  v_detail text;
  r        record;
begin
  v_detail := pg_temp.expect_error(format($q$select public.change_stock(%L, 'outbound', 2)$q$, v_prod),
    'INSUFFICIENT_STOCK', '在庫を超える出庫が通った');
  perform pg_temp.check_true(
    v_detail::jsonb ->> 'stock' = '1' and v_detail::jsonb ->> 'requested' = '2', '在庫不足の detail が不正');
  perform pg_temp.check_true((select stock = 1 from public.products where id = v_prod::uuid), '失敗した出庫で在庫が変わった');
  perform pg_temp.expect_error(format($q$select public.change_stock(%L, 'outbound', 0)$q$, v_prod),
    'INVALID_QTY', '数量0の出庫が通った');

  -- 出庫して発注点(1)を下回る → 通知対象。フラグは RPC の中で true になる
  select * into r from public.change_stock(v_prod::uuid, 'outbound', 1);
  perform pg_temp.check_true(r.new_stock = 0 and r.should_notify, '出庫結果か通知の判定が不正');
  perform pg_temp.check_true((select low_stock_notified from public.products where id = v_prod::uuid), '通知済みになっていない');

  -- 発注点以上に戻ると解除
  select * into r from public.change_stock(v_prod::uuid, 'inbound', 5);
  perform pg_temp.check_true(not r.should_notify, '入庫で通知対象になった');
  perform pg_temp.check_true((select not low_stock_notified from public.products where id = v_prod::uuid), '通知済みが解除されない');

  -- 棚卸し
  perform pg_temp.expect_error(format($q$select public.adjust_stock(%L, 2, '')$q$, v_prod),
    'MEMO_REQUIRED', '理由なしの棚卸しが通った');
  perform pg_temp.expect_error(format($q$select public.adjust_stock(%L, 5, '確認')$q$, v_prod),
    'NO_DIFFERENCE', '差がない棚卸しが通った');
  perform public.adjust_stock(v_prod::uuid, 2, '棚卸し');
  perform pg_temp.check_true(
    (select delta = -3 and stock_after = 2 from public.stock_logs
      where product_id = v_prod::uuid and type = 'adjustment'),
    '棚卸しの差が不正');

  -- 直接の書き込みは権限エラー
  perform pg_temp.expect_error(format($q$update public.products set stock = 999 where id = %L$q$, v_prod),
    '42501', '在庫数を直接更新できた');
  perform pg_temp.expect_error(format($q$update public.products set low_stock_notified = true where id = %L$q$, v_prod),
    '42501', '通知済みフラグを直接更新できた');
  perform pg_temp.expect_error(
    format($q$insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after)
              values (%L, %L, auth.uid(), 'inbound', 1, 1)$q$, v_store, v_prod),
    '42501', '在庫履歴に直接追加できた');
  perform pg_temp.expect_error($q$update public.stock_logs set delta = 100$q$, '42501', '在庫履歴を変更できた');
  perform pg_temp.expect_error($q$delete from public.stock_logs$q$, '42501', '在庫履歴を削除できた');
  perform pg_temp.expect_error($q$delete from public.product_edit_logs$q$, '42501', '編集履歴を削除できた');

  -- ログイン失敗の記録と窓口は、利用者からは使えない
  perform pg_temp.expect_error($q$select * from private.login_failures$q$, '42501', 'ログイン失敗の記録が読めた');
  perform pg_temp.expect_error($q$select public.reset_login_failures('test-a@example.test')$q$,
    '42501', '利用者がロックを解除できた');
  perform pg_temp.expect_error($q$select public.insert_store('抜け道')$q$, '42501', '内部用の関数を実行できた');
end $$;
reset role;

-- 理由が NULL の棚卸しは、DB の CHECK でも保存できない
select pg_temp.expect_error(
  format($q$insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after)
            values (%L, %L, 'aaaaaaaa-0000-0000-0000-000000000001', 'adjustment', 1, 1)$q$,
         current_setting('test.store_a'), current_setting('test.prod_a')),
  '23514', '理由が NULL の棚卸し履歴を保存できた');

-- ---------- 4. 招待コードで参加 → staff の権限の境目（受け入れ1・7・10） ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare
  v_store  text := current_setting('test.store_a');
  v_prod2  text := current_setting('test.prod_a2');
  v_detail text;
begin
  perform pg_temp.expect_error($q$select public.join_store('0000000000000000')$q$,
    'INVALID_INVITE', '不正な招待コードで参加できた');

  perform pg_temp.check_true(
    public.join_store(lower(current_setting('test.code_a'))) = v_store::uuid, '小文字の招待コードで参加できない');
  perform pg_temp.check_true(
    (select onboarded_at is not null from public.profiles where id = auth.uid()), '参加しても onboarded_at が空');
  v_detail := pg_temp.expect_error(
    format($q$select public.join_store(%L)$q$, current_setting('test.code_a')),
    'ALREADY_MEMBER', '同じ店舗に2回参加できた');
  perform pg_temp.check_true(v_detail::jsonb ->> 'store_name' = '店舗A', 'ALREADY_MEMBER の detail が不正');

  perform pg_temp.check_true((select count(*) = 0 from public.store_invites), 'staff が招待コードを読める');
  perform pg_temp.expect_error(format($q$select public.delete_product(%L)$q$, v_prod2),
    'FORBIDDEN', 'staff が商品を削除できた');
  perform pg_temp.check_true(
    pg_temp.affected(format($q$update public.stores set name = '乗っ取り' where id = %L$q$, v_store)) = 0,
    'staff が店舗名を変更できた');
  perform pg_temp.check_true(
    pg_temp.affected(format($q$update public.products set name = '勝手に変更' where id = %L$q$, v_prod2)) = 0,
    '許可のない staff が商品を編集できた');
  perform pg_temp.check_true(
    pg_temp.affected($q$update public.store_members set role = 'owner' where user_id = auth.uid()$q$) = 0,
    'staff が自分を owner にできた');
  perform pg_temp.expect_error(format($q$select public.regenerate_invite(%L)$q$, v_store),
    'FORBIDDEN', 'staff が招待コードを再発行できた');
  perform pg_temp.expect_error($q$select public.create_store('勝手な店舗')$q$,
    'FORBIDDEN', '許可のない staff が店舗を作れた');
  perform pg_temp.expect_error($q$select public.create_first_store('勝手な店舗')$q$,
    'FORBIDDEN', '参加済みの人が create_first_store を使えた');

  -- 商品の登録と入出庫は、許可がなくてもできる
  perform public.create_product(v_store::uuid, 'SKU-C1', '商品C1', 4, 1);
  perform public.change_stock(v_prod2::uuid, 'outbound', 1);
end $$;
reset role;

-- ---------- 5. owner が許可を与える・自分の行は変えられない ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000001');
set local role authenticated;
do $$
begin
  perform pg_temp.check_true(
    pg_temp.affected(format(
      $q$update public.store_members set can_edit_products = true, can_create_store = true
          where store_id = %L and user_id = 'aaaaaaaa-0000-0000-0000-000000000003'$q$,
      current_setting('test.store_a'))) = 1,
    'owner がメンバーの許可を変更できない');
  perform pg_temp.check_true(
    pg_temp.affected($q$update public.store_members set role = 'staff' where user_id = auth.uid()$q$) = 0,
    'owner が自分を降格できた');
  perform pg_temp.check_true(
    pg_temp.affected($q$delete from public.store_members where user_id = auth.uid()$q$) = 0,
    'owner が自分を削除できた');
end $$;
reset role;

-- RLS を通らない場合でも、owner が0人になる変更はトリガーが拒否する
select set_config('request.jwt.claims', '{}', true);
select pg_temp.expect_error(
  format($q$delete from public.store_members where store_id = %L and role = 'owner'$q$,
         current_setting('test.store_a')),
  'FORBIDDEN', 'owner が0人になる削除ができた');

-- ---------- 6. 編集履歴（受け入れ8） ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare v_prod2 text := current_setting('test.prod_a2');
begin
  perform pg_temp.check_true(
    pg_temp.affected(format($q$update public.products set name = '商品A2改', threshold = 4 where id = %L$q$, v_prod2)) = 1,
    '許可された staff が商品を編集できない');
  perform pg_temp.check_true(
    (select count(*) = 1 from public.product_edit_logs
      where product_id = v_prod2::uuid and kind = 'edit' and user_id = auth.uid()
        and changes @> '[{"field":"name","before":"商品A2","after":"商品A2改"},
                         {"field":"threshold","before":"2","after":"4"}]'::jsonb),
    '編集履歴が正しく記録されていない');

  -- 変更なしの保存は記録しない
  perform pg_temp.affected(format($q$update public.products set name = '商品A2改' where id = %L$q$, v_prod2));
  perform pg_temp.check_true(
    (select count(*) = 1 from public.product_edit_logs where product_id = v_prod2::uuid),
    '変更なしの保存が記録された');

  -- 許可された staff は、新しい店舗を作れる
  perform public.create_store('Cの店舗');
end $$;
reset role;

-- ---------- 7. 削除（履歴は残る）と SKU の再利用禁止（受け入れ2・11） ----------
select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000001');
set local role authenticated;
do $$
declare
  v_store  text := current_setting('test.store_a');
  v_prod   text := current_setting('test.prod_a');
  v_prod2  text := current_setting('test.prod_a2');
  v_detail text;
begin
  perform public.delete_product(v_prod::uuid);
  perform pg_temp.check_true(
    (select count(*) = 1 from public.product_edit_logs
      where product_id = v_prod::uuid and kind = 'delete' and changes = '[]'::jsonb),
    '削除の履歴が記録されていない');
  perform pg_temp.check_true(
    (select count(*) = 4 from public.stock_logs where product_id = v_prod::uuid),
    '削除後の在庫履歴の件数が不正');
  perform pg_temp.expect_error(format($q$select public.change_stock(%L, 'inbound', 1)$q$, v_prod),
    'FORBIDDEN', '削除済みの商品に入庫できた');

  v_detail := pg_temp.expect_error(format($q$select public.create_product(%L, 'SKU-A1', '再利用', 1, 1)$q$, v_store),
    'SKU_TAKEN_BY_DELETED', '削除済みの SKU で登録できた');
  perform pg_temp.check_true(v_detail::jsonb ->> 'product_name' = '商品A1', '削除済みの商品名が detail にない');
  perform pg_temp.expect_error(format($q$update public.products set sku = 'SKU-A1' where id = %L$q$, v_prod2),
    'SKU_TAKEN_BY_DELETED', '削除済みの SKU に編集できた');
  perform pg_temp.expect_error(format($q$update public.products set sku = 'SKU-C1' where id = %L$q$, v_prod2),
    'SKU_TAKEN', '使用中の SKU に編集できた');
  perform pg_temp.expect_error(format($q$select public.create_product(%L, 'SKU-C1', '重複', 1, 1)$q$, v_store),
    'SKU_TAKEN', '使用中の SKU で登録できた');
end $$;

-- ---------- 8. 招待コードの再発行と、すべての店舗から外された人 ----------
select set_config('test.code_a_new', public.regenerate_invite(current_setting('test.store_a')::uuid), true);
select pg_temp.check_true(
  current_setting('test.code_a_new') <> current_setting('test.code_a')
  and current_setting('test.code_a_new') ~ '^[A-HJ-NP-Z2-9]{16}$',
  '再発行したコードが不正');
select pg_temp.check_true(
  pg_temp.affected(format(
    $q$delete from public.store_members
        where store_id = %L and user_id = 'aaaaaaaa-0000-0000-0000-000000000003'$q$,
    current_setting('test.store_a'))) = 1,
  'owner がメンバーを削除できない');
-- 外した人の名前は、履歴のために引き続き参照できる
select pg_temp.check_true(
  (select count(*) = 1 from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '外した人の名前が参照できない');
reset role;

-- C は自分の店舗（Cの店舗）も外された状態にする（唯一の owner なので、検証用にトリガーを一時停止）
alter table public.store_members disable trigger store_members_guard;
delete from public.store_members where user_id = 'aaaaaaaa-0000-0000-0000-000000000003';
alter table public.store_members enable trigger store_members_guard;

select pg_temp.login_as('aaaaaaaa-0000-0000-0000-000000000003');
set local role authenticated;
do $$
begin
  perform pg_temp.expect_error($q$select public.create_store('作れない')$q$,
    'FORBIDDEN', 'すべての店舗から外された人が店舗を作れた');
  perform pg_temp.expect_error($q$select public.create_first_store('作れない')$q$,
    'FORBIDDEN', 'すべての店舗から外された人が create_first_store を使えた');
  perform pg_temp.expect_error(format($q$select public.join_store(%L)$q$, current_setting('test.code_a')),
    'INVALID_INVITE', '古いコードで参加できた');
  perform public.join_store(current_setting('test.code_a_new'));
end $$;
reset role;

-- ---------- 9. ログイン失敗のロック（サーバーとして実行） ----------
set local role service_role;
do $$
declare
  v_mail text := 'Test-Lock@example.test';
  i      integer;
begin
  for i in 1..4 loop
    perform pg_temp.check_true(public.record_login_failure(v_mail, 5, 15) is null, '5回未満でロックされた');
  end loop;
  perform pg_temp.check_true(public.record_login_failure(v_mail, 5, 15) is not null, '5回目でロックされない');
  perform pg_temp.check_true(public.get_login_lock(lower(v_mail)) is not null, 'ロック中と判定されない');
  perform public.reset_login_failures(v_mail);
  perform pg_temp.check_true(public.get_login_lock(v_mail) is null, 'ロックが解除されない');
end $$;
reset role;

-- ---------- 10. 未ログイン(anon)は何も使えない ----------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.expect_error($q$select count(*) from public.products$q$, '42501', 'anon が商品を読めた');
select pg_temp.expect_error($q$select public.join_store('0000000000000000')$q$, '42501', 'anon が RPC を実行できた');
select pg_temp.expect_error($q$select public.get_login_lock('a@example.test')$q$, '42501', 'anon がロックの窓口を使えた');
reset role;

select 'ALL TESTS PASSED' as result;

rollback;
