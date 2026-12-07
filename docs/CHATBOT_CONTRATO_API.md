# Anona (chatbot fitosanitario) – contrato de la API

La asistente se llama **Anona** (por *Annona muricata*, la guanábana); su nombre y presentación están en
`reglas/ajustes/identidad.json`. Si la web muestra el nombre, puede tomarlo de ahí o del saludo.

Servicio del backend de Sanidad (`fitosanitario-backend`, NestJS). Lo usan la app móvil y la pantalla web.
La lógica del chatbot está solo aquí: los clientes envían la pregunta y muestran la respuesta.

- Base: `http://<servidor>:3010/api/v1`
- Formato: JSON en UTF-8.
- El chatbot **solo consulta**: no registra, anula ni crea tareas. Puede *sugerir* (por ejemplo revisar una frecuencia de
  fumigación) y el docente lo planifica en el ERP.

## Autenticación

Todas las rutas piden el mismo token de sesión del login (backend-login), en la cabecera:

```
Authorization: Bearer <access_token>
```

Sanidad valida el token con `GET {AUTH_URL}/auth/me`. Si el token venció (`401`), el cliente hace una vez
`POST /auth/refresh` en el login y repite la pregunta, igual que con el resto de Sanidad.

## CORS (pantalla web)

El administrador del servidor define los orígenes permitidos en el `.env` del backend:

```
CORS_ORIGENES=https://web-sanidad.ejemplo,http://localhost:5173
```

Si la variable está vacía, se acepta cualquier origen (comportamiento anterior). **Esto solo es aceptable en desarrollo:
antes de entregar o publicar hay que fijar `CORS_ORIGENES`** con los orígenes reales de la web. Cabeceras permitidas: `Authorization`,
`Content-Type`. Pide al responsable del backend que agregue el origen de tu web.

---

## `POST /chatbot/preguntas`

### Petición

```json
{
  "mensaje": "¿Cada cuánto debo fumigar?",
  "lote_id": 1,
  "historial": [
    { "rol": "usuario", "texto": "Muéstrame el estado del lote 1" },
    { "rol": "asistente", "texto": "Estado fitosanitario de Lote 1…", "sugerencias": ["Historial de tratamientos de Lote 1 (T001-L1)"] }
  ]
}
```

| Campo | Tipo | Obligatorio | Notas |
|---|---|---|---|
| `mensaje` | texto | sí | 1 a 1000 caracteres. Puede ser coloquial ("le cayó el hongo") o solo un número ("2"). |
| `lote_id` | entero ≥ 1 | no | Lote seleccionado en la pantalla. Si el mensaje nombra otro lote, manda el del mensaje. |
| `historial` | lista | no | Últimos turnos de la conversación, del más viejo al más nuevo. Máx. 40 (el servidor usa los últimos 8 y recorta cada texto a 1500 caracteres). |
| `historial[].rol` | `"usuario"` \| `"asistente"` | sí | |
| `historial[].texto` | texto | sí | Máx. 4000 caracteres. |
| `historial[].sugerencias` | lista de textos | no | Las `sugerencias` que devolvió ese turno del asistente. Recomendado: permite responder "2". |

El servidor **no guarda conversaciones**: para que el chatbot recuerde el lote o la enfermedad de la que se venía hablando,
el cliente debe reenviar el `historial`. No se aceptan campos extra (responde 400).

### Respuesta `200`

```json
{
  "respuesta": "Según los registros del sistema, en Lote 1 se realizaron 3 aplicación(es)…\n\n¿Desea revisar el historial fitosanitario completo del lote?",
  "intencion": "frecuencia_aplicaciones",
  "fuentes": [
    { "tipo": "datos", "titulo": "Historial de aplicaciones de Lote 1" },
    { "tipo": "conocimiento", "archivo": "04_PRODUCTOS.md", "seccion": "Frecuencia de aplicación", "titulo": "Base de conocimientos › Productos › Difenoconazol 250 EC › Frecuencia de aplicación" }
  ],
  "sugerencias": ["Historial de tratamientos de Lote 1 (T001-L1)", "Estado de Lote 1 (T001-L1)"],
  "advertencias": ["2 tarea(s) de aplicación no especifican qué enfermedad o plaga se trataba; no es posible asociarlas a un problema concreto."],
  "datos_usados": {
    "lote": { "id": 1, "codigo": "T001-L1", "nombre": "Lote 1" },
    "entidad": null,
    "aspecto": null,
    "menu": false,
    "frecuencia": { "aplicaciones": 3, "dias": ["2026-10-08", "2026-10-10", "2026-10-20"], "intervalos": [2, 10], "intervalo_medio": 6 },
    "modelo": { "proveedor": "mock", "modelo": "mock", "origen_respuesta": "mock", "regenerada": false },
    "validacion": [{ "regla": "numeros_del_contexto", "cumple": true }],
    "version_conocimiento": 1
  }
}
```

