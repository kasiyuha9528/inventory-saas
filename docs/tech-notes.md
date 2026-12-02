# 技術メモ：在庫管理SaaS（案件No.34）

Nov 24, 2026

## 1. この文書の位置づけ

本書は開発者向けのメモである。「何を作るか」は[要件定義書：在庫管理SaaS（案件No.34）](requirements.md)が正で、本書は「どう作るか」を書く。両者が食い違う場合は要件定義書を優先し、本書を直す。機能番号（3-1〜3-24）と受け入れ確認項目（1〜14）は要件定義書の番号を使う。文字数や回数などの数値は8章の設定値にまとめ、コードに直接書かない。

### 要件定義書の言葉と実装の名前

画面の文言とエラーメッセージは左の列の言葉を使う。コード上の名前は右の列にそろえる。

| 要件定義書・画面の言葉 | 実装の名前 |
| --- | --- |
| 店舗 | `stores` |
| メンバー（店舗への所属） | `store_members` |
| owner（管理者）／staff（スタッフ） | `store_members.role` = `'owner'` / `'staff'` |
| 「商品情報の編集」の許可 | `store_members.can_edit_products` |
| 「新しい店舗の作成」の許可 | `store_members.can_create_store` |
| 招待コード | `store_invites.code` |
| 商品、商品情報（SKU・商品名・発注の目安） | `products`（`sku`, `name`, `threshold`） |
| 在庫数 | `products.stock` |
| 発注の目安 | `products.threshold`（画面では「発注点」「閾値」と書かない） |
| 通知済みかどうか | `products.low_stock_notified` |
| 削除（履歴は残る） | `products.deleted_at` に日時を入れる（論理削除） |
| 在庫履歴 | `stock_logs` |
| 商品登録／入庫／出庫／棚卸し | `stock_logs.type` = `'initial'` / `'inbound'` / `'outbound'` / `'adjustment'` |
| 編集履歴 | `product_edit_logs` |
| 前回使った店舗 | `profiles.last_store_id` |
| ログインの失敗回数 | `private.login_failures` |

履歴一覧の区分は「商品登録」と表示する（`initial` を「初期登録」と訳さない）。メンバーを外す操作の表記は「削除」（「除名」とは書かない）。

## 2. テーブル定義

テーブルは8つ。業務データの7つは `public` スキーマに置き、ログイン失敗の記録だけは画面から一切触れない `private` スキーマに置く。文字数や数値の上限は DB の制約には書かず、アプリの入力チェックで8章の設定値を使う。DB の制約は「変わらないルール」だけにする。

### profiles（利用者）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `id` | uuid | PK、`auth.users(id)` を参照 | Supabase Auth の利用者ID |
| `display_name` | text | NOT NULL | 履歴・メンバー一覧・通知メールに出す名前。メールアドレスの @ より前を入れる（変更画面は作らない） |
| `last_store_id` | uuid | NULL可、`stores(id)` を参照（店舗が消えたら NULL） | 前回使った店舗 |
| `onboarded_at` | timestamptz | NULL可 | 初めて店舗を作ったか参加した日時。NULL の人だけが許可なしで店舗を作れる（5章） |
| `created_at` | timestamptz | 初期値 `now()` |  |

### stores（店舗）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `id` | uuid | PK、初期値 `gen_random_uuid()` |  |
| `name` | text | NOT NULL | 店舗名 |
| `notification_email` | text | NOT NULL | 通知先メール。初期値は作成者のメールアドレス |
| `created_by` | uuid | `profiles(id)` を参照 | 作成した人 |
| `created_at` | timestamptz | 初期値 `now()` |  |

### store\_members（店舗への所属）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `store_id` | uuid | PKの一部、`stores(id)` を参照 |  |
| `user_id` | uuid | PKの一部、`profiles(id)` を参照 |  |
| `role` | text | NOT NULL、`CHECK (role IN ('owner','staff'))` | ロール |
| `can_edit_products` | boolean | NOT NULL、初期値 false | 商品情報の編集の許可。owner は値に関係なく可 |
| `can_create_store` | boolean | NOT NULL、初期値 false | 新しい店舗の作成の許可。owner は値に関係なく可 |
| `joined_at` | timestamptz | 初期値 `now()` | 参加日 |

### store\_invites（招待コード）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `store_id` | uuid | PK、`stores(id)` を参照 | 1店舗1コード |
| `code` | text | NOT NULL、UNIQUE、`CHECK (code ~ '^[A-HJ-NP-Z2-9]{16}$')` | 0・O・1・I を除いた英大文字と数字の16桁 |
| `updated_at` | timestamptz | 初期値 `now()` | 最後に発行した日時 |

