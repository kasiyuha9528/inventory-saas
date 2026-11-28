"use client";

import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import StatusBadge from "@/components/StatusBadge";
import StockMoveControls from "@/components/StockMoveControls";
import { isBelowThreshold } from "@/lib/product-status";
import type { ProductListItem } from "@/lib/products";

/** 検索と絞り込みは、読み込み済みの商品に対して画面の中で行う(3-9) */
export default function ProductList({ products }: { products: ProductListItem[] }) {
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [notice, setNotice] = useState<{ message: string; warning?: string }>();

  // ページを離れても状態が残るので、入出庫の結果は離れるときに消す
  useLayoutEffect(() => () => setNotice(undefined), []);

  const keyword = query.trim().toLowerCase();
  const visible = products.filter(
    (p) =>
      (!keyword ||
        p.name.toLowerCase().includes(keyword) ||
        p.sku.toLowerCase().includes(keyword)) &&
      (!onlyLow || isBelowThreshold(p.stock, p.threshold)),
  );

  const cell = "px-3 py-2";
  const number = `${cell} text-right tabular-nums`;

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

      {visible.length === 0 ? (
        <p className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-600">
          条件に一致する商品がありません。
        </p>
      ) : (
        // 幅の狭い画面では、表の中だけを横にスクロールする
        <div className="overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full min-w-[50rem] text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-600">
              <tr>
                <th className={cell}>SKU</th>
                <th className={cell}>商品名</th>
                <th className={number}>在庫数</th>
                <th className={number}>発注点</th>
                <th className={cell}>状態</th>
                <th className={cell}>入庫・出庫</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} className="border-b border-gray-100 last:border-0">
                  <td className={`${cell} font-mono text-xs`}>{p.sku}</td>
                  <td className={`${cell} break-all`}>
                    <Link href={`/products/${p.id}`} className="text-blue-700 underline">
                      {p.name}
                    </Link>
                  </td>
                  <td className={number}>{p.stock.toLocaleString("ja-JP")}</td>
                  <td className={number}>{p.threshold.toLocaleString("ja-JP")}</td>
                  <td className={cell}>
                    <StatusBadge stock={p.stock} threshold={p.threshold} />
                  </td>
                  <td className={cell}>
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
