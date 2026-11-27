import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * サーバー(Server Component / Server Action)用の Supabase クライアント。
 * ログイン状態は Cookie で持ち回る。公開用キーを使うので、権限は常に RLS で決まる。
 */
export async function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY が設定されていません(.env.local を確認してください)",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Server Component からの呼び出しでは Cookie を書けない。
          // ログイン状態の更新は proxy.ts が行うので無視してよい。
        }
      },
    },
  });
}