### products（商品）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `id` | uuid | PK、初期値 `gen_random_uuid()` |  |
| `store_id` | uuid | NOT NULL、`stores(id)` を参照 |  |
| `sku` | text | NOT NULL | SKU |
| `name` | text | NOT NULL | 商品名 |
| `stock` | integer | NOT NULL、`CHECK (stock >= 0)` | 在庫数。RPC関数以外からは更新しない |
| `threshold` | integer | NOT NULL、`CHECK (threshold >= 0)` | 発注の目安 |
| `low_stock_notified` | boolean | NOT NULL、初期値 false | 通知済みかどうか |
| `deleted_at` | timestamptz | NULL可 | 削除した日時。NULL なら一覧に出る商品 |
| `created_at` / `updated_at` | timestamptz | 初期値 `now()` |  |

### stock\_logs（在庫履歴）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `id` | bigint | PK、自動採番 |  |
| `store_id` | uuid | NOT NULL | 商品と同じ店舗（3章の複合外部キーで保証） |
| `product_id` | uuid | NOT NULL |  |
| `user_id` | uuid | NOT NULL、`profiles(id)` を参照 | 操作した人 |
| `type` | text | NOT NULL、`CHECK (type IN ('initial','inbound','outbound','adjustment'))` | 区分 |
| `delta` | integer | NOT NULL | 増えた数（+）か減った数（−） |
| `stock_after` | integer | NOT NULL、`CHECK (stock_after >= 0)` | 変化した後の在庫数 |
| `memo` | text | NULL可。`adjustment` のときは必須（CHECK） | 理由 |
| `created_at` | timestamptz | 初期値 `now()` | 操作日時 |

### product\_edit\_logs（編集履歴）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `id` | bigint | PK、自動採番 |  |
| `store_id` | uuid | NOT NULL |  |
| `product_id` | uuid | NOT NULL |  |
| `user_id` | uuid | NOT NULL、`profiles(id)` を参照 | 変更した人（トリガーが `auth.uid()` を入れる） |
| `kind` | text | NOT NULL、`CHECK (kind IN ('edit','delete'))` | 編集か削除か |
| `changes` | jsonb | NOT NULL、初期値 `'[]'` | `[{"field":"threshold","before":"3","after":"5"}]` の形 |
| `created_at` | timestamptz | 初期値 `now()` |  |

### private.login\_failures（ログインの失敗回数）

| 列 | 型 | 制約・初期値 | 説明 |
| --- | --- | --- | --- |
| `email` | text | PK（小文字にそろえて保存） | ログインに使われたメールアドレス |
| `failed_count` | integer | NOT NULL、初期値 0 | 続けて失敗した回数 |
| `locked_until` | timestamptz | NULL可 | この日時までログインさせない |
| `updated_at` | timestamptz | 初期値 `now()` |  |

## 3. 制約とインデックス

### 制約

| 対象 | 制約 | 目的（要件定義書） |
| --- | --- | --- |
| `products` | `UNIQUE (store_id, sku)`（`deleted_at` の有無を問わない） | 削除した商品と同じ SKU を使わせない（3-11、3-12、受け入れ11） |
| `products` | `UNIQUE (id, store_id)` | 履歴からの複合外部キーの参照先 |
| `products` | `CHECK (stock >= 0)` | 在庫を 0 未満にしない（3-15、受け入れ3） |
| `stock_logs`、`product_edit_logs` | `FOREIGN KEY (product_id, store_id) REFERENCES products (id, store_id)` | 履歴の店舗と商品の店舗が食い違わないようにする。商品は物理的には消さないので `ON DELETE` は指定しない（消そうとするとエラー） |
| `stock_logs` | `CHECK (type <> 'adjustment' OR length(trim(coalesce(memo, ''))) > 0)` | 棚卸しの理由を必須にする（3-16）。CHECK は結果が NULL だと通るので `coalesce` が必要 |
| `stock_logs` | `CHECK (delta <> 0 OR type = 'initial')` | 変化がない履歴を作らない（初期在庫0個の「商品登録」だけは記録する） |
| `store_members` | owner が0人になる変更を拒否するトリガー（5章） | 自分自身の降格・削除の禁止を、RLS だけでなく DB でも守る（3-22、3-24） |

### インデックス

| インデックス | 使う場面 |
| --- | --- |
| `products (store_id, deleted_at, sku)` | 商品一覧・検索（3-9、受け入れ6） |
| `stock_logs (store_id, created_at DESC)` | 履歴一覧の在庫履歴（3-17） |
| `stock_logs (product_id, created_at DESC)` | 商品詳細の在庫履歴（3-10） |
| `product_edit_logs (store_id, created_at DESC)` | 履歴一覧の編集履歴（3-18） |
| `product_edit_logs (product_id, created_at DESC)` | 商品詳細の編集履歴（3-10） |
| `store_members (user_id)` | 自分が所属する店舗の一覧と、RLS の所属チェック（すべての問い合わせで使うので必須） |

