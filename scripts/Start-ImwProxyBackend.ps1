#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Workspace,
    [ValidateRange(1024, 65535)][int]$Port = 5181
)

$ErrorActionPreference = 'Stop'
$workspacePath = (Resolve-Path -LiteralPath $Workspace).Path
$settings = Get-Content -LiteralPath (Join-Path $workspacePath 'workspace.json') -Raw | ConvertFrom-Json
if ($settings.Pending -or $settings.Process -or $settings.Release -notmatch '^[0-9a-f]{32}$' -or
    $settings.Database.Id -notmatch '^[0-9a-f]{32}$' -or $settings.Instance -notmatch '^IMW_[A-Za-z0-9_]+$' -or
    $settings.Database.Name -notmatch '^IMW_[A-Za-z0-9_]+$') {
    throw 'Select a prepared IMW_ LocalDB trial workspace without a running managed host or pending transition.'
}

$release = Join-Path $workspacePath "runtime/$($settings.Release)"
$publish = Join-Path $release 'published'
$manifestPath = Join-Path $release 'publish-provenance.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.head -ne '03f70f882282daaafd5065207a0a6017d27d3df5' -or
    $manifest.buildContext.inputs.buildProfile.name -ne 'LaptopWinX64' -or
    $manifest.buildContext.inputs.buildProfile.targetRuntimeIdentifier -ne 'win-x64' -or
    $manifest.buildContext.inputs.buildProfile.selfContained -ne $false) {
    throw 'Publication must match the pinned backend source and framework-dependent LaptopWinX64 profile.'
}
foreach ($file in @('MyWHMS.Web.dll', 'MyWHMS.Web.deps.json', 'MyWHMS.Web.runtimeconfig.json')) {
    $observed = (Get-FileHash -LiteralPath (Join-Path $publish $file)).Hash
    if ($observed -ne ($manifest.files | Where-Object path -CEQ $file).sha256) {
        throw "Publication hash mismatch for $file."
    }
    Write-Host "$file $observed"
}
Write-Host "Manifest SHA-256 $((Get-FileHash -LiteralPath $manifestPath).Hash)"

$overrides = @{
    ASPNETCORE_ENVIRONMENT = 'Production'
    DOTNET_ENVIRONMENT = 'Production'
    UseForwardedHeaders = 'True'
    BackgroundJobs__Enabled = 'false'
    Logging__LogLevel__Default = 'Warning'
    ClamAV__Enabled = 'false'
    Data__Default__ConnectionString = "Server=(localdb)\$($settings.Instance);Initial Catalog=$($settings.Database.Name);Integrated Security=true;Encrypt=false;TrustServerCertificate=true;Connect Timeout=5"
    Data__Default__ProviderName = 'Microsoft.Data.SqlClient'
    DataProtection__FolderPath = Join-Path $workspacePath 'state/keys-ionic-caddy'
    UploadSettings__Path = Join-Path $workspacePath "data/$($settings.Database.Id)/upload"
    SmtpSettings__PickupPath = Join-Path $workspacePath "data/$($settings.Database.Id)/mail"
}
$environmentFilter = '^(ASPNETCORE_|DOTNET_|COREHOST_|CORECLR_|Data[:_]|ConnectionStrings[:_]|Kestrel[:_]|URLs$|HTTP_PORTS$|HTTPS_PORTS$|LaptopTrial[:_]|StartNodeScripts$|ClamAV[:_]|SmtpSettings[:_]|UploadSettings[:_]|DataProtection[:_]|UseForwardedHeaders$|Logging[:_]|EnvironmentSettings[:_]|BackgroundJobs[:_])'
$original = @{}

& sqllocaldb start $settings.Instance
if ($LASTEXITCODE -ne 0) { throw 'Could not start the IMW trial LocalDB instance.' }
Push-Location -LiteralPath $publish
try {
    foreach ($name in [Environment]::GetEnvironmentVariables().Keys) {
        if ($name -match $environmentFilter) {
            $original[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
            [Environment]::SetEnvironmentVariable($name, $null, 'Process')
        }
    }
    foreach ($name in $overrides.Keys) {
        if (!$original.ContainsKey($name)) { $original[$name] = $null }
        [Environment]::SetEnvironmentVariable($name, $overrides[$name], 'Process')
    }
    & dotnet (Join-Path $publish 'MyWHMS.Web.dll') --UseForwardedHeaders=True --urls "http://127.0.0.1:$Port"
    if ($LASTEXITCODE -ne 0) { throw "MyWHMS exited with code $LASTEXITCODE." }
} finally {
    foreach ($name in $original.Keys) {
        [Environment]::SetEnvironmentVariable($name, $original[$name], 'Process')
    }
    Pop-Location
}
