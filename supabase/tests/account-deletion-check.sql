-- =====================================================================
-- アカウントの削除が止まるかの確認(要件定義書2章・5章「アカウントの削除」)
--   開発用の Supabase の SQL Editor に貼り付けて、まとめて実行する。
--   使い捨ての利用者・店舗・商品・履歴をこの中だけで作り、最後に ROLLBACK するので、
--   データは一切残らない(既存の利用者や店舗には触れない)。
--   失敗すると「TEST FAILED: ...」のエラーで止まる。最後に ALL TESTS PASSED が出れば合格。
--   SQL Editor は運営者(postgres)として動くので、「運営者が誤って消した」場合を確かめられる。
-- =====================================================================
begin;

-- ---------- 道具 ----------
create function pg_temp.check_true(p_ok boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_ok is not true then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: ' || p_label;
  end if;
end $$;

-- p_sql が、期待したエラー(エラーコードか SQLSTATE)で失敗し、何も変わらないことを確かめる
create function pg_temp.expect_error(p_sql text, p_expected text, p_label text)
returns void language plpgsql as $$
declare
  v_message text;
  v_state   text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_message = message_text, v_state = returned_sqlstate;
  end;
  if v_state is null then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: ' || p_label || '(削除できてしまった)';
  end if;
  if v_message <> p_expected and v_state <> p_expected then
    raise exception using errcode = 'XX999',
      message = format('TEST FAILED: %s(想定外のエラー %s %s)', p_label, v_state, v_message);
  end if;
end $$;

-- ---------- 準備 ----------
-- 店舗1: O1 だけが owner(履歴なし)
-- 店舗2: O2(owner・履歴あり)、O3(owner・履歴なし)、S(staff・在庫履歴あり)、
--        U(staff・編集履歴だけあり)、T(staff・履歴なし)
insert into auth.users (id, email) values
  ('dddddddd-0000-0000-0000-000000000001', 'del-o1@example.test'),
  ('dddddddd-0000-0000-0000-000000000002', 'del-o2@example.test'),
  ('dddddddd-0000-0000-0000-000000000003', 'del-o3@example.test'),
  ('dddddddd-0000-0000-0000-000000000004', 'del-s@example.test'),
  ('dddddddd-0000-0000-0000-000000000005', 'del-u@example.test'),
  ('dddddddd-0000-0000-0000-000000000006', 'del-t@example.test');

insert into public.stores (id, name, notification_email) values
  ('eeeeeeee-0000-0000-0000-000000000001', '削除確認店舗1', 'del-o1@example.test'),
  ('eeeeeeee-0000-0000-0000-000000000002', '削除確認店舗2', 'del-o2@example.test');

insert into public.store_members (store_id, user_id, role) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'owner'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000002', 'owner'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000003', 'owner'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000004', 'staff'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000005', 'staff'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000006', 'staff');

insert into public.products (id, store_id, sku, name, stock, threshold) values
  ('ffffffff-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 'DEL-001', '削除確認商品', 11, 3);

insert into public.stock_logs (store_id, product_id, user_id, type, delta, stock_after) values
  ('eeeeeeee-0000-0000-0000-000000000002', 'ffffffff-0000-0000-0000-000000000001',
   'dddddddd-0000-0000-0000-000000000002', 'initial', 10, 10),
  ('eeeeeeee-0000-0000-0000-000000000002', 'ffffffff-0000-0000-0000-000000000001',
   'dddddddd-0000-0000-0000-000000000004', 'inbound', 1, 11);

insert into public.product_edit_logs (store_id, product_id, user_id, kind, changes) values
  ('eeeeeeee-0000-0000-0000-000000000002', 'ffffffff-0000-0000-0000-000000000001',
   'dddddddd-0000-0000-0000-000000000005', 'edit',
   '[{"field":"threshold","before":"2","after":"3"}]');

-- ---------- 1. 店舗のただ1人の owner は、どの方法でも消せない ----------
select pg_temp.expect_error(
  $q$delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000001'$q$,
  'FORBIDDEN', 'ただ1人の owner のアカウントを削除できた');
select pg_temp.expect_error(
  $q$delete from public.profiles where id = 'dddddddd-0000-0000-0000-000000000001'$q$,
  'FORBIDDEN', 'ただ1人の owner のプロフィールを削除できた');
select pg_temp.expect_error(
  $q$delete from public.store_members
      where store_id = 'eeeeeeee-0000-0000-0000-000000000001'
        and user_id  = 'dddddddd-0000-0000-0000-000000000001'$q$,
  'FORBIDDEN', 'ただ1人の owner の所属を削除できた');
select pg_temp.expect_error(
  $q$update public.store_members set role = 'staff'
      where store_id = 'eeeeeeee-0000-0000-0000-000000000001'
        and user_id  = 'dddddddd-0000-0000-0000-000000000001'$q$,
  'FORBIDDEN', 'ただ1人の owner を staff に変えられた');
select pg_temp.check_true(
  (select count(*) = 1 from public.store_members
    where user_id = 'dddddddd-0000-0000-0000-000000000001' and role = 'owner'),
  'ただ1人の owner の所属が変わってしまった');

-- ---------- 2. 履歴がある人は消せない(23503 = 外部キー違反) ----------
select pg_temp.expect_error(
  $q$delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000004'$q$,
  '23503', '在庫履歴がある staff を削除できた');
select pg_temp.expect_error(
  $q$delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000005'$q$,
  '23503', '編集履歴だけがある staff を削除できた');
select pg_temp.expect_error(
  $q$delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000002'$q$,
  '23503', '履歴がある owner を削除できた(ほかに owner がいても)');
select pg_temp.check_true(
  (select count(*) = 3 from public.profiles
    where id in ('dddddddd-0000-0000-0000-000000000002',
                 'dddddddd-0000-0000-0000-000000000004',
                 'dddddddd-0000-0000-0000-000000000005')),
  '履歴がある人のプロフィールが消えてしまった');

-- ---------- 3. 履歴がなく、ただ1人の owner でもない人は消せる ----------
delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000006';  -- T(staff)
delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000003';  -- O3(owner、ほかに O2 がいる)
select pg_temp.check_true(
  (select count(*) = 0 from public.profiles
    where id in ('dddddddd-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000006')),
  '履歴のない人のプロフィールが残っている');
select pg_temp.check_true(
  (select count(*) = 0 from public.store_members
    where user_id in ('dddddddd-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000006')),
  '削除した人の所属が残っている');

-- 店舗・商品・ほかの人の履歴は残り、店舗2の owner も残る
select pg_temp.check_true(
  (select count(*) = 2 from public.stores where id in ('eeeeeeee-0000-0000-0000-000000000001',
                                                       'eeeeeeee-0000-0000-0000-000000000002'))
  and (select count(*) = 1 from public.products where id = 'ffffffff-0000-0000-0000-000000000001')
  and (select count(*) = 2 from public.stock_logs where product_id = 'ffffffff-0000-0000-0000-000000000001')
  and (select count(*) = 1 from public.product_edit_logs where product_id = 'ffffffff-0000-0000-0000-000000000001'),
  '店舗・商品・履歴のどれかが消えてしまった');
select pg_temp.check_true(
  (select count(*) = 1 from public.store_members
    where store_id = 'eeeeeeee-0000-0000-0000-000000000002' and role = 'owner'),
  '店舗2の owner が残っていない');

-- ---------- 4. 残った最後の owner(O2)は、もう消せない ----------
select pg_temp.expect_error(
  $q$delete from public.store_members
      where store_id = 'eeeeeeee-0000-0000-0000-000000000002'
        and user_id  = 'dddddddd-0000-0000-0000-000000000002'$q$,
  'FORBIDDEN', '最後の owner になった O2 の所属を削除できた');

select 'ALL TESTS PASSED' as result;

rollback;
