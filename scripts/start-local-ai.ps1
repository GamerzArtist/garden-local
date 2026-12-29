param(
  [Parameter(Mandatory=$true)][string]$Runtime,
  [Parameter(Mandatory=$true)][string]$Model,
  [int]$GardenPort=4185,
  [int]$ModelPort=8080,
  [ValidateRange(1,8)][int]$Threads=3
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$exe=(Resolve-Path -LiteralPath $Runtime).Path
$gguf=(Resolve-Path -LiteralPath $Model).Path
if((Get-Item -LiteralPath $exe).Name -ne 'llama-server.exe'){throw 'Choose the official llama-server.exe.'}
if((Get-FileHash -LiteralPath $gguf -Algorithm SHA256).Hash -ne '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'){throw 'Model does not match the pinned Qwen weights. Download the verified file before continuing.'}
foreach($portNumber in @($GardenPort,$ModelPort)){if(Get-NetTCPConnection -State Listen -LocalPort $portNumber -ErrorAction SilentlyContinue){throw "Port $portNumber is already used; choose different ports."}}
if($GardenPort -eq $ModelPort){throw 'Use different ports.'}
$keyBytes=New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($keyBytes)
$key=([BitConverter]::ToString($keyBytes)).Replace('-','').ToLowerInvariant()
$env:GARDEN_AI_KEY=$key
$env:GARDEN_AI_MODEL='garden-qwen'
$env:GARDEN_AI_PORT=[string]$ModelPort
$env:PORT=[string]$GardenPort
$env:GARDEN_AI_ADAPTER='sdk'
$process=Start-Process -FilePath $exe -ArgumentList @('-m', ('"'+$gguf+'"'),'--host','127.0.0.1','--port',[string]$ModelPort,'--api-key',$key,'--alias','garden-qwen','--ctx-size','4096','--threads',[string]$Threads,'--n-gpu-layers','0','--parallel','1') -WorkingDirectory (Split-Path $exe) -WindowStyle Hidden -PassThru
try{
  $ready=$false
  for($i=0;$i -lt 60;$i++){if($process.HasExited){throw 'The local model stopped. Check runtime and model compatibility.'};try{$modelList=Invoke-RestMethod "http://127.0.0.1:$ModelPort/v1/models" -Headers @{Authorization="Bearer $key"} -TimeoutSec 2;if($modelList.data.id -contains 'garden-qwen'){$ready=$true;break}}catch{};Start-Sleep -Seconds 1}
  if(!$ready){throw 'Model startup timed out.'}
  Push-Location -LiteralPath $root
  try{Write-Host "Garden ready: http://127.0.0.1:$GardenPort/app/"; npm start}finally{Pop-Location}
}finally{
  if(!$process.HasExited){Stop-Process -Id $process.Id}
  Remove-Item Env:GARDEN_AI_KEY -ErrorAction SilentlyContinue
}
