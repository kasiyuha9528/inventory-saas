// 入力チェック。問題がなければ null、あれば項目の下に出す日本語を返す。
import {
  EMAIL_MAX,
  INVITE_CODE_LENGTH,
  PASSWORD_MAX,
  PASSWORD_MIN,
  STORE_NAME_MAX,
} from "@/config/limits";
import { INVALID_INVITE_MESSAGE } from "@/lib/errors";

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

/** 小文字で入力しても大文字として扱う */
export const normalizeInviteCode = (code: string) => code.trim().toUpperCase();

export function inviteCodeError(code: string): string | null {
  if (!code) return "招待コードを入力してください。";
  return INVITE_PATTERN.test(code) ? null : INVALID_INVITE_MESSAGE;
}
