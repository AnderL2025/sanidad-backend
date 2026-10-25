# Cambios del módulo Sanidad en la base de datos

Resumen para el equipo. Todo es **aditivo**: no se modificó ninguna columna ni tabla existente.

## 1. Tablas nuevas (2)

| Tabla | Para qué sirve | Quién la escribe |
|---|---|---|
| `fito_catalogo` | Catálogo fitosanitario editable: enfermedades, plagas y tratamientos (`tipo` = ENFERMEDAD / PLAGA / TRATAMIENTO). Borrado lógico con `estado` ACTIVO/INACTIVO. Clave única `(tipo, codigo)`. | Módulo Sanidad (docente/administrador) |
| `fito_configuracion` | Parámetros de sanidad (`clave`/`valor`), p. ej. los días sugeridos de reinspección. | Módulo Sanidad (docente/administrador) |

## 2. Filas nuevas en tablas compartidas

- **`tipos_tarea`**: `Inspección de enfermedad` e `Inspección de plaga`. Sin estas filas el registro de afectaciones responde error.
- **`auditoria`**: se insertan filas con `tabla_afectada = 'fito_catalogo'` o `'fito_configuracion'` cuando se crea, edita o elimina una ficha o se cambia un parámetro.

## 3. Tablas existentes que usamos (solo insertamos/leemos filas)

Una afectación (enfermedad o plaga detectada en una planta) se guarda con la estructura que ya existe:

- `tareas`: `lote_id`, `planta_id`, `usuario_id` (quien registra), `tipo_tarea_id` (Inspección de enfermedad/plaga), `fecha_inicio` y `fecha_fin` (fecha de detección), `estado` = FINALIZADA, `observacion`.
- `registros` (1 por tarea): `texto_1` = código de la ficha del catálogo, `fecha_1` = fecha de detección, `descripcion` = observación, `estado` = REGISTRADO (VALIDADO / ANULADO los gestiona quien valida).

Regla de duplicados: no se repite el mismo evento (misma planta + misma enfermedad/plaga + misma fecha). Una planta **sí** puede tener varias enfermedades y varias plagas.

Solo se **leen**: `plantas`, `lotes`, `usuarios`, `sensores`, `lecturas`.

## 4. Lo que NO hacemos

- No cambiamos `plantas.estado_planta` al registrar una afectación (el estado general y el historial son independientes).
- No creamos ni modificamos sensores, lecturas ni usuarios.

## 5. Cómo aplicarlo (scripts idempotentes, se pueden repetir)

```bash
psql -U <usuario> -d <base> -f db/sprint1_catalogo_y_tipo_tarea.sql   # tablas + 'Inspección de enfermedad'
psql -U <usuario> -d <base> -f db/sprint2_tipos_tarea.sql             # 'Inspección de plaga'
```

## 6. Dónde ver el código

Repositorios de Sanidad, rama `claude/catalogo-crud`:
- Backend: https://github.com/AnderL2025/sanidad-backend
- App: https://github.com/AnderL2025/sanidad-app

Pruebas automáticas del servidor en `scripts/` (`prueba-*.js`).
