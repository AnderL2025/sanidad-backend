# VARIABLES AMBIENTALES MONITOREADAS

## Objetivo

Interpretar la información proveniente de los sensores ambientales para apoyar la toma de decisiones fitosanitarias.

## Variables utilizadas

- Temperatura (°C)
- Humedad (%), que según el documento del módulo de sensores corresponde a la humedad del suelo
- pH

Nota de cobertura: en la base de datos del sistema cada circuito de sensores tiene tres sensores: TEMPERATURA (°C), HUMEDAD (%) y PH, todos con lecturas registradas. El tipo LUMINOSIDAD existe en la lista de tipos, pero no hay ningún sensor de luminosidad instalado y el módulo de sensores ya no trabaja esa variable. Los sensores no miden la humedad relativa del aire: la humedad que se mide es la del suelo, y no se cuenta con un rango validado para la humedad del suelo en esta guía. Para el pH no se cuenta con rangos de referencia validados para el cultivo de guanábana en esta granja. No se documentan valores aquí para evitar inventar umbrales sin sustento; deben agregarse en una futura revisión una vez el técnico responsable confirme los rangos aplicables.

## Descripción

Las condiciones ambientales influyen directamente en el desarrollo fisiológico de la guanábana y en la aparición de plagas y enfermedades. El monitoreo continuo de estas variables permite identificar escenarios de riesgo y generar recomendaciones preventivas antes de que aparezcan daños visibles en el cultivo.

## Uso para el chatbot

El chatbot utilizará estas variables para complementar la información obtenida desde la base de datos del sistema y la base de conocimiento fitosanitaria, permitiendo emitir recomendaciones adaptadas a las condiciones reales del cultivo.

## Palabras clave

temperatura

humedad

sensor

IoT

ambiente

## Fuentes

Principio general de agroclimatología aplicable al cultivo de guanábana (Annona muricata L.). No se registra evidencia específica de entrevista técnica en la granja ULEAM-El Carmen para los rangos aquí indicados; deben validarse con el técnico responsable.

# VARIABLE AMBIENTAL: Temperatura

## Descripción

La temperatura influye directamente sobre el crecimiento, floración, fructificación y estado sanitario del cultivo de guanábana.

## Rango recomendado

25 °C a 28 °C

Nota: este es el rango óptimo fisiológico para el cultivo, no el umbral de alerta del sistema. El sensor de tipo TEMPERATURA registrado en la base de datos tiene configurado un umbral operativo más amplio (umbral_min 18 °C, umbral_max 34 °C), que el docente puede cambiar en el módulo de sensores; salir de ese umbral dispara una alerta del sistema, mientras que salir del rango 25-28 °C indica que la planta ya no está en su condición óptima aunque todavía no exista riesgo inmediato.

## Temperaturas inferiores

Pueden disminuir el crecimiento y retrasar algunos procesos fisiológicos.

## Temperaturas superiores

Pueden incrementar el estrés fisiológico de la planta y favorecer determinadas afectaciones cuando se combinan con alta humedad.

## Uso para el chatbot

Cuando la temperatura se encuentre fuera del rango recomendado, el chatbot deberá informar al usuario sobre posibles efectos fisiológicos y recomendar una inspección preventiva.

## Palabras clave

temperatura

calor

clima

sensor

ambiente

## Fuentes

Principio general de fisiología del cultivo de guanábana (Annona muricata L.). No se registra evidencia específica de entrevista técnica en la granja ULEAM-El Carmen para este rango; debe validarse con el técnico responsable.

# VARIABLE AMBIENTAL: Humedad relativa

## Descripción

La humedad relativa representa uno de los factores más importantes para el desarrollo de enfermedades fungosas en el cultivo de guanábana.

## Rango habitual

65 % a 85 %

Nota de coherencia: el extremo superior de este rango de tolerancia fisiológica (por encima del 80 %) ya se solapa con el umbral de riesgo fitosanitario descrito a continuación en "Humedad elevada". Es decir, que la planta tolere hasta 85 % de humedad no significa que ese nivel sea deseable: entre 80 % y 85 % la planta sigue funcionando pero el riesgo de enfermedades fungosas ya es elevado. Este rango se refiere a la humedad del aire: los sensores de la granja no la miden (su sensor de humedad mide el suelo, con un rango configurado de 50 % a 90 %), así que estos valores no se comparan con sus lecturas.

## Humedad elevada

Valores superiores al 80 % mantenidos durante varios días incrementan el riesgo de enfermedades como Alternaria y Antracnosis, especialmente en zonas húmedas como El Carmen.

## Humedad baja

Puede afectar el desarrollo normal de la planta cuando permanece durante periodos prolongados.

## Uso para el chatbot

Cuando la humedad permanezca elevada durante varios días consecutivos, el chatbot deberá recomendar aumentar el monitoreo fitosanitario y revisar hojas, flores y frutos.

## Palabras clave

humedad

sensor

hongos

lluvia

clima

## Fuentes

Principio general de fitopatología aplicable a Alternaria y Antracnosis en climas húmedos, coherente con lo documentado en 02_ENFERMEDADES.md (ver también 05_PRACTICAS_PREVENTIVAS.md, Alerta 1). El umbral de 80 % no coincide con el `umbral_max` de la tabla `sensores` (90 %), porque ese sensor mide la humedad del suelo. No se registra evidencia específica de entrevista técnica en la granja ULEAM-El Carmen para el rango de tolerancia (65-85 %); debe validarse con el técnico responsable.