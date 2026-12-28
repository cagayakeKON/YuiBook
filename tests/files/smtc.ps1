# 用 Windows 自己的媒体控制接口看和按，和锁屏、音量浮窗、耳机按键走同一条路。只碰指定的那一个应用
param([Parameter(Mandatory)][string]$App, [ValidateSet('read', 'play', 'pause', 'next', 'previous')][string]$Do = 'read')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Operation($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $null = $task.Wait(5000)
  $task.Result
}
$manager = Wait-Operation ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = @($manager.GetSessions()) | Where-Object { $_.SourceAppUserModelId -eq $App } | Select-Object -First 1
if (-not $session) { @{ found = $false; ours = @($manager.GetSessions() | ForEach-Object { $_.SourceAppUserModelId } | Where-Object { $_ -match 'yuibook|electron' }) } | ConvertTo-Json -Compress; exit }
$done = switch ($Do) {
  'play' { Wait-Operation ($session.TryPlayAsync()) ([bool]) }
  'pause' { Wait-Operation ($session.TryPauseAsync()) ([bool]) }
  'next' { Wait-Operation ($session.TrySkipNextAsync()) ([bool]) }
  'previous' { Wait-Operation ($session.TrySkipPreviousAsync()) ([bool]) }
  default { $true }
}
$media = Wait-Operation ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
@{ found = $true; done = $done; title = $media.Title; artist = $media.Artist; status = [string]$session.GetPlaybackInfo().PlaybackStatus } | ConvertTo-Json -Compress
