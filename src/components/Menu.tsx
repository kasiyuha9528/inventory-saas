"use client";

import Link from "next/link";
import { useState } from "react";
import { logout } from "@/app/(auth)/actions";
import { switchStore } from "@/app/(app)/store-actions";
import { CreateStoreForm, JoinStoreForm } from "@/components/StoreForms";

type StoreItem = { storeId: string; storeName: string; role: "owner" | "staff" };

type Props = {
  displayName: string;
  stores: StoreItem[];
  currentStoreId: string;
  canCreateStore: boolean;
};

const roleLabel = { owner: "owner（管理者）", staff: "staff（スタッフ）" } as const;

export default function Menu({ displayName, stores, currentStoreId, canCreateStore }: Props) {
  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const close = () => setOpen(false);
  const link = "block rounded px-3 py-2 text-sm hover:bg-gray-100";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-100"
      >
        メニュー
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex">
          <nav
            aria-label="メニュー"
            className="flex w-72 max-w-[85%] flex-col gap-4 overflow-y-auto bg-white p-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <span className="truncate text-sm font-semibold">{displayName}</span>
              <button type="button" onClick={close} aria-label="閉じる" className="px-2 text-lg">
                ×
              </button>
            </div>

            <div>
              <Link href="/products" onClick={close} className={link}>
                商品一覧
              </Link>
              <Link href="/products/new" onClick={close} className={link}>
                商品の新規登録
              </Link>
              <Link href="/logs" onClick={close} className={link}>
                履歴一覧
              </Link>
              <Link href="/settings" onClick={close} className={link}>
                店舗設定
              </Link>
            </div>

            <div>
              <p className="px-3 pb-1 text-xs text-gray-500">店舗の切り替え</p>
              {stores.map((s) => (
                <form key={s.storeId} action={switchStore.bind(null, s.storeId)}>
                  <button
                    type="submit"
                    disabled={s.storeId === currentStoreId}
                    className={`${link} w-full text-left ${
                      s.storeId === currentStoreId ? "bg-gray-100 font-semibold" : ""
                    }`}
                  >
                    {s.storeName}
                    <span className="ml-2 text-xs text-gray-500">{roleLabel[s.role]}</span>
                    {s.storeId === currentStoreId && (
                      <span className="ml-2 text-xs text-gray-500">(表示中)</span>
                    )}
                  </button>
                </form>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                close();
                setDialogOpen(true);
              }}
              className={`${link} w-full text-left`}
            >
              別の店舗に参加・作成
            </button>

            {/* 一番下に固定すると画面の高さによって見落としやすいので、項目のすぐ下に置く */}
            <form action={logout} className="border-t border-gray-200 pt-2">
              <button type="submit" className={`${link} w-full text-left text-red-700`}>
                ログアウト
              </button>
            </form>
          </nav>

          <button
            type="button"
            aria-label="メニューを閉じる"
            onClick={close}
            className="flex-1 bg-black/40"
          />
        </div>
      )}

      {dialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="別の店舗に参加・作成"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
        >
          <div className="max-h-[90vh] w-full max-w-sm space-y-5 overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">別の店舗に参加・作成</h2>
              <button type="button" onClick={() => setDialogOpen(false)} aria-label="閉じる" className="px-2 text-lg">
                ×
              </button>
            </div>

            <section>
              <h3 className="mb-2 text-sm font-semibold">招待コードで参加</h3>
              <JoinStoreForm />
            </section>

            <section className="border-t border-gray-200 pt-4">
              <h3 className="mb-2 text-sm font-semibold">新しい店舗を作成</h3>
              {canCreateStore ? (
                <CreateStoreForm />
              ) : (
                <p className="text-sm text-gray-600">
                  新しい店舗を作成する権限がありません。所属している店舗の管理者に依頼してください。
                </p>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