| Campo | Qué es | Cómo mostrarlo |
|---|---|---|
| `respuesta` | Texto final, conversacional y en texto plano (sin markdown). Nunca nombra la fuente ni archivos. Los avisos de seguridad (producto prohibido, sensor sin rango validado, dato desactualizado) ya vienen redactados dentro del texto. Los menús vienen numerados `1. …`. | Tal cual, respetando saltos de línea. |
| `intencion` | Tipo de consulta (lista abajo). | Opcional (iconos, analítica). |
| `fuentes[]` | De dónde salió la información. `tipo: "conocimiento"` trae `archivo` y `seccion`; `tipo: "datos"` describe los registros usados. | **No se muestra al usuario** (la app no lo muestra desde el 14/11). Útil para auditoría o depuración. |
| `sugerencias[]` | Consultas relacionadas listas para enviar como nuevo `mensaje`. Si `datos_usados.menu` es `true`, son las opciones numeradas del texto. | Botones o chips tocables; al tocar, enviar el texto como `mensaje`. |
| `advertencias[]` | Las mismas limitaciones y avisos de seguridad que ya van dentro de `respuesta`, como lista. Nunca incluye avisos técnicos del modelo. | **No hace falta mostrarlo** (la app no lo muestra): el texto ya los incluye. |
| `datos_usados` | Detalle técnico: lote, entidad, resumen de datos, modelo y resultado de la validación. | No es para el usuario final; útil para depurar. |

**Intenciones:** `saludo`, `cierre`, `fuera_de_dominio`, `consulta_tecnica`, `glosario`, `estado_lote`, `estado_general`, `historial_lote`,
`frecuencia_aplicaciones`, `labores_pendientes`, `sensores`, `sensores_funcionamiento`, `granja_info`, `riesgo`,
`comparacion_lotes`, `tendencias`, `trazabilidad`, `conversacion`, `hallazgo_nuevo`, `inspeccion`.

Desde el 14/11/2026 (pulido 2):

- `sensores_funcionamiento`: cómo funcionan los sensores de la granja (circuito por lote, qué miden, sincronización,
  quién cambia los rangos). `granja`: lotes, circuitos y responsables.
- La respuesta puede terminar **sin pregunta** cuando no hay un siguiente paso útil (lecturas viejas, producto, diagnóstico).
- `sugerencias` son etiquetas cortas (sin el código del lote); la app las muestra en hasta 2 líneas. En una guía paso a
  paso («¿Dónde lo ves? 1) en el fruto…») las sugerencias son las opciones y el usuario puede responder con el número.
- `datos_usados` agrega (solo para depurar): `seguimiento` (si el mensaje era «sí», «¿por qué?», «más fácil», «¿y en el
  otro lote?» o «¿cuáles?», y la pregunta completa que se respondió), `otro_lote`, `terminos_explicados`,
  `partes_ya_dichas` y, en `sensores`, `rango_configurado` de cada sensor. La forma de la petición no cambia.

### Opciones numeradas

Si la pregunta es ambigua, el chatbot responde un menú:

```json
{ "respuesta": "¿Qué necesita saber sobre Alternariosis? Escriba el número de la opción:\n\n1. Síntomas de Alternariosis\n2. Tratamiento de Alternariosis\n3. Prevención de Alternariosis",
  "sugerencias": ["Síntomas de Alternariosis", "Tratamiento de Alternariosis", "Prevención de Alternariosis"],
  "datos_usados": { "menu": true } }
```

El usuario puede escribir `2` (o `la 2`, `opción dos`) o tocar la sugerencia. Para que `2` funcione, el siguiente envío debe
incluir este turno en `historial` (con sus `sugerencias`).

