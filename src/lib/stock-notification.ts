import "server-only";
import { sendMail } from "@/lib/mail";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type LowStock = {
  productId: string;
  /** 更新したあとの在庫数と、そのときの発注の目安(RPC が返した値) */
  stock: number;
  threshold: number;
  /** 操作した人の名前 */
  operatorName: string;
};

/** 件名に改行が入らないようにする */
const oneLine = (value: string) => value.replace(/\s*[\r\n]+\s*/g, " ");

async function sendLowStockMail({ productId, stock, threshold, operatorName }: LowStock) {
  const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
  if (!appUrl) {
    console.error("[lowStockMail] APP_URL が設定されていません(.env.local を確認してください)");
    return false;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("name, sku, stores(name, notification_email)")
    .eq("id", productId)
    .single();
  const store = Array.isArray(data?.stores) ? data.stores[0] : data?.stores;
  if (error || !data || !store) {
    console.error("[lowStockMail] 商品と店舗を取得できません", error?.code ?? "");
    return false;
  }

  const productName = data.name as string;
  const storeName = store.name as string;
  return sendMail({
    to: store.notification_email as string,
    subject: oneLine(`【在庫管理】${storeName}：${productName}が発注の目安未満になりました`),
    // 本文のひな形は要件定義書 3-19
    text: [
      `このメールは、在庫管理システムの「${storeName}」で、`,
      "通知先に登録されているメールアドレスにお送りしています。",
      "",
      "在庫数が発注の目安未満になりました。発注をご検討ください。",
      "",
      `店舗名：${storeName}`,
      `商品名：${productName}`,
      `SKU：${data.sku as string}`,
      `現在の在庫数：${stock.toLocaleString("ja-JP")}`,
      `発注の目安：${threshold.toLocaleString("ja-JP")}`,
      `操作した人：${operatorName}`,
      "",
      "商品の画面：",
      `${appUrl}/products/${productId}`,
      "",
      "――――――――――",
      "このメールは送信専用です。返信いただいてもお答えできません。",
      "通知先の変更は、店舗の管理者（owner）が「店舗設定」から行えます。",
    ].join("\n"),
  });
}

/** 送れなかった通知を「未通知」に戻す。次に在庫が減ったときに、また通知の対象になる */
async function resetNotified(productId: string) {
  const { error } = await createAdminClient()
    .from("products")
    .update({ low_stock_notified: false })
    .eq("id", productId);
  if (error) console.error("[resetNotified]", error.code, error.message);
}

/**
 * RPC が should_notify を返したときに、通知メールを送る(3-19)。
 * RPC はロック中に「通知済み」にしてから should_notify を返すので、失敗したときだけ戻す。
 * 送れたら true。在庫の更新はもう確定しているので、失敗してもエラーは投げない。
 */
export async function notifyLowStock(info: LowStock): Promise<boolean> {
  try {
    if (await sendLowStockMail(info)) return true;
  } catch (e) {
    console.error("[notifyLowStock]", e instanceof Error ? e.message : e);
  }
  try {
    console.error(`[notifyLowStock] 通知メールを送れませんでした(商品ID: ${info.productId})`);
    await resetNotified(info.productId);
  } catch (e) {
    console.error("[notifyLowStock] 通知の記録を戻せません", e instanceof Error ? e.message : e);
  }
  return false;
}
