"use client";

import { useActionState } from "react";
import { createProduct, updateProduct } from "@/app/(app)/products/actions";
import FormField from "@/components/FormField";
import { PRODUCT_NAME_MAX, QUANTITY_MAX, SKU_MAX } from "@/config/limits";

const skuHint = `半角英数字と「-」「_」、${SKU_MAX}文字以内`;
const countHint = `0〜${QUANTITY_MAX.toLocaleString("ja-JP")}の整数`;
const thresholdNote = "在庫数がこの数値未満になると「発注が必要」になり、通知メールが届きます。";
const buttonClass =
  "rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

type State = Awaited<ReturnType<typeof updateProduct>>;

function Result({ state }: { state: State }) {
  return (
    <>
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      {state?.message && (
        <p role="status" className="text-sm text-green-700">
          {state.message}
        </p>
      )}
    </>
  );
}

/** 商品の登録(3-11)。全員が使える */
export function NewProductForm({ storeId }: { storeId: string }) {
  const [state, action, pending] = useActionState(createProduct, undefined);
  const field = (name: string) => ({
    name,
    defaultValue: state?.values?.[name],
    error: state?.fieldErrors?.[name],
  });

  return (
    <form action={action} noValidate className="space-y-4">
      <input type="hidden" name="storeId" value={storeId} />
      <FormField label="SKU" {...field("sku")} hint={skuHint} autoComplete="off" />
      <FormField label={`商品名（${PRODUCT_NAME_MAX}文字以内）`} {...field("name")} />
      <FormField label="最初の在庫数" {...field("stock")} hint={countHint} inputMode="numeric" />
      <FormField
        label="発注の目安"
        {...field("threshold")}
        hint={`${countHint}。${thresholdNote}`}
        inputMode="numeric"
      />
      <Result state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "登録中…" : "登録する"}
      </button>
    </form>
  );
}

type EditProps = {
  product: { id: string; sku: string; name: string; threshold: number };
  /** false なら入力欄を変更できない状態で表示し、保存ボタンを出さない(3-10) */
  canEdit: boolean;
  /** 保存できない理由の案内 */
  readOnlyReason?: string;
};

/** 商品情報の表示と編集(3-10、3-12)。在庫数はここでは変更できない */
export function EditProductForm({ product, canEdit, readOnlyReason }: EditProps) {
  const [state, action, pending] = useActionState(updateProduct, undefined);
  const field = (name: "sku" | "name" | "threshold") => ({
    name,
    defaultValue: state?.values?.[name] ?? String(product[name]),
    error: state?.fieldErrors?.[name],
    readOnly: !canEdit,
    className: canEdit ? "bg-white" : "bg-gray-100 text-gray-600",
  });

  return (
    <form action={action} noValidate className="space-y-4">
      <input type="hidden" name="productId" value={product.id} />
      <input type="hidden" name="originalSku" value={product.sku} />
      <input type="hidden" name="originalName" value={product.name} />
      <input type="hidden" name="originalThreshold" value={product.threshold} />

      <FormField label="SKU" {...field("sku")} hint={canEdit ? skuHint : undefined} autoComplete="off" />
      <FormField label="商品名" {...field("name")} />
      <FormField label="発注の目安" {...field("threshold")} hint={thresholdNote} inputMode="numeric" />

      {canEdit ? (
        <>
          <Result state={state} />
          <button type="submit" disabled={pending} className={buttonClass}>
            {pending ? "保存中…" : "保存する"}
          </button>
        </>
      ) : (
        <>
          <Result state={state} />
          {readOnlyReason && <p className="text-sm text-gray-600">{readOnlyReason}</p>}
        </>
      )}
    </form>
  );
}
