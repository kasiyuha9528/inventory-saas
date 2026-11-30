"use client";

import {
  changeRole,
  removeMember,
  setPermission,
  type Permission,
} from "@/app/(app)/settings/actions";
import { ResultMessage, useConfirmedAction } from "@/components/settings/useConfirmedAction";
import Switch from "@/components/Switch";
import {
  centerCell,
  fit,
  nowrapCell,
  tableClass,
  textCell,
  theadClass,
} from "@/components/table-styles";
import { formatDate } from "@/lib/format";
import type { Member } from "@/lib/settings";

const roleLabel = { owner: "owner（管理者）", staff: "staff（スタッフ）" } as const;

const PERMISSIONS: { key: Permission; field: "canEditProducts" | "canCreateStore"; label: string }[] = [
  { key: "can_edit_products", field: "canEditProducts", label: "商品情報の編集" },
  { key: "can_create_store", field: "canCreateStore", label: "新しい店舗の作成" },
];

// 寄せ方は要件定義書4章「画面共通のルール」
const nowrap = `${nowrapCell} ${fit}`;
const center = `${centerCell} ${fit}`;

type Props = {
  storeId: string;
  members: Member[];
  currentUserId: string;
  /** false なら表示だけ(staff) */
  canManage: boolean;
};

/**
 * メンバー一覧と、ロール・許可・削除(3-22〜3-24)。
 * 選択欄とスイッチは保存済みの値を表示するので、確認画面でキャンセルすると元のままになる。
 */
export default function MemberList({ storeId, members, currentUserId, canManage }: Props) {
  const { confirm, dialog, result, pending } = useConfirmedAction();

  return (
    <div className="space-y-2">
      <ResultMessage result={result} />
      <div className="overflow-x-auto rounded border border-gray-200 bg-white">
        <table className={`${tableClass} min-w-[48rem]`}>
          <thead className={theadClass}>
            <tr>
              <th className={textCell}>名前</th>
              <th className={textCell}>メールアドレス</th>
              <th className={nowrap}>ロール</th>
              {PERMISSIONS.map((p) => (
                <th key={p.key} className={center}>
                  {p.label}
                </th>
              ))}
              <th className={nowrap}>参加日</th>
              {canManage && <th className={center}>操作</th>}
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
                  <td className={textCell}>
                    {m.name}
                    {self && "（自分）"}
                  </td>
                  <td className={textCell}>{m.email}</td>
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
                    <td key={p.key} className={center}>
                      {m.role === "owner" ? (
                        "常に可"
                      ) : (
                        // staff が見る画面では、押せない状態で表示する
                        <Switch
                          checked={m[p.field]}
                          label={`${m.name}の「${p.label}」の許可`}
                          disabled={!editable || pending}
                          onToggle={(allowed) =>
                            confirm({
                              description: `「${m.name}」の「${p.label}」の許可を${allowed ? "ON にします" : "OFF にします"}。`,
                              confirmLabel: "変更する",
                              run: () => setPermission({ ...target, permission: p.key, allowed }),
                            })
                          }
                        />
                      )}
                    </td>
                  ))}
                  <td className={nowrap}>{formatDate(m.joinedAt)}</td>
                  {canManage && (
                    <td className={center}>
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
