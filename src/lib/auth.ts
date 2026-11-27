import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "staff";

export type Membership = {
  storeId: string;
  storeName: string;
  role: Role;
  canEditProducts: boolean;
  canCreateStore: boolean;
};

export type AppContext = {
  userId: string;
  displayName: string;
  /** 一度でも店舗を作ったか参加したことがあるか */
  hasOnboarded: boolean;
  memberships: Membership[];
  /** 表示中の店舗(どこにも所属していなければ null) */
  current: Membership | null;
  /** 新しい店舗を作れる人か(いずれかの店舗の owner、または can_create_store) */
  canCreateStore: boolean;
};

/**
 * ログイン中ユーザー・所属店舗・表示中の店舗をまとめて取得する(1リクエスト内ではキャッシュ)。
 * サーバー側では Cookie を信用せず getUser() で本人確認する。
 * 未ログインなら /login へ。
 */
export const getAppContext = cache(async (): Promise<AppContext> => {
  const supabase = await createClient();

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) redirect("/login");

  const [profileRes, membersRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, last_store_id, onboarded_at")
      .eq("id", user.id)
      .single(),
    // 同じ店舗の他の人の行も参照できるので、必ず自分の行に絞る
    supabase
      .from("store_members")
      .select("store_id, role, can_edit_products, can_create_store, stores(name)")
      .eq("user_id", user.id)
      .order("joined_at", { ascending: true }),
  ]);

  // 取得の失敗を「所属なし」と取り違えないように、エラーはそのまま止める
  const error = profileRes.error ?? membersRes.error;
  if (error) {
    console.error("[getAppContext]", error.code, error.message);
    throw new Error("利用者の情報を取得できませんでした");
  }

  const memberships: Membership[] = (membersRes.data ?? []).map((m) => {
    const store = Array.isArray(m.stores) ? m.stores[0] : m.stores;
    return {
      storeId: m.store_id as string,
      storeName: (store?.name as string | undefined) ?? "(名称不明)",
      role: m.role as Role,
      canEditProducts: Boolean(m.can_edit_products),
      canCreateStore: Boolean(m.can_create_store),
    };
  });

  // 前回の店舗から外されていたら、所属している最初の店舗を開く
  const lastStoreId = profileRes.data?.last_store_id as string | null | undefined;
  const current =
    memberships.find((m) => m.storeId === lastStoreId) ?? memberships[0] ?? null;

  return {
    userId: user.id,
    displayName: (profileRes.data?.display_name as string | undefined) ?? "",
    hasOnboarded: Boolean(profileRes.data?.onboarded_at),
    memberships,
    current,
    canCreateStore: memberships.some((m) => m.role === "owner" || m.canCreateStore),
  };
});
