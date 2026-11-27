# 画面を通さずに商品を編集しても、編集履歴が自動で記録されることを確かめる(受け入れ 8 の一部)
#
# 使い方: 「商品情報の編集」を許可された staff の利用者で実行する。
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\edit-history-check.ps1
#
# 注意: その店舗の商品を1件、実際に変更する(商品名の末尾に「(直接)」を付け、発注点を1増やす)。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

. (Join-Path $PSScriptRoot "common.ps1")

function Stop-Check($Message) {
    Write-Host $Message -ForegroundColor Yellow
    Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null
    exit 1
}

$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,role,can_edit_products&user_id=eq.$userId" $null $token
$memberships = ConvertTo-Rows $mine.Text

$product = $null
foreach ($m in @($memberships | Where-Object { $_.role -eq "staff" -and $_.can_edit_products })) {
    $r = Invoke-Api "Get" "/rest/v1/products?select=id,name,threshold&store_id=eq.$($m.store_id)&deleted_at=is.null&order=sku&limit=1" $null $token
    $found = ConvertTo-Rows $r.Text
    if ($found.Count -gt 0) { $product = $found[0]; break }
}
if (-not $product) {
    Stop-Check "対象がありません。「商品情報の編集」を許可された staff の店舗に、商品がある利用者で実行してください。"
}

$id = $product.id
$logPath = "/rest/v1/product_edit_logs?select=id,user_id,kind,changes&product_id=eq.$id&order=id.desc"
$before = ConvertTo-Rows (Invoke-Api "Get" $logPath $null $token).Text

$newName = "$($product.name)(直接)"
$newThreshold = [int]$product.threshold + 1

Write-Host ""
Write-Host "対象: $($product.name)"
$r = Invoke-Api "Patch" "/rest/v1/products?id=eq.$id" @{ name = $newName; threshold = $newThreshold } $token
$changed = if ($r.Ok) { (ConvertTo-Rows $r.Text).Count } else { 0 }
Write-Result ($changed -eq 1) "許可された staff は、直接の操作でも編集できる" "(変わった件数: $changed)"

$after = ConvertTo-Rows (Invoke-Api "Get" $logPath $null $token).Text
Write-Result ($after.Count -eq $before.Count + 1) "編集履歴が1行増える" "($($before.Count) 件 → $($after.Count) 件)"

$latest = $after | Select-Object -First 1
Write-Result ($latest.kind -eq "edit" -and $latest.user_id -eq $userId) "操作した人が記録される" ""

$nameChange = @($latest.changes | Where-Object { $_.field -eq "name" -and $_.before -ceq $product.name -and $_.after -ceq $newName })
Write-Result ($nameChange.Count -eq 1) "商品名の変更前と変更後が記録される" "($($product.name) → $newName)"

$thresholdChange = @($latest.changes | Where-Object { $_.field -eq "threshold" -and $_.before -eq "$($product.threshold)" -and $_.after -eq "$newThreshold" })
Write-Result ($thresholdChange.Count -eq 1) "発注点の変更前と変更後が記録される" "($($product.threshold) → $newThreshold)"

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null

Write-Host ""
if ($script:failures -eq 0) {
    Write-Host "すべて合格しました" -ForegroundColor Green
} else {
    Write-Host "不合格が $($script:failures) 件あります" -ForegroundColor Red
    exit 1
}
