<#
  Crea datos de prueba SOLO con la API de Sanidad (nada de SQL): una detección por planta y su
  tratamiento dentro de una labor, para dejarla "En seguimiento". Cada observación empieza por
  "PRUEBA:" para poder anularlas al final con scripts/anular-datos-prueba.ps1.

  - Solo acepta plantas del lote indicado que NO tengan registros.
  - Entra como cliente web: no cierra la sesión móvil del teléfono.
  - El gasto de insumo va al sistema de tareas (con el simulador, solo en memoria). La labor no se finaliza.
  - Muestra lo que va a crear y pide escribir SI. Guarda los ids en scripts/datos-prueba-creados.json.

  Uso (la clave se escribe sin verse):
    .\scripts\crear-datos-prueba.ps1
    .\scripts\crear-datos-prueba.ps1 -Plan 'T001-L1-F04C04:7:LEVE:4:3:0.1' -Tarea 56
    .\scripts\crear-datos-prueba.ps1 -Plan '...' -SoloRevisar     (muestra la lista sin crear nada)

  Cada elemento de -Plan es  codigo_planta:ficha:severidad:insumo:dosis:gasto  separados por coma.
  La ficha es el id del catálogo (enfermedad o plaga); la dosis va en -Unidad (g/L por defecto).
#>
param(
  [string]$Plan = 'T001-L1-F04C05:1:MODERADA:4:3:0.1,T001-L1-F04C02:11:SEVERA:5:2.5:0.2',
  [int]$Lote = 1,
  [int]$Tarea = 56,
  [string]$Unidad = 'g/L',
  [string]$Correo = 'estudiante9@demo.guanabana.test',
  [string]$ClaveCifrada = '',   # archivo con la clave cifrada por Windows (opcional)
  [switch]$Confirmado,          # no preguntar SI (solo si ya se revisó la lista)
  [switch]$SoloRevisar,         # muestra lo que crearía y sale sin crear nada
  [string]$Sanidad = 'http://localhost:3010/api/v1',
  [string]$Login = 'http://localhost:3001',
  [string]$Erp = 'http://localhost:3006/agronomia'
)
$ErrorActionPreference = 'Stop'
$salida = Join-Path $PSScriptRoot 'datos-prueba-creados.json'

# La coma evita que PowerShell desarme el arreglo de bytes al devolverlo.
function Json($obj) { ,[Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Depth 6)) }
function Leer($url) { [Text.Encoding]::UTF8.GetString((Invoke-WebRequest -UseBasicParsing -Uri $url -Headers $script:h).RawContentStream.ToArray()) | ConvertFrom-Json }
function Enviar($metodo, $url, $cuerpo) {
  $r = Invoke-WebRequest -UseBasicParsing -Method $metodo -Uri $url -Headers $script:h -ContentType 'application/json; charset=utf-8' -Body (Json $cuerpo)
  [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()) | ConvertFrom-Json
}

# --- plan ---
$items = foreach ($x in ($Plan -split ',' | Where-Object { $_.Trim() })) {
  $p = $x.Trim() -split ':'
  if ($p.Count -ne 6) { throw "Elemento mal escrito: '$x' (debe ser codigo:ficha:severidad:insumo:dosis:gasto)" }
  [pscustomobject]@{ Codigo = $p[0]; Ficha = [int]$p[1]; Severidad = $p[2].ToUpper(); Insumo = [int]$p[3]; Dosis = [double]::Parse($p[4], [Globalization.CultureInfo]::InvariantCulture); Gasto = [double]::Parse($p[5], [Globalization.CultureInfo]::InvariantCulture) }
}
if ($items | Where-Object { $_.Severidad -notin 'LEVE','MODERADA','SEVERA' }) { throw 'La severidad debe ser LEVE, MODERADA o SEVERA' }

# --- sesión ---
$sec = if ($ClaveCifrada) { Get-Content $ClaveCifrada | ConvertTo-SecureString } else { Read-Host "Clave de $Correo" -AsSecureString }
$cuerpo = @{ correo = $Correo; password = [Net.NetworkCredential]::new('', $sec).Password; cliente = 'web' }
$token = (Invoke-RestMethod -Method Post -Uri "$Login/auth/login" -ContentType 'application/json' -Body (Json $cuerpo)).access_token
$cuerpo = $null
$script:h = @{ Authorization = "Bearer $token" }

