import "server-only"; // ブラウザ向けのコードから読み込むとビルドが失敗する
import { createClient } from "@supabase/supabase-js";

/**
 * サーバー専用の鍵(service role)を使うクライアント。RLS を通り抜けるので、
 * ログインのロック判定や招待コードの事前確認など、限られた用途にだけ使う。
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が設定されていません(.env.local を確認してください)",
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
