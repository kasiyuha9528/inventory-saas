const dateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** 日本時間の「2026/11/27 09:05」の形にする */
export const formatDateTime = (value: string) => dateTime.format(new Date(value));
