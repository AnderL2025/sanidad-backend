# Sanidad — backend (módulo fitosanitario de guanábana)

NestJS + TypeORM sobre la PostgreSQL compartida del ERP agronómico. Puerto **3007**, prefijo `/api/v1`.

- **Sesión**: no firma ni valida JWT. Cada petición reenvía su `Authorization: Bearer` a `GET {AUTH_URL}/auth/me` (backend-login).
- **Tareas**: se comprueban con `GET {ERP_URL}/tareas/:id` antes de guardar `tarea_id`.
- **Bitácora**: `POST /fitosanitario/afectaciones`, `/afectaciones/:id/tratamientos`, `/afectaciones/:id/seguimientos`, `PATCH /fitosanitario/eventos/:id/estado`, `GET /fitosanitario/afectaciones[-abiertas]`.
- **Catálogo**: `GET/POST/PATCH/DELETE /catalogo/{enfermedades|plagas|tratamientos}`.
- Base de datos: ver `db/CAMBIOS_EN_LA_BD.md`.

```bash
cp .env.example .env   # completa DB_*, AUTH_URL, ERP_URL
yarn install
yarn start:dev
```

Pruebas: `DB_PASSWORD=... ./scripts/correr-pruebas.sh`