商品一覧は、表示中の店舗の商品を一度に読み込み（取得件数の上限があるので1000件ずつ）、検索と「発注が必要な商品だけ表示」は画面の中で絞り込む（大文字と小文字は区別しない部分一致）。入力のたびの通信がなく、2つの列を比べる絞り込みも簡単なためである。ほかの人の変更は、再読み込みで反映される。並び順は `created_at` の新しい順で読み込み、見出しを押したときの並べ替え（SKU・商品名・在庫数・発注の目安）も画面の中で行う。SKU と商品名は `Intl.Collator('ja', { numeric: true })` で比べ、同じ値なら登録が新しい順にする。並べ替えの状態は URL に持たせない（画面を離れると最初に戻る）。表は見出しを固定し（`sticky`）、表の中だけを縦にスクロールする（2026/11/30 追加）。件数が大きく増えたら、DB での検索（`ILIKE` と `pg_trgm` のインデックス）とページ分けに切り替える。

画面の細かい決まり：状態は「在庫数が0なら在庫切れ、発注の目安より少なければ発注が必要、それ以外は適正」の順に判定する（絞り込みは在庫数が発注の目安より少ない商品だけなので、在庫0・発注の目安0は含まれない）。SKU は大文字と小文字を区別する。削除した商品の `/products/[id]` は「（削除済み）」を付けて閲覧だけできる。表示中ではない所属店舗の商品を開いた場合は、店舗を切り替えて開くボタンを出す。商品の編集は、画面を開いたときの値から変えた項目だけを保存する。

商品情報の編集で同時に操作されたとき（楽観チェック、2026/12/03 追加）：保存の UPDATE に「変えた項目が、画面を開いたときの値のままであること」を条件として足す（変えた項目ごとに `.eq()`）。`updated_at` は入出庫でも変わるので、条件には使わない。別々の項目を同時に変えた場合は、どちらも保存される。更新が0件だったときは商品を読み直し、見つからなければ「商品が見つかりません。」、削除済みなら「この商品は削除されています。」、変えた項目の今の値が開いたときと違えば「商品情報が変更されています。再読み込みを行ってから、もう一度編集してください。」、どれでもなければ権限がないとして `FORBIDDEN` の文言を出す。最後の場合だけ画面を読み直さないので、再読み込みするまで、古い値をもとにした保存は通らない。2人が同じ値に変えた場合も、後の人にはこの文言を出す。このチェックは Server Action の中だけで行う（使いやすさのための仕組みで、権限の境目ではないため）。画面を通さない直接の更新はチェックを通らないが、編集履歴はトリガーが記録する。在庫の増減・棚卸し・削除は、RPC関数の中の `FOR UPDATE`（悲観ロック）で1件ずつ順番に処理する（5章）。

入出庫と棚卸しの決まり：確認画面は出さない。一覧の入出庫の欄はフォームにせず、Enter キーでは実行しない。数量が1〜999,999 の整数でなければ「数量は1以上の整数で入力してください。」を表示する。入庫で在庫数が999,999を超える場合は、Server Action で確かめて「在庫数が999,999を超えるため、入庫できません。」を表示する。上限は DB では確かめないため、ほぼ同時の入庫や、画面を通さない呼び出しでは超える可能性がある。成功の表示は画面の下に出し（絞り込みで行が消えても残る）、失敗した場合も一覧を読み直す。棚卸しの画面に出す差は目安で、サーバーには送らない。

店舗設定の決まり：すべての変更の前に確認画面を出す。許可は ON／OFF のスイッチ（`role="switch"` と `aria-checked` を持つボタン）で表示し、押すと確認画面を出す。スイッチは保存済みの値を表示するので、キャンセルすると元のままになる（2026/11/30 変更）。入力に誤りがあるときや、何も変えていないとき（「変更された項目はありません。」と表示）は、確認画面を出さない。通知先メールが空欄の場合も「メールアドレスの形式が正しくありません。」を表示する。メンバー一覧（メールアドレスを含む）は全メンバーが見られ、staff は閲覧のみ。自分の行には操作を出さず、owner の行の許可は「常に可」と表示する。ロールを変えると、`can_edit_products` と `can_create_store` はどちらも false にする（以前の許可が復活しないようにするため）。確認画面で許可の説明を出すのは、staff にするときだけ。

