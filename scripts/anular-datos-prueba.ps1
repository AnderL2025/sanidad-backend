<#
  Anula por la API de Sanidad lo registrado en las pruebas. No borra nada (el contrato solo permite
  anular) y no usa SQL. Anular lo hace un docente o administrador; la clave se escribe sin verse.

  1. Afectaciones de prueba: las que tienen una observación que empieza por "PRUEBA:". Se anula su
     detección, lo que anula toda la afectación (tratamientos y reinspecciones incluidos).
  2. Con -EventosDesde: además, los TRATAMIENTOS y SEGUIMIENTOS registrados por -UsuarioId desde esa
     fecha sobre afectaciones reales. Solo se anula el evento; la detección real no se toca y la vista
     recalcula su estado como estaba antes.

  Muestra la lista y pide escribir SI antes de anular.

  Uso:  .\scripts\anular-datos-prueba.ps1
        .\scripts\anular-datos-prueba.ps1 -EventosDesde '2026-11-08'            (usuario 12, estudiante9)
        .\scripts\anular-datos-prueba.ps1 -EventosDesde '2026-11-08' -Lotes 1
#>
param(
  [string]$Lotes = '',            # ids separados por coma; vacío = todos
  [string]$EventosDesde = '',     # YYYY-MM-DD; vacío = solo las afectaciones "PRUEBA:"
  [int]$UsuarioId = 12,
  [string]$Correo = 'docente2@demo.guanabana.test',
  [string]$Motivo = 'Datos de prueba',
  [string]$Sanidad = 'http://localhost:3007/api/v1',
  [string]$Login = 'http://localhost:3001'
)
$ErrorActionPreference = 'Stop'
# La coma evita que PowerShell desarme el arreglo de bytes al devolverlo.
function Json($obj) { ,[Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Depth 6)) }
function Leer($url) { [Text.Encoding]::UTF8.GetString((Invoke-WebRequest -UseBasicParsing -Uri $url -Headers $script:h).RawContentStream.ToArray()) | ConvertFrom-Json }

$sec = Read-Host "Clave de $Correo" -AsSecureString
$cuerpo = @{ correo = $Correo; password = [Net.NetworkCredential]::new('', $sec).Password; cliente = 'web' }
$token = (Invoke-RestMethod -Method Post -Uri "$Login/auth/login" -ContentType 'application/json' -Body (Json $cuerpo)).access_token
$cuerpo = $null
$script:h = @{ Authorization = "Bearer $token" }

$ids = if ($Lotes) { $Lotes -split ',' | ForEach-Object { [int]$_ } } else { foreach ($l in (Leer "$Sanidad/modo-prueba/lotes")) { [int]$l.id } }
$todas = foreach ($lote in $ids) { foreach ($a in (Leer "$Sanidad/fitosanitario/afectaciones?lote_id=$lote&estado=ABIERTA,EN_SEGUIMIENTO,RESUELTA&limite=500")) { $a } }

$deteccionesPrueba = @(foreach ($a in $todas) { if ("$($a.observacion)".StartsWith('PRUEBA:')) { $a } })
$eventos = @()
if ($EventosDesde) {
  $desde = [datetime]::Parse($EventosDesde)
  foreach ($a in $todas) {
    if ("$($a.observacion)".StartsWith('PRUEBA:')) { continue } # ya se anula entera
    foreach ($e in $a.eventos) {
      if ($e.estado -ne 'ANULADO' -and $e.registrado_por -eq $UsuarioId -and ([datetime]$e.creado_en) -ge $desde) {
        $eventos += [pscustomobject]@{ id = $e.id; tipo = $e.tipo_evento; planta = $a.codigo_planta; afectacion = $a.id; nombre = $a.nombre }
      }
    }
  }
}
if (-not $deteccionesPrueba.Count -and -not $eventos.Count) { Write-Host 'No hay nada de prueba sin anular.'; exit 0 }

if ($deteccionesPrueba.Count) {
  Write-Host "Afectaciones de prueba (se anula la afectación entera): $($deteccionesPrueba.Count)" -ForegroundColor Yellow
  foreach ($a in $deteccionesPrueba) { Write-Host ("  afectación {0} · {1} · {2} · {3}" -f $a.id, $a.codigo_planta, $a.nombre, $a.estado) }
}
if ($eventos.Count) {
  Write-Host "Eventos sobre afectaciones reales (solo el evento): $($eventos.Count)" -ForegroundColor Yellow
  foreach ($e in $eventos) { Write-Host ("  evento {0} · {1} · {2} · {3} (afectación {4})" -f $e.id, $e.tipo, $e.planta, $e.nombre, $e.afectacion) }
}
if ((Read-Host 'Escribe SI para anular') -ne 'SI') { Write-Host 'Cancelado: no se anuló nada.'; exit 1 }

foreach ($id in @($deteccionesPrueba.id) + @($eventos.id)) {
  Invoke-RestMethod -Method Patch -Uri "$Sanidad/fitosanitario/eventos/$id/estado" -Headers $script:h -ContentType 'application/json' -Body (Json @{ estado = 'ANULADO'; motivo = $Motivo }) | Out-Null
  Write-Host "  $id anulado" -ForegroundColor Green
}
