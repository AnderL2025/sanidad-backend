# Imagen oficial del catálogo contra http://localhost:3017/api/v1
Fecha: 5/12/2026, 4:06:12 p. m.
  ✔ el estudiante lista las enfermedades (200)

Ficha de prueba: 1 «Alternariosis» (sin imagen)

## Subir
  ✔ estudiante sube → 403
  ✔ sin sesión → 401
  ✔ docente sube un JPEG → 201
  ✔ imagenUrl es la ruta con que se sirve (no la del disco)
  ✔ el archivo está en la carpeta

## Ver
  ✔ el estudiante la ve → 200 image/jpeg, mismos bytes
  ✔ sin sesión no se ve → 401 (la carpeta no es pública)
  ✔ la ficha trae la imagenUrl nueva

## Errores
  ✔ sin archivo → 400
  ✔ dos archivos → 400
  ✔ ficha inexistente → 404
  ✔ más de 5 MB → 413
  ✔ texto disfrazado de .jpg → 415
  ✔ «../../package.json» no sale de la carpeta (404)
  ✔ «../../.env» no sale de la carpeta (404)
  ✔ «../../package.json» no sale de la carpeta (404)
  ✔ después de los errores la imagen sigue siendo la misma

## Reemplazar
  ✔ docente sube otra (PNG) → 201
  ✔ la nueva es otra dirección
  ✔ el archivo anterior se borró del disco
  ✔ la anterior ya no se sirve → 404
  ✔ la nueva se sirve como image/png

## Quitar
  ✔ estudiante quita → 403
  ✔ docente quita → 204
  ✔ quitar otra vez → 204 (idempotente)
  ✔ la ficha queda sin imagen
  ✔ la que estaba ya no se sirve → 404

## Huérfanos
  ✔ la carpeta quedó como estaba (0 archivo(s) antes, 0 después)

**29/29** comprobaciones bien.
