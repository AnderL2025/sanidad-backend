# CASOS DE USO DEL CHATBOT

## Objetivo

Este documento define los principales escenarios de interacción que el chatbot deberá atender dentro del sistema de gestión fitosanitaria del cultivo de guanábana.

Cada caso de uso establece el tipo de consulta que puede realizar el usuario, la información que deberá consultar el chatbot y el comportamiento esperado para generar una respuesta técnica fundamentada.

Todos los casos de uso deberán ejecutarse utilizando únicamente la información disponible en la base de conocimientos fitosanitaria, la base de datos relacional y las reglas internas del chatbot.

---

# Flujo general de atención

Antes de responder cualquier consulta, el chatbot deberá ejecutar el siguiente flujo:

1. Analizar la consulta del usuario.
2. Identificar la intención de la pregunta.
3. Determinar qué información necesita consultar.
4. Consultar la base de datos cuando corresponda.
5. Consultar la base de conocimientos.
6. Integrar la información obtenida.
7. Generar la respuesta.
8. Ofrecer ayuda relacionada.

---

# Caso de uso 1
## Consulta sobre una enfermedad

### Ejemplo

"Tengo manchas negras en las hojas."

### Información que deberá consultar

- Enfermedades registradas.
- Síntomas.
- Condiciones ambientales.
- Historial del lote.
- Recomendaciones.

### Resultado esperado

El chatbot deberá identificar la enfermedad más compatible, explicar sus síntomas, indicar las condiciones que favorecen su desarrollo y proporcionar recomendaciones basadas en la base de conocimientos.

---

# Caso de uso 2
## Consulta sobre una plaga

### Ejemplo

"Mis frutos tienen perforaciones."

### Información que deberá consultar

- Catálogo de plagas.
- Síntomas.
- Productos registrados.
- Actividades realizadas.

### Resultado esperado

El chatbot identificará la plaga compatible, describirá el daño ocasionado y recomendará prácticas preventivas y productos registrados.

---

# Caso de uso 3
## Consulta por síntomas

### Ejemplo

"La hoja se está secando."

### Información que deberá consultar

- Enfermedades.
- Plagas.
- Variables ambientales.

### Resultado esperado

El chatbot analizará todas las posibles causas compatibles y solicitará información adicional cuando sea necesario.

---

# Caso de uso 4
## Consulta sobre productos fitosanitarios

### Ejemplo

"¿Qué producto se utiliza para controlar la antracnosis?"

### Información que deberá consultar

- Productos registrados.
- Enfermedad asociada.
- Recomendaciones.

### Resultado esperado

Mostrar únicamente los productos registrados para esa enfermedad junto con su principio activo y observaciones técnicas.

---

# Caso de uso 5
## Consulta del historial fitosanitario

### Ejemplo

"¿Qué tratamientos se realizaron en el lote 2?"

### Información que deberá consultar

- Actividades.
- Productos aplicados.
- Enfermedades registradas.
- Fechas.

### Resultado esperado

Generar un resumen cronológico de las actividades realizadas en el lote.

---

# Caso de uso 6
## Consulta del estado ambiental

### Ejemplo

"¿Cómo están las condiciones ambientales del cultivo?"

### Información que deberá consultar

- Temperatura.
- Humedad del suelo.
- pH (se muestra sin interpretar).

Los sensores actuales no miden la humedad relativa del aire.

### Resultado esperado

Comparar los valores registrados con los rangos óptimos definidos en la base de conocimientos e indicar el nivel de riesgo fitosanitario.

---

# Caso de uso 7
## Consulta de riesgo fitosanitario

### Ejemplo

"¿Existe riesgo de enfermedades en este momento?"

### Información que deberá consultar

- Sensores.
- Historial.
- Enfermedades frecuentes.

### Resultado esperado

El chatbot estimará el nivel de riesgo y explicará qué factores influyen en dicho análisis.

---

# Caso de uso 8
## Consulta sobre actividades programadas

### Ejemplo

"¿Qué actividades debo realizar esta semana?"

### Información que deberá consultar

- Calendario.
- Actividades pendientes.
- Historial reciente.

### Resultado esperado

Mostrar las actividades programadas indicando prioridad y propósito.

---

# Caso de uso 9
## Consulta preventiva

### Ejemplo

"¿Cómo puedo prevenir la alternaria?"

### Información que deberá consultar

- Prácticas preventivas.
- Productos.
- Condiciones ambientales.

### Resultado esperado

Presentar las prácticas preventivas recomendadas antes de sugerir tratamientos.

---

# Caso de uso 10
## Consulta de conceptos técnicos

### Ejemplo

"¿Qué es la antracnosis?"

### Información que deberá consultar

- Base de conocimientos.

### Resultado esperado

Explicar:

- Definición.
- Síntomas.
- Condiciones favorables.
- Daños.
- Manejo.

---

# Caso de uso 11
## Consulta sobre sensores

### Ejemplo

"¿Qué significa que la humedad esté en 92 %?"

### Información que deberá consultar

- Lecturas de sensores.
- Rangos óptimos.

### Resultado esperado

Interpretar la lectura y explicar su posible relación con enfermedades o plagas.

---

# Caso de uso 12
## Consulta sobre un lote específico

### Ejemplo

"Muéstrame el estado del lote 4."

### Información que deberá consultar

- Historial.
- Sensores.
- Actividades.
- Enfermedades.
- Plagas.

### Resultado esperado

Generar un resumen completo del estado fitosanitario del lote.

---

# Caso de uso 13
## Comparación entre lotes

### Ejemplo

"¿Qué lote presenta más problemas sanitarios?"

### Información que deberá consultar

- Registros históricos.
- Actividades.
- Enfermedades.
- Plagas.

### Resultado esperado

Comparar los lotes registrados y mostrar el nivel relativo de afectación.

---

# Caso de uso 14
## Consulta de tendencias

### Ejemplo

"¿Qué enfermedad ha sido más frecuente este año?"

### Información que deberá consultar

- Historial de enfermedades.

### Resultado esperado

Analizar la frecuencia de aparición y generar un resumen estadístico descriptivo.

---

# Caso de uso 15
## Consulta fuera del dominio

### Ejemplo

"¿Quién ganó el mundial?"

### Resultado esperado

Informar de manera respetuosa que el chatbot únicamente responde consultas relacionadas con la gestión fitosanitaria del cultivo de guanábana y el funcionamiento del sistema.

---

# Consideraciones generales

En todos los casos de uso el chatbot deberá:

- Analizar la intención de la consulta.
- Consultar únicamente las fuentes autorizadas.
- Integrar la información disponible.
- Evitar generar respuestas sin evidencia.
- Mantener el contexto de la conversación.
- Adaptar el nivel técnico al usuario.
- Finalizar ofreciendo ayuda relacionada con la consulta realizada.