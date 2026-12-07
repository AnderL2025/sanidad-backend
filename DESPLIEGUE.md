# Despliegue del módulo de Sanidad (backend + app)

Guía para poner el backend de Sanidad en el servidor de la granja y generar el APK. Está escrita para alguien que no
conoce el proyecto. Si algo de aquí no coincide con lo que ves, para y avisa: no improvises sobre la base compartida.

## 1. Qué es cada pieza

| Pieza | Puerto | Dueño | Qué hace |
|---|---|---|---|
| Login (`backend-login`) | 3001 | Freddy | inicia sesión y responde `GET /auth/me`; Sanidad valida **cada** petición contra él |
| ERP agronómico | 3006 (`/agronomia`) | García | tareas («labores»), lotes, plantas, insumos y stock |
| **Backend de Sanidad** (este repo) | **3010** (`/api/v1`) | Anderson | bitácora fitosanitaria (`fito_afectaciones`), catálogo (`fito_catalogo`) y Anona |
| PostgreSQL | 5432 | compartida | una sola base para todos (`guanabana_prueba`) |
| App Sanidad (Flutter) | — | Anderson | habla con los tres servidores |

**Puerto del backend: 3010**, tomado de la variable `PORT` del `.env` (3010 si no se define). El 3007 quedó descartado
porque en el reparto de puertos del grupo es de `frontend-postcosecha`.

Sanidad **no** crea tareas, lotes ni plantas, y **no** escribe en tablas de otros módulos (solo `fito_afectaciones`,
`fito_catalogo` y filas nuevas en `auditoria`).

## 2. Requisitos

- Node.js 20 o superior (probado con 24.19) y Yarn 1.22 (`npm i -g yarn`).
- PostgreSQL 16 o superior (probado con 18) con el esquema del ERP ya creado.
- Login y ERP corriendo y accesibles desde el servidor de Sanidad.
- Para el APK: Flutter 3.x con el SDK de Android (`flutter doctor` sin errores).
- Memoria: el proceso usa ~250–400 MB (la base de conocimientos de Anona vive en memoria). Deja 1 GB libre.

## 3. Variables de entorno

Copia `.env.example` como `.env` en la carpeta del backend y complétalo. **Nunca** subas `.env` a git ni lo mandes
por chat. Obligatorias (si falta una, el servidor no arranca y dice cuál):

| Variable | Ejemplo | Nota |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | `localhost`, `5432`, …, `guanabana_prueba` | la base compartida |
| `AUTH_URL` | `http://localhost:3001` | sin `/auth` al final |
| `ERP_URL` | `http://localhost:3006/agronomia` | con el prefijo |

Las que conviene fijar en producción:

| Variable | Valor recomendado | Por qué |
|---|---|---|
| `NODE_ENV` | `production` | con `CORS_ORIGENES` vacío no deja entrar a ningún navegador (la app móvil no usa CORS) |
| `CORS_ORIGENES` | vacío | solo si hay una pantalla web: su origen exacto |
| `MODO_PRUEBA_LOTES` | `false` cuando el ERP real esté | apaga las rutas temporales `/modo-prueba` |
| `LLM_PROVIDER` / `LLM_API_KEY` | `groq` / la clave | sin clave, Anona responde con su redactor propio (`mock`) |
| `LOG_LEVEL` | `log` | `warn` si los registros son demasiados |
| `LIMITE_ESCRITURAS_POR_MINUTO` | `120` | por usuario |
| `DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS` | `2`, `15000` | conexiones (2 es lo acordado en la nube, §3.1) y tiempo máximo de una consulta |

El resto está explicado línea por línea en `.env.example`.

### 3.1 Base de datos en la nube (DigitalOcean)

El grupo usa una base administrada de DigitalOcean. El plan admite **~22 conexiones en total** entre los siete
backends y la base **exige SSL**. Reparto acordado: login 2 · estudiantes 2 · agronomía 3 · producción 3 ·
**fitosanitario 2** · monitoreo ambiental 2 · el que falta 2.

| Variable | En local | En la nube |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | los de tu PC | los del panel de DigitalOcean (Connection details) |
| `DB_POOL_MAX` | `10` | **`2`** (lo acordado; más conexiones le quitan cupo a otro módulo) |
| `DB_SSL` | `false` | **`true`** |
| `DB_SSL_CA` | vacío | ruta al `ca-certificate.crt` que se descarga del panel (p. ej. `/opt/fitosanitario-backend/certs/ca-certificate.crt`) |
| `DB_SSL_VERIFICAR` | `true` | `true`. Solo `false` como **apaño** si aún no tienes el certificado: cifra pero no comprueba que respondió la base de verdad |

