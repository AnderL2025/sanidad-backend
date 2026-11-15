# Cambios en la base de conocimientos y las reglas

Registro de cada corrección hecha en `conocimiento/*.md`, `conocimiento/*.json` y `reglas/*.md` con evidencia
(base de datos real, documento del módulo de sensores o contradicción entre archivos). Autorización del usuario del
14/11/2026: agregar archivos nuevos de conocimiento y corregir discrepancias con evidencia. Lo que depende de una decisión
del técnico o del ingeniero NO se cambia: queda como pendiente de validar.

Archivos nuevos:

- `conocimiento/07_FUNCIONAMIENTO_SENSORES_GRANJA.md` (14/11/2026): cómo funciona el módulo de sensores de la granja
  (circuito por lote, ESP32, app, sincronización, rangos, lo que no se mide). Fuente: documento del módulo de sensores y
  explicación de su desarrollador, verificados contra la BD.
- `reglas/ajustes/nombres_comunes.json` (14/11/2026): nombres populares ↔ nombres de la base, solo los respaldados por la
  base de conocimientos; el resto queda en `pendientes_de_validar`.
- `conocimiento/rangos_sensores.json` (reescrito el 14/11/2026): la humedad es del suelo y sin rango en la guía; el rango
  aceptable ya no está fijo en el archivo, se lee del sensor en la BD (`umbral_min`/`umbral_max`); el pH y la
  luminosidad no se interpretan.

## 1. conocimiento/06_SENSORES.md

**Motivo:** El texto decÃ­a que los sensores miden humedad relativa y que hay lecturas de LUMINOSIDAD. En la BD no hay ningÃºn sensor de luminosidad (solo TEMPERATURA, HUMEDAD y PH por circuito) y el documento del mÃ³dulo de sensores dice que la humedad medida es la del suelo y que la luminosidad ya no se trabaja. Se quitÃ³ Â«ambienteÂ» de la temperatura porque ninguna fuente lo confirma (queda pendiente).

**Evidencia:** BD guanabana_prueba (14/11/2026): `sensores` tiene 6 filas (ids 1-6): TEMPERATURA Â°C, HUMEDAD %, PH pH en los dispositivos 1 y 2; 0 sensores LUMINOSIDAD. Documento del mÃ³dulo GuanÃ¡Smart y explicaciÃ³n del desarrollador (14/11/2026): variables temperatura, humedad del suelo y luminosidad; la luminosidad ya no se trabaja.

**Antes:**

```text
- Temperatura ambiente (Â°C)
- Humedad relativa (%)

Nota de cobertura: la tabla `sensores` de la base de datos del sistema contempla ademÃ¡s los tipos PH y LUMINOSIDAD (con lecturas ya registradas), pero este documento aÃºn no cubre esas dos variables porque no se cuenta con rangos de referencia validados para el cultivo de guanÃ¡bana en esta granja. No se documentan valores aquÃ­ para evitar inventar umbrales sin sustento; deben agregarse en una futura revisiÃ³n una vez el tÃ©cnico responsable confirme los rangos aplicables.
```

**Después:**

```text
- Temperatura (Â°C)
- Humedad (%), que segÃºn el documento del mÃ³dulo de sensores corresponde a la humedad del suelo
- pH

Nota de cobertura: en la base de datos del sistema cada circuito de sensores tiene tres sensores: TEMPERATURA (Â°C), HUMEDAD (%) y PH, todos con lecturas registradas. El tipo LUMINOSIDAD existe en la lista de tipos, pero no hay ningÃºn sensor de luminosidad instalado y el mÃ³dulo de sensores ya no trabaja esa variable. Los sensores no miden la humedad relativa del aire: la humedad que se mide es la del suelo, y no se cuenta con un rango validado para la humedad del suelo en esta guÃ­a. Para el pH no se cuenta con rangos de referencia validados para el cultivo de guanÃ¡bana en esta granja. No se documentan valores aquÃ­ para evitar inventar umbrales sin sustento; deben agregarse en una futura revisiÃ³n una vez el tÃ©cnico responsable confirme los rangos aplicables.
```

