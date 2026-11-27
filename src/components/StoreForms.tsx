"use client";

import { useActionState } from "react";
import { createFirstStore, createStore, joinStore } from "@/app/(app)/store-actions";
import FormField from "@/components/FormField";
import { STORE_NAME_MAX } from "@/config/limits";

const buttonClass =
  "w-full rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

export function JoinStoreForm() {
  const [state, action, pending] = useActionState(joinStore, undefined);
  return (
    <form action={action} noValidate className="space-y-3">
      <FormField
        label="招待コード（16桁）"
        name="inviteCode"
        autoComplete="off"
        className="font-mono uppercase"
        hint="参加した店舗では staff（スタッフ）になります。"
        defaultValue={state?.value}
        error={state?.error}
      />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "参加中…" : "参加する"}
      </button>
    </form>
  );
}

/** @param first 一度も店舗を作成・参加していない人の、最初の店舗作成か */
export function CreateStoreForm({ first = false }: { first?: boolean }) {
  const [state, action, pending] = useActionState(
    first ? createFirstStore : createStore,
    undefined,
  );
  return (
    <form action={action} noValidate className="space-y-3">
      <FormField
        label={`店舗名（${STORE_NAME_MAX}文字以内）`}
        name="storeName"
        hint="作った店舗では owner（管理者）になります。"
        defaultValue={state?.value}
        error={state?.error}
      />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "作成中…" : "作成する"}
      </button>
    </form>
  );
}
