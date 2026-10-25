-- Sprint 2 - Sanidad. Script IDEMPOTENTE. NO crea tablas.
-- OJO: tipos_tarea es una tabla COMPARTIDA con el resto del equipo; coordina antes de ejecutarlo en la BD real.

INSERT INTO tipos_tarea (nombre_tarea, descripcion, estado)
SELECT 'Inspección de plaga', 'Afectación por plaga detectada en campo (módulo Sanidad)', 'ACTIVO'
WHERE NOT EXISTS (SELECT 1 FROM tipos_tarea WHERE nombre_tarea = 'Inspección de plaga');