## 2. conocimiento/06_SENSORES.md

**Motivo:** El umbral citado como Â«configurado en la base de datosÂ» no coincide con la BD.

**Evidencia:** BD: `SELECT umbral_min, umbral_max FROM sensores WHERE tipo='TEMPERATURA'` â†’ 18.00 y 34.00 en los dos sensores (ids 1 y 4). Documento del mÃ³dulo: el docente actualiza los rangos.

**Antes:**

```text
tiene configurado un umbral operativo mÃ¡s amplio (umbral_min 20 Â°C, umbral_max 35 Â°C); salir de ese umbral
```

**Después:**

```text
tiene configurado un umbral operativo mÃ¡s amplio (umbral_min 18 Â°C, umbral_max 34 Â°C), que el docente puede cambiar en el mÃ³dulo de sensores; salir de ese umbral
```

## 3. conocimiento/06_SENSORES.md

**Motivo:** DecÃ­a que el 80 % coincide con el umbral_max de los sensores HUMEDAD; en la BD es 90 %, y ese sensor mide el suelo segÃºn el mÃ³dulo de sensores.

**Evidencia:** BD: `sensores` tipo HUMEDAD â†’ umbral_min 50.00, umbral_max 90.00 (ids 2 y 5). Documento del mÃ³dulo de sensores: humedad del suelo.

**Antes:**

```text
ya se solapa con el umbral de riesgo fitosanitario descrito a continuaciÃ³n en "Humedad elevada", el cual coincide con el `umbral_max` configurado para los sensores de tipo HUMEDAD en la base de datos. Es decir, que la planta tolere hasta 85 % de humedad no significa que ese nivel sea deseable: entre 80 % y 85 % la planta sigue funcionando pero el riesgo de enfermedades fungosas ya es elevado.
```

**Después:**

```text
ya se solapa con el umbral de riesgo fitosanitario descrito a continuaciÃ³n en "Humedad elevada". Es decir, que la planta tolere hasta 85 % de humedad no significa que ese nivel sea deseable: entre 80 % y 85 % la planta sigue funcionando pero el riesgo de enfermedades fungosas ya es elevado. Este rango se refiere a la humedad del aire: los sensores de la granja no la miden (su sensor de humedad mide el suelo, con un rango configurado de 50 % a 90 %), asÃ­ que estos valores no se comparan con sus lecturas.
```

## 4. conocimiento/06_SENSORES.md

**Motivo:** Misma afirmaciÃ³n falsa sobre el umbral de la BD, en la secciÃ³n de fuentes.

**Evidencia:** BD: umbral_max 90.00 en los sensores HUMEDAD.

**Antes:**

```text
coherente con lo documentado en 02_ENFERMEDADES.md. El umbral de 80 % coincide con el `umbral_max` configurado en la tabla `sensores` de la base de datos (ver tambiÃ©n 05_PRACTICAS_PREVENTIVAS.md, Alerta 1).
```

**Después:**

```text
coherente con lo documentado en 02_ENFERMEDADES.md (ver tambiÃ©n 05_PRACTICAS_PREVENTIVAS.md, Alerta 1). El umbral de 80 % no coincide con el `umbral_max` de la tabla `sensores` (90 %), porque ese sensor mide la humedad del suelo.
```

## 5. conocimiento/05_PRACTICAS_PREVENTIVAS.md

**Motivo:** DecÃ­a que el 80 % de humedad relativa coincide con el umbral_max de los sensores HUMEDAD (en la BD es 90 % y el sensor mide el suelo). Si no se corrige, Anona alertarÃ­a de hongos con lecturas del suelo.

**Evidencia:** BD: umbral_max 90.00 (sensores 2 y 5). Documento del mÃ³dulo de sensores: la humedad medida es la del suelo.

**Antes:**

