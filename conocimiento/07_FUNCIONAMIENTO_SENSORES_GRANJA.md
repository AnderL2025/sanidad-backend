# FUNCIONAMIENTO DE LOS SENSORES DE LA GRANJA

## Objetivo

Explicar en lenguaje sencillo cómo funciona el módulo de sensores de la granja, qué mide, cómo llegan los datos y qué significa que no haya lecturas recientes.

## Fuentes

Documento del módulo de sensores "GuanáSmart" y explicación de su desarrollador (14/11/2026), verificados contra la base de datos `guanabana_prueba` el 14/11/2026 (tablas `dispositivos`, `sensores` y `lecturas`). Lo marcado como pendiente de validación no está confirmado por el técnico ni por el responsable del módulo.

# SENSORES: Qué es el circuito de sensores

## Descripción

El módulo de sensores es uno de los cinco módulos del sistema de la granja. Cada circuito es un dispositivo con sensores instalado en un punto fijo del lote donde está. Por eso las lecturas se consultan lote por lote y no existe un promedio general de toda la granja. No todos los lotes tienen circuito: cuáles lo tienen se consulta en la base de datos.

## Datos verificados en la base

Cada circuito tiene tres sensores: temperatura (°C), humedad (%) y pH. Qué lotes tienen circuito cambia cuando se instalan nuevos, así que esa lista se lee siempre de la base de datos y no se escribe aquí. Un lote sin circuito no tiene mediciones.

## Palabras clave

circuito, dispositivo, estación, sensor, lote

# SENSORES: Qué mide cada circuito

## Descripción

Cada circuito mide la temperatura, la humedad del suelo y el pH. La humedad que se mide es la del suelo, no la humedad relativa del aire, por lo que los sensores no permiten saber cuánta humedad hay en el ambiente.

## Lo que no se mide

La luminosidad ya no se trabaja: el circuito está fijo en una ubicación del lote y ese sensor solo funcionaría bien cerca del árbol, donde mediría el árbol y no el terreno del lote. Tampoco se miden la humedad relativa del aire, el viento ni la lluvia.

## Pendiente de validación

Que el sensor de humedad mida el suelo sale del documento del módulo de sensores; en la base de datos el sensor figura solo como "HUMEDAD" y debe confirmarlo el responsable del módulo. Tampoco está confirmado si la temperatura es la del aire o la del suelo.

## Palabras clave

temperatura, humedad del suelo, pH, luminosidad, qué mide

# SENSORES: Cómo llegan las lecturas a la base central

## Descripción

Los sensores se conectan a un ESP32, una pequeña placa electrónica que funciona como punto de enlace local, sin router. La app del módulo de sensores se conecta al ESP32 y recibe las mediciones.

## Sin Internet

La app guarda cada medición en el teléfono, con su fecha y hora, y se puede consultar sin Internet.

## Sincronización

Cuando el teléfono tiene Internet, la app sincroniza las mediciones con el servidor, que las guarda en la base central. Una lectura llega a la base central solo después de que alguien sincroniza la app de sensores.

## Qué significa que no haya datos recientes

Que no haya lecturas recientes puede significar que nadie ha sincronizado la app de sensores desde entonces; no significa necesariamente que el sensor esté dañado. Lo primero es pedir a quien maneja la app de sensores que la sincronice.

## Palabras clave

ESP32, sincronizar, sincronización, internet, datos de hoy, lecturas recientes, app de sensores

# SENSORES: Rangos y alertas del módulo

## Descripción

El módulo compara cada medición con un rango mínimo y máximo configurable y genera una alerta cuando la medición queda por debajo del mínimo o por encima del máximo. El docente actualiza los rangos; los estudiantes solo los consultan.

## Rangos configurados hoy

Según la base de datos, los sensores de los dos circuitos tienen configurado: temperatura de 18 a 34 °C, humedad de 50 a 90 % y pH de 5,5 a 7.

## Pendiente de validación

Los rangos definitivos de temperatura, humedad del suelo y luminosidad aún están pendientes de validar técnicamente. La guía técnica recomienda una temperatura ideal de 25 a 28 °C, más estrecha que el rango configurado.

## Palabras clave

rango, mínimo, máximo, alerta, quién cambia los rangos, docente

# SENSORES: Lo que los sensores no hacen

## Descripción

Las lecturas de los sensores son un apoyo: no confirman ninguna enfermedad ni plaga. Para eso hay que revisar las plantas. La aplicación no sustituye el criterio del especialista agrícola.

## Palabras clave

diagnóstico, apoyo, especialista
