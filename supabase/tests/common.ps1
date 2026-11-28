# 直接の操作を確かめるスクリプトの共通部分(設定の読み込み・API の呼び出し・ログイン)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# 接続先の設定ファイル。公開した環境を確かめるときは、先に指定する(ファイルはコミットしない)
#   $env:INVENTORY_ENV_FILE = ".env.demo"
$envFile = if ($env:INVENTORY_ENV_FILE) { $env:INVENTORY_ENV_FILE } else { ".env.local" }
$envPath = Join-Path $PSScriptRoot "..\..\$envFile"
if (-not (Test-Path $envPath)) {
    Write-Host "設定ファイル $envFile がありません。" -ForegroundColor Red
    exit 1
}
Write-Host "接続先の設定ファイル: $envFile" -ForegroundColor Cyan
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
    # 先頭の「,」がないと、1件のときに配列でなくなり、件数(.Count)が空になる
    return ,@($parsed | Where-Object { $null -ne $_ })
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

$email = Read-Host "確認に使う利用者のメールアドレス"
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
