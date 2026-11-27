-- =====================================================================
-- 0006: サーバー用の鍵(service_role)に、必要な列の権限だけを与える
--   これまでのマイグレーションには service_role へのテーブル権限の付与がなく、
--   サーバーからのテーブルの読み書きが「permission denied」になっていた。
--   (ログインのロックは専用の RPC 関数を使うので、影響を受けていない)
--   0005 の実行後に、1回だけ実行する(2回実行しても結果は同じ)。
-- =====================================================================

begin;

-- 招待コードでの新規登録の事前確認(3-2)
grant select (store_id, code) on public.store_invites to service_role;

-- 通知の記録を戻す(3-19)。id は、対象の行を指定するために読む
grant select (id), update (low_stock_notified) on public.products to service_role;

-- まだ一度も通知メールを送っていないので、「通知済み」をすべて戻す
update public.products set low_stock_notified = false where low_stock_notified;

commit;

-- 確認: 下の4行が表示されれば成功
--   products       low_stock_notified  UPDATE
--   products       id                  SELECT
--   store_invites  code                SELECT
--   store_invites  store_id            SELECT
select table_name, column_name, privilege_type
  from information_schema.column_privileges
 where grantee = 'service_role'
   and table_schema = 'public'
   and table_name in ('products', 'store_invites')
   and privilege_type in ('SELECT', 'UPDATE')
 order by table_name, privilege_type desc, column_name;
