"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState } from "react";
import Captcha from "@/components/Captcha";
import FormField from "@/components/FormField";
import { login } from "../actions";

const notices: Record<string, { text: string; style: string }> = {
  password_updated: {
    text: "パスワードを変更しました。新しいパスワードでログインしてください。",
    style: "border-green-300 bg-green-50 text-green-900",
  },
  confirm_failed: {
    text: "確認リンクが無効か、有効期限が切れています。すでに確認が済んでいる場合は、そのままログインしてください。",
    style: "border-amber-300 bg-amber-50 text-amber-900",
  },
};

function Notice() {
  const notice = notices[useSearchParams().get("notice") ?? ""];
  if (!notice) return null;
  return <p className={`rounded border p-3 text-sm ${notice.style}`}>{notice.text}</p>;
}

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);

  return (
    <form action={action} noValidate className="space-y-4">
      <h2 className="text-base font-semibold">ログイン</h2>

      <Suspense>
        <Notice />
      </Suspense>

      <FormField
        label="メールアドレス"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={state?.values?.email}
        error={state?.fieldErrors?.email}
      />
      <FormField
        label="パスワード"
        name="password"
        type="password"
        autoComplete="current-password"
        error={state?.fieldErrors?.password}
      />

      <p className="text-right text-sm">
        <Link href="/forgot-password" className="text-blue-700 underline">
          パスワードを忘れた方
        </Link>
      </p>

      <Captcha resetKey={state} />

      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending ? "ログイン中…" : "ログイン"}
      </button>

      <p className="text-center text-sm text-gray-600">
        はじめての方は{" "}
        <Link href="/signup" className="text-blue-700 underline">
          新規登録
        </Link>
      </p>
    </form>
  );
}
