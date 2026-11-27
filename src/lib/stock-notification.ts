import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * RPC が should_notify を返したときの処理(3-19)。
 * RPC はロック中に「通知済み」にしてから should_notify を返す。
 * メール送信を作るフェーズ5までは送らないので、「未通知」に戻す。
 * フェーズ5では、ここを「送信して、失敗したときだけ戻す」処理に置き換える。
 *
 * 在庫の更新はもう確定しているので、ここで失敗してもエラーは投げない。
 */
export async function handleLowStock(productId: string): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("products")
      .update({ low_stock_notified: false })
      .eq("id", productId);
    if (error) console.error("[handleLowStock]", error.code, error.message);
  } catch (e) {
    console.error("[handleLowStock]", e instanceof Error ? e.message : e);
  }
}
