# ============================================
# Tabe Football - pull backups from the VPS to this PC
#
#   powershell -File scripts/pull-backups.ps1
#   powershell -File scripts/pull-backups.ps1 -SshHost root@tabefotbal.ir -Dest D:\tabe-backups
#
# Copies the newest database dumps and the newest uploads archive, verifies
# each SHA-256 sidecar, and prunes the local copies. The VPS keeps producing
# backups on its own cron; this script only mirrors them to the PC so the only
# copy is not the one on the machine that could die.
#
# Params:
#   -SshHost      user@host used by ssh/scp         (default root@tabefotbal.ir)
#   -RemoteDir    backups directory on the server   (default /opt/tabe-football/backups)
#   -Dest         destination directory on this PC  (default D:\tabe-backups)
#   -KeepDb       database dumps to keep locally    (default 7)
#   -KeepUploads  uploads archives to keep locally  (default 2)
#   -SshKey       private key file, if not the default one
#   -Unattended   no prompts: BatchMode + accept-new host key (Task Scheduler)
#   -SourceDir    copy from a local directory instead of ssh/scp (testing)
# ============================================
[CmdletBinding()]
param(
  [string]$SshHost = "root@tabefotbal.ir",
  [string]$RemoteDir = "/opt/tabe-football/backups",
  [string]$Dest = "D:\tabe-backups",
  [int]$KeepDb = 7,
  [int]$KeepUploads = 2,
  [string]$SshKey = "",
  [switch]$Unattended,
  [string]$SourceDir = ""
)

$ErrorActionPreference = "Stop"

function Say($msg) { Write-Host "[pull] $msg" }
function Warn($msg) { Write-Host "[pull] WARN: $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "[pull] ERROR: $msg" -ForegroundColor Red; exit 1 }

function Size-Mb($bytes) { return [math]::Round($bytes / 1MB, 1) }
function Hash-Of($path) { return (Get-FileHash -Path $path -Algorithm SHA256).Hash.ToLower() }
function Sidecar-Hash($path) {
  if (-not (Test-Path $path)) { return "" }
  return (((Get-Content $path -Raw) -split '\s+')[0]).ToLower()
}
# sha256sum -c on Linux fails on a CRLF line ("file.gz\r: No such file"), so
# sidecars are written with an explicit LF and no BOM.
function Write-Sidecar($path, $hash, $name) {
  [IO.File]::WriteAllText($path, "$hash  $name`n", [Text.Encoding]::ASCII)
}

$sshArgs = @("-o", "ConnectTimeout=15")
if ($Unattended) {
  $sshArgs += @("-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new")
}
if ($SshKey) {
  $sshArgs += @("-i", $SshKey)
}

if (-not $SourceDir) {
  foreach ($exe in @("ssh", "scp")) {
    if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) {
      Fail "$exe not found. Install the Windows OpenSSH client (Settings > Apps > Optional features > OpenSSH Client)."
    }
  }
}

New-Item -ItemType Directory -Force -Path $Dest | Out-Null

# ---------- 1) one listing call ----------
$remoteFiles = @()
$remoteSidecars = @{}
if ($SourceDir) {
  if (-not (Test-Path $SourceDir)) { Fail "source dir not found: $SourceDir" }
  $remoteFiles = @(Get-ChildItem -Path $SourceDir -File |
    Where-Object { $_.Name -match '^backup_.*\.sql(\.gz)?$' -or $_.Name -match '^uploads_.*\.tar$' } |
    ForEach-Object { $_.Name })
  foreach ($f in (Get-ChildItem -Path $SourceDir -File -Filter "*.sha256")) {
    $remoteSidecars[$f.Name -replace '\.sha256$', ''] = $true
  }
} else {
  # One ssh call for everything: with password auth every extra call is
  # another prompt, and listing per file would prompt once per file.
  $listing = & ssh @sshArgs $SshHost "cd '$RemoteDir' 2>/dev/null && (ls -1 backup_*.sql.gz uploads_*.tar *.sha256 2>/dev/null || true)" 2>&1
  if ($LASTEXITCODE -ne 0) { Fail "ssh failed ($LASTEXITCODE): $($listing -join ' ')" }
  foreach ($line in @($listing)) {
    $n = $line.Trim()
    if (-not $n) { continue }
    if ($n -match '\.sha256$') { $remoteSidecars[$n -replace '\.sha256$', ''] = $true }
    elseif ($n -match '^backup_.*\.sql(\.gz)?$' -or $n -match '^uploads_.*\.tar$') { $remoteFiles += $n }
  }
}

$dbFiles = @($remoteFiles | Where-Object { $_ -match '^backup_.*\.sql(\.gz)?$' })
$upFiles = @($remoteFiles | Where-Object { $_ -match '^uploads_.*\.tar$' })
Say "remote: $($dbFiles.Count) database dump(s), $($upFiles.Count) uploads archive(s), $($remoteSidecars.Count) checksum file(s)"

if ($dbFiles.Count -eq 0 -and $upFiles.Count -eq 0) {
  $where = if ($SourceDir) { $SourceDir } else { $RemoteDir }
  Fail "no backups found in $where - has the cron run yet?"
}

