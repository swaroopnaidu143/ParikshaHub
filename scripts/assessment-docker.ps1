param(
  [ValidatePattern('^(all|[1-9]|1[0-8])$')][string]$Scenario = 'all',
  [ValidatePattern('^parikshahub-[a-z0-9-]+$')][string]$Project = 'parikshahub-official',
  [string]$EvidenceDirectory = 'reports/assessment-docker'
)
$ErrorActionPreference = 'Stop'
$env:WEB_PORT = if ($env:WEB_PORT) { $env:WEB_PORT } else { '8107' }
$workspace = (Get-Location).Path
$prefix = '/tmp/pariksha-outage-' + [Guid]::NewGuid().ToString('N')
$evidence = '/tmp/pariksha-evidence-' + [Guid]::NewGuid().ToString('N')
$composeArgs = @('compose','-p',$Project,'-f','docker-compose.yml','-f','docker-compose.assessment.yml')
$job = Start-Job -ScriptBlock {
  param($Root,$Name,$Id,$Evidence,$Marker)
  Set-Location -LiteralPath $Root
  & docker compose -p $Name -f docker-compose.yml -f docker-compose.assessment.yml exec -T -e BASE_URL=http://127.0.0.1:3000 -e "EVIDENCE_DIR=$Evidence" -e "ASSESSMENT_DOCKER_HANDSHAKE=$Marker" gateway node scenarios/assessment.mjs $Id
  if ($LASTEXITCODE -ne 0) { throw "Container scenario runner exited with $LASTEXITCODE" }
} -ArgumentList $workspace,$Project,$Scenario,$evidence,$prefix
$stopped = $false
try {
  while ($job.State -in @('Running','NotStarted')) {
    if (!$stopped -and ($Scenario -eq 'all' -or $Scenario -eq '12')) {
      & docker @composeArgs exec -T gateway sh -c "test -f '$prefix.requested' && ! test -f '$prefix.verified'" 2>$null
      if ($LASTEXITCODE -eq 0) {
        & docker @composeArgs stop scoring-worker examination
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop the isolated scoring services' }
        $stopped = $true
        & docker @composeArgs exec -T gateway touch "$prefix.stopped"
        if ($LASTEXITCODE -ne 0) { throw 'Could not signal the outage' }
      }
    } elseif ($stopped) {
      & docker @composeArgs exec -T gateway test -f "$prefix.verified" 2>$null
      if ($LASTEXITCODE -eq 0) {
        & docker @composeArgs start examination scoring-worker
        if ($LASTEXITCODE -ne 0) { throw 'Could not restart the isolated scoring services' }
        $stopped = $false
        & docker @composeArgs exec -T gateway touch "$prefix.restarted"
        if ($LASTEXITCODE -ne 0) { throw 'Could not signal the restored scoring services' }
      }
    }
    Receive-Job -Job $job
    Start-Sleep -Seconds 2
  }
  Receive-Job -Job $job
  if ($job.State -ne 'Completed') { throw 'Container scenario verification failed' }
} finally {
  if ($stopped) { & docker @composeArgs start examination scoring-worker }
  if ($job.State -in @('Running','NotStarted')) { Stop-Job -Job $job }
  [void][IO.Directory]::CreateDirectory((Join-Path $workspace $EvidenceDirectory))
  & docker @composeArgs cp "gateway:$evidence/." $EvidenceDirectory
  Remove-Job -Job $job -Force
}
