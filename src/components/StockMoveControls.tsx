"use client";

import { useLayoutEffect, useState, useTransition } from "react";
import { moveStock, type MoveType } from "@/app/(app)/products/stock-actions";

type Props = {
  productId: string;
  name: string;
  /** 成功の表示は、行が絞り込みで消えても残るように、一覧の側で出す */
  onDone: (result: { message: string; warning?: string }) => void;
};

const button =
  "whitespace-nowrap rounded border px-2 py-1 text-xs font-medium disabled:opacity-50";

/**
 * 一覧の行で使う入庫・出庫(3-14、3-15)。
 * <form> にしないのは、Enter キーで意図しないほうが実行されるのを防ぐため。
 */
export default function StockMoveControls({ productId, name, onDone }: Props) {
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  // ページを離れても状態が残るので、古いエラーは離れるときに消す
  useLayoutEffect(() => () => setError(undefined), []);

  const run = (type: MoveType) => {
    setError(undefined);
    startTransition(async () => {
      const result = await moveStock({ productId, type, quantity });
      if (result.ok) {
        setQuantity("");
        onDone(result);
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <div>
      <div className="flex items-center justify-center gap-1">
        <input
          type="text"
          inputMode="numeric"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value);
            setError(undefined);
          }}
          disabled={pending}
          placeholder="数量"
          aria-label={`${name}の数量`}
          aria-invalid={error ? true : undefined}
          className={`w-20 rounded border bg-white px-2 py-1 text-right text-sm tabular-nums ${
            error ? "border-red-500" : "border-gray-300"
          }`}
        />
        <button
          type="button"
          onClick={() => run("inbound")}
          disabled={pending}
          className={`${button} border-blue-300 text-blue-800 hover:bg-blue-50`}
        >
          ＋入庫
        </button>
        <button
          type="button"
          onClick={() => run("outbound")}
          disabled={pending}
          className={`${button} border-amber-400 text-amber-900 hover:bg-amber-50`}
        >
          −出庫
        </button>
      </div>
      {error && (
        <p role="alert" className="mx-auto mt-1 max-w-xs whitespace-normal text-left text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
