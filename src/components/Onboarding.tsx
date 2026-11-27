"use client";

import { useSearchParams } from "next/navigation";
import { logout } from "@/app/(auth)/actions";
import { CreateStoreForm, JoinStoreForm } from "@/components/StoreForms";
import { INVALID_INVITE_MESSAGE } from "@/lib/errors";

// 新規登録で入力した内容を、確認メールのあとに反映できなかった場合の案内
const notices: Record<string, string> = {
  join_failed: `店舗に参加できませんでした。${INVALID_INVITE_MESSAGE}`,
  create_failed: "店舗を作成できませんでした。もう一度お試しください。",
};

const card = "rounded-lg border border-gray-200 bg-white p-4";

/**
 * どの店舗にも所属していないログイン済みの人向けの画面。
 *  - 一度も作成・参加していない人: 店舗の作成と、招待コードでの参加
 *  - すべての店舗から外された人: 招待コードでの参加だけ
 */
export default function Onboarding({ hasOnboarded }: { hasOnboarded: boolean }) {
  const notice = useSearchParams().get("notice") ?? "";

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-10">
      <h1 className="text-base font-bold">
        {hasOnboarded
          ? "所属している店舗がありません。招待コードで参加してください。"
          : "店舗を作るか、招待コードで参加してください。"}
      </h1>

      {!hasOnboarded && notices[notice] && (
        <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {notices[notice]}
        </p>
      )}

      <section className={card}>
        <h2 className="mb-3 text-sm font-semibold">招待コードで参加</h2>
        <JoinStoreForm />
      </section>

      {!hasOnboarded && (
        <section className={card}>
          <h2 className="mb-3 text-sm font-semibold">店舗を作る</h2>
          <CreateStoreForm first />
        </section>
      )}

      <form action={logout}>
        <button type="submit" className="text-sm text-gray-600 underline">
          ログアウト
        </button>
      </form>
    </main>
  );
}
