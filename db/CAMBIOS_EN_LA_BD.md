# Qué tablas usa el módulo Sanidad (contrato final con el ERP)

Sanidad escribe **solo en su bitácora**; todo lo demás es del ERP y se lee.

| Tabla / vista | Quién la escribe | Uso en Sanidad |
|---|---|---|
| `fito_catalogo` | Sanidad (docente/administrador) | Fichas de enfermedades, plagas y tratamientos. `insumo_id` (FK a `insumos`) enlaza un tratamiento con su insumo. |
| `fito_afectaciones` | Sanidad | Bitácora: un evento por fila (`DETECCION`, `TRATAMIENTO`, `SEGUIMIENTO`). No se borra: se anula (`estado = 'ANULADO'`). |
| `v_fito_afectaciones_estado` | (vista) | Estado de cada afectación: `ABIERTA`, `EN_SEGUIMIENTO`, `RESUELTA`, `ANULADA`. Es lo que lee el ERP. |
| `auditoria` | Sanidad y ERP | Se inserta una fila por alta/validación/anulación (`tabla_afectada = 'fito_afectaciones'`). No se usa `auditoria.tarea_id`. |
| `lotes`, `plantas`, `tareas`, `tipos_tarea`, `insumos`, `usuarios`… | ERP | Solo lectura (la app los pide a la API del ERP; el backend los consulta para validar). |

La tabla `fito_configuracion` y la lógica de días de reinspección **ya no existen** en Sanidad: el ERP decide las fechas (`reinspeccion_dias`) y crea las tareas.

## Cómo aplicar

- La base `guanabana_prueba` que entregó el ERP **ya trae todo aplicado**.
- Si tu BD no tiene `fito_afectaciones`, ejecuta `db/contrato_sanidad.sql` (copia fiel del script del ERP, idempotente).
- Columna propia (no es del contrato, no afecta al ERP): `fito_afectaciones.id_cliente uuid` con índice único parcial. El backend la crea solo al arrancar (`ADD COLUMN IF NOT EXISTS`); sirve para no duplicar registros al reintentar o sincronizar sin conexión.

## Pruebas

`DB_PASSWORD=... ./scripts/correr-pruebas.sh` clona `guanabana_prueba` a una BD desechable, levanta unos simuladores de login/ERP (`scripts/mock-servicios.js`) y el backend, y corre `scripts/prueba-contrato.js`. No modifica tu base.