履歴一覧の決まり：タブ・区分・期間・ページは URL に持たせる。区分は在庫履歴のタブだけに出す。期間は日本時間で判定し、終了日はその日の終わりまで含める。期間の指定がない（URL に `from` と `to` がない）ときは、今日を含む直近 `HISTORY_DEFAULT_DAYS` 日間にする。片方だけの指定、開始日が終了日より後、`HISTORY_PERIOD_MAX_DAYS` 日を超える期間、未来の日付は、エラーを表示して履歴は表示しない（2026/11/30 変更。DB は全期間を検索できるが、画面とサーバーの入力チェックで範囲を制限する）。条件を変えると1ページ目に戻り、タブを切り替えると期間だけを引き継ぐ。条件に合う履歴がなければ「条件に一致する履歴はありません。」を表示する。表示するのは表示中の店舗の履歴だけで、RLS に加えて問い合わせでも店舗を指定する。

## 4. RLSポリシー

`public` の7テーブルすべてで RLS を有効にする。「書き込みは RPC関数だけ」としたものは、`authenticated` と `anon` から INSERT / UPDATE / DELETE の権限を取り上げ（`REVOKE`）、RLS と二重に守る。

### 判定用の関数

`store_members` のポリシーが `store_members` 自身を参照すると無限ループになるため、判定は `SECURITY DEFINER` の関数にまとめてどのポリシーからもこれを呼ぶ。

| 関数 | 返すもの |
| --- | --- |
| `is_member(store_id)` | ログイン中の人がその店舗に所属していれば true |
| `is_owner(store_id)` | その店舗で owner なら true |
| `can_edit_products(store_id)` | owner、または `can_edit_products = true` なら true |
| `can_create_store()` | どこかの店舗で owner、または `can_create_store = true` の所属があれば true |

### テーブルごとの条件

| テーブル | 参照（SELECT） | 追加（INSERT） | 更新（UPDATE） | 削除（DELETE） |
| --- | --- | --- | --- | --- |
| `profiles` | 自分と、同じ店舗に所属したことのある人（履歴に名前を出すため。店舗を外された人も、その店舗の履歴にいれば参照可） | 不可（`auth.users` への登録時のトリガーで作る） | 自分の行の `display_name` と `last_store_id` のみ。`last_store_id` は所属している店舗だけ | 不可 |
| `stores` | `is_member(id)` | 不可（RPC関数 `create_store`） | `is_owner(id)`。`name` と `notification_email` のみ | 不可 |
| `store_members` | `is_member(store_id)` | 不可（RPC関数 `create_store` / `join_store`） | `is_owner(store_id)` かつ `user_id <> auth.uid()`。`role`・`can_edit_products`・`can_create_store` のみ | `is_owner(store_id)` かつ `user_id <> auth.uid()` |
| `store_invites` | `is_owner(store_id)` | 不可（RPC関数） | 不可（RPC関数 `regenerate_invite`） | 不可 |
| `products` | `is_member(store_id)` | 不可（RPC関数 `create_product`） | `can_edit_products(store_id)`。列単位の GRANT で `sku`・`name`・`threshold` だけ更新可。`stock`・`low_stock_notified`・`deleted_at` は画面から更新不可 | 不可（削除は RPC関数 `delete_product`） |
| `stock_logs` | `is_member(store_id)` | 不可（RPC関数） | 不可 | 不可 |
| `product_edit_logs` | `is_member(store_id)` | 不可（トリガー） | 不可 | 不可 |

`private.login_failures` は API に公開しないスキーマに置き、`supabase_auth_admin` とサーバー側（service role）だけに権限を与える（6章）。`low_stock_notified` は RPC関数の中で true にし、メール送信に失敗したときだけサーバー側（`SUPABASE_SERVICE_ROLE_KEY`）で false に戻す（7章）。

サーバー用の鍵（`service_role`）には、テーブルの権限が自動では付いていなかったので、サーバーからテーブルを直接読み書きする列だけを `0006` で許可する：`store_invites` の `store_id`・`code` の SELECT（招待コードでの新規登録の事前確認）と、`products` の `id` の SELECT、`low_stock_notified` の UPDATE（通知の記録を戻す）。サーバーからの直接の読み書きを増やすときは、必要な列の GRANT をマイグレーションに追加する。

## 5. RPC関数とトリガー

RPC関数はすべて `SECURITY DEFINER` と `SET search_path = ''` で作り、関数の最初で権限を確かめる。失敗したときは下の「エラーコード」を `RAISE EXCEPTION` のメッセージで返し、画面側で要件定義書の日本語に変える。

日本語の文章に値が必要なエラーは、`DETAIL` に JSON を添える（画面側では supabase-js の `error.details` で受け取る）。

