import type { createClient } from "@/lib/supabase/server";

/**
 * 新規登録のときに入力した店舗名・招待コードを、確認メールのあとまで引き継ぐ。
 * 保存先の user_metadata は本人が書き換えられるが、作成・参加してよいかは
 * RPC 関数が改めて確かめるので、権限の判断には使っていない。
 */
export type PendingSignup =
  | { pending_action: "create"; pending_store_name: string }
  | { pending_action: "join"; pending_invite_code: string };

export type SignupNotice = "create_failed" | "join_failed";

const CLEARED = {
  pending_action: null,
  pending_store_name: null,
  pending_invite_code: null,
};

/**
 * ログイン状態になった直後に呼ぶ。引き継ぐものがなければ何もしない。
 * 想定外の失敗では内容を残すので、次のログインでもう一度実行される。
 * (RPC 関数が二重の作成・参加を防ぐ)
 */
export async function completePendingSignup(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<SignupNotice | null> {
  const { data } = await supabase.auth.getUser();
  const meta = data.user?.user_metadata;
  const action: unknown = meta?.pending_action;
  if (action !== "create" && action !== "join") return null;

  const { error } =
    action === "create"
      ? await supabase.rpc("create_first_store", {
          p_name: String(meta?.pending_store_name ?? ""),
        })
      : await supabase.rpc("join_store", {
          p_code: String(meta?.pending_invite_code ?? ""),
        });

  // FORBIDDEN(作成・参加が済んでいる)と ALREADY_MEMBER は、完了として扱う
  const alreadyDone =
    error?.message === "ALREADY_MEMBER" ||
    (action === "create" && error?.message === "FORBIDDEN");
  const invalidInvite = error?.message === "INVALID_INVITE";

  if (error && !alreadyDone && !invalidInvite) {
    console.error("[pending signup]", error.code, error.message);
    return `${action}_failed`;
  }

  const { error: clearError } = await supabase.auth.updateUser({ data: CLEARED });
  if (clearError) console.error("[pending signup] clear", clearError.message);

  return invalidInvite ? "join_failed" : null;
}
