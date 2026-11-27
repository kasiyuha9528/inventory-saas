"use client";

type Props = {
  /** 何が起きるかの説明 */
  description: string;
  confirmLabel: string;
  pending: boolean;
  error?: string;
  onCancel: () => void;
};

/** 大事な操作の前の確認画面。<form> の中に置くと、確定ボタンでそのフォームを送信する */
export default function ConfirmDialog({ description, confirmLabel, pending, error, onCancel }: Props) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="本当に実行しますか？"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
    >
      <div className="w-full max-w-sm space-y-4 rounded-lg bg-white p-5 shadow-xl">
        <h2 className="text-base font-semibold">本当に実行しますか？</h2>
        <p className="break-all text-sm text-gray-700">{description}</p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="rounded border border-gray-300 px-4 py-2 text-sm"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={pending}
            className="rounded bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {pending ? "実行中…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
