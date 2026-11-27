import { Suspense } from "react";
import Menu from "@/components/Menu";
import Onboarding from "@/components/Onboarding";
import { getAppContext } from "@/lib/auth";

const roleLabel = { owner: "owner（管理者）", staff: "staff（スタッフ）" } as const;

// ログイン情報(Cookie)を読む部分は、リクエストごとに処理するため Suspense で包む
// (Cache Components 有効時の決まり)
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={<p className="p-4 text-sm text-gray-500">読み込み中…</p>}
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}

async function AppShell({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext();

  // どの店舗にも所属していない場合は、店舗の作成・参加画面を出す
  if (!ctx.current) {
    return <Onboarding hasOnboarded={ctx.hasOnboarded} />;
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-2">
        {/* 店舗が変わったら作り直して、開いたままのメニューや入力欄を閉じる */}
        <Menu
          key={ctx.current.storeId}
          displayName={ctx.displayName}
          stores={ctx.memberships.map((m) => ({
            storeId: m.storeId,
            storeName: m.storeName,
            role: m.role,
          }))}
          currentStoreId={ctx.current.storeId}
          canCreateStore={ctx.canCreateStore}
        />
        <span className="truncate text-sm font-semibold">{ctx.current.storeName}</span>
        <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
          {roleLabel[ctx.current.role]}
        </span>
      </header>
      <main className="mx-auto max-w-5xl p-4">{children}</main>
    </div>
  );
}
