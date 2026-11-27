# 同時に出庫しても在庫数が0未満にならないことを確かめる(受け入れ 3)
#
# 使い方: どこかの店舗に所属する利用者で実行する(owner の店舗があれば、そこを使う)。
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\stock-concurrency-check.ps1
#
# 注意: 確認用の商品(SKU が TEST- で始まる)を1件登録する。履歴は残る。
#   owner の店舗では、最後にその商品を削除する。staff の店舗では商品が一覧に残る。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

. (Join-Path $PSScriptRoot "common.ps1")
Add-Type -AssemblyName System.Net.Http

$PARALLEL = 5

function Stop-Check($Message) {
    Write-Host $Message -ForegroundColor Yellow
    Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null
    exit 1
}

$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,role&user_id=eq.$userId" $null $token
$memberships = ConvertTo-Rows $mine.Text
if ($memberships.Count -eq 0) { Stop-Check "所属している店舗がありません。" }
$store = @($memberships | Where-Object { $_.role -eq "owner" }) | Select-Object -First 1
if (-not $store) { $store = $memberships[0] }

$sku = "TEST-" + (Get-Date -Format "yyyyMMddHHmmss")
# 発注点を0にして、通知の対象にならないようにする
$created = Invoke-Api "Post" "/rest/v1/rpc/create_product" @{ p_store_id = $store.store_id; p_sku = $sku; p_name = "同時出庫の確認用"; p_stock = 1; p_threshold = 0 } $token
if (-not $created.Ok) { Stop-Check "確認用の商品を登録できませんでした。$(Get-Reason $created)" }
$id = $created.Text | ConvertFrom-Json

function Get-Stock {
    $r = Invoke-Api "Get" "/rest/v1/products?select=stock&id=eq.$id" $null $token
    return (ConvertTo-Rows $r.Text)[0].stock
}

Write-Host ""
Write-Host "確認用の商品: $sku(在庫1個)"

Write-Host ""
Write-Host "--- 在庫より多い数の出庫 ---"
$over = Invoke-Api "Post" "/rest/v1/rpc/change_stock" @{ p_product_id = $id; p_type = "outbound"; p_qty = 2 } $token
Write-Result ((-not $over.Ok) -and $over.Text -match "INSUFFICIENT_STOCK") "2個の出庫は在庫不足になる" (Get-Reason $over)
$stock = Get-Stock
Write-Result ($stock -eq 1) "在庫数は変わらない" "(在庫数: $stock)"

Write-Host ""
Write-Host "--- 残り1個を、同時に $PARALLEL 件出庫する ---"
# 返事を待たずに、まとめて送る
[Net.ServicePointManager]::DefaultConnectionLimit = $PARALLEL
$client = New-Object System.Net.Http.HttpClient
$client.DefaultRequestHeaders.Add("apikey", $anonKey)
$client.DefaultRequestHeaders.Add("Authorization", "Bearer $token")
$json = @{ p_product_id = $id; p_type = "outbound"; p_qty = 1 } | ConvertTo-Json -Compress
$tasks = @(1..$PARALLEL | ForEach-Object {
    $content = New-Object System.Net.Http.StringContent($json, [Text.Encoding]::UTF8, "application/json")
    $client.PostAsync("$url/rest/v1/rpc/change_stock", $content)
})
$responses = @($tasks | ForEach-Object {
    $response = $_.GetAwaiter().GetResult()
    $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    @{ Ok = $response.IsSuccessStatusCode; Text = [Text.Encoding]::UTF8.GetString($bytes) }
})
$client.Dispose()

$succeeded = @($responses | Where-Object { $_.Ok }).Count
$shortage = @($responses | Where-Object { (-not $_.Ok) -and $_.Text -match "INSUFFICIENT_STOCK" }).Count
Write-Result ($succeeded -eq 1) "成功するのは1件だけ" "(成功: $succeeded 件)"
Write-Result ($shortage -eq $PARALLEL - 1) "ほかはすべて在庫不足になる" "(在庫不足: $shortage 件)"
$stock = Get-Stock
Write-Result ($stock -eq 0) "在庫数は0で、0未満にならない" "(在庫数: $stock)"

$logs = Invoke-Api "Get" "/rest/v1/stock_logs?select=delta&product_id=eq.$id&type=eq.outbound" $null $token
$logCount = (ConvertTo-Rows $logs.Text).Count
Write-Result ($logCount -eq 1) "出庫の履歴は1件だけ" "($logCount 件)"

Write-Host ""
if ($store.role -eq "owner") {
    $deleted = Invoke-Api "Post" "/rest/v1/rpc/delete_product" @{ p_product_id = $id } $token
    if ($deleted.Ok) { Write-Host "確認用の商品を削除しました(履歴は残ります)。" }
} else {
    Write-Host "確認用の商品 $sku は一覧に残ります。不要なら owner が削除してください。"
}

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null

Write-Host ""
if ($script:failures -eq 0) {
    Write-Host "すべて合格しました" -ForegroundColor Green
} else {
    Write-Host "不合格が $($script:failures) 件あります" -ForegroundColor Red
    exit 1
}
