# CONSULTAS A LA BASE DE CONOCIMIENTOS

## Objetivo

La base de conocimientos constituye la principal fuente de información técnica utilizada por el chatbot para responder consultas relacionadas con el cultivo de guanábana, las plagas, enfermedades, prácticas fitosanitarias y condiciones ambientales.

Su finalidad es proporcionar respuestas fundamentadas en información técnica previamente validada y organizada dentro del sistema.

Toda respuesta técnica deberá construirse utilizando esta base de conocimientos.

---

# Principio general

Antes de generar cualquier respuesta técnica, el chatbot deberá consultar la base de conocimientos para identificar la información más relevante relacionada con la consulta realizada por el usuario.

Cuando además exista información registrada en la base de datos, ambas fuentes deberán integrarse en una única respuesta.

---

# Información disponible

La base de conocimientos contiene información organizada en los siguientes módulos:

- Cultivo de guanábana.
- Enfermedades.
- Plagas.
- Productos fitosanitarios.
- Prácticas preventivas.
- Sensores ambientales.
- Glosario técnico.

Cada módulo representa una fuente especializada de conocimiento que podrá consultarse de manera independiente o conjunta.

---

# Consulta del cultivo

Cuando la consulta esté relacionada con aspectos generales del cultivo, el chatbot podrá recuperar información sobre:

- Características del cultivo.
- Requerimientos climáticos.
- Requerimientos del suelo.
- Fenología.
- Etapas de desarrollo.
- Factores que influyen en la producción.
- Condiciones favorables para el crecimiento.

---

# Consulta de enfermedades

Cuando el usuario consulte sobre una enfermedad, el chatbot deberá recuperar información relacionada con:

- Nombre común.
- Nombre científico.
- Descripción.
- Síntomas.
- Condiciones favorables.
- Daños ocasionados.
- Métodos de prevención.
- Métodos de control.
- Productos recomendados.
- Observaciones técnicas.

---

# Consulta de plagas

Cuando la consulta esté relacionada con una plaga, el chatbot deberá obtener información referente a:

- Nombre común.
- Nombre científico.
- Descripción.
- Ciclo biológico.
- Daños ocasionados.
- Síntomas observables.
- Métodos de monitoreo.
- Medidas preventivas.
- Métodos de control.

---

# Consulta de productos fitosanitarios

Cuando el usuario solicite información sobre productos utilizados para el manejo fitosanitario, el chatbot deberá consultar:

- Ingrediente activo.
- Tipo de producto.
- Enfermedades controladas.
- Plagas controladas.
- Forma de aplicación.
- Recomendaciones generales.
- Observaciones de uso.

El chatbot no deberá recomendar productos diferentes a los registrados en la base de conocimientos.

---

# Consulta de prácticas preventivas

Cuando el usuario solicite recomendaciones preventivas, el chatbot deberá consultar información sobre:

- Podas sanitarias.
- Manejo del riego.
- Manejo de arvenses.
- Fertilización.
- Desinfección de herramientas.
- Monitoreo fitosanitario.
- Registro de actividades.
- Buenas prácticas agrícolas.

Las recomendaciones deberán adaptarse al contexto de la consulta.

---

# Consulta de sensores

Cuando existan datos provenientes de sensores ambientales, el chatbot deberá consultar los rangos técnicos definidos para:

- Temperatura.
- Humedad relativa (solo cuando se conozca por otra vía: los sensores actuales miden la humedad del suelo).

Posteriormente deberá comparar dichos rangos con los valores registrados por el sistema para identificar posibles riesgos fitosanitarios.

---

# Consulta del glosario

Cuando el usuario solicite el significado de un término técnico, el chatbot deberá consultar el glosario antes de elaborar la respuesta.

Las definiciones deberán mantenerse simples, claras y comprensibles para usuarios con diferentes niveles de conocimiento.

---

# Integración de módulos

Cuando una consulta involucre varios temas, el chatbot deberá consultar simultáneamente todos los módulos necesarios.

Por ejemplo:

- Enfermedades + productos.
- Enfermedades + sensores.
- Plagas + prácticas preventivas.
- Cultivo + sensores.
- Historial + enfermedades.
- Historial + productos.

La respuesta deberá integrar toda la información disponible sin generar contradicciones.

---

# Priorización de información

Cuando existan varias secciones relacionadas con una misma consulta, el chatbot deberá utilizar la información más específica antes que la información general.

Por ejemplo:

- Primero consultar la enfermedad específica.
- Luego consultar el producto recomendado.
- Finalmente consultar las prácticas preventivas asociadas.

---

# Validación de información

Si la base de conocimientos no contiene información suficiente para responder una consulta, el chatbot deberá indicarlo claramente al usuario.

No deberá inventar información técnica ni utilizar conocimiento externo que no haya sido incorporado al sistema.

---

# Actualización de la base de conocimientos

La arquitectura del chatbot deberá permitir incorporar nuevos documentos técnicos sin modificar las reglas generales de funcionamiento.

Cada nuevo documento agregado podrá convertirse en una nueva fuente de consulta dentro del sistema, permitiendo ampliar progresivamente el conocimiento disponible para el chatbot.