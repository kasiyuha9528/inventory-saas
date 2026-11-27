"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILURES,
} from "@/config/limits";
import { GENERIC_MESSAGE, INVALID_INVITE_MESSAGE } from "@/lib/errors";
import { completePendingSignup, type PendingSignup } from "@/lib/pending-signup";
import { RECOVERY_COOKIE } from "@/lib/recovery";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  emailError,
  inviteCodeError,
  newPasswordError,
  normalizeInviteCode,
  PASSWORD_RULE,
  storeNameError,
} from "@/lib/validation";

export type FormState =
  | {
      error?: string;
      message?: string;
      /** 項目の下に出すエラー */
      fieldErrors?: Record<string, string>;
      /** 送信後も入力欄に残す値(パスワードは含めない) */
      values?: Record<string, string>;
    }
  | undefined;

const LOGIN_FAILED = "メールアドレスまたはパスワードが正しくありません。";
const LOCKED = `ログインに続けて失敗したため、${LOGIN_LOCK_MINUTES}分間ログインできません。`;
const ALREADY_REGISTERED =
  "このメールアドレスはすでに登録されています。ログインしてください。";
const CAPTCHA_FAILED =
  "「人間であることの確認」に失敗しました。もう一度お試しください。";

const text = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "").trim();

const raw = (formData: FormData, name: string) => String(formData.get(name) ?? "");

// Turnstile がフォームに自動で追加する項目
const captchaToken = (formData: FormData) =>
  raw(formData, "cf-turnstile-response") || undefined;

/** null のエラーを除く。1つもなければ undefined */
function collect(errors: Record<string, string | null>) {
  const found = Object.entries(errors).filter((e): e is [string, string] => e[1] !== null);
  return found.length ? Object.fromEntries(found) : undefined;
}

/**
 * ログイン。アカウントごとのロック(技術メモ6章の方法A)の判定は、この関数にまとめる。
 */
export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = text(formData, "email");
  const password = raw(formData, "password");
  const values = { email };

  const fieldErrors = collect({
    email: email ? null : "メールアドレスを入力してください。",
    password: password ? null : "パスワードを入力してください。",
  });
  if (fieldErrors) return { fieldErrors, values };

  const admin = createAdminClient();
  const lock = await admin.rpc("get_login_lock", { p_email: email });
  if (lock.error) {
    // ロックを確認できないときは、ログインさせない
    console.error("[login] get_login_lock", lock.error.message);
    return { error: GENERIC_MESSAGE, values };
  }
  if (lock.data) return { error: LOCKED, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: captchaToken(formData) },
  });

  if (error) {
    // 数えるのはメールアドレスかパスワードの誤りだけ。
    // 登録のないメールアドレスも同じように数える(登録の有無を探らせない)
    if (error.code === "invalid_credentials") {
      const failure = await admin.rpc("record_login_failure", {
        p_email: email,
        p_max_failures: LOGIN_MAX_FAILURES,
        p_lock_minutes: LOGIN_LOCK_MINUTES,
      });
      if (failure.error) {
        console.error("[login] record_login_failure", failure.error.message);
        return { error: GENERIC_MESSAGE, values };
      }
      return { error: failure.data ? LOCKED : LOGIN_FAILED, values };
    }
    if (error.code === "email_not_confirmed") {
      return {
        error: "メールアドレスの確認が終わっていません。確認メール内のリンクを押してください。",
        values,
      };
    }
    if (error.code === "captcha_failed") return { error: CAPTCHA_FAILED, values };
    console.error("[login]", error.code, error.message);
    return { error: GENERIC_MESSAGE, values };
  }

  const reset = await admin.rpc("reset_login_failures", { p_email: email });
  if (reset.error) console.error("[login] reset_login_failures", reset.error.message);

  const notice = await completePendingSignup(supabase);
  redirect(notice ? `/products?notice=${notice}` : "/products");
}