| エラーコード | `DETAIL` |
| --- | --- |
| `INSUFFICIENT_STOCK` | `{"stock": 現在の在庫数, "requested": 出庫しようとした数}` |
| `ALREADY_MEMBER` | `{"store_name": "店舗名"}` |
| `SKU_TAKEN_BY_DELETED` | `{"product_name": "削除した商品の名前"}` |

表のコードのほかに、空欄や負の数など、画面を通さない呼び出しだけで起きる入力の誤りは `INVALID_INPUT` を返す。

関数は作った直後は誰でも実行できる状態になる（スキーマ単位の `ALTER DEFAULT PRIVILEGES` では取り消せない）。マイグレーションで関数を追加したら、必ず `REVOKE` してから必要な相手にだけ `GRANT` する。

### RPC関数

| 関数 | やること | 権限の確認 | エラーコード | 機能 |
| --- | --- | --- | --- | --- |
| `create_first_store(p_name)` | 新規登録の画面からだけ呼ぶ。`stores`・`store_invites`・`store_members`（owner）を1つのトランザクションで作り、`last_store_id` と `onboarded_at` を更新する | `profiles.onboarded_at` が NULL（店舗を作ったことも参加したこともない） | `FORBIDDEN` | 3-1 |
| `create_store(p_name)` | ログイン後のメニューから呼ぶ。作るものは `create_first_store` と同じ | `can_create_store()`。すべての店舗から外された人は所属がないので作れない | `FORBIDDEN` | 3-8 |
| `join_store(p_code)` | コードを大文字にして照合し、staff として所属を追加する。`onboarded_at` が NULL なら日時を入れる | ログイン中であること | `INVALID_INVITE`（存在しない・失効を区別しない）、`ALREADY_MEMBER` | 3-2、3-7 |
| `regenerate_invite(p_store_id)` | 新しいコードで上書きする（重複したら作り直す） | `is_owner` | `FORBIDDEN` | 3-21 |
| `create_product(p_store_id, p_sku, p_name, p_stock, p_threshold)` | 商品を登録し、`initial` の在庫履歴を同じトランザクションで記録する。通知はしない | `is_member` | `SKU_TAKEN`、`SKU_TAKEN_BY_DELETED`、`FORBIDDEN` | 3-11 |
| `change_stock(p_product_id, p_type, p_qty)` | `p_type` は `inbound` か `outbound`。対象行を `SELECT … FOR UPDATE` でロックし、在庫を増減して履歴を記録する。入庫で発注の目安以上に戻ったら `low_stock_notified` を false にする | `is_member`、削除済みでないこと | `INSUFFICIENT_STOCK`、`INVALID_QTY`、`FORBIDDEN` | 3-14、3-15 |
| `adjust_stock(p_product_id, p_actual, p_memo)` | ロックしたあとで「実際の在庫数 − 現在の在庫数」を計算する。画面で計算した差を受け取らないのは、その間に他の人が入出庫してもずれないようにするため | `is_member`、削除済みでないこと | `NO_DIFFERENCE`、`MEMO_REQUIRED`、`FORBIDDEN` | 3-16 |
| `list_store_members(p_store_id)` | メンバーの名前・メールアドレス（`auth.users`）・ロール・許可・参加日を返す | `is_member` | `FORBIDDEN` | 3-22〜3-24 |
| `delete_product(p_product_id)` | `deleted_at = now()` にする（編集履歴はトリガーが記録） | `is_owner` | `FORBIDDEN` | 3-13 |

`change_stock` と `adjust_stock` は、在庫が減って発注の目安未満になり、「まだ通知済みでない」か「直前の在庫数が発注の目安以上だった」ときに `should_notify = true` を返す。後の条件は、発注の目安を下げる編集で通知済みのまま「適正」になった商品が、改めて未満になった場合のためである。在庫の変更はここで確定し、メール送信はトランザクションの外で行う（7章）。

### サーバー専用の RPC関数（ログイン失敗のロック）

`private` スキーマは API に公開しないため、サーバー側のキーでも supabase-js からテーブルを直接は読み書きできない。そこで `public` に次の窓口を作り、`service_role` だけに実行を許可する。回数と分数は `limits.ts` の値を引数で渡す。メールアドレスは関数の中で小文字にそろえる。

| 関数 | やること | 機能 |
| --- | --- | --- |
| `get_login_lock(p_email)` | ロック中なら解除される日時、そうでなければ NULL を返す | 3-3 |
| `record_login_failure(p_email, p_max_failures, p_lock_minutes)` | 失敗を1回記録し、ロックされたら解除される日時を返す。ロック中は回数も期限も変えない。期限切れのあとは数え直す | 3-3 |
| `reset_login_failures(p_email)` | 回数を 0 に戻す | 3-3 |

### トリガー

