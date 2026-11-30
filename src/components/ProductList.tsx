"use client";

import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import StatusBadge from "@/components/StatusBadge";
import StockMoveControls from "@/components/StockMoveControls";
import {
  centerCell,
  fit,
  nowrapCell,
  numberCell,
  tableClass,
  textCell,
  theadClass,
} from "@/components/table-styles";
import { isBelowThreshold } from "@/lib/product-status";
import type { ProductListItem } from "@/lib/products";

type SortKey = "sku" | "name" | "stock" | "threshold";
type Sort = { key: SortKey; dir: "asc" | "desc" };

// 文字の中の数字を数として比べる(「A-9」の次が「A-10」)
const collator = new Intl.Collator("ja", { numeric: true });

const compare = (a: ProductListItem, b: ProductListItem, key: SortKey) =>
  key === "sku" || key === "name" ? collator.compare(a[key], b[key]) : a[key] - b[key];

/**
 * 並べ替える。並べ替えは安定(値が同じなら元の順番のまま)なので、
 * 値が同じ商品は、読み込んだときの「登録が新しい順」になる
 */
function sortProducts(products: ProductListItem[], sort?: Sort) {
  if (!sort) return products;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...products].sort((a, b) => sign * compare(a, b, sort.key));
}

const ARROW = { asc: "▲", desc: "▼" } as const;

type HeaderProps = {
  label: string;
  sortKey: SortKey;
  sort?: Sort;
  onSort: (key: SortKey) => void;
  className: string;
};

/** 押すと並べ替える見出し。1回目は小さい順、もう一度押すと大きい順 */
function SortHeader({ label, sortKey, sort, onSort, className }: HeaderProps) {
  const active = sort?.key === sortKey ? sort.dir : undefined;
  return (
    <th
      className={className}
      aria-sort={active ? (active === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex items-center gap-1 font-semibold hover:text-gray-900"
      >
        {label}
        <span aria-hidden className={active ? "text-gray-900" : "text-gray-300"}>
          {active ? ARROW[active] : "▲"}
        </span>
      </button>
    </th>
  );
}

/** 検索・絞り込み・並べ替えは、読み込み済みの商品に対して画面の中で行う(3-9) */
export default function ProductList({ products }: { products: ProductListItem[] }) {
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [sort, setSort] = useState<Sort>();
  const [notice, setNotice] = useState<{ message: string; warning?: string }>();

  // ページを離れても状態が残るので、入出庫の結果は離れるときに消す
  useLayoutEffect(() => () => setNotice(undefined), []);

  const onSort = (key: SortKey) =>
    setSort((prev) => ({ key, dir: prev?.key === key && prev.dir === "asc" ? "desc" : "asc" }));

  const keyword = query.trim().toLowerCase();
  const visible = sortProducts(
    products.filter(
      (p) =>
        (!keyword ||
          p.name.toLowerCase().includes(keyword) ||
          p.sku.toLowerCase().includes(keyword)) &&
        (!onlyLow || isBelowThreshold(p.stock, p.threshold)),
    ),
    sort,
  );

  const header = { sort, onSort };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="商品名か SKU で検索"
          aria-label="商品名か SKU で検索"
          className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm sm:w-72"
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
          発注が必要な商品だけ表示
        </label>
      </div>
      <p className="text-xs text-gray-500">
        発注の目安：在庫数がこの数値未満になると「発注が必要」になり、通知メールが届きます。見出しを押すと並べ替えられます。
      </p>

      {visible.length === 0 ? (
        <p className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-600">
          条件に一致する商品がありません。
        </p>
      ) : (
        // 見出しを固定して、表の中だけをスクロールする。幅の狭い画面では横にもスクロールする
        <div className="max-h-[70vh] overflow-auto rounded border border-gray-200 bg-white">
          <table className={`${tableClass} min-w-[44rem]`}>
            <thead className={`${theadClass} sticky top-0 z-10 shadow-sm`}>
              <tr>
                <SortHeader label="SKU" sortKey="sku" className={`${nowrapCell} ${fit}`} {...header} />
                <SortHeader label="商品名" sortKey="name" className={nowrapCell} {...header} />
                <SortHeader label="在庫数" sortKey="stock" className={`${numberCell} ${fit}`} {...header} />
                <SortHeader
                  label="発注の目安"
                  sortKey="threshold"
                  className={`${numberCell} ${fit}`}
                  {...header}
                />
                <th className={`${centerCell} ${fit}`}>状態</th>
                <th className={`${centerCell} ${fit}`}>入庫・出庫</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} className="border-b border-gray-100 last:border-0">
                  <td className={`${nowrapCell} font-mono text-xs`}>{p.sku}</td>
                  <td className={textCell}>
                    <Link href={`/products/${p.id}`} className="text-blue-700 underline">
                      {p.name}
                    </Link>
                  </td>
                  <td className={numberCell}>{p.stock.toLocaleString("ja-JP")}</td>
                  <td className={numberCell}>{p.threshold.toLocaleString("ja-JP")}</td>
                  <td className={centerCell}>
                    <StatusBadge stock={p.stock} threshold={p.threshold} />
                  </td>
                  <td className={centerCell}>
                    <StockMoveControls productId={p.id} name={p.name} onDone={setNotice} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 画面の下に固定して、一覧のどこで操作しても見えるようにする */}
      {notice && (
        <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div
            className={`flex max-w-lg items-start gap-3 rounded border p-3 text-sm shadow-lg ${
              notice.warning
                ? "border-amber-400 bg-amber-50 text-amber-900"
                : "border-green-300 bg-green-50 text-green-900"
            }`}
          >
            <div role="status" className="space-y-1 break-all">
              <p>{notice.message}</p>
              {notice.warning && <p className="font-medium">{notice.warning}</p>}
            </div>
            <button type="button" onClick={() => setNotice(undefined)} aria-label="閉じる">
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
