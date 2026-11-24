-- Lo propio de Sanidad sobre el contrato con el ERP (db/contrato_sanidad.sql). Idempotente: se puede correr las veces
-- que sea. El backend también lo hace al arrancar (afectaciones.module.ts), pero en un servidor nuevo conviene
-- aplicarlo con el resto del esquema, no depender del arranque.
--
-- Orden en una base nueva: 1) esquema del ERP (usuarios, lotes, plantas, tareas, insumos, auditoria…),
-- 2) db/contrato_sanidad.sql, 3) este archivo, 4) arrancar el backend (carga las fichas del catálogo que falten).
BEGIN;
-- uuid que genera la app para cada registro: si el teléfono reenvía el mismo envío, no se duplica.
ALTER TABLE public.fito_afectaciones ADD COLUMN IF NOT EXISTS id_cliente uuid;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fito_afect_id_cliente ON public.fito_afectaciones (id_cliente) WHERE id_cliente IS NOT NULL;
-- v13 (24/11/2026): uuid de cada evento, generado por la app, para que el ERP acepte fotos con afectacion_evento_uuid
-- aunque el evento aún no tenga id. Al agregarla, cada fila existente recibe su propio valor (el DEFAULT se evalúa por
-- fila al reescribir la tabla, sin pasar por el trigger de UPDATE). La app lo manda; si no, lo pone la base.
ALTER TABLE public.fito_afectaciones ADD COLUMN IF NOT EXISTS uuid uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS uq_fito_afect_uuid ON public.fito_afectaciones (uuid);
COMMIT;