```text
Nota: el valor de 80 % coincide con el `umbral_max` configurado para los sensores de tipo HUMEDAD en la base de datos del sistema, por lo que se recomienda que el chatbot use el umbral registrado en la tabla `sensores` para cada dispositivo en lugar de un valor fijo en texto, evitando asÃ­ una doble fuente de verdad.
```

**Después:**

```text
Nota: los sensores de la granja no miden la humedad relativa del aire (su sensor de humedad mide el suelo y tiene configurado un umbral_max de 90 %), por lo que esta alerta no se activa con las lecturas de los sensores: solo aplica cuando la humedad relativa se conoce por otra vÃ­a.
```

## 6. reglas/9_REGLAS_SENSORES.md

**Motivo:** La regla listaba la humedad relativa como dato de los sensores; en la BD solo hay sensores TEMPERATURA, HUMEDAD (del suelo, segÃºn el mÃ³dulo de sensores) y PH, uno de cada uno por circuito y un circuito por lote.

**Evidencia:** BD: `sensores` (6 filas, tipos TEMPERATURA, HUMEDAD y PH en los dispositivos 1 y 2; ninguno LUMINOSIDAD). Documento del mÃ³dulo de sensores (14/11/2026).

**Antes:**

```text
- Temperatura.
- Humedad relativa.
- Humedad del suelo.
- Fecha del registro.
```

**Después:**

```text
- Temperatura.
- Humedad del suelo.
- pH (sin rango validado: se muestra sin interpretar).
- Fecha del registro.

Nota: los sensores actuales de la granja no miden la humedad relativa del aire ni la luminosidad; cada lote tiene su propio circuito de sensores.
```

## 7. reglas/9_REGLAS_SENSORES.md

**Motivo:** El ejemplo inducÃ­a a usar la lectura del sensor de humedad (que mide el suelo) como humedad relativa para hablar de hongos. Se deja el ejemplo y se aclara cuÃ¡ndo aplica.

**Evidencia:** Documento del mÃ³dulo de sensores: la variable es humedad del suelo. BD: el sensor HUMEDAD tiene un rango configurado de 50 a 90 %, que no corresponde al umbral del 80 % de humedad relativa.

**Antes:**

```text
"La humedad relativa registrada favorece el desarrollo de enfermedades fungosas como la antracnosis."
```

**Después:**

```text
"La humedad relativa registrada favorece el desarrollo de enfermedades fungosas como la antracnosis."

Este ejemplo solo aplica si se conoce la humedad relativa del aire. Los sensores actuales miden la humedad del suelo, que no se usa para estimar el riesgo de enfermedades fungosas.
```

## 8. reglas/4_CONSULTAS_BD.md

**Motivo:** La regla pedÃ­a consultar la humedad relativa en la base; los sensores registrados son temperatura, humedad (del suelo) y pH.

**Evidencia:** BD: `sensores` tipos TEMPERATURA, HUMEDAD y PH en los dispositivos 1 (Lote 1) y 2 (Norte A); documento del mÃ³dulo de sensores: humedad del suelo.

**Antes:**

```text
- Temperatura.
- Humedad relativa.
- Fecha de la mediciÃ³n.
- Hora del registro.
- Lote donde fue tomada la lectura.
```

**Después:**

```text
- Temperatura.
- Humedad del suelo.
- pH (sin rango validado).
- Fecha de la mediciÃ³n.
- Hora del registro.
- Lote donde fue tomada la lectura (cada lote tiene su propio circuito de sensores).
```

## 9. reglas/13_CASOS_DE_USO.md

**Motivo:** El caso de uso CU6 pedÃ­a consultar la humedad relativa, que ningÃºn sensor de la granja mide; faltaba el pH, que sÃ­ se mide.

**Evidencia:** BD: `sensores` (TEMPERATURA, HUMEDAD, PH). Documento del mÃ³dulo de sensores (14/11/2026).

**Antes:**

```text
- Temperatura.
- Humedad relativa.
- Humedad del suelo.

### Resultado esperado
```

**Después:**

