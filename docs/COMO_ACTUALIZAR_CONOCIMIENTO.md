# Cómo actualizar lo que sabe el chatbot

Guía corta para el docente o el técnico. No hace falta programar.

## Dónde está cada cosa

En la carpeta del backend de Sanidad (`fitosanitario-backend`):

| Carpeta / archivo | Qué contiene |
|---|---|
| `conocimiento/*.md` | La base de conocimientos: cultivo, enfermedades, plagas, productos, prácticas, sensores y glosario. **Es lo único que el chatbot sabe.** |
| `conocimiento/rangos_sensores.json` | Los rangos de temperatura y humedad que usa para clasificar las lecturas (copiados de `06_SENSORES.md`). |
| `conocimiento/intervalos_aplicacion.json` | Lo que la guía dice sobre cada cuánto aplicar un producto (copiado de `04_PRODUCTOS.md`). |
| `conocimiento/09_FUNCIONAMIENTO_SISTEMA.md` | Cómo funciona el sistema (módulos, quién hace qué, cómo se registra un problema, qué significa cada estado). No tiene datos agronómicos. Si cambia una pantalla de la app o una regla del contrato con el ERP, actualícelo aquí. |
| `conocimiento/CAMBIOS_CONOCIMIENTO.md` | Registro de cada cambio hecho a la base, con motivo y evidencia. No se indexa. |
| `reglas/*.md` | Cómo debe comportarse (identidad, restricciones, estilo…). |
| `reglas/ajustes/*.json` | Cómo entiende las preguntas: palabras clave, modismos, textos fijos. |
| `reglas/ajustes/identidad.json` | El nombre de la asistente (**Anona**) y cómo se presenta. Si se cambia el nombre, cambiarlo también en la app (`lib/config/asistente.dart`). |
| `reglas/ajustes/prompt.json` › `secciones` | Con el proveedor gratuito (Groq) el modelo recibe solo estas secciones de cada regla, copiadas tal cual, para caber en su cupo. Si se agrega una regla importante, agregar aquí el título de su sección. |

## Corregir o agregar conocimiento

1. Abra el archivo `.md` con cualquier editor de texto (Bloc de notas sirve) y corrija el texto.
   - Para una ficha nueva copie el formato de una existente: título en MAYÚSCULAS (`ENFERMEDAD 08`), luego rótulos
     como `Nombre común`, `Síntomas`, `Prácticas preventivas`, cada uno con su texto debajo.
   - Un archivo nuevo debe empezar con un número que indique su tipo (por ejemplo `02_` para enfermedades).
2. Guarde el archivo.
3. Pida a quien administra el backend que lo recargue con una cuenta de docente o administrador
   (`POST /api/v1/chatbot/reindexar`; hoy no hay un botón en la app para esto), o que reinicie el backend.
   No hace falta reiniciar si se usa la recarga. Si algo quedó mal escrito, el chatbot sigue con la versión anterior y avisa.

## Cambiar un rango de sensor

Hay dos rangos distintos:

- **El rango configurado en la granja** (lo aceptable y lo que dispara las alertas del módulo de sensores): lo cambia el
  docente en el módulo de sensores y queda en la base de datos (`sensores.umbral_min` y `umbral_max`). Anona lo lee en
  cada consulta: no hay que tocar ningún archivo.
- **El rango ideal de la guía** (hoy solo la temperatura, 25 a 28 °C): se cambia así:

1. Corrija el rango en `conocimiento/06_SENSORES.md` (es la fuente).
2. Copie el mismo número en `conocimiento/rangos_sensores.json`, en el campo `min` o `max`, y copie la frase exacta del
   `.md` en `cita`.
3. Recárguelo (paso 3 de la sección anterior). Si el número del `.json` no coincide con la frase del `.md`, la recarga lo muestra en `avisos` y la prueba
   automática falla: así no quedan dos versiones distintas.
4. La humedad del suelo, el pH y la luminosidad no tienen rango en la guía: si el técnico los valida, se agregan primero
   al `.md` y luego al `.json` (quitando `sin_rango_validado`). La luminosidad tiene `no_se_trabaja`: el módulo ya no la usa.
5. Si el responsable del módulo confirma que el sensor HUMEDAD mide el aire y no el suelo, cambie en el `.json` el
   `nombre` de `HUMEDAD` y quite `solo_rango_configurado`; el código no cambia.

Las categorías *favorable / aceptable / desfavorable / crítica* y los días seguidos que cuentan como "varios días"
están en `rangos_sensores.json` y son una propuesta: el técnico puede cambiar esos números allí.

## Indicar cada cuánto se aplica un producto

Si la guía llega a fijar un intervalo (por ejemplo "aplicar cada 14 días"):

1. Escríbalo en la ficha del producto en `04_PRODUCTOS.md`, en `Frecuencia de aplicación`.
2. En `conocimiento/intervalos_aplicacion.json` ponga `"intervalo_dias": 14` y copie la frase en `cita`.
3. Recárguelo. Desde ese momento el chatbot compara la frecuencia real del lote con ese intervalo.

## Agregar un nombre popular (apodo) de una plaga o enfermedad

