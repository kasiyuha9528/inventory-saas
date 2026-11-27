import type { InputHTMLAttributes } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  name: string;
  /** 項目の下に出すエラー */
  error?: string;
  hint?: string;
};

export default function FormField({ label, name, error, hint, className = "", ...input }: Props) {
  const errorId = `${name}-error`;
  return (
    <div>
      <label className="block text-sm">
        {label}
        <input
          {...input}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`mt-1 w-full rounded border px-3 py-2 text-sm ${
            error ? "border-red-500" : "border-gray-300"
          } ${className}`}
        />
      </label>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
