import "server-only";
import type { Role } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type StoreInfo = { name: string; notificationEmail: string };

export type Member = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  canEditProducts: boolean;
  canCreateStore: boolean;
  joinedAt: string;
};

type MemberRow = {
  user_id: string;
  display_name: string;
  email: string;
  role: Role;
  can_edit_products: boolean;
  can_create_store: boolean;
  joined_at: string;
};

function fail(label: string, error: { code?: string; message: string }): never {
  console.error(`[settings ${label}]`, error.code, error.message);
  throw new Error("店舗の設定を取得できませんでした");
}

/** 店舗設定の画面に出す内容。招待コードは owner のときだけ読む(RLS でも owner だけ) */
export async function getSettings(storeId: string, isOwner: boolean) {
  const supabase = await createClient();
  const [storeRes, membersRes, inviteRes] = await Promise.all([
    supabase.from("stores").select("name, notification_email").eq("id", storeId).single(),
    // メールアドレスは auth.users にあるので、所属を確かめる RPC から受け取る
    supabase.rpc("list_store_members", { p_store_id: storeId }),
    isOwner
      ? supabase.from("store_invites").select("code").eq("store_id", storeId).maybeSingle()
      : null,
  ]);

  if (storeRes.error) fail("store", storeRes.error);
  if (membersRes.error) fail("members", membersRes.error);
  if (inviteRes?.error) fail("invite", inviteRes.error);

  const store: StoreInfo = {
    name: storeRes.data.name as string,
    notificationEmail: storeRes.data.notification_email as string,
  };
  const members: Member[] = ((membersRes.data ?? []) as MemberRow[]).map((m) => ({
    userId: m.user_id,
    name: m.display_name,
    email: m.email,
    role: m.role,
    canEditProducts: m.can_edit_products,
    canCreateStore: m.can_create_store,
    joinedAt: m.joined_at,
  }));

  return { store, members, inviteCode: (inviteRes?.data?.code as string | undefined) ?? null };
}
