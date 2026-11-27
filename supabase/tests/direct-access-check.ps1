# 画面を通さない「直接の操作」で、staff ができないことを確かめる(受け入れ 1・5・10 の一部)
#
# 使い方: 「新しい店舗の作成」を許可されていない staff だけの利用者で実行する。
#   powershell -ExecutionPolicy Bypass -File .\supabase\tests\direct-access-check.ps1
#
# ブラウザと同じ公開用キーを使い、入力した利用者としてログインして Supabase を直接呼ぶ。
# パスワードは保存も表示もしない。CAPTCHA がオンの間はログインできない。

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$envPath = Join-Path $PSScriptRoot "..\..\.env.local"
$settings = @{}
foreach ($line in Get-Content $envPath -Encoding UTF8) {
    if ($line -match '^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY)\s*=\s*(.+?)\s*$') {
        $settings[$Matches[1]] = $Matches[2].Trim('"', "'")
    }
}
$url = $settings["NEXT_PUBLIC_SUPABASE_URL"].TrimEnd("/")
$anonKey = $settings["NEXT_PUBLIC_SUPABASE_ANON_KEY"]

# Supabase を呼び、成功か失敗かと、返ってきた内容をまとめて返す
function Invoke-Api($Method, $Path, $Body, $Token) {
    $headers = @{ apikey = $anonKey; Prefer = "return=representation" }
    if ($Token) { $headers["Authorization"] = "Bearer $Token" }
    $request = @{ Method = $Method; Uri = "$url$Path"; Headers = $headers; UseBasicParsing = $true }
    if ($Body) {
        $request["Body"] = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Compress))
        $request["ContentType"] = "application/json; charset=utf-8"
    }
    try {
        $response = Invoke-WebRequest @request
        $text = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
        return @{ Ok = $true; Status = [int]$response.StatusCode; Text = $text }
    } catch {
        $failure = $_
        $failed = $failure.Exception.Response
        if (-not $failed) { throw }
        # Windows PowerShell は本文を先に読み終えて ErrorDetails に入れることがあるので、そちらを優先する
        $text = "$($failure.ErrorDetails.Message)"
        if (-not $text) {
            $stream = $failed.GetResponseStream()
            if ($stream.CanSeek) { $stream.Position = 0 }
            $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
            $text = $reader.ReadToEnd()
        }
        return @{ Ok = $false; Status = [int]$failed.StatusCode; Text = $text }
    }
}

# 判定の理由が分かるように、返ってきたエラーを短くまとめる(エラーのコードと文だけ)
function Get-Reason($Response) {
    if ($Response.Ok) { return "(HTTP $($Response.Status) 成功してしまった)" }
    $body = $null
    try { $body = $Response.Text | ConvertFrom-Json } catch {}
    if (-not $body) { return "(HTTP $($Response.Status) 理由を読み取れない)" }
    return "(HTTP $($Response.Status) $($body.code) $($body.message))"
}

# 返ってきた JSON の配列を、件数を数えられる形にする
function ConvertTo-Rows($Text) {
    $parsed = $Text | ConvertFrom-Json
    return @($parsed | Where-Object { $null -ne $_ })
}

$script:failures = 0
function Write-Result($Passed, $Label, $Note) {
    if ($Passed) {
        Write-Host "[合格]   $Label  $Note" -ForegroundColor Green
    } else {
        Write-Host "[不合格] $Label  $Note" -ForegroundColor Red
        $script:failures++
    }
}

$email = Read-Host "staff のメールアドレス"
$secure = Read-Host "パスワード(画面には表示されません)" -AsSecureString
$password = (New-Object System.Net.NetworkCredential("", $secure)).Password

$login = Invoke-Api "Post" "/auth/v1/token?grant_type=password" @{ email = $email; password = $password } $null
$password = $null
if (-not $login.Ok) {
    $reason = switch (($login.Text | ConvertFrom-Json).error_code) {
        "invalid_credentials" { "メールアドレスかパスワードが違います。Supabase の Users で、アドレスを確認してください。" }
        "email_not_confirmed" { "メールアドレスが未確認です。利用者を作るときに Auto Confirm User を有効にしてください。" }
        "captcha_failed" { "Supabase の CAPTCHA がオンになっています。" }
        default { "原因の種類: $_" }
    }
    Write-Host "ログインできませんでした(HTTP $($login.Status))。$reason" -ForegroundColor Red
    exit 1
}
$session = $login.Text | ConvertFrom-Json
$token = $session.access_token
$userId = $session.user.id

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
