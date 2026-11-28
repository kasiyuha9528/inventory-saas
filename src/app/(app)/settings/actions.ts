"use server";

// 店舗設定の変更(3-20〜3-24)。owner かどうかは、画面ではなく DB(RLS・RPC・トリガー)が確かめる。
import { revalidatePath } from "next/cache";
import { getAppContext, type Role } from "@/lib/auth";
import { rpcErrorMessage } from "@/lib/errors";
import { isUuid } from "@/lib/products";
import { createClient } from "@/lib/supabase/server";
import { notificationEmailError, storeNameError } from "@/lib/validation";

export type SettingsResult =
  | { ok: true; message: string }
  | { ok: false; error?: string; fieldErrors?: { name?: string; email?: string } };

export type Permission = "can_edit_products" | "can_create_store";

type DbError = { code?: string; message: string; details?: string | null };
type DbResult = { error: DbError | null; data: unknown[] | null };

const forbidden = () => rpcErrorMessage({ code: "P0001", message: "FORBIDDEN" });
const invalidInput = (): SettingsResult => ({
  ok: false,
  error: rpcErrorMessage({ code: "P0001", message: "INVALID_INPUT" }),
});

/** 画面を読み直して、結果を返す。権限がないと、エラーではなく0件になる */
function finish({ error, data }: DbResult, message: string): SettingsResult {
  revalidatePath("/", "layout");
  if (error) return { ok: false, error: rpcErrorMessage(error) };
  if (!data?.length) return { ok: false, error: forbidden() };
  return { ok: true, message };
}

async function client() {
  await getAppContext();
  return createClient();
}

/** 店舗名と通知先メール(3-20)。変えた項目だけを保存する */
export async function updateStore(input: {
  storeId: string;
  name: string;
  email: string;
  originalName: string;
  originalEmail: string;
}): Promise<SettingsResult> {
  const storeId = String(input.storeId);
  const name = String(input.name).trim();
  const email = String(input.email).trim();
  const nameError = storeNameError(name);
  const emailError = notificationEmailError(email);
  if (nameError || emailError) {
    return { ok: false, fieldErrors: { name: nameError ?? undefined, email: emailError ?? undefined } };
  }
  if (!isUuid(storeId)) return invalidInput();

  const changes: { name?: string; notification_email?: string } = {};
  if (name !== String(input.originalName)) changes.name = name;
  if (email !== String(input.originalEmail)) changes.notification_email = email;
  if (Object.keys(changes).length === 0) return { ok: true, message: "変更された項目はありません。" };

  const supabase = await client();
  return finish(
    await supabase.from("stores").update(changes).eq("id", storeId).select("id"),
    "保存しました。",
  );
}

/** 招待コードの再発行(3-21) */
export async function regenerateInvite(storeId: string): Promise<SettingsResult> {
  if (!isUuid(String(storeId))) return invalidInput();
  const supabase = await client();
  const { error } = await supabase.rpc("regenerate_invite", { p_store_id: storeId });
  revalidatePath("/", "layout");
  if (error) return { ok: false, error: rpcErrorMessage(error) };
  return { ok: true, message: "招待コードを再発行しました。古いコードは使えません。" };
}

/** ロールの変更(3-22)。ロールを変えたら、2つの許可はどちらも「なし」に戻す */
export async function changeRole(input: {
  storeId: string;
  userId: string;
  role: Role;
}): Promise<SettingsResult> {
  const { storeId, userId, role } = input;
  if (!isUuid(String(storeId)) || !isUuid(String(userId))) return invalidInput();
  if (role !== "owner" && role !== "staff") return invalidInput();

  const supabase = await client();
  return finish(
    await supabase
      .from("store_members")
      .update({ role, can_edit_products: false, can_create_store: false })
      .eq("store_id", storeId)
      .eq("user_id", userId)
      // 古い画面から同じロールを選んだときに、許可を消さないようにする
      .neq("role", role)
      .select("user_id"),
    "ロールを変更しました。",
  );
}

/** staff への許可の設定(3-23) */
export async function setPermission(input: {
  storeId: string;
  userId: string;
  permission: Permission;
  allowed: boolean;
}): Promise<SettingsResult> {
  const { storeId, userId, permission, allowed } = input;
  if (!isUuid(String(storeId)) || !isUuid(String(userId))) return invalidInput();
  if (permission !== "can_edit_products" && permission !== "can_create_store") return invalidInput();
  if (typeof allowed !== "boolean") return invalidInput();

  const supabase = await client();
  return finish(
    await supabase
      .from("store_members")
      .update({ [permission]: allowed })
      .eq("store_id", storeId)
      .eq("user_id", userId)
      .eq("role", "staff")
      .select("user_id"),
    "許可を変更しました。",
  );
}

/** メンバーの削除(3-24)。店舗から外すだけで、アカウントと履歴の名前は残る */
export async function removeMember(input: {
  storeId: string;
  userId: string;
}): Promise<SettingsResult> {
  const { storeId, userId } = input;
  if (!isUuid(String(storeId)) || !isUuid(String(userId))) return invalidInput();

  const supabase = await client();
  return finish(
    await supabase
      .from("store_members")
      .delete()
      .eq("store_id", storeId)
      .eq("user_id", userId)
      .select("user_id"),
    "メンバーを削除しました。",
  );
}
