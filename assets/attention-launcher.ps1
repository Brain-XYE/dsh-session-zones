param(
    [Parameter(Mandatory = $true)]
    [string]$WindowScript,
    [Parameter(Mandatory = $true)]
    [string]$PayloadPath,
    [Parameter(Mandatory = $true)]
    [string]$ResultPath,
    [Parameter(Mandatory = $true)]
    [string]$PidPath
)

# Start the visible WPF window through Start-Process. A direct Node child that
# shares its parent's console loses the window when that parent exits;
# Start-Process gives the window its own console/lifetime while it still
# survives the launcher's exit. The PID is written for Host-side dismiss.
$ErrorActionPreference = 'Stop'

try {
    $shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $arguments = @(
        '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass',
        '-WindowStyle', 'Hidden',
        '-File', ('"' + $WindowScript + '"'),
        '-PayloadPath', ('"' + $PayloadPath + '"'),
        '-ResultPath', ('"' + $ResultPath + '"')
    )
    $process = Start-Process -FilePath $shell -ArgumentList $arguments -WindowStyle Hidden -PassThru
    [System.IO.File]::WriteAllText($PidPath, [string]$process.Id, [System.Text.Encoding]::ASCII)
} catch {
    try {
        [System.IO.File]::WriteAllText($PidPath, 'ERR ' + $_.Exception.Message, [System.Text.Encoding]::UTF8)
    } catch { }
    exit 1
}
