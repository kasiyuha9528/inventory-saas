// ビルド結果のうち、ブラウザに配るファイルに、サーバー専用の鍵が混ざっていないかを調べる(5章「秘密の設定値」)
// 使い方(ビルドのあとに実行する): node --env-file=.env.local scripts/check-client-secrets.mjs
// 鍵の値は表示しない。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SECRET_NAMES = ["SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY"];
// ブラウザに配るファイル(JavaScript などと、事前に作った画面の内容)
const TARGETS = [".next/static", ".next/server/app"];
const SERVER_ONLY = /\.(js|map|nft\.json)$/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

const list = TARGETS.flatMap((target) =>
  [...files(target)].filter((path) => target === ".next/static" || !SERVER_ONLY.test(path)),
);
let failed = false;

for (const name of SECRET_NAMES) {
  const value = process.env[name];
  if (!value) {
    console.log(`[未確認] ${name}: 値が設定されていないので、調べられません`);
    failed = true;
    continue;
  }
  const hits = list.filter((path) => readFileSync(path).includes(value));
  if (hits.length) failed = true;
  console.log(`${hits.length ? "[不合格]" : "[合格]  "} ${name}: ${hits.length} 件`);
  for (const path of hits) console.log(`           ${path}`);
}

console.log(`調べたファイル: ${list.length} 件`);
process.exit(failed ? 1 : 0);