$dbWanted = @($dbFiles | Sort-Object -Descending | Select-Object -First $KeepDb)
$upWanted = @($upFiles | Sort-Object -Descending | Select-Object -First $KeepUploads)

# ---------- 2) decide what actually needs downloading ----------
$toFetch = @()
foreach ($name in ($dbWanted + $upWanted)) {
  $target = Join-Path $Dest $name
  if (-not (Test-Path $target)) { $toFetch += $name; continue }

  $sidecar = "$target.sha256"
  if (Test-Path $sidecar) {
    if ((Sidecar-Hash $sidecar) -eq (Hash-Of $target)) {
      $size = Size-Mb (Get-Item $target).Length
      Say "already here: $name (${size}MB, hash ok)"
    } else {
      Warn "local copy of $name does not match its checksum - downloading again"
      $toFetch += $name
    }
  } else {
    # Backups are named by timestamp, so a sidecar can be rebuilt from the
    # file itself; then the next run can verify it like any other.
    Write-Sidecar $sidecar (Hash-Of $target) $name
    Say "already here: $name (wrote missing sha256 sidecar)"
  }
}

if ($toFetch.Count -eq 0) {
  Say "nothing to download"
}

# ---------- 3) one transfer for all of them ----------
$stage = Join-Path $Dest ".incoming"
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
if ($toFetch.Count -gt 0) {
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  Say "downloading $($toFetch.Count) file(s) in one transfer..."

  if ($SourceDir) {
    foreach ($name in $toFetch) {
      Copy-Item -Path (Join-Path $SourceDir $name) -Destination (Join-Path $stage $name) -Force
      $sc = Join-Path $SourceDir "$name.sha256"
      if (Test-Path $sc) { Copy-Item $sc (Join-Path $stage "$name.sha256") -Force }
    }
  } else {
    $paths = @()
    foreach ($name in $toFetch) {
      $paths += "$($SshHost):$RemoteDir/$name"
      if ($remoteSidecars.ContainsKey($name)) { $paths += "$($SshHost):$RemoteDir/$name.sha256" }
    }
    & scp @sshArgs @paths $stage
    if ($LASTEXITCODE -ne 0) {
      Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
      Fail "scp failed - nothing was changed in $Dest"
    }
  }

  # ---------- 4) verify, then move into place ----------
  foreach ($name in $toFetch) {
    $staged = Join-Path $stage $name
    if (-not (Test-Path $staged)) { Fail "$name did not arrive" }
    if ((Get-Item $staged).Length -le 0) {
      Remove-Item $staged -Force -ErrorAction SilentlyContinue
      Fail "$name arrived as 0 bytes"
    }

    $actual = Hash-Of $staged
    $expected = Sidecar-Hash (Join-Path $stage "$name.sha256")
    if (-not $expected) { $expected = Sidecar-Hash (Join-Path $Dest "$name.sha256") }

    if ($expected) {
      if ($actual -ne $expected) {
        Remove-Item $staged -Force -ErrorAction SilentlyContinue
        Remove-Item (Join-Path $stage "$name.sha256") -Force -ErrorAction SilentlyContinue
        Fail "checksum mismatch for $name (expected $expected, got $actual) - nothing kept"
      }
      Say "checksum ok: $name"
    } else {
      Warn "$name has no server-side .sha256 - writing one from the downloaded copy"
      Write-Sidecar (Join-Path $stage "$name.sha256") $actual $name
    }

    Move-Item -Path $staged -Destination (Join-Path $Dest $name) -Force
    $stagedSidecar = Join-Path $stage "$name.sha256"
    if (Test-Path $stagedSidecar) {
      Move-Item -Path $stagedSidecar -Destination (Join-Path $Dest "$name.sha256") -Force
    }
    $size = Size-Mb (Get-Item (Join-Path $Dest $name)).Length
    Say "saved: $name (${size}MB)"
  }
}
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue

# ---------- 5) prune local copies (after the download, never before) ----------
# Sorted by name, not mtime: backup_<YYYYMMDD_HHMMSS> sorts chronologically,
# while mtime is just "when this PC happened to download it".
function Remove-Old($regex, $keep) {
  $files = Get-ChildItem -Path $Dest -File |
    Where-Object { $_.Name -match $regex } |
    Sort-Object Name -Descending
  if ($files.Count -le $keep) { return }
  foreach ($f in ($files | Select-Object -Skip $keep)) {
    Remove-Item $f.FullName -Force
    Remove-Item "$($f.FullName).sha256" -Force -ErrorAction SilentlyContinue
    Say "pruned local $($f.Name)"
  }
}

Remove-Old '^backup_.*\.sql(\.gz)?$' $KeepDb
Remove-Old '^uploads_.*\.tar$' $KeepUploads

Say "done. files in ${Dest}:"
Get-ChildItem -Path $Dest -File |
  Where-Object { $_.Name -notmatch '\.sha256$' } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 10 |
  ForEach-Object {
    $size = Size-Mb $_.Length
    Say ("  {0}  {1,8}MB  {2}" -f $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm"), $size, $_.Name)
  }
