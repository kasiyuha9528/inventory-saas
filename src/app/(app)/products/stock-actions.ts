"use server";

import { revalidatePath } from "next/cache";
import { QUANTITY_MAX } from "@/config/limits";
import { getAppContext } from "@/lib/auth";
import {
  INVALID_QTY_MESSAGE,
  MAIL_FAILED_MESSAGE,
  PRODUCT_NOT_FOUND_MESSAGE,
  rpcErrorMessage,
  stockOverMessage,
} from "@/lib/errors";
import { isUuid } from "@/lib/products";
import { notifyLowStock } from "@/lib/stock-notification";
import { createClient } from "@/lib/supabase/server";
import { adjustMemoError, countError, quantityError } from "@/lib/validation";

export type StockResult =
  /** warning は、在庫は更新できたが通知メールを送れなかったときの注意 */
  | { ok: true; message: string; warning?: string }
  | { ok: false; error?: string; fieldErrors?: { actual?: string; memo?: string } };

export type MoveType = "inbound" | "outbound";

type RpcRow = { new_stock: number; product_threshold: number; should_notify: boolean };

const NOT_FOUND = PRODUCT_NOT_FOUND_MESSAGE;

/** 通知が必要ならメールを送り、送れなかったときは画面に出す注意を返す(3-19) */
async function notifyIfNeeded(productId: string, row: RpcRow, operatorName: string) {
  if (!row.should_notify) return undefined;
  const sent = await notifyLowStock({
    productId,
    stock: row.new_stock,
    threshold: row.product_threshold,
    operatorName,
  });
  return sent ? undefined : MAIL_FAILED_MESSAGE;
}

/** 入庫(3-14)と出庫(3-15)。在庫の増減と履歴の記録は RPC change_stock が行う */
export async function moveStock(input: {
  productId: string;
  type: MoveType;
  quantity: string;
}): Promise<StockResult> {
  // 引数は画面の外からも送れるので、型の指定を信用せずに確かめる
  const productId = String(input.productId);
  const quantity = String(input.quantity).trim();
  const type = input.type;
  if (type !== "inbound" && type !== "outbound") {
    return { ok: false, error: rpcErrorMessage({ code: "P0001", message: "INVALID_INPUT" }) };
  }
  const invalid = quantityError(quantity);
  if (invalid) return { ok: false, error: invalid };
  if (!isUuid(productId)) return { ok: false, error: NOT_FOUND };

  const { displayName } = await getAppContext();
  const supabase = await createClient();
  const count = Number(quantity);

  const { data: product } = await supabase
    .from("products")
    .select("name, stock")
    .eq("id", productId)
    .maybeSingle();

  // 在庫数の上限はアプリ側で確かめる(技術メモ2章)
  if (type === "inbound" && product && (product.stock as number) + count > QUANTITY_MAX) {
    revalidatePath("/", "layout");
    return { ok: false, error: stockOverMessage() };
  }

  const { data, error } = await supabase
    .rpc("change_stock", { p_product_id: productId, p_type: type, p_qty: count })
    .single<RpcRow>();

  // 失敗した場合も読み直す。ほかの人の操作で変わった在庫数を、画面に反映するため
  revalidatePath("/", "layout");
  if (error) {
    const message = error.message === "INVALID_QTY" ? INVALID_QTY_MESSAGE : rpcErrorMessage(error);
    return { ok: false, error: message };
  }

  const warning = await notifyIfNeeded(productId, data, displayName);

  const verb = type === "inbound" ? "入庫" : "出庫";
  const name = (product?.name as string | undefined) ?? "商品";
  return {
    ok: true,
    warning,
    message: `${name}を${count.toLocaleString("ja-JP")}個${verb}しました（現在庫 ${data.new_stock.toLocaleString("ja-JP")}個）`,
  };
}

/** 棚卸し(3-16)。差は画面から受け取らず、RPC adjust_stock がロック後の在庫数から計算する */
export async function adjustStock(input: {
  productId: string;
  actual: string;
  memo: string;
}): Promise<StockResult> {
  const productId = String(input.productId);
  const actual = String(input.actual).trim();
  const memo = String(input.memo).trim();

  const actualError = countError(actual, "実際の在庫数");
  const memoError = adjustMemoError(memo);
  if (actualError || memoError) {
    return {
      ok: false,
      fieldErrors: { actual: actualError ?? undefined, memo: memoError ?? undefined },
    };
  }
  if (!isUuid(productId)) return { ok: false, error: NOT_FOUND };

  const { displayName } = await getAppContext();
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("adjust_stock", { p_product_id: productId, p_actual: Number(actual), p_memo: memo })
    .single<RpcRow>();

  revalidatePath("/", "layout");
  if (error) return { ok: false, error: rpcErrorMessage(error) };

  const warning = await notifyIfNeeded(productId, data, displayName);

  return { ok: true, warning, message: `在庫数を${data.new_stock.toLocaleString("ja-JP")}個に調整しました。` };
}
