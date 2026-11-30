// 表の文字の寄せ方(要件定義書4章「画面共通のルール」)。すべての表でこの値を使う。
// 見出し(th)にも同じ値を使い、列の中身と寄せ方をそろえる。

const base = "px-3 py-2 align-middle";

/** 文字(名前・SKU・理由など): 左寄せ。長い文字は折り返す */
export const textCell = `${base} text-left break-all`;
/** 日時・日付、短い文字: 左寄せで折り返さない */
export const nowrapCell = `${base} text-left whitespace-nowrap`;
/** 数値: 右寄せで桁をそろえる */
export const numberCell = `${base} text-right whitespace-nowrap tabular-nums`;
/** 状態の表示・ボタン・スイッチ: 中央寄せ */
export const centerCell = `${base} text-center whitespace-nowrap`;

/** 中身に合わせた幅にする列(余った幅は文字の列に回す) */
export const fit = "w-px";

export const tableClass = "w-full text-sm";
export const theadClass = "border-b border-gray-200 bg-gray-50 text-xs text-gray-600";
