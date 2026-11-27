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

/** 表示中の店舗の、削除していない商品をすべて取得する(SKU 順)。絞り込みは画面で行う */
export async function listProducts(storeId: string): Promise<ProductListItem[]> {
  const supabase = await createClient();
  const rows: ProductListItem[] = [];

  for (;;) {
    const { data, error, count } = await supabase
      .from("products")
      .select("id, sku, name, stock, threshold", { count: "exact" })
      .eq("store_id", storeId)
      .is("deleted_at", null)
      .order("sku", { ascending: true })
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
