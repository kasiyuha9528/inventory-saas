import { redirect } from "next/navigation";

// ルートは商品一覧へ(未ログインなら proxy.ts が /login へ案内する)
export default function Home() {
  redirect("/products");
}
