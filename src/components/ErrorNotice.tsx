"use client";

import { useEffect } from "react";
import { GENERIC_MESSAGE } from "@/lib/errors";

type Props = {
  error: unknown;
  /** もう一度読み込んで、表示し直す */
  retry: () => void;
};

/** 想定外のエラーの表示。英語のエラーの内容は画面に出さない(5章「エラーの表示」) */
export default function ErrorNotice({ error, retry }: Props) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // サーバーのログと突き合わせるための番号(エラーの内容は含まれない)
  const digest = (error as { digest?: string } | null)?.digest;

  return (
    <div
      role="alert"
      className="mx-auto my-6 max-w-md space-y-3 rounded-lg border border-red-200 bg-white p-5 text-gray-900"
    >
      <h1 className="text-lg font-bold">画面を表示できませんでした</h1>
      <p className="text-sm">{GENERIC_MESSAGE}</p>
      {digest && <p className="break-all text-xs text-gray-500">エラー番号：{digest}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white"
        >
          もう一度読み込む
        </button>
        {/* 画面全体を読み直して、エラーの状態を持ち越さない */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/products" className="text-sm text-blue-700 underline">
          商品一覧へ
        </a>
      </div>
    </div>
  );
}
