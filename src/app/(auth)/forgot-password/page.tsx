"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState } from "react";
import Captcha from "@/components/Captcha";
import FormField from "@/components/FormField";
import { requestPasswordReset } from "../actions";

function ExpiredNotice() {
  if (useSearchParams().get("error") !== "expired") return null;
  return (
    <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      リンクの有効期限が切れています。もう一度やり直してください。
    </p>
  );
}

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);

  return (
    <form action={action} noValidate className="space-y-4">
      <h2 className="text-base font-semibold">パスワードの再設定</h2>

      <Suspense>
        <ExpiredNotice />
      </Suspense>

      <p className="text-sm text-gray-600">
        登録したメールアドレスを入力してください。再設定用のリンクをお送りします。
      </p>

      <FormField
        label="メールアドレス"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={state?.values?.email}
        error={state?.fieldErrors?.email}
      />

      <Captcha resetKey={state} />

      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      {state?.message && (
        <p role="status" className="text-sm text-green-700">
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending ? "送信中…" : "再設定用のメールを送る"}
      </button>

      <p className="text-center text-sm">
        <Link href="/login" className="text-blue-700 underline">
          ログインに戻る
        </Link>
      </p>
    </form>
  );
}
