"use client";

import { useLayoutEffect, useState, useTransition, type FormEvent } from "react";
import { adjustStock, type StockResult } from "@/app/(app)/products/stock-actions";
import FormField from "@/components/FormField";
import { ADJUST_MEMO_MAX, QUANTITY_MAX } from "@/config/limits";

/** 棚卸し(3-16)。差の表示は目安で、記録する差は DB の中で計算し直す */
export default function AdjustStockForm({ productId, stock }: { productId: string; stock: number }) {
  const [actual, setActual] = useState("");
  const [memo, setMemo] = useState("");
  const [result, setResult] = useState<StockResult>();
  const [pending, startTransition] = useTransition();

  // ページを離れても状態が残るので、古い結果は離れるときに消す
  useLayoutEffect(() => () => setResult(undefined), []);

  const value = actual.trim();
  const diff = /^[0-9]+$/.test(value) && Number(value) <= QUANTITY_MAX ? Number(value) - stock : null;
  const failure = result && !result.ok ? result : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setResult(undefined);
    startTransition(async () => {
      const next = await adjustStock({ productId, actual, memo });
      setResult(next);
      if (next.ok) {
        setActual("");
        setMemo("");
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <FormField
        label="実際の在庫数"
        name="actual"
        value={actual}
        onChange={(e) => setActual(e.target.value)}
        error={failure?.fieldErrors?.actual}
        inputMode="numeric"
        autoComplete="off"
        className="bg-white"
      />
      {diff !== null && (
        <p className="text-sm tabular-nums text-gray-700">
          システム上の在庫数 {stock.toLocaleString("ja-JP")} → 実際の在庫数{" "}
          {Number(value).toLocaleString("ja-JP")}（差 {diff > 0 ? "+" : diff < 0 ? "−" : "±"}
          {Math.abs(diff).toLocaleString("ja-JP")}）
        </p>
      )}
      <FormField
        label={`理由（${ADJUST_MEMO_MAX}文字以内）`}
        name="memo"
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        error={failure?.fieldErrors?.memo}
        autoComplete="off"
        className="bg-white"
      />
      {failure?.error && (
        <p role="alert" className="text-sm text-red-600">
          {failure.error}
        </p>
      )}
      {result?.ok && (
        <div role="status" className="space-y-2 text-sm">
          <p className="text-green-700">{result.message}</p>
          {result.warning && (
            <p className="rounded border border-amber-400 bg-amber-50 p-2 text-amber-900">
              {result.warning}
            </p>
          )}
        </div>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending ? "調整中…" : "棚卸しを記録する"}
      </button>
    </form>
  );
}
