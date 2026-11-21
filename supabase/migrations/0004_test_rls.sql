-- =====================================================================
-- フェーズ1 / 0004: 確認用テスト（マイグレーションではなく検証スクリプト）
--   Supabase の SQL Editor で 0001〜0003 のあとに実行する。
--   最後に ROLLBACK するので、テストデータは一切残らない。
--   失敗すると「TEST FAILED: ...」のエラーで止まる。最後まで通れば合格。
-- =====================================================================
begin;

-- ---------- 準備（postgres 権限）: ユーザー3人 ----------
-- A = 店舗Aの owner / B = 店舗Bの owner / C = 店舗Aの staff（あとで参加）
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'b@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'c@example.test');

-- ---------- 1. A が店舗A、B が店舗B を作成し、それぞれ商品を登録 ----------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('test.store_a', public.create_store('店舗A')::text, true);
select set_config('test.code_a', (select code from public.store_invites), true);
select set_config('test.prod_a', public.create_product(current_setting('test.store_a')::uuid, 'SKU-A1', '商品A1', 1, 1)::text, true);
select set_config('test.prod_a2', public.create_product(current_setting('test.store_a')::uuid, 'SKU-A2', '商品A2', 5, 2)::text, true);
reset role;

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select set_config('test.store_b', public.create_store('店舗B')::text, true);
select set_config('test.prod_b', public.create_product(current_setting('test.store_b')::uuid, 'SKU-B1', '商品B1', 3, 1)::text, true);
reset role;

-- ---------- 2. 他店舗データの遮断（A から店舗B は見えない・触れない） ----------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.stores;
  if n <> 1 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bが見えている(stores)'; end if;
  select count(*) into n from public.products where store_id = current_setting('test.store_b')::uuid;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bの商品が見えている'; end if;
  select count(*) into n from public.stock_logs where store_id = current_setting('test.store_b')::uuid;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bの履歴が見えている'; end if;

  update public.products set name = '改ざん' where id = current_setting('test.prod_b')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bの商品を更新できた'; end if;

  begin
    perform * from public.change_stock(current_setting('test.prod_b')::uuid, 'inbound', 5);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bの在庫を変更できた';
  exception when raise_exception then null;
  end;

  begin
    perform public.create_product(current_setting('test.store_b')::uuid, 'X', 'X', 1, 1);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 店舗Bに商品を登録できた';
  exception when raise_exception then null;
  end;
end $$;

-- ---------- 3. マイナス在庫の防止と直接書き込みの拒否 ----------
do $$
declare r record;
begin
  -- 在庫1に対して出庫2 → 不足エラー
  begin
    perform * from public.change_stock(current_setting('test.prod_a')::uuid, 'outbound', 2);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 在庫を超える出庫が通った';
  exception when raise_exception then null;
  end;
  if (select stock from public.products where id = current_setting('test.prod_a')::uuid) <> 1 then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 失敗した出庫で在庫が変わった';
  end if;

  -- 出庫1 → 在庫0、閾値(1)割れなので通知対象
  select * into r from public.change_stock(current_setting('test.prod_a')::uuid, 'outbound', 1);
  if r.new_stock <> 0 or not r.should_notify then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 出庫結果または通知判定が不正';
  end if;

  -- 現在庫の直接上書き・履歴の直接書き込みは拒否
  begin
    update public.products set stock = 999 where id = current_setting('test.prod_a')::uuid;
    raise exception using errcode = 'XX999', message = 'TEST FAILED: stock を直接更新できた';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.stock_logs (store_id, product_id, change_type, quantity, stock_after)
    values (current_setting('test.store_a')::uuid, current_setting('test.prod_a')::uuid, 'inbound', 1, 1);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: stock_logs に直接 INSERT できた';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.stock_logs;
    raise exception using errcode = 'XX999', message = 'TEST FAILED: stock_logs を直接 DELETE できた';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.product_edit_logs;
    raise exception using errcode = 'XX999', message = 'TEST FAILED: product_edit_logs を直接 DELETE できた';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 通知済みフラグ: サーバーが true にした想定で、入庫して閾値以上に回復したらリセットされること
reset role;
update public.products set low_stock_notified = true where id = current_setting('test.prod_a')::uuid;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform * from public.change_stock(current_setting('test.prod_a')::uuid, 'inbound', 5);
  if (select low_stock_notified from public.products where id = current_setting('test.prod_a')::uuid) then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 回復しても通知済みフラグがリセットされない';
  end if;
  -- 棚卸し調整: 理由なしは拒否、理由ありは差分(-3)で記録
  begin
    perform * from public.change_stock(current_setting('test.prod_a')::uuid, 'adjustment', 2, '');
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 理由なしの棚卸し調整が通った';
  exception when raise_exception then null;
  end;
  perform * from public.change_stock(current_setting('test.prod_a')::uuid, 'adjustment', 2, '棚卸し');
  if (select quantity from public.stock_logs
       where product_id = current_setting('test.prod_a')::uuid and change_type = 'adjustment') <> -3 then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 棚卸し調整の差分が不正';
  end if;
end $$;
reset role;

