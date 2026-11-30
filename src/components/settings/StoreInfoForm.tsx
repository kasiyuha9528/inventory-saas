"use client";

import { useState, type FormEvent } from "react";
import { updateStore } from "@/app/(app)/settings/actions";
import FormField from "@/components/FormField";
import { ResultMessage, useConfirmedAction } from "@/components/settings/useConfirmedAction";
import { STORE_NAME_MAX } from "@/config/limits";
import type { StoreInfo } from "@/lib/settings";
import { notificationEmailError, storeNameError } from "@/lib/validation";

/** 店舗名と通知先メールの変更(3-20)。owner にだけ表示する */
export default function StoreInfoForm({ storeId, store }: { storeId: string; store: StoreInfo }) {
  const [name, setName] = useState(store.name);
  const [email, setEmail] = useState(store.notificationEmail);
  const { confirm, dialog, result, setResult, pending } = useConfirmedAction();
  const fieldErrors = result && !result.ok ? result.fieldErrors : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const nextName = name.trim();
    const nextEmail = email.trim();

    // 入力に誤りがあるときや変更がないときは、確認画面を出さない
    const nameError = storeNameError(nextName);
    const emailError = notificationEmailError(nextEmail);
    if (nameError || emailError) {
      setResult({
        ok: false,
        fieldErrors: { name: nameError ?? undefined, email: emailError ?? undefined },
      });
      return;
    }
    const changes = [
      nextName !== store.name && `店舗名：${store.name} → ${nextName}`,
      nextEmail !== store.notificationEmail &&
        `通知先メール：${store.notificationEmail} → ${nextEmail}`,
    ].filter(Boolean);
    if (changes.length === 0) {
      setResult({ ok: true, message: "変更された項目はありません。" });
      return;
    }

    confirm({
      description: `店舗情報を変更します。\n${changes.join("\n")}`,
      confirmLabel: "変更する",
      run: async () => {
        const next = await updateStore({
          storeId,
          name: nextName,
          email: nextEmail,
          originalName: store.name,
          originalEmail: store.notificationEmail,
        });
        if (next.ok) {
          setName(nextName);
          setEmail(nextEmail);
        }
        return next;
      },
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <FormField
        label={`店舗名（${STORE_NAME_MAX}文字以内）`}
        name="storeName"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldErrors?.name}
        className="bg-white"
      />
      <FormField
        label="通知先メールアドレス"
        name="notificationEmail"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={fieldErrors?.email}
        hint="在庫数が発注の目安未満になったときの通知メールが届きます。"
        className="bg-white"
      />
      <ResultMessage result={result} />
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        保存する
      </button>
      {dialog}
    </form>
  );
}
