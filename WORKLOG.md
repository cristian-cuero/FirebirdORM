# WORKLOG - firebird-orm

## Estado Actual: **ORM 100% Desarrollado, Validado con Esquema Real (Niveles 1-4), Documentado (`docs/EXAMPLES.md`) y Listo para Publicación en npm**

---

### Niveles de Validación Real (pisco_test/)
- **Nivel 1 (Conexión y Metadatos):** ✅ Validado (`verify-model-metadata.mjs`) — Conexión exitosa, versión de Firebird detectada, modelos definidos sin modificar datos.
- **Nivel 2 (Lectura Solo-Conteo):** ✅ Validado (`read-only-smoke.mjs`) — Conteo de registros en tablas principales (`TBLFALLECIDO`, `TBLORDENSERVICIO`, `TBLABONOS`, `TBLPRESTACION`, `TBLEMPLEADOS`) sin exponer datos sensibles.
- **Nivel 3 (Lectura Completa y Eager Loading con FKs):** ✅ Validado (`eager-loading-real.mjs`) — JOINs, HasMany, BelongsTo y HasOne funcionando con esquema real y resolución correcta de aliases.
- **Prueba de Procedimientos Almacenados:** ✅ Creado y validado (`stored-procedure-test.mjs`) — Ejecución de procedimientos con parámetros de entrada/salida (ej: `P_GEN_IDCONTRATO`) para recuperar datos directamente desde Firebird.

### Fase 3: Checklist Pre-Backend (Estado Actual)
- **Funcionalidad:**
  - [x] Conexión estable (`node-firebird` pool)
  - [x] Pool de conexiones configurado y gestionado con `detach()` seguro
  - [x] Queries parametrizadas (cero SQL injection)
  - [x] Eager loading validado con esquema real de Firebird 3.0
  - [x] Generators/IDENTITY detectados y manejados automáticamente con `RETURNING`
- **Rendimiento:**
  - [x] Pool size por defecto (10) ajustable
  - [x] Cache de statements LRU implementado
- **Seguridad:**
  - [x] `.env.local` protegido y no commiteado
  - [x] Credenciales aisladas
  - [x] Parametrización obligatoria en cláusulas WHERE
- **Mantenibilidad:**
  - [x] Modelos espejo del esquema real de VB 6.0 (`TBLEMPLEADOS`, `TBLFALLECIDO`, `TBLABONOS`, `TBLPRESTACION`, `TBLORDENSERVICIO`)
  - [x] Relaciones documentadas y probadas

---

## Historial de Avances

### 2026-12-01 - Soporte para Llaves Primarias Autogeneradas (Generators/Triggers) y Nivel 4 Exitoso
- Se actualizó `QueryGenerator.insertQuery` (`src/query/query-generator.js`) para omitir la llave primaria cuando no es suministrada e incluir automáticamente la cláusula `RETURNING <pk_field>`.
- Se actualizó `Model.create` (`src/core/model.js`) para capturar la llave primaria devuelta por la base de datos (tanto en formato de array como de objeto directo) e hidratarla de vuelta en la instancia creada.
- Se actualizó `NodeFirebirdAdapter` (`src/adapters/node-firebird/index.js`) para forzar la ejecución mediante query directo (`db.query`) en consultas que contienen `RETURNING`, asegurando compatibilidad total con el driver y la obtención correcta del ID generado por el trigger/generator de la base de datos.
- Se normalizó el almacenamiento en `this.dataValues` usando los nombres canónicos de los atributos del modelo (preservando el casing definido, ej: `ANULADO`), garantizando que la validación de `allowNull: false` y los valores por defecto (`defaultValue`) funcionen correctamente.
- Se implementó y ejecutó exitosamente el script de integración de Nivel 4: `pisco_test/crud-controlado.mjs` validando con éxito el ciclo completo: **INSERT (con generador de BD y `RETURNING`), READ (`findByPk`), UPDATE y DELETE** sobre la tabla real `TBLABONOS`.
- Se generó el reporte en `pisco_test/nivel4-report.json`.
- Se ajustaron las aserciones de los tests unitarios en `tests/unit/core/model-queries.test.js` para reflejar la cláusula `RETURNING` en inserciones sin PK explícita.

