-- =====================================================================
-- フェーズ1 / 0003: RLS・権限（GRANT）設定
--   方針:
--     ・全テーブルで RLS を有効化（所属店舗以外は DB 層で遮断）
--     ・anon（未ログイン）には何も与えない
--     ・履歴テーブルと招待コードは、画面・API からの書き込みを全拒否
--       （書き込みは RPC / トリガーのみ）
--     ・RLS は「行」しか制御できないため、更新できる「列」は GRANT で絞る
--       （例: products の stock は API から直接更新できない）
-- =====================================================================

-- ---------- いったん全部閉じてから、必要なものだけ開ける ----------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- 今後このスキーマに作るテーブル・関数が自動で開放されないようにする
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

-- ---------- RLS 有効化 ----------
alter table public.profiles          enable row level security;
alter table public.stores            enable row level security;
alter table public.store_members     enable row level security;
alter table public.store_invites     enable row level security;
alter table public.products          enable row level security;
alter table public.stock_logs        enable row level security;
alter table public.product_edit_logs enable row level security;

-- ---------- テーブル権限（列単位の UPDATE） ----------
grant select on public.profiles, public.stores, public.store_members, public.store_invites,
                public.products, public.stock_logs, public.product_edit_logs
  to authenticated;

grant update (display_name, last_store_id)                    on public.profiles      to authenticated;
grant update (name, notification_email)                       on public.stores        to authenticated;
grant update (role, can_edit_products, can_create_store)      on public.store_members to authenticated;
grant delete                                                  on public.store_members to authenticated;
grant update (sku, name, threshold)                           on public.products      to authenticated;

-- ---------- 関数の実行権限 ----------
-- RLS ポリシーが評価時に呼ぶヘルパー
grant execute on function public.is_store_member(uuid)       to authenticated;
grant execute on function public.is_store_owner(uuid)        to authenticated;
grant execute on function public.can_edit_products_in(uuid)  to authenticated;
grant execute on function public.can_view_profile(uuid)      to authenticated;

-- 画面から呼ぶ RPC
grant execute on function public.create_store(text)                              to authenticated;
grant execute on function public.join_store(text)                                to authenticated;
grant execute on function public.regenerate_invite_code(uuid)                    to authenticated;
grant execute on function public.create_product(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.change_stock(uuid, text, integer, text)         to authenticated;
grant execute on function public.soft_delete_product(uuid)                       to authenticated;

-- サーバー専用（Resend 送信成功後に呼ぶ）。ブラウザからは実行不可
grant execute on function public.mark_low_stock_notified(uuid) to service_role;

-- ---------- profiles ----------
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.can_view_profile(id));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and (last_store_id is null or public.is_store_member(last_store_id))
  );

-- ---------- stores ----------
create policy stores_select on public.stores
  for select to authenticated
  using (public.is_store_member(id));

create policy stores_update_owner on public.stores
  for update to authenticated
  using (public.is_store_owner(id))
  with check (public.is_store_owner(id));

-- ---------- store_members ----------
-- 自分の行は誰でも、店舗の全メンバーは owner のみ閲覧可
create policy store_members_select on public.store_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_store_owner(store_id));

create policy store_members_update_owner on public.store_members
  for update to authenticated
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

create policy store_members_delete_owner on public.store_members
  for delete to authenticated
  using (public.is_store_owner(store_id));

-- ---------- store_invites（owner のみ閲覧。書き込みポリシーなし） ----------
create policy store_invites_select_owner on public.store_invites
  for select to authenticated
  using (public.is_store_owner(store_id));

-- ---------- products ----------
-- 削除済みも閲覧可（履歴に「商品名（削除済み）」と表示するため）。一覧側で deleted_at is null に絞る
create policy products_select on public.products
  for select to authenticated
  using (public.is_store_member(store_id));

-- マスタ編集: owner または can_edit_products。更新できる列は GRANT で sku/name/threshold のみ
create policy products_update_editor on public.products
  for update to authenticated
  using (public.can_edit_products_in(store_id) and deleted_at is null)
  with check (public.can_edit_products_in(store_id));

-- ---------- stock_logs / product_edit_logs（閲覧のみ。書き込みポリシーなし） ----------
create policy stock_logs_select on public.stock_logs
  for select to authenticated
  using (public.is_store_member(store_id));

create policy product_edit_logs_select on public.product_edit_logs
  for select to authenticated
  using (public.is_store_member(store_id));
