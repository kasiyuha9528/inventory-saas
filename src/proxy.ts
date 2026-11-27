import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// ログインしていない人向け(ログイン済みなら /products へ)
const GUEST_PATHS = ["/login", "/signup"];
// ログインの有無にかかわらず開ける(メールのリンクと、その失敗の案内先)
const OPEN_PATHS = ["/auth/confirm", "/forgot-password"];

/**
 * 全リクエストの入口で行う「軽い」ログイン確認(楽観的チェック)。
 *  - ログイン状態(トークン)の更新
 *  - 未ログインなら /login へ、ログイン済みなら /login・/signup から /products へ
 *    (OPEN_PATHS はそのまま通す)
 * 本当の権限チェックは DB(RLS / RPC)が行うので、ここは入口の案内役。
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return new NextResponse(
      "環境変数 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY が設定されていません(.env.local を確認してください)",
      { status: 500 },
    );
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // トークンの署名を検証し、期限切れなら更新する(DB への問い合わせはしない)
  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims);
  const { pathname } = request.nextUrl;
  const isGuestOnly = GUEST_PATHS.includes(pathname);

  if (!OPEN_PATHS.includes(pathname) && loggedIn === isGuestOnly) {
    const redirect = NextResponse.redirect(
      new URL(loggedIn ? "/products" : "/login", request.url),
    );
    // 更新したログイン Cookie をリダイレクト先にも引き継ぐ
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