El certificado **no va en git** (va en el servidor, fuera del repo o en una carpeta ignorada). Si `DB_SSL_CA` apunta
a un archivo que no existe, el backend no arranca y dice la ruta. Comprobar: `curl …/api/v1/health` →
`"database":{"status":"up"}`.

## 4. Base de datos

La base es del ERP. Sanidad solo agrega lo suyo, con scripts **idempotentes** (se pueden correr varias veces; se probó
dos veces seguidas sobre una copia sin objetos `fito_*`):

```bash
psql -h <host> -U <usuario> -d guanabana_prueba -f db/contrato_sanidad.sql   # tablas fito_*, disparador y vista
psql -h <host> -U <usuario> -d guanabana_prueba -f db/sanidad_extra.sql      # columna id_cliente (no duplicar envíos)
```

Comprobar: `select count(*) from v_fito_afectaciones_estado;` responde sin error.
El catálogo (7 enfermedades, 10 plagas, 4 tratamientos) se carga solo al arrancar el backend si falta. La ficha
«Fungicida a base de cobre» con su insumo viene de los datos del ERP, no de Sanidad.

**Permisos (importante):** registrar exige `FITO_REGISTRAR`. En `guanabana_prueba` los estudiantes de la carrera lo
reciben por `carrera_permisos`. Antes de abrir el servicio confirma con quien administra el login:

```sql
select usuario_id, string_agg(codigo, ',') from v_permisos_efectivos where codigo like 'FITO%' group by 1;
```

## 5. Instalar y arrancar el backend

```bash
cd fitosanitario-backend
yarn install --frozen-lockfile
yarn build                     # genera dist/main.js
node dist/main.js              # o: yarn start:prod
```

Debe aparecer `API corriendo en puerto 3010`. Para que siga corriendo al cerrar la sesión y arranque con el equipo:

- Linux (systemd), `/etc/systemd/system/sanidad.service`:
  ```ini
  [Service]
  WorkingDirectory=/opt/fitosanitario-backend
  ExecStart=/usr/bin/node dist/main.js
  Restart=on-failure
  User=sanidad
  [Install]
  WantedBy=multi-user.target
  ```
  `sudo systemctl enable --now sanidad` · parar: `sudo systemctl stop sanidad` · ver registros: `journalctl -u sanidad -f`.
- Windows: con NSSM (`nssm install Sanidad "C:\Program Files\nodejs\node.exe" dist\main.js`, carpeta de inicio = la del
  backend) o con `pm2` (`pm2 start dist/main.js --name sanidad`).

Al detenerlo con `systemctl stop`, Ctrl+C o `pm2 stop`, el servidor cierra el pool de la base antes de salir.

**Una sola instancia.** No lo pongas detrás de un balanceador con dos copias: los límites, el cupo del modelo y la base
de conocimientos viven en memoria (detalle en `RENDIMIENTO_CIERRE.md` §4, fuera de git).

## 6. Comprobar que quedó bien

```bash
curl http://<servidor>:3010/api/v1/health
# {"status":"ok","info":{"database":{"status":"up"}}, ...}   ← está vivo y habla con la base
curl -H "Authorization: Bearer <token de un usuario>" http://<servidor>:3010/api/v1/fitosanitario/resumen
# 200 con {"lotes":[...]}                                    ← el login responde y los permisos están bien
```

Si `health` da error → la base. Si `resumen` da 503 → el login no responde (`AUTH_URL`). Si da 403 → el usuario no
tiene permisos de Sanidad.

Pruebas automáticas (en una PC de desarrollo, contra una **copia desechable** de la base; nunca contra la de producción):
`DB_PASSWORD=... ./scripts/correr-pruebas.sh` → contrato, seguridad, validaciones y lógica.

## 7. Generar el APK

```bash
cd sanidad_uleam
flutter pub get
# Red local de la granja, con los puertos de siempre:
flutter build apk --release --dart-define=API_HOST=<IP del servidor> --dart-define=LOTES_DE_SANIDAD=false
# o con direcciones completas (https, proxy):
flutter build apk --release --dart-define=SANIDAD_URL=https://.../api/v1 --dart-define=LOGIN_URL=https://... --dart-define=ERP_URL=https://.../agronomia
```

**El APK para el servidor de la nube** (los tres backends en el mismo servidor, con los puertos de siempre 3001,
3006 y 3010 abiertos en el firewall). Cambia `<IP pública del servidor>` por la del droplet (sin `http://` ni puerto):

