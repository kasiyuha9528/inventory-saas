import "server-only";
import { createClient } from "@/lib/supabase/server";

export type ProductListItem = {
  id: string;
  sku: string;
  name: string;
  stock: number;
  threshold: number;
};

export type Product = ProductListItem & {
  storeId: string;
  deletedAt: string | null;
};

// Supabase が1回で返す件数には上限があるので、分けて読み込む
const FETCH_SIZE = 1000;

/**
 * 表示中の店舗の、削除していない商品をすべて取得する(登録が新しい順)。
 * 絞り込みと並べ替えは画面で行う(3-9)
 */
export async function listProducts(storeId: string): Promise<ProductListItem[]> {
  const supabase = await createClient();
  const rows: ProductListItem[] = [];

  for (;;) {
    const { data, error, count } = await supabase
      .from("products")
      .select("id, sku, name, stock, threshold", { count: "exact" })
      .eq("store_id", storeId)
      .is("deleted_at", null)
      // 分けて読み込んでも順番がずれないように、同じ日時なら id で順番を決める
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(rows.length, rows.length + FETCH_SIZE - 1);
    if (error) {
      console.error("[listProducts]", error.code, error.message);
      throw new Error("商品を取得できませんでした");
    }
    rows.push(...(data as ProductListItem[]));
    if (data.length === 0 || rows.length >= (count ?? 0)) return rows;
  }
}

export const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** 商品を1件取得する。存在しない、または所属していない店舗の商品なら null(RLS で見えない) */
export async function getProduct(id: string): Promise<Product | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, store_id, sku, name, stock, threshold, deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("[getProduct]", error.code, error.message);
    throw new Error("商品を取得できませんでした");
  }
  if (!data) return null;
  return {
    id: data.id as string,
    storeId: data.store_id as string,
    sku: data.sku as string,
    name: data.name as string,
    stock: data.stock as number,
    threshold: data.threshold as number,
    deletedAt: data.deleted_at as string | null,
  };
}
