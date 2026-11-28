"use client";

import { useLayoutEffect, useState } from "react";
import { regenerateInvite } from "@/app/(app)/settings/actions";
import { ResultMessage, useConfirmedAction } from "@/components/settings/useConfirmedAction";

const button = "rounded border border-gray-300 bg-white px-3 py-2 text-sm disabled:opacity-50";

/** 招待コードの確認・コピー・再発行(3-21)。owner にだけ表示する */
export default function InviteCodePanel({ storeId, code }: { storeId: string; code: string }) {
  const [copied, setCopied] = useState<string>();
  const { confirm, dialog, result, pending } = useConfirmedAction();

  useLayoutEffect(() => () => setCopied(undefined), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("コピーしました。");
    } catch {
      setCopied("コピーできませんでした。コードを選択してコピーしてください。");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className="break-all rounded bg-gray-100 px-3 py-2 font-mono text-base tracking-wider">
          {code}
        </code>
        <button type="button" onClick={copy} className={button}>
          コピー
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setCopied(undefined);
            confirm({
              description: "招待コードを再発行します。今のコードはすぐ使えなくなります。",
              confirmLabel: "再発行する",
              danger: true,
              run: () => regenerateInvite(storeId),
            });
          }}
          className={button}
        >
          再発行
        </button>
      </div>
      <p className="text-sm text-amber-900">
        このコードを知っている人は、承認なしですぐに参加できます。
      </p>
      {copied && (
        <p role="status" className="text-sm text-gray-700">
          {copied}
        </p>
      )}
      <ResultMessage result={result} />
      {dialog}
    </div>
  );
}