| トリガー | いつ動くか | やること |
| --- | --- | --- |
| `on_auth_user_created` | `auth.users` に利用者が追加されたとき | `profiles` を作る。`display_name` は登録したメールアドレスの @ より前 |
| `products_check_sku` | `products` の `sku`・`name` の更新前 | 前後の空白を除く。SKU を変えた場合は重複を調べ、`SKU_TAKEN` か `SKU_TAKEN_BY_DELETED` を返す（画面を通さない編集でも区別するため） |
| `products_set_updated_at` | `products` の更新前 | `updated_at = now()` |
| `products_edit_log` | `products` の更新後 | `sku`・`name`・`threshold` の変化を `changes` にまとめて `product_edit_logs` に1行記録する。`deleted_at` が NULL から値に変わったら `kind = 'delete'`。`stock` と `low_stock_notified` だけの変化では記録しない。`user_id` は `auth.uid()` |
| `store_members_guard` | `store_members` の更新・削除の前 | 自分自身の行の変更・削除と、店舗の owner が0人になる変更を拒否する |

**アカウントの削除（2026/11/30 追加）**：画面からは削除できず、運営者が Supabase の管理画面（Authentication → Users）か SQL で行う。`auth.users` を消すと `profiles`、`store_members` の順に自動で消える（`on delete cascade`）。`stock_logs` と `product_edit_logs` の `user_id` は削除を許さない外部キーなので、履歴が1件でもある人は削除がエラーになり、全体が取り消される。所属の自動削除でも `store_members_guard` が動くので、店舗のただ1人の owner も削除できない。SQL エディターでは `auth.uid()` が空になるが、「owner が0人になる」の判定は誰が操作しても通る。ただし、DB の管理者がトリガーを止めた（`alter table … disable trigger`）状態では防げない。owner が0人の店舗ができた場合は、運営者が SQL で残っているメンバーのロールを `owner` に戻す。この動きは、開発用の DB で `supabase/tests/account-deletion-check.sql` を実行して確かめた（2026/11/30、ALL TESTS PASSED。最後に取り消すのでデータは残らない）。

**すべての店舗から外された人**：許可なしでは店舗を作れない（2026/11/24 決定）。ログインすると「所属している店舗がありません。招待コードで参加してください。」という画面を出し、招待コードでの参加（3-7）だけをできるようにする。

## 6. 認証の設定

Supabase Auth のメールアドレス＋パスワードを使う。Next.js 側は `@supabase/ssr` でセッションを Cookie に保存し、ログインとログアウトは Server Action で行う。

| 項目 | 設定・実装 | 要件定義書 |
| --- | --- | --- |
| パスワードのルール | Supabase の認証設定で最小8文字・英字と数字を必須にする。画面でも同じチェックをして日本語で表示する。72文字の上限はパスワードの暗号化方式（bcrypt）の上限に合わせたもの | 3-1、5章 |
| 新規登録時の確認メール | Supabase の「Confirm email」のオン／オフで切り替える。オンにする（2026/11/24 決定） | 3-1 |
| ログイン状態の保持 | Supabase のセッション設定の「操作がないときのタイムアウト」を7日にする。この設定は Pro プラン以上で使える | 5章 |
| パスワードの再設定 | `resetPasswordForEmail` でメールを送り、リンク先の画面で新しいパスワードを設定する。リンクの有効期限は Supabase の設定で1時間。登録のないメールアドレスでも同じ表示を返す | 3-5 |
| エラー表示 | ログイン失敗は「メールアドレスまたはパスワードが正しくありません。」に統一し、Supabase の英語のエラーをそのまま出さない | 3-3 |

### ログイン失敗のロック（5回で15分）

Supabase の標準の回数制限は接続元（IP アドレス）ごとで、アカウントごとのロックはない。アカウントごとのロックを確実に入れられる「Password Verification Hook」は、Supabase の Team プランと Enterprise プランでしか使えない。そのため、Pro プランのまま方法Aで実装する（2026/11/24 決定）。方法Bは、将来プランを上げたときの参考として残す。

| 方法 | やり方 | 良い点 | 気になる点 |
| --- | --- | --- | --- |
| A. サーバー経由で判定する（Pro プラン）（おすすめ） | ログインの Server Action で、まず `private.login_failures` を見てロック中なら断る。失敗したら回数を足し、5回目で `locked_until` に15分後を入れる。成功したら回数を 0 に戻す。あわせて Supabase の CAPTCHA 保護を有効にし、画面を通さない直接のログインを難しくする | 追加費用がかからない | Supabase のログイン窓口を直接呼ぶと、ロックを通らずに試せてしまう。CAPTCHA と接続元ごとの回数制限で補う |
| B. Password Verification Hook（Team プラン以上） | Supabase Auth がパスワードを確かめるたびにフックを呼び、失敗が5回続いたら 15分間 `reject` を返す | どの経路のログインでも確実にロックできる | 料金プランが大幅に上がる |