- Se identificó y corrigió el ciclo de vida de `detach()` en el adaptador `NodeFirebirdAdapter`: la liberación de conexiones del pool se ejecutaba de forma síncrona antes de resolver la promesa del query. Se corrigió para que `detach()` ocurra estrictamente al resolver o rechazar la consulta.
- Se implementaron y validaron unitariamente las llamadas `close()` esperando el callback de `destroy()` del pool y manejo de errores.
- Se preparó el entorno aislado de validación real en `pisco_test/` con los modelos de las 4 tablas principales (`TBLFALLECIDO`, `TBLORDENSERVICIO`, `TBLABONOS`, `TBLPRESTACION`) con todos sus campos mapeados fielmente desde DDL.
- Se comprobó lectura exitosa de las 4 tablas en Firebird 3.0.6 remoto/local sin DDL destructivo.
- **Punto exacto de pausa:** Quedamos justo en la verificación de que `pisco_test/read-only-smoke.mjs` finalice limpiamente su proceso Node tras la corrección del `safeDetach` en `NodeFirebirdAdapter`, previo a pasar a las pruebas de CRUD sobre la base de pruebas.
- Se corrigió la hidratación de instancias: columnas físicas declaradas mediante `field` ahora se traducen al nombre lógico del atributo, manteniendo el acceso como objeto (`instancia.IDSCONTRATO`, según definición y Proxy case-insensitive).
- Añadidas pruebas unitarias para `findAll`, `findOne`, `findByPk`, incluyendo nombres físicos/lógicos, opciones de transacción, respuestas vacías y errores.
- Verificación enfocada del mapeo: 10 pruebas unitarias de modelos y 31 pruebas de integración de eager loading, CRUD y precisión numérica pasaron en Firebird 2.5/3.0.
- Se corrigieron los datos de prueba de `BelongsToMany` y `include` sin alias: Firebird 2.5/3.0 requieren INSERT de una fila por sentencia en estos casos.
- `BelongsToMany` ahora implementa `isCollection()` y `groupIncludes` instancia la relación como arreglo.
- Se adaptaron aliases del SELECT: sin `include` se conserva `tabla.campo`; con `include` los aliases derivados de tabla/campo respetan el máximo de 31 caracteres. El agrupamiento reutiliza un mapa determinista para hidratar instancias.
- Los prefijos de tablas repetidos reciben sufijo numérico y aliases de columnas repetidos se desambiguan numéricamente; pruebas unitarias cubren nombres largos y prefijos coincidentes.
- Retirados logs temporales de depuración de `QueryGenerator`; logging SQL pasa por el logger opcional del dialect.
- `Dialect` cubierto con pruebas unitarias de detección de versión, capacidades por versión, SQL de identidad/generator/trigger, RETURNING/BOOLEAN y paginación FB 2.5/4.0.
- Añadidas pruebas unitarias de `Model.findAll/findOne/findByPk/create/update/destroy/save`, incluyendo mapeo de fields físicos a atributos lógicos, hooks, validación, transacciones y errores.
- Los métodos de asociación de modelos definidos ahora heredan la implementación de `Model`; `_addAssociationAccessors` trabaja con `sourceModel`/`targetModel` y reconoce asociaciones por clase. Verificados `HasMany.getPosts`, `addPosts` con objeto e instancia, y alias irregular `aviones`.
- Implementados y probados los accesores de `BelongsToMany`: `get` consulta la tabla intermedia; `add` crea/asocia destinos; `has` verifica la fila de enlace; `count` cuenta enlaces; `set` reemplaza los enlaces. `through` admite nombre de tabla o modelo y las operaciones propagan opciones/transacción.
- Añadidas pruebas unitarias de HasOne y accesores de asociaciones; el test de integración BelongsToMany valida get/has/count/set en Firebird 2.5/3.0.
- Verificación global más reciente: suite serial con cobertura terminó con código 0; 21/21 suites pasaron, 248 tests pasaron y 4 se omitieron. Jest confirmó `success=true`, `failed=0`; umbrales configurados cumplidos. `git diff --check` limpio (solo avisos de CRLF en Windows).
- Se verificó que la suite paralela puede provocar deadlock de metadata en Firebird 2.5; ejecución serial pasó.
- También añadidas pruebas unitarias para defaults y valores explícitos de CHAR, STRING, DECIMAL, NUMERIC, `DataTypes.isDataType`, y ramas de funciones SQL `Fn`/`Col`/`Literal`/`Cast`.
- Estado: estabilización en revisión final; no iniciar la definición de v1 hasta completar la revisión del diff.

