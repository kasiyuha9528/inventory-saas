import { Suspense } from "react";
import InviteCodePanel from "@/components/settings/InviteCodePanel";
import MemberList from "@/components/settings/MemberList";
import StoreInfoForm from "@/components/settings/StoreInfoForm";
import { getAppContext } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export default function SettingsPage() {
  return (
    <section className="space-y-5">
      <h1 className="text-lg font-bold">店舗設定</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
        <Settings />
      </Suspense>
    </section>
  );
}

const card = "rounded-lg border border-gray-200 bg-white p-4";
const heading = "mb-3 text-sm font-semibold";

async function Settings() {
  const { current, userId } = await getAppContext();
  // 所属がない場合は、レイアウトが店舗の作成・参加の画面を出す
  if (!current) return null;

  // staff は閲覧のみ。変更の部品は表示しない(DB の側でも拒否する)
  const isOwner = current.role === "owner";
  const { store, members, inviteCode } = await getSettings(current.storeId, isOwner);

  return (
    <div className="space-y-5">
      <div className={`${card} max-w-xl`}>
        <h2 className={heading}>店舗情報</h2>
        {isOwner ? (
          // 店舗が変わったら、入力欄を作り直す
          <StoreInfoForm key={current.storeId} storeId={current.storeId} store={store} />
        ) : (
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs text-gray-500">店舗名</dt>
              <dd className="break-all">{store.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">通知先メールアドレス</dt>
              <dd className="break-all">{store.notificationEmail}</dd>
            </div>
          </dl>
        )}
      </div>

      <div className={`${card} max-w-xl`}>
        <h2 className={heading}>招待コード</h2>
        {isOwner && inviteCode ? (
          <InviteCodePanel key={current.storeId} storeId={current.storeId} code={inviteCode} />
        ) : (
          <p className="text-sm text-gray-600">招待コードは管理者のみ確認できます。</p>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold">メンバー</h2>
        <MemberList
          key={current.storeId}
          storeId={current.storeId}
          members={members}
          currentUserId={userId}
          canManage={isOwner}
        />
      </div>
    </div>
  );
}
