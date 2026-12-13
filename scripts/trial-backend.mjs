import { execFileSync } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { sha256 } from './artifact.mjs';

const digest = /^[a-fA-F0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const releaseId = /^[a-f0-9]{32}$/;
const dll = 'MyWHMS.Web.dll';
const runtimeFiles = [dll, 'MyWHMS.Web.deps.json', 'MyWHMS.Web.runtimeconfig.json'];

async function readRegular(path) {
  if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file: ${path}`);
  return readFile(path);
}

export async function verifyBackend(published, manifestPath, target) {
  if (!(await lstat(published)).isDirectory()) throw new Error('Select a regular backend publish directory.');
  const root = await realpath(published);
  const manifestBytes = await readRegular(resolve(manifestPath));
  const { schemaVersion, head, files, buildContext } = JSON.parse(manifestBytes);
  const inputs = buildContext?.inputs;
  const profile = inputs?.buildProfile;
  if (schemaVersion !== 3 || !commit.test(head) || inputs?.sourceSha !== head || !Array.isArray(files)
    || profile?.name !== 'LaptopWinX64' || profile.configuration !== 'Release' || profile.targetFramework !== 'net10.0'
    || profile.targetRuntimeIdentifier !== 'win-x64' || profile.selfContained !== false) {
    throw new Error('Expected a framework-dependent LaptopWinX64 Release publication.');
  }
  if (head !== target) throw new Error('Artifact and backend publish revisions are incompatible.');

  const hashes = new Map();
  for (const file of files) {
    if (typeof file?.path !== 'string' || !file.path || !digest.test(file.sha256 ?? '') || hashes.has(file.path)) {
      throw new Error('Invalid backend publish file inventory.');
    }
    hashes.set(file.path, file.sha256.toLowerCase());
  }
  for (const file of runtimeFiles) {
    if (!hashes.has(file)) throw new Error(`Backend publish inventory is missing ${file}.`);
    if (sha256(await readRegular(join(root, file))) !== hashes.get(file)) {
      throw new Error(`Backend publish checksum differs: ${file}`);
    }
  }
  return { root, head, manifestSha256: sha256(manifestBytes), dllSha256: hashes.get(dll),
    profile: profile.name, runtime: inputs.pins?.runtime };
}

const listenerCheck = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$port = [int]$env:IMW_VERIFY_PORT
$dll = $env:IMW_VERIFY_DLL
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
$pids = @($listeners.OwningProcess | Sort-Object -Unique)
if ($pids.Count -ne 1 -or !($listeners.LocalAddress -contains '127.0.0.1') -or
    ($listeners | Where-Object LocalAddress -NotIn '127.0.0.1','::1')) {
    throw 'Expected exactly one backend process listening only on loopback.'
}
$backendPid = [int]$pids[0]
$details = Get-CimInstance Win32_Process -Filter "ProcessId = $backendPid"
$dotnet = (Get-Command dotnet -CommandType Application -TotalCount 1).Source
if (!$details.CommandLine -or $details.ExecutablePath -ine $dotnet) { throw 'Backend listener is not the installed dotnet host.' }
$match = [regex]::Match($details.CommandLine, '^\s*(?:"[^"]+"|[^\s"]+)\s+(?:"(?<dll>[^"]+)"|(?<dll>[^\s"]+))')
$runningDll = $match.Groups['dll'].Value
if ([IO.Path]::IsPathRooted($runningDll)) {
    if ([IO.Path]::GetFullPath($runningDll) -ine $dll) { throw 'Backend process uses a different publication.' }
    [pscustomobject]@{ pid = $backendPid; mode = 'direct'; forwarded = $details.CommandLine -cmatch '(?:^|\s)--UseForwardedHeaders=True(?:\s|$)' } | ConvertTo-Json -Compress
    exit 0
}
if ($runningDll -cnotin 'MyWHMS.Web.dll', '.\MyWHMS.Web.dll', './MyWHMS.Web.dll' -or !$env:IMW_VERIFY_WORKSPACE) {
    throw 'Use the selected absolute backend DLL or a verified managed trial workspace.'
}
$workspace = $env:IMW_VERIFY_WORKSPACE
$state = Get-Content -LiteralPath (Join-Path $workspace 'workspace.json') -Raw | ConvertFrom-Json
$record = $state.Process
$actual = Get-Process -Id $backendPid
$token = $record.Token
if ($state.Pending -or $state.Root -ine $workspace -or $state.Release -cne $env:IMW_VERIFY_RELEASE -or
    $state.Port -ne $port -or $record.Port -ne $port -or $record.Pid -ne $backendPid -or
    $record.Executable -ine $details.ExecutablePath -or $record.StartTicks -ne $actual.StartTime.ToUniversalTime().Ticks -or
    $token -cnotmatch '^[0-9a-f]{32}$' -or !$details.CommandLine.EndsWith("--LaptopTrial:LifetimeToken=$token", [StringComparison]::Ordinal)) {
    throw 'Backend listener does not match the selected managed trial process.'
}
$release = Get-Content -LiteralPath (Join-Path $workspace "runtime/$($state.Release)/release.json") -Raw | ConvertFrom-Json
if ($release.Id -cne $state.Release -or $release.WorkspaceId -cne $state.Id -or $release.Commit -cne $env:IMW_VERIFY_HEAD -or
    $release.Source.PublishManifestSha256 -ine $env:IMW_VERIFY_MANIFEST) { throw 'Managed trial release does not match the verified publication.' }
[pscustomobject]@{ pid = $backendPid; mode = 'managed'; forwarded = $false } | ConvertTo-Json -Compress
`;

export async function verifyListener(port, backend) {
  if (process.platform !== 'win32') throw new Error('Trial runtime verification requires the qualified Windows laptop profile.');
  const release = dirname(backend.root);
  const candidate = basename(release);
  const runtime = dirname(release);
  const managedLayout = basename(backend.root) === 'published' && releaseId.test(candidate) && basename(runtime) === 'runtime';
  const result = execFileSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(listenerCheck, 'utf16le').toString('base64')], {
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
    env: { ...process.env, IMW_VERIFY_PORT: port, IMW_VERIFY_DLL: join(backend.root, dll),
      IMW_VERIFY_WORKSPACE: managedLayout ? dirname(runtime) : '', IMW_VERIFY_RELEASE: candidate,
      IMW_VERIFY_HEAD: backend.head, IMW_VERIFY_MANIFEST: backend.manifestSha256 },
  });
  const listener = JSON.parse(result.trim());
  const bootstrap = await fetch(`http://127.0.0.1:${port}/Services/Mobile/V1/Bootstrap`, {
    headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (bootstrap.status !== 401 || (await bootstrap.json()).Error?.Code !== 'NotLoggedIn') {
    throw new Error('The selected backend did not respond as mobile-v1 to an anonymous bootstrap.');
  }
  return listener;
}
