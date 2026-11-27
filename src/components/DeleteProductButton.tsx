"use client";

import { useActionState, useLayoutEffect, useState } from "react";
import { deleteProduct } from "@/app/(app)/products/actions";
import ConfirmDialog from "@/components/ConfirmDialog";

/** 商品の削除(3-13)。owner にだけ表示する */
export default function DeleteProductButton({ productId, name }: { productId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(deleteProduct, undefined);

  // ページを離れても状態が残るので、離れるときに確認画面を閉じる
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <form action={action}>
      <input type="hidden" name="productId" value={productId} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50"
      >
        この商品を削除
      </button>
      {open && (
        <ConfirmDialog
          description={`「${name}」を削除します。商品一覧から消え、元に戻すことはできません。履歴は残ります。`}
          confirmLabel="削除する"
          pending={pending}
          error={state?.error}
          onCancel={() => setOpen(false)}
        />
      )}
    </form>
  );
}
