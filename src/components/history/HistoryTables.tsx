// 在庫履歴・編集履歴の表(3-17、3-18)。商品詳細と履歴一覧で使う
import type { ReactNode } from "react";
import { fit, nowrapCell, numberCell, tableClass, textCell, theadClass } from "@/components/table-styles";
import { formatDateTime } from "@/lib/format";
import type { EditChange, EditLog, StockLog, StockLogType } from "@/lib/history";

export const STOCK_TYPE_LABEL: Record<StockLogType, string> = {
  initial: "商品登録",
  inbound: "入庫",
  outbound: "出庫",
  adjustment: "棚卸し",
};

const FIELD_LABEL: Record<EditChange["field"], string> = {
  sku: "SKU",
  name: "商品名",
  threshold: "発注の目安",
};

// 寄せ方は要件定義書4章「画面共通のルール」。複数行になる列があるので、上にそろえる
const top = "align-top";
const text = `${textCell} ${top}`;
const nowrap = `${nowrapCell} ${fit} ${top}`;
const number = `${numberCell} ${fit} ${top}`;

const formatCount = (value: number) => value.toLocaleString("ja-JP");
const signed = (value: number) => (value >= 0 ? `+${formatCount(value)}` : formatCount(value));

function ProductCell({ product }: { product: StockLog["product"] }) {
  return (
    <td className={text}>
      {product.name}
      {product.deleted && "（削除済み）"}
      <span className="block font-mono text-xs text-gray-500">{product.sku}</span>
    </td>
  );
}

type TableProps = {
  headers: { label: string; className: string }[];
  empty: boolean;
  emptyMessage: string;
  children: ReactNode;
};

function Table({ headers, empty, emptyMessage, children }: TableProps) {
  if (empty) {
    return (
      <p className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-600">
        {emptyMessage}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded border border-gray-200 bg-white">
      <table className={`${tableClass} min-w-[40rem]`}>
        <thead className={theadClass}>
          <tr>
            {headers.map((h) => (
              <th key={h.label} className={h.className}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

const NO_LOGS = "履歴はありません。";

type LogsProps<T> = { logs: T[]; emptyMessage?: string };

export function StockLogTable({ logs, emptyMessage = NO_LOGS }: LogsProps<StockLog>) {
  return (
    <Table
      emptyMessage={emptyMessage}
      headers={[
        { label: "日時", className: nowrap },
        { label: "商品名・SKU", className: text },
        { label: "区分", className: nowrap },
        { label: "増減", className: number },
        { label: "変化後の在庫数", className: number },
        { label: "操作した人", className: text },
        { label: "理由", className: text },
      ]}
      empty={logs.length === 0}
    >
      {logs.map((log) => (
        <tr key={log.id}>
          <td className={nowrap}>{formatDateTime(log.createdAt)}</td>
          <ProductCell product={log.product} />
          <td className={nowrap}>{STOCK_TYPE_LABEL[log.type]}</td>
          <td className={number}>{signed(log.delta)}</td>
          <td className={number}>{formatCount(log.stockAfter)}</td>
          <td className={text}>{log.userName}</td>
          <td className={text}>{log.memo}</td>
        </tr>
      ))}
    </Table>
  );
}

export function EditLogTable({ logs, emptyMessage = NO_LOGS }: LogsProps<EditLog>) {
  return (
    <Table
      headers={[
        { label: "日時", className: nowrap },
        { label: "商品名・SKU", className: text },
        { label: "操作した人", className: text },
        { label: "変更内容", className: text },
      ]}
      empty={logs.length === 0}
      emptyMessage={emptyMessage}
    >
      {logs.map((log) => (
        <tr key={log.id}>
          <td className={nowrap}>{formatDateTime(log.createdAt)}</td>
          <ProductCell product={log.product} />
          <td className={text}>{log.userName}</td>
          <td className={text}>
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
