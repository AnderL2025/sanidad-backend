-- Sprint 1 - Sanidad. Script IDEMPOTENTE (se puede ejecutar más de una vez).
-- OJO: tipos_tarea y auditoria son tablas COMPARTIDAS con el resto del equipo;
-- coordina antes de ejecutarlo en la BD real.

CREATE TABLE IF NOT EXISTS fito_catalogo (
  id                      SERIAL PRIMARY KEY,
  tipo                    VARCHAR(12)  NOT NULL CHECK (tipo IN ('ENFERMEDAD','PLAGA','TRATAMIENTO')),
  codigo                  VARCHAR(100) NOT NULL,
  nombre_comun            VARCHAR(200) NOT NULL,
  nombre_cientifico       VARCHAR(255),
  clasificacion           VARCHAR(255),
  nivel_importancia       VARCHAR(50),
  descripcion             TEXT,
  sintomas                TEXT[]  NOT NULL DEFAULT '{}',
  organos_afectados       TEXT[]  NOT NULL DEFAULT '{}',
  condiciones_favorables  TEXT[]  NOT NULL DEFAULT '{}',
  ingrediente_activo      VARCHAR(200),
  dosis                   VARCHAR(200),
  modo_uso                TEXT,
  producto_id             INTEGER REFERENCES productos(id),
  relacionados            INTEGER[] NOT NULL DEFAULT '{}',
  imagen_url              TEXT,
  estado                  VARCHAR(10) NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO','INACTIVO')),
  CONSTRAINT uq_fito_tipo_codigo UNIQUE (tipo, codigo)
);
CREATE INDEX IF NOT EXISTS idx_fito_tipo_estado ON fito_catalogo (tipo, estado);

INSERT INTO tipos_tarea (nombre_tarea, descripcion, estado)
SELECT 'Inspección de enfermedad', 'Afectación por enfermedad detectada en campo (módulo Sanidad)', 'ACTIVO'
WHERE NOT EXISTS (SELECT 1 FROM tipos_tarea WHERE nombre_tarea = 'Inspección de enfermedad');

-- Parámetros de sanidad definidos por docente/administrador (p. ej. días de reinspección).
CREATE TABLE IF NOT EXISTS fito_configuracion (
  clave          VARCHAR(60) PRIMARY KEY,
  valor          VARCHAR(200) NOT NULL,
  usuario_id     INTEGER REFERENCES usuarios(id),
  actualizado_en TIMESTAMP NOT NULL DEFAULT now()
);