受け入れ確認13は画面からのログインで確かめるので、方法Aで合格できる。判定処理は1か所（ログインの Server Action）にまとめ、将来方法Bに切り替えやすくしておく。

## 7. 通知メールの処理の流れ

在庫の変更とメール送信を分け、メールが失敗しても在庫の変更は取り消さない。同時に2人が出庫してもメールが2通飛ばないように、「通知済み」はロック中に先に立て、失敗したときだけ戻す。

1. 画面で出庫（または減る棚卸し）を押すと、Server Action が `change_stock`（または `adjust_stock`）を呼ぶ
2. RPC関数の中で、在庫を減らして履歴を記録する。発注の目安未満になり、`low_stock_notified` が false か、直前の在庫数が発注の目安以上だったなら、同じトランザクションで true にして `should_notify = true` を返す
3. `should_notify` が true なら、Server Action が Resend でメールを送る。失敗したら1秒・2秒・4秒と間隔を空けて最大3回やり直す
4. 3回やり直しても失敗したら、サーバー側（service role）で `low_stock_notified` を false に戻し、エラーをサーバーのログに残す。次に在庫が減ったときにまた通知の対象になる
5. 画面には結果を返す。成功なら通常の完了表示、メールだけ失敗したら「在庫は更新しました。ただし通知メールの送信に失敗しました。次回の在庫減少時に再送します。」と表示する

入庫や増える棚卸しで発注の目安以上に戻ったときは、RPC関数の中で `low_stock_notified` を false にする。商品情報の編集で発注の目安を変えただけでは、通知もフラグの変更もしない。

**送信の決まり**：Resend の API を直接呼び（`src/lib/mail.ts`）、本文はテキスト形式にする。1回の送信は `MAIL_TIMEOUT_MS` で打ち切る。やり直しには冪等キー（`Idempotency-Key`）を付け、返事がないときと、同じキーの要求が処理中のときは同じキーを使う（二重送信を防ぐため）。明確なエラーが返ったときは新しいキーにする。失敗した要求に同じキーを使った場合の Resend の動きは、公式の説明で確認できなかったためである。画面は送信が終わるまで処理中のままにする。サーバーのログに宛先は残さない。在庫の更新の直後にサーバーが止まると、「通知済み」のままメールが送られない可能性がある。

**環境変数**：`RESEND_API_KEY`、`MAIL_FROM`（送信元）、`APP_URL`（商品の画面の URL の先頭）。いずれもサーバーでだけ使う。送信元が `onboarding@resend.dev` の間は、Resend に登録した本人のアドレスにしか届かないので、本番では独自ドメインが必要である。

**メールの中身**：宛先は `stores.notification_email`。件名は「【在庫管理】（店舗名）：（商品名）が発注の目安を下回りました」。本文は要件定義書 3-19 のひな形のとおりで、宛先の説明、店舗名、商品名、SKU、現在の在庫数、発注の目安、操作した人の `display_name`、商品画面の URL（本番のドメイン + `/products/{id}`）、送信専用であることと通知先の変え方を入れる。送信者の表示名は `MAIL_FROM` に `在庫管理システム <noreply@（独自ドメイン）>` の形で書く（2026/11/30 変更）。`RESEND_API_KEY` はサーバーでだけ使う。

## 8. 設定値の一覧

文字数や回数などの数値（2026/11/24 確定）は、`src/config/limits.ts` の定数にまとめ、画面の入力チェックと Server Action の両方から使う。値を変えるときはこのファイルだけを直す。Supabase の管理画面で設定するものは「設定場所」に書く。