Desde el 15/11/2026 (consolidado):

- `granja_info` (antes `granja`): lotes, plantas por lote, circuitos, roles, módulos, flujo detección → tratamiento →
  seguimiento, estados y cómo registrar. `hallazgo_nuevo`: guía de 4 pasos para algo que no se reconoce.
  `inspeccion`: qué lote conviene inspeccionar.
- Campos **opcionales** nuevos en la respuesta (solo aparecen al cerrar la guía de hallazgo nuevo):

| Campo | Qué es | Cómo mostrarlo |
|---|---|---|
| `reporte` | Texto plano listo para enviar al ingeniero (lote, planta, parte, qué se ve, desde cuándo, posibles causas sin confirmar). | Botón «Copiar reporte» (portapapeles). |
| `acciones[]` | Acciones que la app puede ofrecer. Hoy solo `{ "tipo": "registrar_deteccion", "lote_id": 1, "codigo_planta": "T001-L1-F03C04" }` (`codigo_planta` puede ser `null`). | Botón «Registrar detección»: abre el registro con ese lote (y la planta, si viene). Anona no registra nada. |

- `datos_usados` agrega (solo para depurar): `ms_comprension`, `ms_datos`, `ms_modelo`, `ms_validacion` (milisegundos por
  etapa) y `modelo.origen_respuesta: "redactor_por_turno"` cuando el mismo usuario ya tenía otra respuesta del modelo en
  curso. Si la BD tarda más de 3 s, la respuesta llega sin esos datos y lo dice («No pude consultar los datos de la granja
  a tiempo…»).
- Las respuestas JSON de más de 1 KB van comprimidas con gzip si el cliente envía `Accept-Encoding: gzip` (Dart y los
  navegadores lo hacen solos).

### Errores

Todos los errores usan el formato común de Sanidad:

```json
{ "statusCode": 400, "path": "/api/v1/chatbot/preguntas", "timestamp": "2026-11-09T17:00:00.000Z", "message": ["mensaje no puede estar vacío"] }
```

| Código | Cuándo | Qué hacer |
|---|---|---|
| 400 | Entrada inválida (`message` es texto o lista de textos). | Corregir la petición. |
| 401 | Falta el token o venció. | Renovar la sesión una vez y repetir. |
| 429 | Más de 20 preguntas por minuto del mismo usuario, o más de 600 por minuto entre todos (configurables). Trae cabecera `Retry-After` (segundos). | Esperar y reintentar. |
| 503 | El login no responde, o la base de conocimientos no se pudo cargar. | Mostrar "servicio no disponible" y reintentar luego. |

Si el modelo de lenguaje no responde o se agota su cupo, **no** hay error ni aviso para el usuario: la respuesta llega igual,
redactada por el sistema con los mismos datos, y el motivo queda solo en el log del servidor y en `datos_usados.modelo`. Si el ERP no responde, la respuesta llega sin las labores y lo avisa.

### Ejemplo con curl

```bash
curl -X POST http://localhost:3010/api/v1/chatbot/preguntas \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"mensaje":"¿Qué es la antracnosis?"}'
```

### Ejemplo con fetch (web)

```js
const r = await fetch(`${API}/chatbot/preguntas`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ mensaje, lote_id: loteId ?? undefined, historial }),
});
if (r.status === 401) { /* renovar sesión y repetir una vez */ }
const datos = await r.json();
historial.push({ rol: 'usuario', texto: mensaje }, { rol: 'asistente', texto: datos.respuesta, sugerencias: datos.sugerencias });
```

---

## `GET /chatbot/sugerencias?lote_id=` (solo lectura)

Botones de la portada del chat, calculados con los datos de hoy (caché de 60 s por usuario y lote). `lote_id` es opcional.

```json
{ "sugerencias": [ { "texto": "¿Qué lote inspecciono?", "pregunta": "¿Qué lote debo inspeccionar?" } ] }
```

Hasta 4; `texto` (máximo 28 caracteres) es lo que se muestra y `pregunta` lo que se envía como `mensaje` al tocarlo.
`401` sin sesión. Si algo falla, devuelve sugerencias fijas (nunca un error).

## `GET /chatbot/avisos?lote_id=` (solo lectura)

