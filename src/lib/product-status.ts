// 商品の状態(3-9)。画面(ブラウザ)とサーバーの両方から使う。

export type ProductStatus = "ok" | "low" | "out";

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  ok: "適正",
  low: "発注が必要",
  out: "在庫切れ",
};

/** 在庫数が発注の目安未満になっているか(「発注が必要な商品だけ表示」の対象) */
export const isBelowThreshold = (stock: number, threshold: number) => stock < threshold;

export function productStatus(stock: number, threshold: number): ProductStatus {
  if (stock === 0) return "out";
  return isBelowThreshold(stock, threshold) ? "low" : "ok";
}
