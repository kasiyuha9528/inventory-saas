# 速さの計測(受け入れ 6)のために、「速度計測」という名前の店舗に商品を100件登録する
#
# 使い方:
#   1. 画面で「速度計測」という名前の店舗を作る(メニューの「別の店舗に参加・作成」)
#   2. その店舗に所属する利用者で実行する
#      powershell -ExecutionPolicy Bypass -File .\supabase\tests\seed-speed-test.ps1
#
# ほかの店舗には登録しない。登録済みの SKU は飛ばすので、途中で止まっても実行し直せる。
# 商品は消せない(削除しても履歴が残る)。計測専用の店舗を使うこと。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

. (Join-Path $PSScriptRoot "common.ps1")

$STORE_NAME = "速度計測"
$TOTAL = 100
$THRESHOLD = 5
$KINDS = @("Tシャツ", "マグカップ", "トートバッグ", "ステッカー", "ノート")

function Stop-Check($Message) {
    Write-Host $Message -ForegroundColor Yellow
    Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null
    exit 1
}

$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,stores(name)&user_id=eq.$userId" $null $token
$targets = @((ConvertTo-Rows $mine.Text) | Where-Object { $_.stores.name -eq $STORE_NAME })
if ($targets.Count -ne 1) {
    Stop-Check "「$STORE_NAME」という名前の店舗が、ちょうど1つ必要です(見つかった数: $($targets.Count))。"
}
$storeId = $targets[0].store_id

$listPath = "/rest/v1/products?select=sku&store_id=eq.$storeId&deleted_at=is.null"
$existing = @((ConvertTo-Rows (Invoke-Api "Get" $listPath $null $token).Text) | ForEach-Object { $_.sku })

Write-Host ""
Write-Host "「$STORE_NAME」に商品を登録します(登録済み: $($existing.Count) 件)"
$added = 0
foreach ($i in 1..$TOTAL) {
    $sku = "PERF-{0:D3}" -f $i
    if ($existing -ccontains $sku) { continue }
    # 在庫切れ・発注が必要・適正が混ざるようにする
    $stock = if ($i % 10 -eq 0) { 0 } elseif ($i % 4 -eq 0) { 3 } else { 20 }
    $name = "計測用の{0} {1:D3}" -f $KINDS[$i % $KINDS.Count], $i
    $r = Invoke-Api "Post" "/rest/v1/rpc/create_product" @{ p_store_id = $storeId; p_sku = $sku; p_name = $name; p_stock = $stock; p_threshold = $THRESHOLD } $token
    if (-not $r.Ok) { Stop-Check "$sku を登録できませんでした。$(Get-Reason $r)" }
    $added++
    if ($added % 20 -eq 0) { Write-Host "  $added 件登録しました" }
}

$rows = ConvertTo-Rows (Invoke-Api "Get" "/rest/v1/products?select=stock,threshold&store_id=eq.$storeId&deleted_at=is.null" $null $token).Text
$low = @($rows | Where-Object { $_.stock -lt $_.threshold }).Count
Write-Host ""
Write-Result ($rows.Count -eq $TOTAL) "商品が $TOTAL 件ある" "($($rows.Count) 件。今回の登録: $added 件)"
Write-Host "発注が必要な商品(在庫数が発注点より少ない): $low 件"

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null
if ($script:failures -gt 0) { exit 1 }
