"use client";

import Link from "next/link";
import { useActionState } from "react";
import FormField from "@/components/FormField";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/config/limits";
import { updatePassword } from "../actions";

export default function ResetPasswordPage() {
  const [state, action, pending] = useActionState(updatePassword, undefined);

  return (
    <form action={action} noValidate className="space-y-4">
      <h2 className="text-base font-semibold">新しいパスワードの設定</h2>

      <FormField
        label="新しいパスワード"
        name="password"
        type="password"
        autoComplete="new-password"
        hint={`${PASSWORD_MIN}文字以上${PASSWORD_MAX}文字以内で、英字と数字を両方含めてください。`}
        error={state?.fieldErrors?.password}
      />

      {state?.error && (
        <div className="space-y-1">
          <p role="alert" className="text-sm text-red-600">
            {state.error}
          </p>
          <Link href="/forgot-password" className="text-sm text-blue-700 underline">
            再設定用のメールを送り直す
          </Link>
        </div>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending ? "設定中…" : "パスワードを変更する"}
      </button>
    </form>
  );
}
