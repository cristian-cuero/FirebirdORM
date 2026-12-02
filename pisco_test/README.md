# Validación del ORM con esquema CRM

Prueba de integración manual para validar lectura y CRUD de las tablas existentes de la base Firebird de pruebas.

- No crea ni altera tablas, constraints, generators o triggers.
- Lee `.env.local` desde la raíz del repositorio; nunca imprime credenciales.
- Las consultas de descubrimiento omiten valores personales y solo reportan disponibilidad y conteos.
- Las escrituras CRUD deben habilitarse explícitamente con `PISCO_TEST_ALLOW_WRITES=YES`.
- Cada entidad escrita usa valores de FK previamente verificados y se elimina al final; no se usa rollback, según lo acordado.

Antes de habilitar escrituras, ejecutar solo el test de lectura y revisar el plan/datos que serán usados. No ejecutar en producción.
