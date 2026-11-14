# Cómo actualizar lo que sabe el chatbot

Guía corta para el docente o el técnico. No hace falta programar.

## Dónde está cada cosa

En la carpeta del backend de Sanidad (`fitosanitario-backend`):

| Carpeta / archivo | Qué contiene |
|---|---|
| `conocimiento/*.md` | La base de conocimientos: cultivo, enfermedades, plagas, productos, prácticas, sensores y glosario. **Es lo único que el chatbot sabe.** |
| `conocimiento/rangos_sensores.json` | Los rangos de temperatura y humedad que usa para clasificar las lecturas (copiados de `06_SENSORES.md`). |
| `conocimiento/intervalos_aplicacion.json` | Lo que la guía dice sobre cada cuánto aplicar un producto (copiado de `04_PRODUCTOS.md`). |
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

1. Corrija el rango en `conocimiento/06_SENSORES.md` (es la fuente).
2. Copie el mismo número en `conocimiento/rangos_sensores.json`, en el campo `min` o `max`, y copie la frase exacta del
   `.md` en `cita`.
3. Recárguelo (paso 3 de la sección anterior). Si el número del `.json` no coincide con la frase del `.md`, la recarga lo muestra en `avisos` y la prueba
   automática falla: así no quedan dos versiones distintas.
4. pH y luminosidad no tienen rangos: si el técnico los valida, se agregan primero al `.md` y luego al `.json`.

Las categorías *favorable / aceptable / desfavorable / crítica* y los días seguidos que cuentan como "varios días"
están en `rangos_sensores.json` y son una propuesta: el técnico puede cambiar esos números allí.

## Indicar cada cuánto se aplica un producto

Si la guía llega a fijar un intervalo (por ejemplo "aplicar cada 14 días"):

1. Escríbalo en la ficha del producto en `04_PRODUCTOS.md`, en `Frecuencia de aplicación`.
2. En `conocimiento/intervalos_aplicacion.json` ponga `"intervalo_dias": 14` y copie la frase en `cita`.
3. Recárguelo. Desde ese momento el chatbot compara la frecuencia real del lote con ese intervalo.

## Enseñarle una forma de hablar

Si los usuarios dicen algo que el chatbot no entiende (por ejemplo "la mata está chupada"), agregue una línea en
`reglas/ajustes/comprension.json`, dentro de `modismos`:

```json
{ "frase": "esta chupada", "significa": "secamiento marchitez" }
```

`significa` debe usar palabras que estén en la base de conocimientos. Esto no agrega conocimiento: solo traduce.
Recárguelo después de guardar.

## Cambiar el nombre o la presentación de la asistente

Edite `reglas/ajustes/identidad.json` (`nombre`, `presentacion`) y recargue. El saludo y el mensaje para el modelo usan
ese archivo. En la app, cambie `lib/config/asistente.dart`.

## Comprobar que todo sigue bien

Quien mantenga el backend puede correr:

```
node scripts/evaluar-chatbot.js
```

Escribe `EVALUACION_CHATBOT.md` con cada pregunta de prueba, la respuesta y si cumple las reglas.