| 定数名 | 値 | 設定場所 | 機能 |
| --- | --- | --- | --- |
| `STORE_NAME_MAX` | 50 | `limits.ts` | 3-1、3-8、3-20 |
| `EMAIL_MAX` | 254 | `limits.ts` | 3-1、3-2、3-20 |
| `PASSWORD_MIN` / `PASSWORD_MAX` | 8 / 72 | `limits.ts` と Supabase の認証設定 | 3-1、3-5 |
| `SKU_MAX` | 50（半角英数字と `-` `_`） | `limits.ts` | 3-11、3-12 |
| `PRODUCT_NAME_MAX` | 100 | `limits.ts` | 3-11、3-12 |
| `QUANTITY_MAX` | 999,999 | `limits.ts` | 3-11、3-12、3-14〜3-16 |
| `ADJUST_MEMO_MAX` | 200 | `limits.ts` | 3-16 |
| `HISTORY_PAGE_SIZE` | 10 | `limits.ts` | 3-17、3-18 |
| `HISTORY_PERIOD_MAX_DAYS` | 31（開始日と終了日を含む。2026/11/30 追加） | `limits.ts` | 3-17、3-18 |
| `HISTORY_DEFAULT_DAYS` | 14（今日を含む。2026/11/30 追加） | `limits.ts` | 3-17、3-18 |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCK_MINUTES` | 5 / 15 | `limits.ts`（6章の方法A） | 3-3 |
| `MAIL_RETRY_MAX` | 3（間隔 1・2・4秒） | `limits.ts` | 3-19 |
| `MAIL_TIMEOUT_MS` | 5000（1回の送信の待ち時間。要件にはない値） | `limits.ts` | 3-19 |
| 操作がないときのタイムアウト | 7日 | Supabase：Auth のセッション設定 | 5章 |
| 再設定リンクの有効期限 | 1時間 | Supabase：Auth のメール設定 | 3-5 |
| 新規登録時の確認メール | オン | Supabase：Auth の「Confirm email」 | 3-1 |

**Supabase の料金プラン**：本番は Pro プラン以上が必要。「操作がないときのタイムアウト」と、要件定義書の「1日1回・7日分のバックアップ」が Pro プランの機能だからである。開発中は無料プランでよい。

## 9. 機能番号と実装の対応表

「フェーズ」は CLAUDE.md の開発ステップの番号。各フェーズの完了は、右端の受け入れ確認項目を通すことで確かめる。

| 機能 | 画面（パス） | 使う RPC関数・テーブル | フェーズ | 受け入れ確認 |
| --- | --- | --- | --- | --- |
| 3-1 新規登録（店舗を作る） | `/signup` | Supabase Auth、`create_first_store` | 2 | — |
| 3-2 新規登録（招待コードで参加する） | `/signup` | Supabase Auth、`join_store` | 2 | 1 |
| 3-3 ログイン | `/login` | Supabase Auth、`private.login_failures`、`profiles.last_store_id` | 2 | 9、13 |
| 3-4 ログアウト | メニュー | Supabase Auth | 2 | — |
| 3-5 パスワードの再設定 | `/login`、再設定用の画面 | Supabase Auth | 2 | 14 |
| 3-6 店舗の切り替え | メニュー | `store_members`、`profiles.last_store_id` | 2 | 9 |
| 3-7 別の店舗への参加 | メニュー | `join_store` | 2 | 9 |
| 3-8 新しい店舗の作成 | メニュー | `create_store`、`can_create_store()` | 2 | 10 |
| 3-9 商品一覧の閲覧 | `/products` | `products` | 3 | 6 |
| 3-10 商品詳細の閲覧 | `/products/[id]` | `products`、`stock_logs`、`product_edit_logs` | 3 | — |
| 3-11 商品の登録 | `/products/new` | `create_product` | 3 | 2、11 |
| 3-12 商品情報の編集 | `/products/[id]` | `products` の UPDATE、トリガー `products_edit_log` | 3 | 7、8、11 |
| 3-13 商品の削除 | `/products/[id]` | `delete_product`、トリガー `products_edit_log` | 3 | 1、2、8 |
| 3-14 入庫 | `/products` | `change_stock` | 4 | 4 |
| 3-15 出庫 | `/products` | `change_stock` | 4 | 3、4 |
| 3-16 棚卸し | `/products/[id]` | `adjust_stock` | 4 | 2 |
| 3-17 在庫履歴の閲覧 | `/logs`、`/products/[id]` | `stock_logs`、`profiles` | 4 | 2、12 |
| 3-18 編集履歴の閲覧 | `/logs`、`/products/[id]` | `product_edit_logs`、`profiles` | 4 | 8、12 |
| 3-19 通知メール | — | `change_stock` / `adjust_stock` の `should_notify`、Resend | 5 | 4 |
| 3-20 店舗情報の変更 | `/settings` | `stores` の UPDATE | 5 | 1 |
| 3-21 招待コードの確認・再発行 | `/settings` | `store_invites`、`regenerate_invite` | 5 | 1 |
| 3-22 ロールの変更 | `/settings` | `store_members` の UPDATE、トリガー `store_members_guard` | 5 | — |
| 3-23 staff への許可の設定 | `/settings` | `store_members` の UPDATE | 5 | 7、10 |
| 3-24 メンバーの削除 | `/settings` | `store_members` の DELETE、トリガー `store_members_guard` | 5 | — |

受け入れ確認5（他の店舗のデータ）は特定の機能ではなく、フェーズ1の RLS を作った時点で確かめ、フェーズ6でもう一度確かめる。
