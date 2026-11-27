"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth";
import { rpcErrorMessage } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { inviteCodeError, normalizeInviteCode, storeNameError } from "@/lib/validation";

export type StoreFormState = { error?: string; value?: string } | undefined;

/** 表示中の店舗を切り替える(profiles.last_store_id を更新。所属店舗以外は RLS が拒否) */
export async function switchStore(storeId: string) {
  const { userId } = await getAppContext();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("profiles")
    .update({ last_store_id: storeId })
    .eq("id", userId)
    .select("id");

  if (error || !data?.length) {
    console.error("[switchStore]", error?.message);
    return;
  }

  revalidatePath("/", "layout");
  redirect("/products");
}

/** 招待コードで店舗に staff として参加する(判定は RPC join_store) */
export async function joinStore(
  _prev: StoreFormState,
  formData: FormData,
): Promise<StoreFormState> {
  const code = normalizeInviteCode(String(formData.get("inviteCode") ?? ""));
  const invalid = inviteCodeError(code);
  if (invalid) return { error: invalid, value: code };

  await getAppContext();
  const supabase = await createClient();
  const { error } = await supabase.rpc("join_store", { p_code: code });
  if (error) return { error: rpcErrorMessage(error), value: code };

  revalidatePath("/", "layout");
  redirect("/products");
}

async function createStoreWith(
  rpc: "create_store" | "create_first_store",
  formData: FormData,
): Promise<StoreFormState> {
  const name = String(formData.get("storeName") ?? "").trim();
  const invalid = storeNameError(name);
  if (invalid) return { error: invalid, value: name };

  await getAppContext();
  const supabase = await createClient();
  const { error } = await supabase.rpc(rpc, { p_name: name });
  if (error) return { error: rpcErrorMessage(error), value: name };

  revalidatePath("/", "layout");
  redirect("/products");
}

/** ログイン後のメニューからの店舗作成(許可の判定は RPC create_store の中で行う) */
export async function createStore(_prev: StoreFormState, formData: FormData) {
  return createStoreWith("create_store", formData);
}

/** 一度も店舗を作成・参加していない人の、最初の店舗作成 */
export async function createFirstStore(_prev: StoreFormState, formData: FormData) {
  return createStoreWith("create_first_store", formData);
}