```bash
flutter build apk --release --dart-define=API_HOST=<IP pública del servidor> --dart-define=LOTES_DE_SANIDAD=false
```

Si los backends quedan en servidores o puertos distintos, o detrás de un dominio con https, usa las tres direcciones
completas (`SANIDAD_URL`, `LOGIN_URL`, `ERP_URL`) del bloque anterior en vez de `API_HOST`. Antes de repartir el APK,
instálalo en un teléfono **con datos móviles (sin el wifi de la PC)** e inicia sesión: si entra, apunta bien.

El archivo queda en `build/app/outputs/flutter-apk/app-release.apk`. `LOTES_DE_SANIDAD=false` solo cuando el ERP real
esté funcionando (si no, la app no encuentra lotes). La app usa HTTP sin cifrar en la red de la granja
(`usesCleartextTraffic` en el manifiesto); si todo pasa a https, quitar esa línea.

Hoy el APK se firma con la **clave de depuración** (`signingConfig debug` en `android/app/build.gradle.kts`): sirve
para instalarlo a mano, no para publicarlo en una tienda.

## 8. Copia de seguridad y restauración

La base es compartida: la copia completa la decide quien administra el servidor. Lo de Sanidad se respalda así:

```bash
# Respaldo (solo las tablas de Sanidad, formato comprimido):
pg_dump -h <host> -U <usuario> -Fc -t fito_catalogo -t fito_afectaciones guanabana_prueba > sanidad_$(date +%F).dump
# Respaldo completo de la base (recomendado antes de cualquier cambio):
pg_dump -h <host> -U <usuario> -Fc guanabana_prueba > guanabana_$(date +%F).dump

# Restaurar en una base de prueba para revisar (no en producción a ciegas):
createdb -h <host> -U <usuario> restaurada
pg_restore -h <host> -U <usuario> -d restaurada guanabana_2026-11-27.dump
```

Restaurar sobre la base de producción solo con el servicio detenido y con el visto bueno del administrador: borra lo
registrado después del respaldo.

## 9. Si algo falla

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| El servidor se cierra al arrancar con `Config validation error: X` | falta la variable X o tiene un valor no válido | corregir `.env` |
| `Sanidad no pudo arrancar: ... ECONNREFUSED 5432` | PostgreSQL apagado o datos de conexión mal | revisar la base y `DB_*` |
| `EADDRINUSE :3010` | ya hay otro proceso en el puerto | detener el otro o cambiar `PORT` |
| Todo responde 503 «El servicio de autenticación no responde» | el login está caído | levantar el login; Sanidad no funciona sin él |
| Registrar da 403 a los estudiantes | no tienen `FITO_REGISTRAR` | ver §4 (permisos) |
| Registrar da 400 «La labor … no existe o no es tuya» | la labor es de otro usuario o el ERP no la devuelve | revisar la tarea en el ERP |
| Registrar da 503 «El ERP agronómico no responde» | ERP caído o `ERP_URL` mal | revisar el ERP |
| Anona responde corto y sin el modelo | sin clave, cupo de Groq agotado o Groq caído | es el comportamiento previsto; revisar `LLM_*` y el cupo |
| La app no conecta | IP o puerto mal en el APK, o firewall | probar `/health` desde el navegador del teléfono |

Registros: salen por la salida estándar (journal, pm2 o la consola). No contienen contraseñas, tokens, cuerpos de las
peticiones ni el texto de las preguntas a Anona.

## 10. Lista previa obligatoria antes de publicar

- [ ] `NODE_ENV=production` y `CORS_ORIGENES` vacío (o solo el origen de la web, si existe).
- [ ] **Rotar las claves**: contraseña de la base y clave de Groq nuevas para producción (las de desarrollo pasaron por
      varias PC). Nunca en git.
- [ ] `MODO_PRUEBA_LOTES=false` y APK con `LOTES_DE_SANIDAD=false` cuando el ERP real esté corriendo.
- [ ] El simulador del ERP (`scripts/erp-simulado.js`) y el login simulado (`scripts/mock-servicios.js`) **no** se
      ejecutan en el servidor: son solo para pruebas.
- [ ] Datos de prueba anulados: `scripts/anular-datos-prueba.ps1` (anula, no borra; pide confirmación).
- [ ] Permisos `FITO_REGISTRAR` confirmados para los estudiantes (§4).
- [ ] Scripts `db/contrato_sanidad.sql` y `db/sanidad_extra.sql` aplicados en la base final.
- [ ] Respaldo completo de la base hecho el mismo día (§8).
- [ ] `/health` y `/fitosanitario/resumen` responden desde un teléfono de la red (§6).
