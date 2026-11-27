# 画面を通さない「直接の操作」で、staff ができないことを確かめる(受け入れ 1・5・10 の一部)
#
# 使い方: 「新しい店舗の作成」を許可されていない staff だけの利用者で実行する。
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\direct-access-check.ps1
#
# ブラウザと同じ公開用キーを使い、入力した利用者としてログインして Supabase を直接呼ぶ。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

. (Join-Path $PSScriptRoot "common.ps1")

# 前提: この利用者が staff だけで、作成の許可がないこと
$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,role,can_create_store&user_id=eq.$userId" $null $token
$memberships = ConvertTo-Rows $mine.Text
if ($memberships.Count -eq 0 -or @($memberships | Where-Object { $_.role -eq "owner" -or $_.can_create_store }).Count -gt 0) {
    Write-Host "この利用者は対象外です。どこかの店舗の staff で、owner の店舗がなく、作成を許可されていない利用者で実行してください。" -ForegroundColor Yellow
    exit 1
}

Write-Host ""
$r = Invoke-Api "Post" "/rest/v1/rpc/create_store" @{ p_name = "直接操作テスト" } $token
Write-Result ((-not $r.Ok) -and $r.Text -match "FORBIDDEN") "新しい店舗の作成は拒否される" (Get-Reason $r)

$r = Invoke-Api "Post" "/rest/v1/rpc/create_first_store" @{ p_name = "直接操作テスト" } $token
Write-Result ((-not $r.Ok) -and $r.Text -match "FORBIDDEN") "最初の店舗用の窓口でも拒否される" (Get-Reason $r)

$r = Invoke-Api "Get" "/rest/v1/stores?select=id,name" $null $token
$stores = ConvertTo-Rows $r.Text
$myStoreIds = @($memberships | ForEach-Object { $_.store_id })
$others = @($stores | Where-Object { $myStoreIds -notcontains $_.id })
Write-Result ($r.Ok -and $others.Count -eq 0) "所属していない店舗は見えない" "(見える店舗: $(($stores | ForEach-Object { $_.name }) -join ', '))"

$r = Invoke-Api "Get" "/rest/v1/store_invites?select=store_id" $null $token
$count = if ($r.Ok) { (ConvertTo-Rows $r.Text).Count } else { 0 }
Write-Result ($count -eq 0) "招待コードは取得できない" "($count 件)"

$storeId = $myStoreIds[0]
$r = Invoke-Api "Patch" "/rest/v1/stores?id=eq.$storeId" @{ name = "直接操作で変更" } $token
$count = if ($r.Ok) { (ConvertTo-Rows $r.Text).Count } else { 0 }
Write-Result ($count -eq 0) "店舗名は変更できない" "(変わった件数: $count)"

$r = Invoke-Api "Patch" "/rest/v1/store_members?user_id=eq.$userId" @{ role = "owner" } $token
$count = if ($r.Ok) { (ConvertTo-Rows $r.Text).Count } else { 0 }
Write-Result ($count -eq 0) "自分を owner にできない" "(変わった件数: $count)"

$r = Invoke-Api "Post" "/rest/v1/rpc/regenerate_invite" @{ p_store_id = $storeId } $token
Write-Result ((-not $r.Ok) -and $r.Text -match "FORBIDDEN") "招待コードの再発行は拒否される" (Get-Reason $r)

$r = Invoke-Api "Post" "/rest/v1/rpc/reset_login_failures" @{ p_email = $email } $token
Write-Result ((-not $r.Ok) -and $r.Text -match "42501") "ログインのロックを自分で解除できない" (Get-Reason $r)

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null

Write-Host ""
if ($script:failures -eq 0) {
    Write-Host "すべて合格しました" -ForegroundColor Green
} else {
    Write-Host "不合格が $($script:failures) 件あります" -ForegroundColor Red
    exit 1
}
