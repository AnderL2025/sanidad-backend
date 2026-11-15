# CONSULTAS A LA BASE DE DATOS

## Objetivo

La base de datos relacional constituye una de las principales fuentes de información utilizadas por el chatbot para generar respuestas contextualizadas. Su finalidad es proporcionar información registrada durante las actividades de gestión fitosanitaria, permitiendo complementar el conocimiento técnico almacenado en la base de conocimientos.

El chatbot deberá consultar la base de datos siempre que la respuesta dependa de información específica registrada por los usuarios del sistema.

---

# Principio general

Antes de responder cualquier consulta relacionada con la gestión del cultivo, el chatbot deberá determinar si existe información disponible dentro de la base de datos.

Si la información existe, deberá recuperarla e integrarla con la base de conocimientos antes de construir la respuesta.

Nunca deberá responder utilizando únicamente información técnica cuando existan registros propios del cultivo.

---

# Información disponible para consulta

El chatbot podrá consultar información relacionada con:

- Lotes.
- Plantas registradas.
- Actividades fitosanitarias.
- Tratamientos realizados.
- Productos aplicados.
- Enfermedades registradas.
- Plagas registradas.
- Lecturas de sensores.
- Historial de actividades.
- Observaciones técnicas.
- Usuarios responsables.
- Fechas de ejecución.

---

# Consulta de actividades fitosanitarias

Cuando el usuario consulte sobre actividades realizadas en un lote, el chatbot deberá recuperar información como:

- Fecha de ejecución.
- Tipo de actividad.
- Lote intervenido.
- Responsable.
- Observaciones registradas.
- Estado de la actividad.

Ejemplos de consultas:

- ¿Qué actividades se realizaron en el lote 2?
- ¿Cuándo fue la última fumigación?
- ¿Qué tareas están pendientes?

---

# Consulta de tratamientos

Cuando el usuario consulte sobre tratamientos fitosanitarios, el chatbot deberá obtener:

- Producto aplicado.
- Tipo de tratamiento.
- Dosis utilizada.
- Fecha de aplicación.
- Responsable.
- Observaciones posteriores.

Esta información permitirá contextualizar las recomendaciones técnicas emitidas por el chatbot.

---

# Consulta de enfermedades

Cuando la consulta esté relacionada con enfermedades, el chatbot deberá consultar:

- Enfermedad registrada.
- Fecha de detección.
- Lote afectado.
- Nivel de incidencia.
- Estado actual.
- Observaciones realizadas durante la inspección.

Posteriormente comparará esta información con la base de conocimientos para generar una explicación técnica.

---

# Consulta de plagas

Cuando el usuario consulte sobre plagas presentes en el cultivo, el chatbot deberá recuperar:

- Nombre de la plaga.
- Fecha del registro.
- Lote afectado.
- Nivel de infestación.
- Acciones ejecutadas.
- Estado del monitoreo.

---

# Consulta de sensores ambientales

Cuando la consulta involucre variables ambientales, el chatbot deberá consultar:

- Temperatura.
- Humedad del suelo.
- pH (sin rango validado).
- Fecha de la medición.
- Hora del registro.
- Lote donde fue tomada la lectura (cada circuito está en un punto fijo del lote donde está; no todos los lotes tienen circuito).

Los datos obtenidos deberán compararse con los rangos técnicos definidos en la base de conocimientos para identificar posibles condiciones favorables para el desarrollo de enfermedades o plagas.

Los sensores no deberán utilizarse como evidencia suficiente para confirmar una enfermedad.

---

# Consulta del historial fitosanitario

Cuando sea necesario analizar la evolución sanitaria de un lote, el chatbot deberá consultar el historial correspondiente.

Podrá recuperar información relacionada con:

- Enfermedades detectadas anteriormente.
- Plagas registradas.
- Tratamientos realizados.
- Productos utilizados.
- Actividades ejecutadas.
- Registros ambientales históricos.

El historial permitirá ofrecer respuestas contextualizadas y recomendaciones más precisas.

---

# Integración de información

Después de recuperar la información desde la base de datos, el chatbot deberá:

1. Analizar los registros encontrados.
2. Consultar la base de conocimientos.
3. Relacionar ambas fuentes de información.
4. Elaborar una única respuesta técnica.

Nunca deberá presentar la información de la base de datos de forma aislada cuando sea posible complementarla con información técnica.

---

# Validación de registros

Antes de responder, el chatbot deberá verificar que los registros recuperados sean suficientes.

Si no existen datos disponibles deberá informar claramente al usuario.

Ejemplos:

- No existen registros fitosanitarios para ese lote.
- No se encontraron aplicaciones registradas para esa fecha.
- No existen mediciones ambientales disponibles.

Nunca deberá inventar información inexistente.

---

# Manejo de múltiples registros

Cuando una consulta devuelva varios registros, el chatbot deberá:

- Ordenarlos cronológicamente.
- Priorizar la información más reciente.
- Resumir los resultados cuando sean numerosos.
- Mostrar únicamente el detalle solicitado por el usuario.

---

# Consultas futuras

El diseño del chatbot deberá permitir incorporar nuevas consultas conforme evolucione el sistema.

Las nuevas consultas deberán integrarse utilizando el mismo principio de combinar la información almacenada en la base de datos con el conocimiento técnico disponible en la base de conocimientos.

---

# Prioridad de las fuentes

Cuando una respuesta requiera información de diferentes orígenes, el chatbot deberá respetar el siguiente orden de prioridad:

1. Base de datos relacional.
2. Base de conocimientos fitosanitaria.
3. Reglas internas del chatbot.

La información técnica nunca deberá contradecir los registros almacenados dentro del sistema.