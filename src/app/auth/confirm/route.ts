// メール内のリンクの受け口。リンクの形式は Supabase のメール設定で指定する:
//   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email    (新規登録の確認)
//   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery (パスワード再設定)
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { RECOVERY_SESSION_MINUTES } from "@/config/limits";
import { completePendingSignup } from "@/lib/pending-signup";
import { RECOVERY_COOKIE } from "@/lib/recovery";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  const failedPath =
    type === "recovery"
      ? "/forgot-password?error=expired"
      : "/login?notice=confirm_failed";

  if (!tokenHash || (type !== "email" && type !== "recovery")) redirect(failedPath);

  const supabase = await createClient();
  // トークンは1回だけ使える。期限切れ・使用済みはエラーになる
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error || !data.user) redirect(failedPath);

  if (type === "recovery") {
    (await cookies()).set(RECOVERY_COOKIE, data.user.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: RECOVERY_SESSION_MINUTES * 60,
    });
    redirect("/reset-password");
  }

  const notice = await completePendingSignup(supabase);
  redirect(notice ? `/products?notice=${notice}` : "/products");
}
