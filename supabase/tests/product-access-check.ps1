# 商品と履歴を「直接の操作」で変えられないことを確かめる(受け入れ 1・5・7 の一部)
#
# 使い方: どこかの店舗で「商品情報の編集」を許可されていない staff の利用者で実行する。
#   その店舗に商品を1件以上登録し、所属していない店舗の商品の ID を用意しておく。
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\product-access-check.ps1
#
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。
# 正しく守られていれば、データは変わらない。

. (Join-Path $PSScriptRoot "common.ps1")

function Stop-Check($Message) {
    Write-Host $Message -ForegroundColor Yellow
    Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null
    exit 1
}

# 拒否の理由が期待どおりか(42501 = 実行する権限がない)
function Assert-Denied($Response, $Code, $Label) {
    Write-Result ((-not $Response.Ok) -and $Response.Text -match $Code) $Label (Get-Reason $Response)
}

# 見えない・変わらない = 0件か、権限のエラー
function Assert-NoRows($Response, $Label) {
    if ($Response.Ok) {
        $count = (ConvertTo-Rows $Response.Text).Count
        Write-Result ($count -eq 0) $Label "($count 件)"
    } else {
        Assert-Denied $Response "42501" $Label
    }
}

$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,role,can_edit_products&user_id=eq.$userId" $null $token
$memberships = ConvertTo-Rows $mine.Text
$myStoreIds = @($memberships | ForEach-Object { $_.store_id })

# 許可のない staff の店舗から、商品を1件選ぶ
$product = $null
foreach ($m in @($memberships | Where-Object { $_.role -eq "staff" -and -not $_.can_edit_products })) {
    $r = Invoke-Api "Get" "/rest/v1/products?select=id,store_id,name&store_id=eq.$($m.store_id)&deleted_at=is.null&limit=1" $null $token
    $found = ConvertTo-Rows $r.Text
    if ($found.Count -gt 0) { $product = $found[0]; break }
}
if (-not $product) {
    Stop-Check "対象の商品がありません。「商品情報の編集」を許可されていない staff の店舗に、商品を1件以上登録してください。"
}

$otherProductId = (Read-Host "所属していない店舗の商品の ID").Trim()
$otherStoreId = (Read-Host "その店舗の ID").Trim()
$guid = [guid]::Empty
if (-not [guid]::TryParse($otherProductId, [ref]$guid) -or -not [guid]::TryParse($otherStoreId, [ref]$guid)) {
    Stop-Check "ID の形式が正しくありません。"
}
if ($myStoreIds -contains $otherStoreId) {
    Stop-Check "その店舗には所属しています。所属していない店舗を指定してください。"
}

$id = $product.id
$storeId = $product.store_id

Write-Host ""
Write-Host "--- 許可のない staff ができないこと(対象: $($product.name)) ---"
Assert-NoRows (Invoke-Api "Patch" "/rest/v1/products?id=eq.$id" @{ name = "直接操作で変更" } $token) "商品名は変更できない"
Assert-Denied (Invoke-Api "Patch" "/rest/v1/products?id=eq.$id" @{ stock = 999 } $token) "42501" "在庫数は直接書き換えられない"
Assert-Denied (Invoke-Api "Patch" "/rest/v1/products?id=eq.$id" @{ low_stock_notified = $true } $token) "42501" "通知済みの記録は書き換えられない"
Assert-Denied (Invoke-Api "Patch" "/rest/v1/products?id=eq.$id" @{ deleted_at = "2026-01-01T00:00:00Z" } $token) "42501" "削除した日時は書き換えられない"
Assert-Denied (Invoke-Api "Delete" "/rest/v1/products?id=eq.$id" $null $token) "42501" "商品の行は消せない"
Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/delete_product" @{ p_product_id = $id } $token) "FORBIDDEN" "商品の削除は拒否される"
Assert-Denied (Invoke-Api "Post" "/rest/v1/stock_logs" @{ store_id = $storeId; product_id = $id; user_id = $userId; type = "inbound"; delta = 1; stock_after = 1 } $token) "42501" "在庫履歴は追加できない"
Assert-Denied (Invoke-Api "Patch" "/rest/v1/stock_logs?product_id=eq.$id" @{ delta = 100 } $token) "42501" "在庫履歴は変更できない"
Assert-Denied (Invoke-Api "Delete" "/rest/v1/product_edit_logs?product_id=eq.$id" $null $token) "42501" "編集履歴は消せない"

Write-Host ""
Write-Host "--- 所属していない店舗(受け入れ5) ---"
Assert-NoRows (Invoke-Api "Get" "/rest/v1/products?select=id&id=eq.$otherProductId" $null $token) "他の店舗の商品は ID を指定しても取得できない"
Assert-NoRows (Invoke-Api "Get" "/rest/v1/products?select=id&store_id=eq.$otherStoreId" $null $token) "他の店舗の商品一覧は取得できない"
Assert-NoRows (Invoke-Api "Get" "/rest/v1/stock_logs?select=id&store_id=eq.$otherStoreId" $null $token) "他の店舗の在庫履歴は取得できない"
Assert-NoRows (Invoke-Api "Get" "/rest/v1/product_edit_logs?select=id&store_id=eq.$otherStoreId" $null $token) "他の店舗の編集履歴は取得できない"
Assert-NoRows (Invoke-Api "Patch" "/rest/v1/products?id=eq.$otherProductId" @{ name = "直接操作で変更" } $token) "他の店舗の商品は変更できない"
Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/change_stock" @{ p_product_id = $otherProductId; p_type = "inbound"; p_qty = 1 } $token) "FORBIDDEN" "他の店舗の在庫は変えられない"
Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/create_product" @{ p_store_id = $otherStoreId; p_sku = "DIRECT-TEST"; p_name = "直接操作テスト"; p_stock = 1; p_threshold = 1 } $token) "FORBIDDEN" "他の店舗に商品を登録できない"

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null

Write-Host ""
if ($script:failures -eq 0) {
    Write-Host "すべて合格しました" -ForegroundColor Green
} else {
    Write-Host "不合格が $($script:failures) 件あります" -ForegroundColor Red
    exit 1
}
