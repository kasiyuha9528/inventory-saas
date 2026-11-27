import { PRODUCT_STATUS_LABEL, productStatus } from "@/lib/product-status";

const style = {
  ok: "bg-green-100 text-green-800",
  low: "bg-amber-100 text-amber-900",
  out: "bg-red-100 text-red-800",
} as const;

export default function StatusBadge({ stock, threshold }: { stock: number; threshold: number }) {
  const status = productStatus(stock, threshold);
  return (
    <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs ${style[status]}`}>
      {PRODUCT_STATUS_LABEL[status]}
    </span>
  );
}
