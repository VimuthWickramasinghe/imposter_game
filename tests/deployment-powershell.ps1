# Windows CI regression checks for the real deployment script. All gcloud and
# HTTP calls are replaced locally; no account, credentials or network is used.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-DeploymentTest {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw "Deployment regression: $Message" }
}

$originalLocation = Get-Location
$originalPath = $env:PATH
$testEnvNames = @('IMPOSTER_PS_LOG', 'IMPOSTER_PS_FAIL', 'IMPOSTER_PS_LOGIN')
$originalTestEnv = @{}
foreach ($name in $testEnvNames) { $originalTestEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$originalHttpFunction = Get-Item Function:\Invoke-RestMethod -ErrorAction SilentlyContinue
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("imposter-ps-deploy-" + [guid]::NewGuid().ToString('N'))
$utf8 = [System.Text.UTF8Encoding]::new($false)

try {
    Assert-DeploymentTest ([bool](Get-Command node -ErrorAction SilentlyContinue)) 'Node.js is required for the isolated gcloud stub.'
    New-Item -ItemType Directory -Path $testRoot | Out-Null
    $bin = Join-Path $testRoot 'bin'
    $fixture = Join-Path $testRoot 'project'
    New-Item -ItemType Directory -Path $bin, $fixture | Out-Null
    # Copy the actual entry point verbatim into an isolated project, avoiding any
    # local .env files. No real build runs; these files satisfy source preflight.
    Copy-Item (Join-Path $PSScriptRoot '../deploy-gcp.ps1') (Join-Path $fixture 'deploy-gcp.ps1')
    [System.IO.File]::WriteAllText((Join-Path $fixture 'Dockerfile'), "FROM node:22-alpine`n", $utf8)
    [System.IO.File]::WriteAllText((Join-Path $fixture 'package-lock.json'), '{}', $utf8)

    $stub = @'
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.IMPOSTER_PS_LOG, JSON.stringify({ args, cwd: process.cwd() }) + '\n');
const command = args.join(' ');
if (process.env.IMPOSTER_PS_FAIL && command.startsWith(process.env.IMPOSTER_PS_FAIL)) {
  console.error('Simulated native gcloud failure'); process.exit(7);
}
if (command.startsWith('projects describe')) console.log('123456789');
else if (command.startsWith('run services list')) console.log('runtime@test-project.iam.gserviceaccount.com');
else if (command.startsWith('builds get-default-service-account')) console.log('projects/test-project/serviceAccounts/build@test-project.iam.gserviceaccount.com');
else if (command.startsWith('iam service-accounts describe')) console.log('False');
else if (command.startsWith('projects get-iam-policy')) console.log('roles/run.builder');
else if (command.startsWith('secrets list')) {
  const names = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PASSWORD', 'SESSION_SECRET'];
  if (process.env.IMPOSTER_PS_LOGIN === '1') names.push('LOGIN_URL');
  console.log(names.map(name => 'projects/test-project/secrets/' + name).join('\n'));
}
else if (command.startsWith('secrets versions list')) console.log('projects/test-project/secrets/' + args[3] + '/versions/' + (args[3] === 'SESSION_SECRET' ? '7' : '3'));
else if (command.startsWith('run services describe')) console.log('https://deployment-fixture.invalid');
else if (command.startsWith('services enable') || command.startsWith('run deploy')) {}
else { console.error('Unexpected isolated command: ' + command); process.exit(9); }
'@
    [System.IO.File]::WriteAllText((Join-Path $bin 'gcloud-stub.cjs'), $stub, $utf8)
    [System.IO.File]::WriteAllText((Join-Path $bin 'gcloud.cmd'), "@echo off`r`nnode `"%~dp0gcloud-stub.cjs`" %*`r`nexit /b %errorlevel%`r`n", $utf8)
    $env:PATH = "$bin$([System.IO.Path]::PathSeparator)$originalPath"
    $resolvedGcloud = Get-Command gcloud -ErrorAction Stop
    Assert-DeploymentTest ($resolvedGcloud.Source -eq (Join-Path $bin 'gcloud.cmd')) 'The fake gcloud must take precedence over any installed CLI.'

    # A function in the parent session shadows the cmdlet in the child script.
    # Reject every unexpected URL rather than falling back to a real HTTP call.
    function global:Invoke-RestMethod {
        param([string]$Uri, [int]$TimeoutSec)
        $global:ImposterPsHttpCalls += $Uri
        if ($Uri -eq 'https://deployment-fixture.invalid/api/health') {
            return [pscustomobject]@{ status = $global:ImposterPsHealthStatus; storage = 'supabase'; issues = @() }
        }
        if ($Uri -eq 'https://deployment-fixture.invalid/api/game?audience=display') {
            return [pscustomobject]@{ version = 5; state = [pscustomobject]@{ gameId = 'fixture-game' } }
        }
        throw "Unexpected isolated HTTP request: $Uri"
    }

    $cases = @(
        @{ Name = 'success without optional LOGIN_URL'; Fail = ''; Login = ''; Health = 'ready'; Success = $true; Deploy = $true },
        @{ Name = 'success with pinned optional LOGIN_URL'; Fail = ''; Login = '1'; Health = 'ready'; Success = $true; Deploy = $true },
        @{ Name = 'API native failure'; Fail = 'services enable'; Login = ''; Health = 'ready'; Success = $false; Deploy = $false },
        @{ Name = 'secret metadata native failure'; Fail = 'secrets versions list'; Login = ''; Health = 'ready'; Success = $false; Deploy = $false },
        @{ Name = 'deployment native failure'; Fail = 'run deploy'; Login = ''; Health = 'ready'; Success = $false; Deploy = $true },
        @{ Name = 'health not ready'; Fail = ''; Login = ''; Health = 'not_ready'; Success = $false; Deploy = $true }
    )
    foreach ($case in $cases) {
        $env:IMPOSTER_PS_LOG = Join-Path $testRoot 'calls.jsonl'
        $env:IMPOSTER_PS_FAIL = $case.Fail
        $env:IMPOSTER_PS_LOGIN = $case.Login
        [System.IO.File]::WriteAllText($env:IMPOSTER_PS_LOG, '', $utf8)
        $global:ImposterPsHttpCalls = @()
        $global:ImposterPsHealthStatus = $case.Health
        $succeeded = $false
        $caught = $null
        try {
            & (Join-Path $fixture 'deploy-gcp.ps1') -ProjectId test-project -Region asia-south1 -ServiceName imposter-game -SkipPrompts
            $succeeded = $true
        } catch { $caught = $_ }
        Assert-DeploymentTest ($succeeded -eq $case.Success) "$($case.Name): unexpected success/failure ($caught)."
        $calls = @(Get-Content $env:IMPOSTER_PS_LOG | ForEach-Object { $_ | ConvertFrom-Json })
        $deploy = @($calls | Where-Object { $_.args[0] -eq 'run' -and $_.args[1] -eq 'deploy' })
        Assert-DeploymentTest (($deploy.Count -gt 0) -eq $case.Deploy) "$($case.Name): wrong deployment behavior."
        Assert-DeploymentTest (@($calls | Where-Object { $_.args -contains 'add-iam-policy-binding' -or $_.args -contains 'access' -or $_.args -contains 'create' }).Count -eq 0) 'No IAM grant, secret read or secret creation is allowed.'
        if ($case.Success) {
            $argv = @($deploy[0].args)
            foreach ($literal in @('--command=', '--args=', '--port=8080', '--clear-base-image')) {
                Assert-DeploymentTest ($argv -contains $literal) "Native argument $literal was lost or changed."
            }
            Assert-DeploymentTest ($argv[[Array]::IndexOf($argv, '--source') + 1] -eq $fixture) 'Deployment must resolve its source folder.'
            Assert-DeploymentTest ($argv[[Array]::IndexOf($argv, '--service-account') + 1] -eq 'runtime@test-project.iam.gserviceaccount.com') 'Runtime identity was lost.'
            Assert-DeploymentTest ($argv[[Array]::IndexOf($argv, '--build-service-account') + 1] -eq 'projects/test-project/serviceAccounts/build@test-project.iam.gserviceaccount.com') 'Build identity was lost.'
            $mounts = @($argv | Where-Object { $_ -like '--set-secrets=*' })[0]
            Assert-DeploymentTest ($mounts -match 'SESSION_SECRET=SESSION_SECRET:7' -and $mounts -notmatch ':latest') 'Signing secret must use a numeric version.'
            Assert-DeploymentTest (($mounts -match 'LOGIN_URL=LOGIN_URL:3') -eq ($case.Login -eq '1')) 'Optional LOGIN_URL was incorrectly mounted.'
            $removes = @($argv | Where-Object { $_ -like '--remove-env-vars=*' })
            Assert-DeploymentTest ($removes.Count -eq 1 -and $removes[0] -match 'SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,ADMIN_PASSWORD,SESSION_SECRET,LOGIN_URL') 'Literal credentials must be removed as one native flag.'
            Assert-DeploymentTest ($global:ImposterPsHttpCalls.Count -eq 2) 'Success must verify both health and game APIs.'
        } elseif ($case.Health -eq 'not_ready') {
            Assert-DeploymentTest ($global:ImposterPsHttpCalls.Count -eq 1) 'An unready health result must stop before game verification.'
        } else {
            Assert-DeploymentTest ($global:ImposterPsHttpCalls.Count -eq 0) 'Native failures must stop before HTTP verification.'
        }
        Write-Host "PASS: $($case.Name)"
    }
    Write-Host 'Six PowerShell deployment regressions passed; all cloud/HTTP calls were isolated.'
} finally {
    Set-Location $originalLocation
    $env:PATH = $originalPath
    foreach ($name in $testEnvNames) { [Environment]::SetEnvironmentVariable($name, $originalTestEnv[$name], 'Process') }
    if ($null -ne $originalHttpFunction) { Set-Item Function:\global:Invoke-RestMethod $originalHttpFunction.ScriptBlock }
    else { Remove-Item Function:\global:Invoke-RestMethod -ErrorAction SilentlyContinue }
    Remove-Variable ImposterPsHttpCalls, ImposterPsHealthStatus -Scope Global -ErrorAction SilentlyContinue
    if (Test-Path $testRoot) { Remove-Item $testRoot -Recurse -Force }
}