```text
- Temperatura.
- Humedad del suelo.
- pH (se muestra sin interpretar).

Los sensores actuales no miden la humedad relativa del aire.

### Resultado esperado
```

## 10. reglas/5_CONSULTAS_CONOCIMIENTO.md

**Motivo:** Se comparaban los rangos de humedad relativa con los valores de los sensores; esos valores son de humedad del suelo.

**Evidencia:** Documento del mÃ³dulo de sensores; BD: umbral de HUMEDAD 50 a 90 %, distinto del 65 a 85 % de humedad relativa de la guÃ­a.

**Antes:**

```text
- Temperatura.
- Humedad relativa.

Posteriormente deberÃ¡ comparar dichos rangos
```

**Después:**

```text
- Temperatura.
- Humedad relativa (solo cuando se conozca por otra vÃ­a: los sensores actuales miden la humedad del suelo).

Posteriormente deberÃ¡ comparar dichos rangos
```

## 11. conocimiento/07_FUNCIONAMIENTO_SENSORES_GRANJA.md

**Motivo:** DecÃ­a Â«cada lote tiene su propio circuitoÂ», pero hoy solo dos lotes tienen circuito (lo seÃ±alÃ³ el usuario en la segunda prueba en el telÃ©fono, 15/11/2026).

**Evidencia:** BD: `dispositivos` tiene 2 filas activas (lote 1 y lote 5) de 6 lotes activos.

**Antes:**

```text
Cada lote tiene su propio circuito: un dispositivo con sensores instalado en una ubicaciÃ³n fija del lote. Por eso las lecturas se consultan lote por lote y no existe un promedio general de toda la granja.
```

**Después:**

```text
Cada circuito es un dispositivo con sensores instalado en un punto fijo del lote donde está. Por eso las lecturas se consultan lote por lote y no existe un promedio general de toda la granja. No todos los lotes tienen circuito: cuÃ¡les lo tienen se consulta en la base de datos.
```

## 12. conocimiento/07_FUNCIONAMIENTO_SENSORES_GRANJA.md

**Motivo:** La lista fija de circuitos quedarÃ­a vieja en cuanto se instale uno nuevo; Anona la lee de la BD en cada consulta.

**Evidencia:** DecisiÃ³n del prompt consolidado (falla 6): leer la lista de la BD en vez de escribirla fija.

**Antes:**

```text
Hoy hay dos circuitos registrados: "EstaciÃ³n Lote 1", en el Lote 1 (T001-L1), y "EstaciÃ³n Norte A", en Norte A (T002-L1). Los demÃ¡s lotes todavÃ­a no tienen un circuito registrado, asÃ­ que no tienen mediciones. Cada circuito tiene tres sensores: temperatura (Â°C), humedad (%) y pH.
```

**Después:**

```text
Cada circuito tiene tres sensores: temperatura (Â°C), humedad (%) y pH. QuÃ© lotes tienen circuito cambia cuando se instalan nuevos, asÃ­ que esa lista se lee siempre de la base de datos y no se escribe aquÃ­. Un lote sin circuito no tiene mediciones.
```

## 13. reglas/4_CONSULTAS_BD.md

**Motivo:** Misma afirmaciÃ³n que contradice la BD (solo 2 lotes tienen circuito).

**Evidencia:** BD: `dispositivos` (2 filas).

**Antes:**

```text
- Lote donde fue tomada la lectura (cada lote tiene su propio circuito de sensores).
```

**Después:**

```text
- Lote donde fue tomada la lectura (cada circuito estÃ¡ en un punto fijo del lote donde está; no todos los lotes tienen circuito).
```

## 14. reglas/9_REGLAS_SENSORES.md

**Motivo:** Misma afirmaciÃ³n que contradice la BD.

**Evidencia:** BD: `dispositivos` (2 filas).

**Antes:**

```text
cada lote tiene su propio circuito de sensores.
```

**Después:**

```text
cada circuito de sensores estÃ¡ en un punto fijo del lote donde está, y no todos los lotes tienen circuito.
```