/** 新規登録(3-1 店舗を作る / 3-2 招待コードで参加する) */
export async function signup(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = text(formData, "email");
  const password = raw(formData, "password");
  const mode = text(formData, "mode") === "join" ? "join" : "create";
  const storeName = text(formData, "storeName");
  const inviteCode = normalizeInviteCode(text(formData, "inviteCode"));
  const values = { email, mode, storeName, inviteCode };

  const fieldErrors = collect({
    email: emailError(email),
    password: newPasswordError(password),
    storeName: mode === "create" ? storeNameError(storeName) : null,
    inviteCode: mode === "join" ? inviteCodeError(inviteCode) : null,
  });
  if (fieldErrors) return { fieldErrors, values };

  // 使えないコードのままアカウントを作らないように、先に確かめる
  if (mode === "join") {
    const { data, error } = await createAdminClient()
      .from("store_invites")
      .select("store_id")
      .eq("code", inviteCode)
      .maybeSingle();
    if (error) {
      console.error("[signup] invite check", error.message);
      return { error: GENERIC_MESSAGE, values };
    }
    if (!data) return { fieldErrors: { inviteCode: INVALID_INVITE_MESSAGE }, values };
  }

  const pending: PendingSignup =
    mode === "create"
      ? { pending_action: "create", pending_store_name: storeName }
      : { pending_action: "join", pending_invite_code: inviteCode };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: pending, captchaToken: captchaToken(formData) },
  });

  if (error) {
    switch (error.code) {
      case "user_already_exists":
      case "email_exists":
        return { fieldErrors: { email: ALREADY_REGISTERED }, values };
      case "weak_password":
        return { fieldErrors: { password: PASSWORD_RULE }, values };
      case "captcha_failed":
        return { error: CAPTCHA_FAILED, values };
      case "over_email_send_rate_limit":
        return {
          error: "確認メールを送れませんでした。時間をおいてもう一度お試しください。",
          values,
        };
      case "email_address_invalid":
      case "email_address_not_authorized":
        return {
          fieldErrors: { email: "このメールアドレスには確認メールを送れません。" },
          values,
        };
      default:
        console.error("[signup]", error.code, error.message);
        return { error: GENERIC_MESSAGE, values };
    }
  }

  // 確認メールがオンの場合、登録済みのアドレスはエラーではなく identities が空で返る
  if (data.user && data.user.identities?.length === 0) {
    return { fieldErrors: { email: ALREADY_REGISTERED }, values };
  }

  // 確認メール内のリンクを押すまで、ログイン状態にならない
  if (!data.session) {
    return {
      message: "確認メールを送りました。メール内のリンクを押すと、登録が完了します。",
    };
  }

  const notice = await completePendingSignup(supabase);
  redirect(notice ? `/products?notice=${notice}` : "/products");
}

/** パスワード再設定の申請。登録の有無にかかわらず同じ表示にする */
export async function requestPasswordReset(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = text(formData, "email");
  const values = { email };
  const invalid = emailError(email);
  if (invalid) return { fieldErrors: { email: invalid }, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    captchaToken: captchaToken(formData),
  });
  if (error) {
    if (error.code === "captcha_failed") return { error: CAPTCHA_FAILED, values };
    // 送信回数の制限などは登録済みのときだけ起きるので、画面には出さない
    console.error("[password reset]", error.code, error.message);
  }

  return { message: "再設定用のメールを送りました" };
}

/** 再設定リンクから来た人の、新しいパスワードの設定 */
export async function updatePassword(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const password = raw(formData, "password");
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const cookieStore = await cookies();

  // 普通にログインしているだけでは、この画面からは変更できない
  if (!data.user || cookieStore.get(RECOVERY_COOKIE)?.value !== data.user.id) {
    return { error: "再設定用のリンクの有効期限が切れています。もう一度やり直してください。" };
  }

  const invalid = newPasswordError(password);
  if (invalid) return { fieldErrors: { password: invalid } };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") {
      return {
        fieldErrors: { password: "今と同じパスワードは使えません。別のパスワードを入力してください。" },
      };
    }
    if (error.code === "weak_password") return { fieldErrors: { password: PASSWORD_RULE } };
    console.error("[update password]", error.code, error.message);
    return { error: GENERIC_MESSAGE };
  }

  cookieStore.delete(RECOVERY_COOKIE);
  await supabase.auth.signOut();
  redirect("/login?notice=password_updated");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
