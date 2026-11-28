"use client";

import {
  changeRole,
  removeMember,
  setPermission,
  type Permission,
} from "@/app/(app)/settings/actions";
import { ResultMessage, useConfirmedAction } from "@/components/settings/useConfirmedAction";
import { formatDate } from "@/lib/format";
import type { Member } from "@/lib/settings";

const roleLabel = { owner: "owner（管理者）", staff: "staff（スタッフ）" } as const;

const PERMISSIONS: { key: Permission; field: "canEditProducts" | "canCreateStore"; label: string }[] = [
  { key: "can_edit_products", field: "canEditProducts", label: "商品情報の編集" },
  { key: "can_create_store", field: "canCreateStore", label: "新しい店舗の作成" },
];

const cell = "px-3 py-2 align-middle";
const nowrap = `${cell} whitespace-nowrap`;

type Props = {
  storeId: string;
  members: Member[];
  currentUserId: string;
  /** false なら表示だけ(staff) */
  canManage: boolean;
};

/**
 * メンバー一覧と、ロール・許可・削除(3-22〜3-24)。
 * 選択欄とチェックは保存済みの値を表示するので、確認画面でキャンセルすると元のままになる。
 */
export default function MemberList({ storeId, members, currentUserId, canManage }: Props) {
  const { confirm, dialog, result, pending } = useConfirmedAction();

  return (
    <div className="space-y-2">
      <ResultMessage result={result} />
      <div className="overflow-x-auto rounded border border-gray-200 bg-white">
        <table className="w-full min-w-[48rem] text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-600">
            <tr>
              <th className={nowrap}>名前</th>
              <th className={nowrap}>メールアドレス</th>
              <th className={nowrap}>ロール</th>
              {PERMISSIONS.map((p) => (
                <th key={p.key} className={nowrap}>
                  {p.label}
                </th>
              ))}
              <th className={nowrap}>参加日</th>
              {canManage && <th className={nowrap}>操作</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {members.map((m) => {
              const self = m.userId === currentUserId;
              // owner は、自分のロールを変えたり、自分を削除したりできない
              const editable = canManage && !self;
              const target = { storeId, userId: m.userId };
              return (
                <tr key={m.userId}>
                  <td className={`${cell} break-all`}>
                    {m.name}
                    {self && "（自分）"}
                  </td>
                  <td className={`${cell} break-all`}>{m.email}</td>
                  <td className={nowrap}>
                    {editable ? (
                      <select
                        value={m.role}
                        disabled={pending}
                        aria-label={`${m.name}のロール`}
                        onChange={(e) => {
                          const role = e.target.value === "owner" ? "owner" : "staff";
                          // owner は「常に可」なので、許可の説明は staff にするときだけ出す
                          const note =
                            role === "staff"
                              ? "\n「商品情報の編集」と「新しい店舗の作成」は、許可していない状態になります。"
                              : "";
                          confirm({
                            description: `「${m.name}」のロールを ${roleLabel[m.role]} から ${roleLabel[role]} に変更します。${note}`,
                            confirmLabel: "変更する",
                            run: () => changeRole({ ...target, role }),
                          });
                        }}
                        className="rounded border border-gray-300 bg-white px-2 py-1 text-sm"
                      >
                        <option value="owner">{roleLabel.owner}</option>
                        <option value="staff">{roleLabel.staff}</option>
                      </select>
                    ) : (
                      roleLabel[m.role]
                    )}
                  </td>
                  {PERMISSIONS.map((p) => (
                    <td key={p.key} className={nowrap}>
                      {m.role === "owner" ? (
                        "常に可"
                      ) : editable ? (
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={m[p.field]}
                            disabled={pending}
                            aria-label={`${m.name}の「${p.label}」の許可`}
                            onChange={(e) => {
                              const allowed = e.target.checked;
                              confirm({
                                description: `「${m.name}」の「${p.label}」の許可を${allowed ? "付けます" : "取り消します"}。`,
                                confirmLabel: "変更する",
                                run: () => setPermission({ ...target, permission: p.key, allowed }),
                              });
                            }}
                          />
                          {m[p.field] ? "許可" : "なし"}
                        </label>
                      ) : m[p.field] ? (
                        "許可"
                      ) : (
                        "なし"
                      )}
                    </td>
                  ))}
                  <td className={nowrap}>{formatDate(m.joinedAt)}</td>
                  {canManage && (
                    <td className={nowrap}>
                      {editable && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() =>
                            confirm({
                              description: `「${m.name}」をこの店舗のメンバーから削除します。アカウントと、過去の履歴の名前は残ります。`,
                              confirmLabel: "削除する",
                              danger: true,
                              run: () => removeMember(target),
                            })
                          }
                          className="rounded border border-red-300 px-3 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          削除
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dialog}
    </div>
  );
}