-- ---------- 4. C が招待コードで参加 → staff の権限境界 ----------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n integer; v_store uuid;
begin
  begin
    perform public.join_store('0000000000000000');
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 不正な招待コードで参加できた';
  exception when raise_exception then null;
  end;

  v_store := public.join_store(current_setting('test.code_a'));
  if v_store <> current_setting('test.store_a')::uuid then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 参加先の店舗が違う';
  end if;

  select count(*) into n from public.store_invites;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: staff が招待コードを読める'; end if;

  -- 商品削除・店舗設定変更・マスタ編集は不可
  begin
    perform public.soft_delete_product(current_setting('test.prod_a2')::uuid);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: staff が商品を削除できた';
  exception when raise_exception then null;
  end;
  update public.stores set name = '乗っ取り' where id = current_setting('test.store_a')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: staff が店舗名を変更できた'; end if;
  update public.products set name = '勝手に変更' where id = current_setting('test.prod_a2')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 許可のない staff がマスタを編集できた'; end if;
  begin
    perform public.regenerate_invite_code(current_setting('test.store_a')::uuid);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: staff が招待コードを再発行できた';
  exception when raise_exception then null;
  end;
  begin
    perform public.create_store('勝手な店舗');
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 許可のない staff が店舗を作成できた';
  exception when raise_exception then null;
  end;

  -- 登録・入出庫は許可なしで可能
  perform public.create_product(current_setting('test.store_a')::uuid, 'SKU-C1', '商品C1', 4, 1);
  perform * from public.change_stock(current_setting('test.prod_a2')::uuid, 'outbound', 1);
end $$;
reset role;

-- ---------- 5. owner が C に「商品マスタの編集」を許可 → 編集でき、履歴に残る ----------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n integer;
begin
  update public.store_members set can_edit_products = true
   where store_id = current_setting('test.store_a')::uuid
     and user_id = 'aaaaaaaa-0000-0000-0000-000000000003';
  get diagnostics n = row_count;
  if n <> 1 then raise exception using errcode = 'XX999', message = 'TEST FAILED: owner がメンバー権限を変更できない'; end if;

  -- 自分自身の降格は拒否
  begin
    update public.store_members set role = 'staff'
     where store_id = current_setting('test.store_a')::uuid
       and user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception using errcode = 'XX999', message = 'TEST FAILED: owner が自分を降格できた';
  exception when raise_exception then null;
  end;
  begin
    delete from public.store_members
     where store_id = current_setting('test.store_a')::uuid
       and user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception using errcode = 'XX999', message = 'TEST FAILED: owner が自分を削除できた';
  exception when raise_exception then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n integer;
begin
  update public.products set name = '商品A2改', threshold = 4 where id = current_setting('test.prod_a2')::uuid;
  get diagnostics n = row_count;
  if n <> 1 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 許可された staff がマスタを編集できない'; end if;

  select count(*) into n from public.product_edit_logs
   where product_id = current_setting('test.prod_a2')::uuid
     and action = 'edit'
     and changes -> 'threshold' ->> 'to' = '4'
     and changes -> 'name' ->> 'to' = '商品A2改'
     and user_id = 'aaaaaaaa-0000-0000-0000-000000000003';
  if n <> 1 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 編集履歴が記録されていない'; end if;

  -- 変更なしの保存は記録しない
  update public.products set name = '商品A2改' where id = current_setting('test.prod_a2')::uuid;
  select count(*) into n from public.product_edit_logs where product_id = current_setting('test.prod_a2')::uuid;
  if n <> 1 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 変更なしの保存が履歴に記録された'; end if;

  -- 操作者名が履歴から引ける（staff の C が自分の名前を参照できる）
  if (select count(*) from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000003') <> 1 then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 自分のプロフィールが読めない';
  end if;
end $$;
reset role;

-- ---------- 6. 論理削除・SKU 再利用禁止・履歴の保持 ----------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n integer;
begin
  perform public.soft_delete_product(current_setting('test.prod_a')::uuid);

  if exists (select 1 from public.product_edit_logs
              where product_id = current_setting('test.prod_a')::uuid and action = 'delete') is false then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 削除履歴が記録されていない';
  end if;

  -- 削除後も在庫履歴を参照できる
  select count(*) into n from public.stock_logs where product_id = current_setting('test.prod_a')::uuid;
  if n < 3 then raise exception using errcode = 'XX999', message = 'TEST FAILED: 削除後に在庫履歴が消えた'; end if;

  -- 削除済み商品の SKU は新規登録・編集のどちらでも使えない
  begin
    perform public.create_product(current_setting('test.store_a')::uuid, 'SKU-A1', '再利用', 1, 1);
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 削除済み SKU で新規登録できた';
  exception when raise_exception then
    if sqlerrm not like '%削除済み%' then
      raise exception using errcode = 'XX999', message = 'TEST FAILED: 削除済み SKU のエラー文言が不正: ' || sqlerrm;
    end if;
  end;
  begin
    update public.products set sku = 'SKU-A1' where id = current_setting('test.prod_a2')::uuid;
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 削除済み SKU へ編集できた';
  exception when raise_exception then
    if sqlerrm not like '%削除済み%' then
      raise exception using errcode = 'XX999', message = 'TEST FAILED: 編集時のエラー文言が不正: ' || sqlerrm;
    end if;
  end;
end $$;

-- ---------- 7. 招待コードの再発行で旧コードが即時失効 ----------
do $$
declare v_new text;
begin
  v_new := public.regenerate_invite_code(current_setting('test.store_a')::uuid);
  if v_new = current_setting('test.code_a') or v_new !~ '^[A-HJ-NP-Z2-9]{16}$' then
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 再発行コードが不正';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  begin
    perform public.join_store(current_setting('test.code_a'));
    raise exception using errcode = 'XX999', message = 'TEST FAILED: 旧コードで参加できた';
  exception when raise_exception then null;
  end;
end $$;
reset role;

-- ---------- 8. 未ログイン(anon)は何も見えない ----------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  begin
    perform count(*) from public.products;
    raise exception using errcode = 'XX999', message = 'TEST FAILED: anon が products を読める';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'ALL TESTS PASSED' as result;

rollback;
