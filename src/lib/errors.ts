import { QUANTITY_MAX } from "@/config/limits";

export const GENERIC_MESSAGE =
  "エラーが発生しました。時間をおいてもう一度お試しください。";

export const INVALID_INVITE_MESSAGE =
  "招待コードが正しくないか、すでに無効になっています。管理者に最新のコードを確認してください。";

export const MAIL_FAILED_MESSAGE =
  "在庫は更新しました。ただし通知メールの送信に失敗しました。次回の在庫減少時に再送します。";

export const PRODUCT_NOT_FOUND_MESSAGE = "商品が見つかりません。";

export const PRODUCT_DELETED_MESSAGE = "この商品は削除されています。";

/** 商品情報の編集で、画面を開いたあとにほかの人が同じ項目を変えていたとき(3-12) */
export const PRODUCT_CONFLICT_MESSAGE =
  "商品情報が変更されています。再読み込みを行ってから、もう一度編集してください。";

export const INVALID_QTY_MESSAGE = "数量は1以上の整数で入力してください。";

export const stockOverMessage = () =>
  `在庫数が${QUANTITY_MAX.toLocaleString("ja-JP")}を超えるため、入庫できません。`;

type Detail = Record<string, string | number | undefined>;

// RPC 関数のエラーコード(技術メモ5章) → 要件定義書の日本語
const MESSAGES: Record<string, (detail: Detail) => string> = {
  FORBIDDEN: () => "この操作は許可されたユーザーのみ実行できます。",
  INVALID_INPUT: () => "入力内容を確認してください。",
  INVALID_INVITE: () => INVALID_INVITE_MESSAGE,
  ALREADY_MEMBER: (d) => `この店舗にはすでに参加しています（${d.store_name ?? ""}）。`,
  SKU_TAKEN: () => "このSKUはすでに登録されています。",
  SKU_TAKEN_BY_DELETED: (d) =>
    `このSKUは削除済みの商品（${d.product_name ?? ""}）で使われているため使用できません。`,
  INSUFFICIENT_STOCK: (d) =>
    `在庫が不足しています（現在庫 ${d.stock ?? "?"}個 ／ 出庫しようとした数 ${d.requested ?? "?"}個）。`,
  INVALID_QTY: () => INVALID_QTY_MESSAGE,
  NO_DIFFERENCE: () => "差分がないため、調整は不要です。",
  MEMO_REQUIRED: () => "調整理由を入力してください。",
};

type DbError = { code?: string; message: string; details?: string | null };

function parseDetail(details: string | null | undefined): Detail {
  if (!details) return {};
  try {
    return JSON.parse(details) as Detail;
  } catch {
    return {};
  }
}

/**
 * RPC 関数が返したエラーを、画面に出す日本語に変換する。
 * 想定外のエラーは内容を隠し、サーバーログにだけ残す。
 */
export function rpcErrorMessage(error: DbError): string {
  if (error.code === "P0001" && Object.hasOwn(MESSAGES, error.message)) {
    return MESSAGES[error.message](parseDetail(error.details));
  }
  console.error("[supabase error]", error.code, error.message);
  return GENERIC_MESSAGE;
}