# --- comprobaciones: plantas del lote, sin registros; fichas e insumos existentes ---
$plantas = Leer "$Sanidad/modo-prueba/lotes/$Lote/plantas"
$resumen = Leer "$Sanidad/fitosanitario/resumen?lote_id=$Lote"
# Se recorren elemento por elemento: unir las dos respuestas tal cual daba listas anidadas.
$fichas = foreach ($u in 'enfermedades', 'plagas') { foreach ($x in (Leer "$Sanidad/catalogo/$u")) { $x } }
$insumos = Leer "$Erp/insumos"
foreach ($i in $items) {
  $pl = $plantas | Where-Object { $_.codigo_planta -eq $i.Codigo }
  if (-not $pl) { throw "La planta $($i.Codigo) no es del lote $Lote" }
  $c = $resumen.plantas | Where-Object { $_.planta_id -eq $pl.id }
  if ($c -and ($c.enfermedades + $c.plagas) -gt 0) { throw "La planta $($i.Codigo) ya tiene registros: elige otra" }
  $f = @($fichas | Where-Object { $_.id -eq $i.Ficha })
  if ($f.Count -ne 1) { throw "La ficha $($i.Ficha) no existe o está inactiva" }
  $f = $f[0]
  $ins = @(foreach ($x in $insumos) { if ($x.id -eq $i.Insumo) { $x } })
  if ($ins.Count -ne 1) { throw "El insumo $($i.Insumo) no existe" }
  $ins = $ins[0]
  $i | Add-Member PlantaId $pl.id; $i | Add-Member Nombre $f.nombreComun; $i | Add-Member NombreInsumo $ins.nombre; $i | Add-Member UnidadInsumo $ins.unidad
}

Write-Host "Se creará (lote $Lote, labor de tratamiento $Tarea):" -ForegroundColor Cyan
foreach ($i in $items) { Write-Host ("  {0}: {1} {2} → tratamiento {3} {4} {5}, gasto {6} {7}" -f $i.Codigo, $i.Nombre, $i.Severidad, $i.NombreInsumo, $i.Dosis, $Unidad, $i.Gasto, $i.UnidadInsumo) }
if ($SoloRevisar) { Write-Host 'Solo revisión: no se creó nada.'; exit 0 }
if (-not $Confirmado -and (Read-Host 'Escribe SI para crear') -ne 'SI') { Write-Host 'Cancelado: no se creó nada.'; exit 1 }

# --- creación ---
$ayer = (Get-Date).ToUniversalTime().AddDays(-1).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$ahora = (Get-Date).ToUniversalTime().AddMinutes(-1).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$creados = @()
foreach ($i in $items) {
  $det = Enviar Post "$Sanidad/fitosanitario/afectaciones" @{ planta_id = $i.PlantaId; catalogo_id = $i.Ficha; severidad = $i.Severidad; fecha = $ayer; observacion = "PRUEBA: $($i.Nombre) creada para la prueba de reinspección"; id_cliente = [guid]::NewGuid().ToString() }
  $trat = Enviar Post "$Sanidad/fitosanitario/afectaciones/$($det.id)/tratamientos" @{ tarea_id = $Tarea; insumo_id = $i.Insumo; dosis = $i.Dosis; dosis_unidad = $Unidad; fecha = $ahora; observacion = 'PRUEBA: tratamiento de prueba'; id_cliente = [guid]::NewGuid().ToString() }
  $gasto = 'enviado'
  try { Enviar Post "$Erp/tareas/$Tarea/insumos" @{ insumo_id = $i.Insumo; cantidad_usada = $i.Gasto } | Out-Null } catch { $gasto = "no enviado: $($_.Exception.Message)" }
  $evento = ($trat.eventos | Where-Object { $_.tipo_evento -eq 'TRATAMIENTO' } | Select-Object -Last 1).id
  $creados += [pscustomobject]@{ planta = $i.Codigo; planta_id = $i.PlantaId; afectacion_id = $det.id; evento_tratamiento_id = $evento; estado = $trat.estado; gasto = $gasto }
  Write-Host ("  {0}: afectación {1} ({2}), tratamiento {3}, gasto {4}" -f $i.Codigo, $det.id, $trat.estado, $evento, $gasto) -ForegroundColor Green
}
$anteriores = if (Test-Path $salida) { @(Get-Content $salida -Raw | ConvertFrom-Json) } else { @() }
@($anteriores) + $creados | ConvertTo-Json -Depth 4 | Out-File $salida -Encoding utf8
Write-Host "Ids guardados en $salida. Para anularlos: .\scripts\anular-datos-prueba.ps1" -ForegroundColor Cyan
