// 入力チェック。問題がなければ null、あれば項目の下に出す日本語を返す。
import {
  ADJUST_MEMO_MAX,
  EMAIL_MAX,
  INVITE_CODE_LENGTH,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PRODUCT_NAME_MAX,
  QUANTITY_MAX,
  SKU_MAX,
  STORE_NAME_MAX,
} from "@/config/limits";
import { INVALID_INVITE_MESSAGE, INVALID_QTY_MESSAGE } from "@/lib/errors";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const INVITE_PATTERN = new RegExp(`^[A-Z0-9]{${INVITE_CODE_LENGTH}}$`);

// 絵文字なども1文字として数える
const length = (value: string) => [...value].length;

export const PASSWORD_RULE = `パスワードは${PASSWORD_MIN}文字以上${PASSWORD_MAX}文字以内で、英字と数字を両方含めてください。`;

export function emailError(email: string): string | null {
  if (!email) return "メールアドレスを入力してください。";
  if (length(email) > EMAIL_MAX || !EMAIL_PATTERN.test(email)) {
    return "メールアドレスの形式が正しくありません。";
  }
  return null;
}

export function newPasswordError(password: string): string | null {
  if (!password) return "パスワードを入力してください。";
  const ok =
    length(password) >= PASSWORD_MIN &&
    length(password) <= PASSWORD_MAX &&
    /[A-Za-z]/.test(password) &&
    /[0-9]/.test(password);
  return ok ? null : PASSWORD_RULE;
}

export function storeNameError(name: string): string | null {
  if (!name) return "店舗名を入力してください。";
  if (length(name) > STORE_NAME_MAX) {
    return `店舗名は${STORE_NAME_MAX}文字以内で入力してください。`;
  }
  return null;
}

const SKU_PATTERN = /^[A-Za-z0-9_-]+$/;

export function skuError(sku: string): string | null {
  if (!sku) return "SKUを入力してください。";
  if (sku.length > SKU_MAX || !SKU_PATTERN.test(sku)) {
    return `SKUは半角英数字と「-」「_」で、${SKU_MAX}文字以内で入力してください。`;
  }
  return null;
}

export function productNameError(name: string): string | null {
  if (!name) return "商品名を入力してください。";
  if (length(name) > PRODUCT_NAME_MAX) {
    return `商品名は${PRODUCT_NAME_MAX}文字以内で入力してください。`;
  }
  return null;
}

/** 在庫数・発注の目安の入力チェック(0〜上限の整数) */
export function countError(value: string, label: string): string | null {
  if (!value) return `${label}を入力してください。`;
  if (!/^[0-9]+$/.test(value) || Number(value) > QUANTITY_MAX) {
    return `${label}は0〜${QUANTITY_MAX.toLocaleString("ja-JP")}の整数で入力してください。`;
  }
  return null;
}

/** 入庫・出庫の数量(1〜上限の整数) */
export function quantityError(value: string): string | null {
  const ok = /^[0-9]+$/.test(value) && Number(value) >= 1 && Number(value) <= QUANTITY_MAX;
  return ok ? null : INVALID_QTY_MESSAGE;
}

/** 棚卸しの理由(必須) */
export function adjustMemoError(memo: string): string | null {
  if (!memo) return "調整理由を入力してください。";
  if (length(memo) > ADJUST_MEMO_MAX) {
    return `調整理由は${ADJUST_MEMO_MAX}文字以内で入力してください。`;
  }
  return null;
}

/** 通知先メール(3-20)。空欄も、要件定義書の形式のエラーにする */
export function notificationEmailError(email: string): string | null {
  return emailError(email) ? "メールアドレスの形式が正しくありません。" : null;
}

/** 小文字で入力しても大文字として扱う */
export const normalizeInviteCode = (code: string) => code.trim().toUpperCase();

export function inviteCodeError(code: string): string | null {
  if (!code) return "招待コードを入力してください。";
  return INVITE_PATTERN.test(code) ? null : INVALID_INVITE_MESSAGE;
}