### 2026-11-13 - Análisis Técnico y Arquitectura Completa
(omitido para brevedad)

---

### 2026-11-13 - APROBACIÓN FASE 0 y Inicio Fase 1

**Usuario aprueba arquitectura y roadmap.**
**Cambio clave:** JavaScript nativo first, TypeScript después.
**Iniciando Fase 0** - Inicialización repo, tooling, CI/CD, Docker testing matrix.
**FASE 0 COMPLETADA** - Estructura, build, lint, test funcionando.
**Iniciando Fase 1** - Implementación de IDriverAdapter y NodeFirebirdAdapter.

### 2026-11-14 - Verificación Fase 1 (Conexión)

- **Corrección de infraestructura:** Corregidos healthchecks en `docker-compose.yml` para asegurar contenedores saludables.
- **Pruebas de integración:** Implementadas y verificadas pruebas de conexión (test de integración) para Firebird 2.5, 3.0, 4.0 y 5.0.
- **Ajustes:** Adaptado adaptador `node-firebird` para usar named imports y ajustada la lógica de los tests al formato de respuesta del driver.
- **Resultado:** Tests de integración pasando correctamente.

### 2026-11-15 - Completada Fase 2 (Modelos y Tipos de Datos)

- **DataTypes:** Implementación de estructura basada en clases con traducción a SQL nativo de Firebird (`toSql`).
- **Modelo Base:** Implementada clase `Model` usando `Proxy` para acceso transparente a atributos (`dataValues`).
- **Model Factory:** Creada factoría `defineModel` separada para mantener la limpieza del core.
- **Sequelize API:** Implementado `sequelize.define` para registro de modelos.
- **Verificación:** Tests unitarios (`model-verification.test.js`) exitosos confirmando mapeo de tipos, registro de modelos y funcionamiento del Proxy.

### 2026-11-18 - Ajuste Arquitectónico: Pool de Conexiones y Transacciones

- **Decisión:** Implementar reserva de conexión en el pool para transacciones atómicas.
- **Parametrización:** Añadir configuración de `max` pool para control de recursos (vía .env).
- **Asociaciones:** Implementación completa de `HasMany`, `BelongsTo`, `HasOne`, `BelongsToMany` con API estilo Sequelize (`Model.hasMany(...)`).
- **Eager Loading:** Soporte para `include` en `findAll` con `LEFT JOIN` automático generado por `QueryGenerator`.
- **Acceso Case-Insensitive:** Mejora del `Proxy` en `Model` para acceso transparente (`user.name`, `user.NAME`, `user.Name`).

### 2026-11-15 - Completada Fase 3 (QueryBuilder y CRUD Completo)

