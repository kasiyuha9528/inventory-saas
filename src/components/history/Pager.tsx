import Link from "next/link";

type Props = {
  page: number;
  totalPages: number;
  /** そのページを開くリンク先を作る */
  hrefFor: (page: number) => string;
  label: string;
};

export default function Pager({ page, totalPages, hrefFor, label }: Props) {
  if (totalPages <= 1) return null;
  const link = "rounded border border-gray-300 bg-white px-3 py-1";
  const disabled = "rounded border border-gray-200 px-3 py-1 text-gray-400";

  return (
    <nav aria-label={`${label}のページ送り`} className="flex items-center justify-end gap-3 text-sm">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} scroll={false} className={link}>
          前へ
        </Link>
      ) : (
        <span className={disabled}>前へ</span>
      )}
      <span className="tabular-nums">
        {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={hrefFor(page + 1)} scroll={false} className={link}>
          次へ
        </Link>
      ) : (
        <span className={disabled}>次へ</span>
      )}
    </nav>
  );
}
