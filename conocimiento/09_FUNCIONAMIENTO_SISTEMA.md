# FUNCIONAMIENTO DEL SISTEMA DE LA GRANJA

## Objetivo

Explicar en lenguaje sencillo cómo funciona el sistema de la granja: qué hace cada módulo, quién hace qué, cómo se registra un problema sanitario y qué significa cada estado. No contiene datos agronómicos.

## Fuentes

Contrato entre Sanidad y el ERP agronómico («Guía para Sanidad – contrato final»), la vista `v_fito_afectaciones_estado` de la base `guanabana_prueba` y las pantallas de la app Sanidad (15/11/2026). Lo marcado como pendiente de validación aún no está decidido con el tutor.

# SISTEMA: Módulos del sistema

## Descripción

El sistema de la granja tiene varios módulos que comparten una misma base de datos. El inicio de sesión da acceso a todos con la misma cuenta. El ERP agronómico lleva los lotes, las plantas, los insumos y las labores (tareas) con sus fechas. Sanidad registra los problemas sanitarios: detecciones de enfermedades y plagas, tratamientos y seguimientos. El módulo de sensores guarda las lecturas de temperatura, humedad y pH de los circuitos instalados en algunos lotes.

## Palabras clave

módulo, sistema, ERP, Sanidad, sensores, login, inicio de sesión

# SISTEMA: Quién hace qué

## Descripción

El docente planifica las labores en el ERP agronómico y las asigna a los estudiantes; también cambia los rangos de los sensores y puede agregar o editar las fichas del catálogo fitosanitario. El estudiante hace las labores que le asignan, registra en Sanidad lo que encuentra (detecciones, tratamientos y seguimientos) y consulta la información de los lotes. Sanidad no crea labores ni fechas: solo recibe las labores fitosanitarias del ERP, registra lo hecho y las marca como finalizadas.

## Pendiente de validación

Quién valida o anula un registro: hoy lo hacen el docente o el administrador; falta confirmarlo con el tutor.

## Palabras clave

rol, estudiante, docente, administrador, asigna, labores, quién

# SISTEMA: Cómo se registra un problema sanitario

## Descripción

Todo problema sigue tres pasos: detección, tratamiento y seguimiento. La detección es cuando se encuentra una enfermedad o plaga en una planta y se anota su severidad (leve, moderada o severa). El tratamiento es la aplicación de un insumo sobre ese problema, con su dosis. El seguimiento es la reinspección posterior, donde se anota si mejoró, sigue igual, empeoró, quedó controlado o era una falsa alarma. Un seguimiento puede cerrar el problema sin tratamiento si era una falsa alarma o ya estaba controlado. Los registros no se borran: si uno está mal, se anula.

## En la app

Para registrar una detección: en el inicio de Sanidad toca «Registrar afectación», elige el lote y la planta, selecciona la enfermedad o plaga del catálogo, indica la severidad, la fecha y una observación, y toca «Guardar Registro». Si la labor viene del ERP, entra a «Labores fitosanitarias», abre la labor y registra ahí el hallazgo, el tratamiento o la reinspección.

## Palabras clave

registrar, detección, tratamiento, seguimiento, reinspección, flujo, pasos, anular

# SISTEMA: Qué significa cada estado

## Descripción

Cada problema registrado tiene un estado que calcula la base de datos. Abierta: solo tiene la detección, todavía sin tratamiento ni seguimiento. En seguimiento: ya tiene al menos un tratamiento o seguimiento después de la detección y sigue activo. Resuelta: el último seguimiento la dejó como controlada o como falsa alarma (descartada). Anulada: la detección se anuló, y con ella todo el problema.

## Palabras clave

estado, abierta, en seguimiento, resuelta, anulada, significa
