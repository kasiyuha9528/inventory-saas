# 店舗設定とメンバーを「直接の操作」で変えられないことを確かめる(受け入れ 1 の一部)
#
# 使い方:
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\settings-access-check.ps1
#   利用者の所属に合わせて、次の確認を行う。
#     staff の店舗がある場合 : staff が店舗設定・招待コード・メンバーを操作できないこと
#                              (自分のほかにメンバーがいる店舗が必要)
#     owner の店舗がある場合 : owner が自分を staff にしたり、削除したりできないこと
#
# 正しく守られていれば、データは変わらない。守られていない場合は、メンバーが変更・削除される。
# 開発用のプロジェクトで実行すること。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

. (Join-Path $PSScriptRoot "common.ps1")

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
        Assert-Denied $Response "42501|FORBIDDEN" $Label
    }
}

$mine = Invoke-Api "Get" "/rest/v1/store_members?select=store_id,role&user_id=eq.$userId" $null $token
$memberships = ConvertTo-Rows $mine.Text
$checked = 0

$staff = @($memberships | Where-Object { $_.role -eq "staff" }) | Select-Object -First 1
if ($staff) {
    $storeId = $staff.store_id
    $r = Invoke-Api "Get" "/rest/v1/store_members?select=user_id,role&store_id=eq.$storeId&user_id=neq.$userId&limit=1" $null $token
    $others = ConvertTo-Rows $r.Text
    if ($others.Count -eq 0) {
        Write-Host "staff の店舗に、ほかのメンバーがいないので、staff の確認を飛ばします。" -ForegroundColor Yellow
    } else {
        $checked++
        $other = $others[0].user_id
        Write-Host ""
        Write-Host "--- staff ができないこと ---"
        Assert-NoRows (Invoke-Api "Patch" "/rest/v1/stores?id=eq.$storeId" @{ notification_email = "direct@example.com" } $token) "通知先メールは変更できない"
        Assert-NoRows (Invoke-Api "Get" "/rest/v1/store_invites?select=code&store_id=eq.$storeId" $null $token) "招待コードは取得できない"
        Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/regenerate_invite" @{ p_store_id = $storeId } $token) "FORBIDDEN" "招待コードの再発行は拒否される"
        Assert-NoRows (Invoke-Api "Patch" "/rest/v1/store_members?store_id=eq.$storeId&user_id=eq.$userId" @{ can_edit_products = $true; can_create_store = $true } $token) "自分に許可を付けられない"
        Assert-NoRows (Invoke-Api "Patch" "/rest/v1/store_members?store_id=eq.$storeId&user_id=eq.$other" @{ role = "staff"; can_edit_products = $true } $token) "ほかのメンバーを変更できない"
        Assert-NoRows (Invoke-Api "Delete" "/rest/v1/store_members?store_id=eq.$storeId&user_id=eq.$other" $null $token) "ほかのメンバーを削除できない"
        Assert-Denied (Invoke-Api "Post" "/rest/v1/store_members" @{ store_id = $storeId; user_id = $other; role = "owner" } $token) "42501" "メンバーを直接追加できない"
    }
}

# 所属していない店舗(存在しない ID)の一覧は取得できない
$unknown = [guid]::NewGuid().ToString()
Write-Host ""
Write-Host "--- 所属していない店舗 ---"
Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/list_store_members" @{ p_store_id = $unknown } $token) "FORBIDDEN" "所属していない店舗のメンバー一覧は取得できない"
Assert-Denied (Invoke-Api "Post" "/rest/v1/rpc/list_store_members" @{ p_store_id = $unknown } $null) "42501" "ログインしていないと、メンバー一覧を呼べない"

$owned = @($memberships | Where-Object { $_.role -eq "owner" }) | Select-Object -First 1
if ($owned) {
    $checked++
    $storeId = $owned.store_id
    Write-Host ""
    Write-Host "--- owner が自分にできないこと ---"
    Assert-NoRows (Invoke-Api "Patch" "/rest/v1/store_members?store_id=eq.$storeId&user_id=eq.$userId" @{ role = "staff" } $token) "owner は自分を staff にできない"
    Assert-NoRows (Invoke-Api "Delete" "/rest/v1/store_members?store_id=eq.$storeId&user_id=eq.$userId" $null $token) "owner は自分を削除できない"
}

Invoke-Api "Post" "/auth/v1/logout?scope=local" $null $token | Out-Null

Write-Host ""
if ($checked -eq 0) {
    Write-Host "確認できる所属がありませんでした。" -ForegroundColor Yellow
    exit 1
}
if ($script:failures -eq 0) {
    Write-Host "すべて合格しました" -ForegroundColor Green
} else {
    Write-Host "不合格が $($script:failures) 件あります" -ForegroundColor Red
    exit 1
}
