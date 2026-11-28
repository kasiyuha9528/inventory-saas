import "server-only";
import { randomUUID } from "node:crypto";
import { MAIL_RETRY_DELAYS_MS, MAIL_RETRY_MAX, MAIL_TIMEOUT_MS } from "@/config/limits";

const ENDPOINT = "https://api.resend.com/emails";

export type Mail = { to: string; subject: string; text: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resend でテキストのメールを送る。失敗したら、間隔を空けて最大3回やり直す。
 * 送れたら true。エラーは投げない。
 *
 * 冪等キー(Idempotency-Key): 返事がないときは、送れている可能性があるので同じキーを使い、
 * 二重に届くのを防ぐ。明確なエラーが返ったときは、新しいキーにする。
 */
export async function sendMail(mail: Mail): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!apiKey || !from) {
    console.error("[sendMail] RESEND_API_KEY / MAIL_FROM が設定されていません(.env.local を確認してください)");
    return false;
  }

  const body = JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text });
  let key = randomUUID();

  for (let attempt = 0; attempt <= MAIL_RETRY_MAX; attempt++) {
    if (attempt > 0) await sleep(MAIL_RETRY_DELAYS_MS[attempt - 1]);
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "User-Agent": "inventory-saas",
          "Idempotency-Key": key,
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
      });
      if (response.ok) return true;

      const detail = (await response.json().catch(() => null)) as { name?: string } | null;
      // エラーの文には宛先が含まれることがあるので、ログには種類だけを残す
      console.error(`[sendMail] ${attempt + 1}回目が失敗: HTTP ${response.status} ${detail?.name ?? ""}`);
      // 同じキーの要求がまだ処理中なら、キーを変えない(変えると二重に送るおそれがある)
      if (detail?.name !== "concurrent_idempotent_requests") key = randomUUID();
    } catch (e) {
      console.error(`[sendMail] ${attempt + 1}回目が失敗:`, e instanceof Error ? e.name : "unknown");
    }
  }
  return false;
}
