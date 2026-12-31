# Give the space Docker no longer uses back to Windows (rules/81).
# Run in an ADMINISTRATOR PowerShell, only when no agent or build is working:
#   powershell -ExecutionPolicy Bypass -File scripts/ops/docker-compact.ps1
# It trims the Docker disk, stops Docker Desktop and WSL, compacts the disk file,
# starts Docker again and restarts the containers that were running. Nothing is deleted.
param(
  [string]$Vhdx = 'D:\Docker\DockerDesktopWSL\disk\docker_data.vhdx',
  [string]$DockerDesktop = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
)
$ErrorActionPreference = 'Stop'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Run this in an administrator PowerShell.' }
if (-not (Test-Path $Vhdx)) { throw "No Docker disk at $Vhdx" }

$before = (Get-Item $Vhdx).Length
$running = @(docker ps -q)
if ($LASTEXITCODE -ne 0) { throw 'Docker is not running; start it first so the disk can be trimmed.' }
Write-Host "Running containers to restart afterwards: $($running.Count)"
$answer = Read-Host 'This stops Docker and every WSL distro. Type YES to continue'
if ($answer -cne 'YES') { return }

docker run --rm --privileged --pid=host alpine nsenter -t 1 -m fstrim -av
if ($LASTEXITCODE -ne 0) { throw 'Trim failed; nothing was stopped or changed.' }

$script = Join-Path $env:TEMP 'compact-docker.diskpart'
function Invoke-DiskPart([string[]]$Lines) {
  Set-Content -Path $script -Encoding ascii -Value $Lines
  diskpart /s $script
  $code = $LASTEXITCODE
  Remove-Item $script
  return $code
}
$select = "select vdisk file=`"$Vhdx`""
$failed = $false

try {
  if ($running.Count) { docker stop $running | Out-Host }
  Get-Process 'Docker Desktop', 'com.docker.backend', 'com.docker.build' -ErrorAction SilentlyContinue |
    Stop-Process -Force
  wsl --shutdown
  Start-Sleep -Seconds 15
  $result = @(Invoke-DiskPart @($select, 'attach vdisk readonly', 'compact vdisk'))
  $result | Select-Object -SkipLast 1 | Out-Host
  $failed = $result[-1] -ne 0
} finally {
  # diskpart stops at the first error, so detaching is its own run: a disk left
  # attached would keep Docker from starting.
  $null = Invoke-DiskPart @($select, 'detach vdisk')

  $after = (Get-Item $Vhdx).Length
  Write-Host ('Docker disk: {0:N1} GB -> {1:N1} GB' -f ($before / 1GB), ($after / 1GB))

  Start-Process $DockerDesktop
  # "docker info" fails until Docker is up; that must not end the script.
  $ErrorActionPreference = 'Continue'
  $up = $false
  foreach ($i in 1..60) {
    Start-Sleep -Seconds 5
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $up = $true; break }
  }
  if (-not $up) { Write-Warning 'Docker did not start in 5 minutes; start Docker Desktop, then your containers.' }
  elseif ($running.Count) { docker start $running | Out-Host }
}
if ($failed) { throw 'diskpart could not compact the disk; Docker was started again.' }
Write-Host 'Done.'
