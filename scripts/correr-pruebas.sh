#!/usr/bin/env bash
# Corre todo el flujo contra una COPIA desechable de la BD (no toca tu base).
# Uso: DB_PASSWORD=... [BASE_DB=guanabana_prueba] ./scripts/correr-pruebas.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export DB_PASSWORD="${DB_PASSWORD:?define DB_PASSWORD}"
BASE_DB="${BASE_DB:-guanabana_prueba}"; export DB_NAME="sanidad_prueba_tmp"
export PGPASSWORD="$DB_PASSWORD" DB_HOST=localhost DB_PORT=5432 DB_USERNAME=postgres
export PORT=3007 AUTH_URL=http://localhost:3101 ERP_URL=http://localhost:3106/agronomia
# La batería de validaciones hace ~250 escrituras seguidas con el mismo usuario; la de seguridad comprueba este mismo límite.
export LIMITE_ESCRITURAS_POR_MINUTO=400
# Imágenes del catálogo en una carpeta desechable (prueba-imagen-catalogo.js comprueba que no queden huérfanos).
export CATALOGO_UPLOADS_DIR="$(mktemp -d)/catalogo"
if curl -s localhost:3007/api/v1/health >/dev/null 2>&1; then echo "El puerto 3007 ya está ocupado: cierra tu backend antes de correr las pruebas"; exit 1; fi
psql -h localhost -U postgres -qc "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE)"
# La copia rápida exige que nadie esté conectado (por ejemplo pgAdmin); si no se puede, pg_dump solo lee la base original.
if ! psql -h localhost -U postgres -qc "CREATE DATABASE $DB_NAME TEMPLATE $BASE_DB" 2>/dev/null; then
  export PGCLIENTENCODING=UTF8
  psql -h localhost -U postgres -qc "CREATE DATABASE $DB_NAME TEMPLATE template0 ENCODING 'UTF8'"
  pg_dump -h localhost -U postgres --no-owner --no-privileges "$BASE_DB" | psql -h localhost -U postgres -q -v ON_ERROR_STOP=1 -d "$DB_NAME" >/dev/null
fi
node scripts/mock-servicios.js & MOCK=$!
AUTH_URL=http://localhost:3101 PUERTO=3106 node scripts/erp-simulado.js & ERP=$!
rm -rf dist && yarn -s build >/dev/null
node dist/main.js > /tmp/sanidad-prueba.log 2>&1 & API=$! # en línea propia: así kill alcanza a node
trap 'kill $MOCK $ERP $API 2>/dev/null || true; psql -h localhost -U postgres -qc "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE)" || true' EXIT
for i in $(seq 1 40); do curl -sf localhost:3007/api/v1/health >/dev/null 2>&1 && break; sleep 1; done
node scripts/prueba-contrato.js
# Seguridad (matriz de autorización, sesión, inyección, fugas y límite de escrituras): después del contrato.
node scripts/prueba-seguridad.js
# Validaciones de todos los campos (Fase 3 de la certificación).
node scripts/prueba-validaciones.js
# Lógica de negocio: transiciones, repeticiones, coherencia con la vista y concurrencia (Fase 4).
node scripts/prueba-logica.js
# Fotos de evidencia (v13): backend + ERP simulado (rutas /evidencias del contrato de García).
node scripts/prueba-evidencias.js
# Rechazos reales de la base (disparador, CHECK, FK, únicos) → nunca 500 (INC-09). Ronda ERP real, Fase 1.
node scripts/prueba-disparadores.js "$DB_NAME"
# Imagen oficial de la ficha del catálogo: subir, ver, reemplazar, quitar (docente u3 / estudiante u12) y sin huérfanos.
node scripts/prueba-imagen-catalogo.js
