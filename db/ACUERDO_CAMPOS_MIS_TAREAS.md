# Acuerdo de campos: tareas de Sanidad en `mis-tareas`

Para: García (ERP agronómico). De: Anderson Abad (módulo Sanidad).

Estos son los campos que la app de Sanidad lee de `GET /agronomia/mis-tareas`. Se armó con el contrato
final, sin ver una respuesta real del ERP: **por favor confirma o corrige cada campo**. En la app los
nombres están en un solo archivo (`lib/models/tarea_campos.dart`), así que un ajuste es sencillo.

La app ignora una tarea mal formada y muestra las demás. Una tarea sin un campo obligatorio no aparecerá.

## Obligatorios

| Dato | Campo | Formatos aceptados | Ejemplo |
|---|---|---|---|
| Id de la tarea | `id` | número | `56` |
| Nombre o tipo | `tipo` o `tipo_tarea` | texto, u objeto con `nombre_tarea` o `nombre` | `"Tratamiento Fitosanitario"` |
| Aplicación | `app_registro` | en la tarea o dentro del objeto `tipo` | `"SANIDAD"` |
| Lote | `lote_id` | número, o `lote.id` si `lote` es un objeto | `1` |

La app decide si es un tratamiento porque el nombre del tipo contiene `TRATAMIENTO`; cualquier otro tipo
se trata como inspección.

## Opcionales

| Dato | Campo | Formatos aceptados | Si no viene |
|---|---|---|---|
| Estado | `estado` | `PENDIENTE`, `EN_PROCESO`, `FINALIZADA`, `CANCELADA` | Se toma como `PENDIENTE` |
| Nombre del lote | `lote` o `nombre_lote` | texto, u objeto con `nombre_lote`, `nombre` o `codigo_lote` | Muestra "Lote <id>" |
| Plantas | `plantas` | lista de objetos con `id` o `planta_id`, y `codigo_planta`; o lista de ids | Vacío significa todo el lote |
| Planta única | `planta_id`, `codigo_planta` | número y texto, en la tarea | Se usa solo si `plantas` viene vacío |
| Insumos planificados | `insumos` | lista de objetos (ver abajo) | Sin insumo preseleccionado |
| Fechas | `fecha_inicio`, `fecha_fin` | texto `YYYY-MM-DD` | No se muestra fecha |
| Observación | `observacion` | texto | No se muestra |

La lista puede venir directa o envuelta en `{ "data": [...] }`.

### Cada insumo planificado

| Dato | Campo | Formatos aceptados |
|---|---|---|
| Id | `insumo_id` o `id` | número (obligatorio dentro del insumo) |
| Nombre | `insumo` o `nombre` | texto |
| Unidad | `unidad` | texto, por ejemplo `L` |
| Cantidad | `cantidad_planificada` o `cantidad` | número o texto numérico |

## Ejemplo

```json
{
  "id": 56,
  "tipo": "Tratamiento Fitosanitario",
  "app_registro": "SANIDAD",
  "estado": "PENDIENTE",
  "lote_id": 1,
  "lote": "Lote 1",
  "plantas": [{ "id": 16, "codigo_planta": "T001-L1-F03C04" }],
  "insumos": [{ "insumo_id": 5, "nombre": "Insecticida", "unidad": "L", "cantidad_planificada": 0.2 }],
  "fecha_inicio": "2026-10-28",
  "fecha_fin": "2026-10-28",
  "observacion": "Tratamiento del perforador"
}
```

## Otras dos preguntas

1. **`GET /tareas/:id`:** ¿devuelve la tarea directa o dentro de `tarea` o `data`? La app lee `estado` para
   saber si ya estaba finalizada al reintentar.
2. **`PATCH /tareas/:id/estado` sobre una tarea ya finalizada:** ¿responde 400 o 409? La app trata esos dos
   códigos consultando `GET /tareas/:id`.
