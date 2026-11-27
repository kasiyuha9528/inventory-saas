// 在庫履歴・編集履歴の表(3-17、3-18)。商品詳細と、フェーズ4の履歴一覧で使う
import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import type { EditChange, EditLog, StockLog, StockLogType } from "@/lib/history";

const STOCK_TYPE_LABEL: Record<StockLogType, string> = {
  initial: "商品登録",
  inbound: "入庫",
  outbound: "出庫",
  adjustment: "棚卸し",
};

const FIELD_LABEL: Record<EditChange["field"], string> = {
  sku: "SKU",
  name: "商品名",
  threshold: "発注点",
};

const cell = "px-3 py-2 align-top";
const nowrap = `${cell} whitespace-nowrap`;
const number = `${nowrap} text-right tabular-nums`;

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

function ProductCell({ product }: { product: StockLog["product"] }) {
  return (
    <td className={`${cell} break-all`}>
      {product.name}
      {product.deleted && "（削除済み）"}
      <span className="block font-mono text-xs text-gray-500">{product.sku}</span>
    </td>
  );
}

function Table({ headers, empty, children }: { headers: string[]; empty: boolean; children: ReactNode }) {
  if (empty) {
    return (
      <p className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-600">
        履歴はありません。
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded border border-gray-200 bg-white">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-600">
          <tr>
            {headers.map((h) => (
              <th key={h} className={nowrap}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

export function StockLogTable({ logs }: { logs: StockLog[] }) {
  return (
    <Table
      headers={["日時", "商品名・SKU", "区分", "増減", "変化後の在庫数", "操作した人", "理由"]}
      empty={logs.length === 0}
    >
      {logs.map((log) => (
        <tr key={log.id}>
          <td className={nowrap}>{formatDateTime(log.createdAt)}</td>
          <ProductCell product={log.product} />
          <td className={nowrap}>{STOCK_TYPE_LABEL[log.type]}</td>
          <td className={number}>{signed(log.delta)}</td>
          <td className={number}>{log.stockAfter}</td>
          <td className={`${cell} break-all`}>{log.userName}</td>
          <td className={`${cell} break-all`}>{log.memo}</td>
        </tr>
      ))}
    </Table>
  );
}

export function EditLogTable({ logs }: { logs: EditLog[] }) {
  return (
    <Table headers={["日時", "商品名・SKU", "操作した人", "変更内容"]} empty={logs.length === 0}>
      {logs.map((log) => (
        <tr key={log.id}>
          <td className={nowrap}>{formatDateTime(log.createdAt)}</td>
          <ProductCell product={log.product} />
          <td className={`${cell} break-all`}>{log.userName}</td>
          <td className={`${cell} break-all`}>
            {log.kind === "delete"
              ? "商品を削除"
              : log.changes.map((c) => (
                  <div key={c.field}>
                    {FIELD_LABEL[c.field]}：{c.before} → {c.after}
                  </div>
                ))}
          </td>
        </tr>
      ))}
    </Table>
  );
}
