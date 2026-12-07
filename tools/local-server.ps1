param(
  [int]$Port = 8080,
  [switch]$AppMode,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$url  = "http://127.0.0.1:$Port/index.html"

function Open-GameWindow([string]$targetUrl, [bool]$useApp) {
  if ($useApp) {
    $browsers = @(
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
      "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
    )
    $exe = $browsers | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if ($exe) {
      $appUrl = if ($targetUrl -match '\?') { "${targetUrl}&desktop=1" } else { "${targetUrl}?desktop=1" }
      $profileDir = Join-Path $env:LOCALAPPDATA 'KaijuBattle3D_AppProfile'
      Start-Process -FilePath $exe -ArgumentList @(
        "--user-data-dir=$profileDir",
        "--no-first-run",
        "--no-default-browser-check",
        "--app=$appUrl",
        "--window-size=1280,800"
      )
      return
    }
  }
  Start-Process $targetUrl
}

# Check if server is already running on this port
$alreadyRunning = $false
try {
  $tcp = New-Object System.Net.Sockets.TcpClient
  $iar = $tcp.BeginConnect('127.0.0.1', $Port, $null, $null)
  if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $tcp.Connected) {
    $alreadyRunning = $true
  }
  $tcp.Close()
} catch {}

if ($alreadyRunning) {
  Write-Host "  [提示] 本地伺服器已在背景運行中 ($url)，直接開啟遊戲視窗..."
  if (-not $NoOpen) { Open-GameWindow $url $AppMode.IsPresent }
  exit 0
}

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.mjs'  = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.mp3'  = 'audio/mpeg'
  '.m4a'  = 'audio/mp4'
  '.wav'  = 'audio/wav'
  '.ogg'  = 'audio/ogg'
  '.json' = 'application/json; charset=utf-8'
  '.hdr'  = 'application/octet-stream'
  '.glb'  = 'model/gltf-binary'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()

Write-Host "==============================================="
Write-Host "  G -0.0 Kaiju Battle 3D Local Server"
Write-Host "  URL : $url"
Write-Host "  Root: $root"
Write-Host "==============================================="

if (-not $NoOpen) {
  Open-GameWindow $url $AppMode.IsPresent
}

try {
  while ($listener.IsListening) {
    $ctx = $null
    try {
      $ctx = $listener.GetContext()
      $reqPath = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ([string]::IsNullOrEmpty($reqPath)) { $reqPath = 'index.html' }

      $safeRel = ($reqPath -replace '/', '\')
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $safeRel))
      if ($fullPath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $ctx.Response.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        $ctx.Response.Headers['Cache-Control'] = 'no-cache'
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $ctx.Response.ContentLength64 = $bytes.Length
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $ctx.Response.StatusCode = 404
      }
      $ctx.Response.Close()
    } catch {
      # Ignore client-aborted connections (e.g. audio/range requests) so server stays alive!
      try { if ($ctx) { $ctx.Response.Abort() } } catch {}
    }
  }
} finally {
  if ($listener.IsListening) { $listener.Stop() }
  $listener.Close()
}