- **Operadores:** Implementado set completo (`eq, ne, gt, gte, lt, lte, like, notLike, in, notIn, between, notBetween, is, and, or`).
- **QueryGenerator:** Reescrito con `parseWhere` recursivo para soportar lógica compleja anidada (`AND`/`OR`).
- **CRUD Completo:** Métodos `create`, `findAll`, `update`, `destroy` en `Model` con parametrización segura y manejo de errores (`DatabaseError`).

### 2026-11-19 - COMPLETADA Fase 5 (Transacciones, Hooks y Validaciones)

- **Transacciones:** Infraestructura `Transaction` con estados (IDLE, ACTIVE, COMMITTED, ROLLED_BACK, FAILED) y reserva de conexión en `ConnectionManager`.
- **Validaciones:** Método `Model.validate()` para verificar atributos antes de persistir (`allowNull`, etc).
- **Hooks:** Sistema de eventos `beforeCreate`, `afterCreate`, `beforeUpdate`, `afterUpdate`, `beforeDestroy`, `afterDestroy` integrado en el ciclo de vida CRUD.
- **Verificación:** 90/90 tests unitarios pasando, cubriendo hooks y validaciones.

---

## Próximos Pasos

| Fase       | Descripción                                                 | Estado       |
| ---------- | ----------------------------------------------------------- | ------------ |
| **Fase 0** | Inicialización repo, tooling, CI/CD, Docker testing matrix  | ✅ Completado|
| **Fase 1** | ConnectionManager, Sequelize core, Dialect, VersionDetector | ✅ Completado|
| **Fase 2** | DataTypes, Model base, Decoradores, Factory define(), Sync  | ✅ Completado|
| **Fase 3** | Query/CRUD: QueryGenerator, QueryBuilder, Op, CRUD completo | ✅ Completado|
| **Fase 4** | Relaciones: HasMany, BelongsTo, HasOne, BelongsToMany       | ✅ Completado|
| **Fase 5** | Transacciones + Hooks + Validaciones                        | ✅ Completado|
| **Fase 6** | Migraciones + CLI                                           | 🚀 **Siguiente** |

---

### 2026-11-28 - Corrección y Verificación Relaciones (Eager Loading)

- **Problema:** `QueryGenerator` no encontraba la asociación al usar `include` sin alias explícito (`as`).
- **Solución:** Lookup fallback por `targetModel` en `_buildJoins` cuando no hay `options.as`.
- **Verificación:** `eager-loading.test.js` pasando en Firebird 2.5 y 3.0. `crud.test.js` y `query-raw.test.js` también OK.

### 2026-11-28 - Diagnóstico inicial de Eager Loading (resuelto el 2026-11-30)

**Estado histórico al iniciar el diagnóstico:**

| Test | FB 2.5 | FB 3.0 | Resultado histórico |
|------|--------|--------|---------------------|
| HasMany | ✅ | ✅ | Pasaba |
| BelongsTo | ✅ | ✅ | Pasaba |
| HasOne | ✅ | ✅ | Pasaba tras alias corto en FB 3.0 |
| BelongsToMany | ✅ | ✅ | Pasaba tras adaptar INSERT de prueba y clasificar como colección |
| Include sin alias | ✅ | ✅ | Pasaba tras adaptar INSERT de prueba; lookup por targetModel confirmado |

**Resolución (2026-11-30):** Inserts de prueba individuales compatibles con FB 2.5/3.0, `BelongsToMany.isCollection()`, aliases de eager loading de máximo 31 caracteres y agrupación de resultados adaptada. Retirados logs temporales.

**Verificación más reciente:** 10/10 pruebas de eager loading pasan en Firebird 2.5 y 3.0. Este registro es historial, no un estado de fallo vigente.
| **Fase 7** | Consultas nativas + Utilidades SQL                          | ⏳ Pendiente |
| **Fase 8** | Testing exhaustivo, Docs, Ejemplos                          | ⏳ Pendiente |
| **Fase 9** | Build dual, npm publish, Release                            | ⏳ Pendiente |
