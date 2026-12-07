# Sanidad — backend del módulo fitosanitario (guanábana, ULEAM El Carmen)

Backend del módulo de **Sanidad** del sistema de la granja de guanábana. Guarda la bitácora fitosanitaria de cada
planta (detecciones de enfermedades y plagas, tratamientos y reinspecciones, en la tabla `fito_afectaciones`),
mantiene el catálogo de enfermedades, plagas y tratamientos (`fito_catalogo`) y sirve a **Anona**, la asistente que
responde preguntas sobre el cultivo. No crea tareas, lotes ni plantas: eso es del ERP agronómico. La app móvil está en
el repositorio `sanidad-app`.

NestJS + TypeORM sobre la PostgreSQL compartida del grupo. Prefijo de las rutas: `/api/v1`.

## Requisitos

- Node.js 20 o superior (probado con 24) y Yarn 1.22 (`npm i -g yarn`).
- PostgreSQL 16 o superior (probado con 18) con el esquema del ERP ya creado.
- `backend-login` y el ERP de agronomía corriendo (ver «Dependencias»).
- Flutter 3.x solo si vas a compilar la app (está en el otro repositorio).

## Levantarlo

```bash
cp .env.example .env     # y rellena DB_*, AUTH_URL y ERP_URL (el resto tiene valor por defecto)
yarn install
yarn start:dev           # desarrollo; en el servidor: yarn build && node dist/main.js
```

Debe aparecer `API corriendo en puerto 3010`. Comprobar: `curl http://localhost:3010/api/v1/health`.

**Puerto: 3010.** Sale de la variable `PORT` del `.env` (3010 si no se define).

## Dependencias

| Servicio | Puerto | Para qué lo usa Sanidad |
|---|---|---|
| `backend-login` | 3001 | Cada petición reenvía su `Authorization: Bearer` a `GET {AUTH_URL}/auth/me` para validar la sesión. Sanidad no firma ni valida JWT. |
| ERP de agronomía (`backend-agronomia`) | 3006 (`/agronomia`) | Comprueba la tarea con `GET {ERP_URL}/tareas/:id` antes de guardar un `tarea_id`; las labores, lotes, plantas e insumos son suyos. |

Son repositorios de otras personas: este proyecto solo llama a sus API.

## Base de datos

Sanidad solo agrega lo suyo a la base compartida, con dos guiones de `db/`. Los dos son **idempotentes** (se pueden
correr varias veces sin romper nada):

```bash
psql -h <host> -U <usuario> -d <base> -f db/contrato_sanidad.sql   # tablas fito_*, disparador y vista v_fito_afectaciones_estado
psql -h <host> -U <usuario> -d <base> -f db/sanidad_extra.sql      # columna id_cliente (evita envíos duplicados)
```

El catálogo inicial se carga solo al arrancar si falta. Detalle de los cambios en `db/CAMBIOS_EN_LA_BD.md`.

## Pruebas

```bash
npx jest                 # pruebas unitarias y de integración (no necesitan la base)
npx tsc --noEmit         # tipos
DB_PASSWORD=... ./scripts/correr-pruebas.sh
```

`correr-pruebas.sh` (bash; en Windows con Git Bash) crea una **copia desechable** de la base, levanta un login y un ERP
simulados y corre las suites de contrato, seguridad, validaciones, lógica, evidencias, disparadores e imagen del
catálogo. No toca tu base y la borra al terminar. Necesita el puerto 3010 libre.

## Producción

En la base de DigitalOcean del grupo:

```ini
# Conexiones en producción (límite del plan: ~22 en total)
# login 2 · estudiantes 2 · agronomía 3 · producción 3
# fitosanitario 2 · monitoreo ambiental 2 · el que falta 2
DB_POOL_MAX=2
DB_SSL=true
DB_SSL_CA=/ruta/al/ca-certificate.crt
NODE_ENV=production
```

Guía completa (servicio de systemd, firewall, APK, respaldo y lista previa): [`DESPLIEGUE.md`](DESPLIEGUE.md).
API de Anona para la pantalla web: [`docs/CHATBOT_CONTRATO_API.md`](docs/CHATBOT_CONTRATO_API.md).
