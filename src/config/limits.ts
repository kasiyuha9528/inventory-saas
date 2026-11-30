// 文字数・回数などの設定値(技術メモ8章)。値を変えるときはこのファイルだけを直す。

export const STORE_NAME_MAX = 50;
export const EMAIL_MAX = 254;
// Supabase の認証設定(最小8文字・英字と数字を必須)もそろえること
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;
export const INVITE_CODE_LENGTH = 16;

export const SKU_MAX = 50;
export const PRODUCT_NAME_MAX = 100;
export const QUANTITY_MAX = 999_999;
export const ADJUST_MEMO_MAX = 200;
export const HISTORY_PAGE_SIZE = 10;
// 履歴一覧の期間(開始日と終了日を含む日数)。最初は直近14日間を表示し、最長31日まで指定できる
export const HISTORY_DEFAULT_DAYS = 14;
export const HISTORY_PERIOD_MAX_DAYS = 31;

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;

export const MAIL_RETRY_MAX = 3;
export const MAIL_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
// 1回の送信で返事を待つ時間
export const MAIL_TIMEOUT_MS = 5000;

// 再設定リンクを開いてから、新しいパスワードを設定できる時間
export const RECOVERY_SESSION_MINUTES = 60;
