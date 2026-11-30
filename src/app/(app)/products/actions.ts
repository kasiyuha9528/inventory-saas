"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth";
import { rpcErrorMessage } from "@/lib/errors";
import { isUuid } from "@/lib/products";
import { createClient } from "@/lib/supabase/server";
import { countError, productNameError, skuError } from "@/lib/validation";

export type ProductFormState =
  | {
      error?: string;
      message?: string;
      fieldErrors?: Record<string, string>;
      values?: Record<string, string>;
    }
  | undefined;

const text = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "").trim();

function collect(errors: Record<string, string | null>) {
  const found = Object.entries(errors).filter((e): e is [string, string] => e[1] !== null);
  return found.length ? Object.fromEntries(found) : undefined;
}

type DbError = { code?: string; message: string; details?: string | null };

/** SKU の重複は SKU の欄の下に、それ以外はフォーム全体のエラーにする */
function toFormError(error: DbError, values: Record<string, string>): ProductFormState {
  // 同時に同じ SKU が保存された場合は、UNIQUE制約(23505)で止まる
  const normalized: DbError =
    error.code === "23505" ? { code: "P0001", message: "SKU_TAKEN" } : error;
  const message = rpcErrorMessage(normalized);
  return normalized.message.startsWith("SKU_")
    ? { fieldErrors: { sku: message }, values }
    : { error: message, values };
}

/** 商品の登録(3-11)。在庫数の履歴との同時記録は RPC create_product が行う */
export async function createProduct(
  _prev: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  // 別のタブで店舗を切り替えても、画面に表示していた店舗に登録する(所属は RPC が確かめる)
  const storeId = text(formData, "storeId");
  const values = {
    sku: text(formData, "sku"),
    name: text(formData, "name"),
    stock: text(formData, "stock"),
    threshold: text(formData, "threshold"),
  };

  const fieldErrors = collect({
    sku: skuError(values.sku),
    name: productNameError(values.name),
    stock: countError(values.stock, "在庫数"),
    threshold: countError(values.threshold, "発注の目安"),
  });
  if (fieldErrors) return { fieldErrors, values };

  await getAppContext();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_product", {
    p_store_id: storeId,
    p_sku: values.sku,
    p_name: values.name,
    p_stock: Number(values.stock),
    p_threshold: Number(values.threshold),
  });
  if (error) return toFormError(error, values);

  revalidatePath("/", "layout");
  redirect(`/products/${data as string}?notice=created`);
}

/** 商品情報の編集(3-12)。権限は RLS、編集履歴は DB のトリガーが担当する */
export async function updateProduct(
  _prev: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  const id = text(formData, "productId");
  const values = {
    sku: text(formData, "sku"),
    name: text(formData, "name"),
    threshold: text(formData, "threshold"),
  };

  const fieldErrors = collect({
    sku: skuError(values.sku),
    name: productNameError(values.name),
    threshold: countError(values.threshold, "発注の目安"),
  });
  if (fieldErrors) return { fieldErrors, values };

  // 画面を開いたときの値から変えた項目だけを保存する。
  // ほかの人が変えた別の項目を、古い値で上書きしないため
  const changes: { sku?: string; name?: string; threshold?: number } = {};
  if (values.sku !== text(formData, "originalSku")) changes.sku = values.sku;
  if (values.name !== text(formData, "originalName")) changes.name = values.name;
  if (Number(values.threshold) !== Number(text(formData, "originalThreshold"))) {
    changes.threshold = Number(values.threshold);
  }
  if (Object.keys(changes).length === 0) {
    return { message: "変更された項目はありません。" };
  }

  if (!isUuid(id)) return { error: "商品が見つかりません。", values };
  await getAppContext();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error) return toFormError(error, values);
  // 権限がない、または削除された商品は、エラーではなく0件になる
  if (!data.length) {
    return { error: rpcErrorMessage({ code: "P0001", message: "FORBIDDEN" }), values };
  }

  revalidatePath("/", "layout");
  return { message: "保存しました。" };
}

/** 商品の削除(3-13)。owner かどうかは RPC delete_product が確かめる */
export async function deleteProduct(
  _prev: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  const id = text(formData, "productId");
  if (!isUuid(id)) return { error: "商品が見つかりません。" };

  await getAppContext();
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_product", { p_product_id: id });
  if (error) return { error: rpcErrorMessage(error) };

  revalidatePath("/", "layout");
  redirect("/products?notice=deleted");
}