Tarjeta «Resumen de hoy» de la bienvenida (misma caché de 60 s). Hasta 6 avisos, del más urgente al menos urgente:

```json
{ "avisos": [ { "tipo": "labor_atrasada", "texto": "Inspección del Lote 1: atrasada 18 días", "pregunta": "¿Qué labores tengo pendientes?", "lote_id": 1 } ] }
```

`tipo`: `labor_atrasada`, `severa_sin_seguimiento`, `sensor_fuera_de_rango` (solo con lecturas recientes),
`sensor_desactualizado` y `sin_inspeccion` (más días que la alerta de la guía). `texto` tiene como máximo 70 caracteres; al
tocarlo se envía `pregunta`. `401` sin sesión; si algo falla, `{ "avisos": [] }`. No envía notificaciones: la app los lee
al abrir el chat.

## `POST /chatbot/reindexar` (docente o administrador)

Vuelve a leer `conocimiento/` y `reglas/` sin reiniciar el servidor (después de corregir un archivo). Sin cuerpo.

- `200`: `{ "version": 2, "archivos": 7, "reglas": 15, "fragmentos": 358, "entidades": 36, "terminos_glosario": 65, "ajustes": [...], "avisos": [], "ms": 120 }`.
  `avisos` lista diferencias entre los JSON de rangos/intervalos y los `.md` que citan.
- `403`: el usuario no es docente ni administrador.
- `422`: un archivo tiene un error (por ejemplo JSON mal escrito); el chatbot sigue con la versión anterior.

## Configuración del servidor (`.env`, todas opcionales)

| Variable | Por defecto | Uso |
|---|---|---|
| `LLM_PROVIDER` | `mock` | `mock`, `groq`, `cerebras`, `openai-compatible`, `anthropic` u `ollama`. El proyecto usa Groq (plan gratuito). |
| `LLM_API_KEY` | vacío | Clave del proveedor (no se imprime ni se registra). |
| `LLM_MODEL` | según proveedor | Groq: `openai/gpt-oss-120b`. |
| `LLM_BASE_URL` | según proveedor | Para servidores compatibles u Ollama. |
| `LLM_TIMEOUT_MS` / `LLM_REINTENTOS` | 12000 / 2 | Tiempo máximo y reintentos del modelo. Tras 3 fallos seguidos el modelo se pausa 30 s (luego el doble, hasta 10 min); mientras, responde el redactor del sistema. |
| `LLM_ESPERA_MAXIMA_MS` | 3000 | Cuánto puede esperar una pregunta a que haya cupo del modelo; si no hay, responde el redactor del sistema al instante. |
| `LLM_MAX_TOKENS_RESPUESTA` | según proveedor | Groq: 1200. |
| `CHATBOT_PRESUPUESTO_TOKENS` | según proveedor | Groq: 6000 (entrada + salida; se recortan fragmentos y turnos viejos). |
| `LLM_PETICIONES_POR_MINUTO` / `LLM_TOKENS_POR_MINUTO` / `LLM_PETICIONES_POR_DIA` | del plan | Groq gratuito: 30 / 8000 / 1000 por modelo. |
| `LLM_MODELOS_RESPALDO` | Groq: `openai/gpt-oss-20b,qwen/qwen3.8-27b` | Modelos que responden si el principal se queda sin cupo (cada uno con su cupo). `ninguno` lo desactiva. |
| `CEREBRAS_API_KEY` | vacío | Segunda clave opcional: último respaldo antes del redactor del sistema. |
| `CHATBOT_CACHE_MAXIMO` / `CHATBOT_CACHE_MINUTOS` | 300 / 720 | Caché de respuestas del modelo (0 = sin caché). |
| `CHATBOT_LIMITE_POR_MINUTO` | 20 | Preguntas por usuario por minuto. |
| `CHATBOT_LIMITE_GLOBAL_POR_MINUTO` | 600 | Preguntas por minuto entre todos los usuarios (0 = sin límite). |
| `DB_POOL_MAX` | 10 | Conexiones máximas a la base (todo el backend). |
| `CHATBOT_HISTORIAL_MAX_TURNOS` | 8 | Turnos del historial que se usan. |
| `CORS_ORIGENES` | vacío | Orígenes web permitidos, separados por coma. |
