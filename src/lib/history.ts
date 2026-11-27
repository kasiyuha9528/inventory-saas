import "server-only";
import { HISTORY_PAGE_SIZE } from "@/config/limits";
import { createClient } from "@/lib/supabase/server";

type HistoryProduct = { name: string; sku: string; deleted: boolean };

export type StockLogType = "initial" | "inbound" | "outbound" | "adjustment";

export type StockLog = {
  id: number;
  createdAt: string;
  product: HistoryProduct;
  type: StockLogType;
  delta: number;
  stockAfter: number;
  userName: string;
  memo: string | null;
};

export type EditChange = { field: "sku" | "name" | "threshold"; before: string; after: string };

export type EditLog = {
  id: number;
  createdAt: string;
  product: HistoryProduct;
  userName: string;
  kind: "edit" | "delete";
  changes: EditChange[];
};

export type HistoryPage<T> = { rows: T[]; page: number; totalPages: number };

type Embedded<T> = T | T[] | null;
const one = <T>(value: Embedded<T>) => (Array.isArray(value) ? value[0] : value);

type CommonRow = {
  id: number;
  created_at: string;
  profiles: Embedded<{ display_name: string }>;
  products: Embedded<{ name: string; sku: string; deleted_at: string | null }>;
};

function common(row: CommonRow) {
  const product = one(row.products);
  return {
    id: row.id,
    createdAt: row.created_at,
    userName: one(row.profiles)?.display_name ?? "(不明)",
    product: {
      name: product?.name ?? "(不明)",
      sku: product?.sku ?? "",
      deleted: Boolean(product?.deleted_at),
    },
  };
}

const EMBED = "id, created_at, profiles(display_name), products(name, sku, deleted_at)";

/** 新しい順に1ページ分を取得する。範囲外のページを指定されたら、1ページ目を返す */
async function fetchPage<T>(
  table: "stock_logs" | "product_edit_logs",
  columns: string,
  productId: string,
  page: number,
  convert: (row: never) => T,
): Promise<HistoryPage<T>> {
  const supabase = await createClient();
  const from = (page - 1) * HISTORY_PAGE_SIZE;
  const { data, error, count } = await supabase
    .from(table)
    .select(`${EMBED}, ${columns}`, { count: "exact" })
    .eq("product_id", productId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + HISTORY_PAGE_SIZE - 1);

  // PGRST103 = 指定した範囲に行がない
  if (page > 1 && (error?.code === "PGRST103" || data?.length === 0)) {
    return fetchPage(table, columns, productId, 1, convert);
  }
  if (error) {
    console.error(`[history ${table}]`, error.code, error.message);
    throw new Error("履歴を取得できませんでした");
  }

  return {
    rows: (data ?? []).map((row) => convert(row as never)),
    page,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / HISTORY_PAGE_SIZE)),
  };
}

export function getProductStockLogs(productId: string, page: number) {
  return fetchPage<StockLog>(
    "stock_logs",
    "type, delta, stock_after, memo",
    productId,
    page,
    (row: CommonRow & { type: StockLogType; delta: number; stock_after: number; memo: string | null }) => ({
      ...common(row),
      type: row.type,
      delta: row.delta,
      stockAfter: row.stock_after,
      memo: row.memo,
    }),
  );
}

export function getProductEditLogs(productId: string, page: number) {
  return fetchPage<EditLog>(
    "product_edit_logs",
    "kind, changes",
    productId,
    page,
    (row: CommonRow & { kind: "edit" | "delete"; changes: EditChange[] }) => ({
      ...common(row),
      kind: row.kind,
      changes: row.changes,
    }),
  );
}
