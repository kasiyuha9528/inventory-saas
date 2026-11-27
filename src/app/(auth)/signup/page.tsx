"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import Captcha from "@/components/Captcha";
import FormField from "@/components/FormField";
import { PASSWORD_MAX, PASSWORD_MIN, STORE_NAME_MAX } from "@/config/limits";
import { signup } from "../actions";

export default function SignupPage() {
  const [state, action, pending] = useActionState(signup, undefined);
  const [mode, setMode] = useState<"create" | "join">("create");

  return (
    <form action={action} noValidate className="space-y-4">
      <h2 className="text-base font-semibold">新規登録</h2>

      <fieldset className="space-y-2 rounded border border-gray-200 p-3">
        <legend className="px-1 text-sm">登録のしかた</legend>
        {/* 送信後にフォームが初期化されても選択が残るように、defaultChecked を今の選択に合わせる */}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="mode"
            value="create"
            defaultChecked={mode === "create"}
            onChange={() => setMode("create")}
          />
          店舗を作る（owner（管理者）になります）
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="mode"
            value="join"
            defaultChecked={mode === "join"}
            onChange={() => setMode("join")}
          />
          招待コードで参加する（staff（スタッフ）になります）
        </label>
      </fieldset>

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
        autoComplete="new-password"
        hint={`${PASSWORD_MIN}文字以上${PASSWORD_MAX}文字以内で、英字と数字を両方含めてください。`}
        error={state?.fieldErrors?.password}
      />

      {mode === "create" ? (
        <FormField
          key="storeName"
          label={`店舗名（${STORE_NAME_MAX}文字以内）`}
          name="storeName"
          defaultValue={state?.values?.storeName}
          error={state?.fieldErrors?.storeName}
        />
      ) : (
        <FormField
          key="inviteCode"
          label="招待コード（16桁）"
          name="inviteCode"
          autoComplete="off"
          className="font-mono uppercase"
          defaultValue={state?.values?.inviteCode}
          error={state?.fieldErrors?.inviteCode}
        />
      )}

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
        {pending ? "登録中…" : "登録する"}
      </button>

      <p className="text-center text-sm text-gray-600">
        登録済みの方は{" "}
        <Link href="/login" className="text-blue-700 underline">
          ログイン
        </Link>
      </p>
    </form>
  );
}
