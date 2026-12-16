$ErrorActionPreference = 'Stop'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "csc.exe not found at $csc"
}
$src = Join-Path $PSScriptRoot 'PtyHost.cs'
$out = Join-Path $PSScriptRoot 'PtyHost.exe'
& $csc /nologo /target:exe /optimize+ /platform:x64 /out:$out $src
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile PtyHost.exe"
}
Write-Host "Built $out successfully."
