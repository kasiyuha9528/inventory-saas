type Props = {
  /** 保存済みの値。押しても、ここが変わるまで見た目は変わらない */
  checked: boolean;
  /** 読み上げ用の名前(例:「山田の「商品情報の編集」の許可」) */
  label: string;
  disabled?: boolean;
  /** 押したときに呼ぶ。次の値(今と逆)を渡す */
  onToggle?: (next: boolean) => void;
};

/**
 * ON／OFF のスイッチ(3-23)。
 * 押してもすぐには切り替えず、呼び出し側が確認画面を出して保存してから、checked が変わる。
 */
export default function Switch({ checked, label, disabled, onToggle }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onToggle?.(!checked)}
      className="inline-flex items-center gap-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        aria-hidden
        className={`relative inline-block h-5 w-9 rounded-full transition-colors ${
          checked ? "bg-blue-600" : "bg-gray-300"
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4" : ""
          }`}
        />
      </span>
      <span className={`w-6 text-left text-xs ${checked ? "font-semibold text-blue-700" : "text-gray-600"}`}>
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}
