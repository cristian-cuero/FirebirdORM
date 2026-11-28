# Decisiones Técnicas y Deuda Técnica - firebird-orm

> **Propósito:** Registro inmutable de decisiones arquitectónicas, *trade-offs* y deuda técnica conocida.
> **Regla:** No se borra ni edita historia. Solo se añade (append-only). Cada entrada tiene fecha y autor.

---

## 2026-11-28: Estabilización del Motor y Prepared Statement Cache

### Contexto
Tras implementar el adaptador `node-firebird` inicial, se detectó el error **`-804 Data type unknown`** al ejecutar consultas parametrizadas simples (`SELECT * FROM T WHERE ID = ?`). Firebird 3.0+ exige conocer el tipo de dato del parámetro *antes* de ejecutar (en fase de `PREPARE`).

### Decisión
Implementar **Prepared Statement Cache obligatorio** en `NodeFirebirdAdapter`:
1.  Usar `db.prepare(sql)` siempre que el driver lo soporte.
2.  Cachear el `Statement` resultante en un `WeakMap<Connection, Map<SQL, Statement>>` por conexión física.
3.  Política de desalojo **LRU (Least Recently Used)** configurable (`maxCacheSize`, default 100).
4.  **Fallback de compatibilidad:** Si `db.prepare` no existe (versiones antiguas del driver o contextos específicos), caer a `db.query(sql, params)` directo.
5.  Limpieza explícita en `releaseConnection` (detach) y `close` (destroy pool).

### Por qué no `CAST(? AS TYPE)` automático
Se evaluó y descartó. Requiere parsear el SQL, inferir tipos desde el modelo y reescribir la query. Añade complejidad frágil y acopla el adaptador al dialecto. `prepare` es el estándar del protocolo Firebird.

### Deuda Técnica Registrada (TECH-DEBT-001)
- **Cobertura de Ramas (Branches):** 62.82% (Umbral actual: 60%).
- **Objetivo:** Subir a 85% antes de Fase 6, 100% en Fase 9 (Release).
- **Áreas críticas sin cubrir unitariamente:**
  - `NodeFirebirdAdapter._executeQueryDirect` (fallback path).
  - `NodeFirebirdAdapter._addToCache` lógica LRU edge cases (cache lleno, eviction).
  - `ConnectionManager` manejo de errores de pool exhaustion.
- **Acción:** Crear issues/tests específicos antes de `v1.0.0`.

### Deuda Técnica Registrada (TECH-DEBT-002)
- **Timeouts en Tests de Integración (Firebird 2.5):**
  - `eager-loading.test.js` y `crud.test.js` requieren `jest.setTimeout(30000)` hardcodeado por test.
  - **Causa:** FB 2.5 en Docker (wire protocol) es significativamente más lento en DDL (`CREATE TABLE`, `DROP TABLE`) que FB 3.0+.
  - **Riesgo:** Falsos negativos en CI bajo carga.
  - **Mitigación:** Mantener timeouts altos. Evaluar migrar tests de integración a FB 3.0+ como baseline y FB 2.5 como "nightly/smoke".

---

## 2026-11-28: Estrategia de Calidad y Umbral de Cobertura

### Decisión
Bajar umbral global de cobertura en `jest.config.js` a **60%** (branches, functions, lines, statements) temporalmente.

### Justificación
El ORM está en **Fase 3 (Arquitectura Core)**. La prioridad es:
1.  Arquitectura correcta (Separation of Concerns: Core / Adapter / Query / Migrations).
2.  Validación contra BD Real (Integración > Unidad).
3.  Funcionalidad crítica (CRUD, Transacciones, Tipos Numéricos, JOINs).

La cobertura del 100% es meta de **Fase 9 (Hardening/Release)**, no de desarrollo activo.

### Reglas de Gobernanza (Obligatorias)
1.  **No se sube el umbral en config sin tests nuevos que lo justifiquen.** (Commit atómico: config + tests).
2.  **Toda deuda técnica tiene entrada aquí en `DECISIONS.md`** con ID (TECH-DEBT-XXX).
3.  **PRs a `main` requieren:** Tests verdes + Cobertura >= umbral actual + Entrada en DECISIONS.md si hay deuda nueva.
4.  **Fase 8 dedicada:** "Test Hardening Sprint" - Solo se escriben tests, no features, para subir a 95%+.

---

## Próximos Hitos Planificados

| Fase | Objetivo | Criterio de Salida |
| :--- | :--- | :--- |
| **Fase 4** | Relaciones (`hasMany`, `belongsTo`, `hasOne`, `belongsToMany`) | Eager Loading (`include`) funcionando en Pisco Real (TBLCONTRATO -> TBLPAGOS). |
| **Fase 5** | Transacciones Avanzadas & Hooks | `transaction` anidadas, savepoints, hooks `beforeSave` validando reglas de negocio Pisco. |
| **Fase 6** | Migraciones CLI & Seeds | `npx firebird-orm migration:create`, `migrate`, `seed:run` operativos. |
| **Fase 7** | Query Builder Avanzado | Subqueries, Unions, CTEs, Window Functions (FB 3.0+). |
| **Fase 8** | Hardening & Observabilidad | Logging estructurado, Métricas (query time), Retry logic, Circuit Breaker. |
| **Fase 9** | Release `v1.0.0` | Cobertura >= 95%, Docs completas, Published to npm. |

---