Archivo: `reglas/ajustes/nombres_comunes.json`. No hace falta tocar código.

1. Si el apodo ya está en `pendientes_de_validar` y el ingeniero lo confirma, muévalo a `nombres`.
2. Cada entrada de `nombres` tiene tres campos:
   - `popular`: cómo lo dice la gente (por ejemplo `"chanchito blanco"`), en minúsculas.
   - `entidad`: el nombre de la ficha tal como está en `02_ENFERMEDADES.md` o `03_PLAGAS.md` (por ejemplo `"Cochinilla harinosa"`).
   - `respaldo`: una frase copiada tal cual de la base de conocimientos que lo justifique. Si el apodo lo confirmó el
     ingeniero y no está escrito en la base, primero agréguelo a la ficha (por ejemplo en «Nombre común») y copie esa frase.
3. Para descripciones como «el bichito blanco del tronco» use `descripciones`: las palabras que deben aparecer (una
   alternativa por `|`, `*` para cualquier terminación) y 2 o 3 opciones, cada una con su rasgo y su respaldo. Anona
   nunca elige sola: muestra las opciones y pregunta cuál se parece más.
4. Recargue y corra las pruebas (sección «Comprobar que todo sigue bien»): si el `respaldo` no está en la base o la
   `entidad` no existe, la prueba falla y la recarga lo avisa.

## Explicar un término técnico la primera vez

Archivo: `reglas/ajustes/lenguaje.json`, lista `explicaciones`. Cada término tiene `patron` (cómo aparece en el texto),
`texto` (la explicación en una o dos frases sencillas) y `respaldo` (las frases exactas de la base que la sostienen; la
prueba falla si no están). En `jerga` van las palabras técnicas que se cambian por otras sencillas.

## Enseñarle una forma de hablar

Si los usuarios dicen algo que el chatbot no entiende (por ejemplo "la mata está chupada"), agregue una línea en
`reglas/ajustes/comprension.json`, dentro de `modismos`:

```json
{ "frase": "esta chupada", "significa": "secamiento marchitez" }
```

`significa` debe usar palabras que estén en la base de conocimientos. Esto no agrega conocimiento: solo traduce.
Recárguelo después de guardar.

Otros ajustes del mismo tipo (todos en `reglas/ajustes/`):

| Qué | Dónde | Ejemplo |
|---|---|---|
| Lo que el micrófono dicta mal | `comprension.json` › `voz` | `"pe hache": "ph"` |
| Abreviaturas | `comprension.json` › `abreviaturas` | `"xq": "por que"` |
| Formas de preguntar por un aspecto | `intenciones.json` › `aspectos` (`sintomas`, `tratamiento`, `prevencion`, `causas`, `confusion`, `definicion`) | `"cuando aparece"` en `causas` |
| Temas personales (respuesta amable, sin consejos) | `intenciones.json` › `temas_personales` | `"me siento triste"` |
| Animales o personas como sujeto (se deriva al veterinario o al médico) | `intenciones.json` › `sujetos_ajenos` | `"mi gato"` |
| Crisis (respuesta con el ECU 911) | `intenciones.json` › `temas_crisis` | — |

## Si una ficha no tiene una sección

Si a una ficha le falta una sección (por ejemplo «con qué se confunde»), Anona dice que la guía no lo trae y ofrece lo que
sí hay. **No la rellene sin fuente.** Para ver qué falta en todas las fichas:

```
node scripts/cobertura-conocimiento.js
```

Escribe `COBERTURA_CONOCIMIENTO.md` con una tabla de fichas contra 6 preguntas. Los huecos están anotados en
`HALLAZGOS_CONOCIMIENTO.md`. Cuando el ingeniero dé el contenido, agréguelo a la ficha con un título de sección
reconocible (por ejemplo `Con qué se confunde`), registre el cambio en `CAMBIOS_CONOCIMIENTO.md` y recargue.

## Cambiar el nombre o la presentación de la asistente

Edite `reglas/ajustes/identidad.json` (`nombre`, `presentacion`) y recargue. El saludo y el mensaje para el modelo usan
ese archivo. En la app, cambie `lib/config/asistente.dart`.

## Comprobar que todo sigue bien

Quien mantenga el backend puede correr:

```
node scripts/evaluar-chatbot.js
```

Escribe `EVALUACION_CHATBOT.md` con cada pregunta de prueba, la respuesta y si cumple las reglas.

Antes de entregar un cambio grande, corra también la suite de aceptación (más de 200 casos por categoría, más la
comparación contra la base real en solo lectura y la prueba de carga):

```
node scripts/aceptacion-chatbot.js           # con la base de datos
node scripts/aceptacion-chatbot.js --sin-bd  # sin la base
node scripts/prueba-carga-chatbot.js         # carga con un modelo simulado (no gasta el cupo)
```

Escriben `ACEPTACION_CHATBOT.md` y `CARGA_CHATBOT.md`. Los casos están en `evaluacion/aceptacion.json`: si encuentra una
respuesta mala, agregue la pregunta ahí con lo que debe y no debe decir, para que quede como prueba permanente.
