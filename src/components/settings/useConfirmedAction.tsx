"use client";

import { useLayoutEffect, useState, useTransition } from "react";
import type { SettingsResult } from "@/app/(app)/settings/actions";
import ConfirmDialog from "@/components/ConfirmDialog";

type Request = {
  description: string;
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<SettingsResult>;
};

/** 「確認画面を出す → 実行する → 結果を持つ」の流れを、店舗設定の各欄で共通にする */
export function useConfirmedAction() {
  const [request, setRequest] = useState<Request>();
  const [result, setResult] = useState<SettingsResult>();
  const [pending, startTransition] = useTransition();

  // ページを離れても状態が残るので、確認画面と古い結果は離れるときに消す
  useLayoutEffect(
    () => () => {
      setRequest(undefined);
      setResult(undefined);
    },
    [],
  );

  const confirm = (next: Request) => {
    setResult(undefined);
    setRequest(next);
  };

  const dialog = request && (
    <ConfirmDialog
      description={request.description}
      confirmLabel={request.confirmLabel}
      danger={request.danger ?? false}
      pending={pending}
      onCancel={() => setRequest(undefined)}
      onConfirm={() =>
        startTransition(async () => {
          const next = await request.run();
          setResult(next);
          setRequest(undefined);
        })
      }
    />
  );

  return { confirm, dialog, result, setResult, pending };
}

export function ResultMessage({ result }: { result?: SettingsResult }) {
  if (!result) return null;
  if (result.ok) {
    return (
      <p role="status" className="text-sm text-green-700">
        {result.message}
      </p>
    );
  }
  return result.error ? (
    <p role="alert" className="text-sm text-red-600">
      {result.error}
    </p>
  ) : null;
}
