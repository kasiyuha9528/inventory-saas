"use client";

// いちばん外側の枠(ルートレイアウト)で起きたエラー。枠ごと置き換わるので、html から書く
import ErrorNotice from "@/components/ErrorNotice";
import "./globals.css";

export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="ja">
      <body className="bg-gray-50 p-4">
        <title>エラー｜在庫管理</title>
        <ErrorNotice {...props} />
      </body>
    </html>
  );
}
