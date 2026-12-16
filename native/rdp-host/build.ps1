$ErrorActionPreference = 'Stop'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "csc.exe not found at $csc"
}
$src = Join-Path $PSScriptRoot 'RdpHost.cs'
$out = Join-Path $PSScriptRoot 'RdpHost.exe'
& $csc /nologo /target:winexe /optimize+ /platform:x64 `
    /r:System.Windows.Forms.dll `
    /r:System.Drawing.dll `
    /r:System.Web.Extensions.dll `
    /r:Microsoft.CSharp.dll `
    /r:System.Core.dll `
    /out:$out $src
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile RdpHost.exe"
}
Write-Host "Built $out successfully."
