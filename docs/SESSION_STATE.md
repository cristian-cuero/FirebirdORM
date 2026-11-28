# Estado de la Sesión - 2026-11-20

## Resumen de Progreso

### ✅ FASE A: Auditoría de Precisión Numérica - COMPLETADA
- **Problema identificado**: El driver `node-firebird` convierte `NUMERIC/DECIMAL` a `Number` de JavaScript (IEEE 754), perdiendo precisión en valores > 15 dígitos significativos.
- **Decisión de negocio para Pisco**: Los importes son en pesos colombianos, máx 4 decimales, valores típicos < 100M. La precisión de `Number` es suficiente para este rango.
- **Tests corregidos**: `tests/integration/numeric-precision.test.js` validan casos reales:
  - INSERT/SELECT con 2 y 4 decimales ✅
  - Valores negativos ✅
  - UPDATE preservando escala ✅
  - Límite físico DECIMAL(18,2) y comportamiento JS ✅
  - Error -303 al exceder PRECISIÓN (Firebird lo rechaza) ✅
  - Comportamiento real: Firebird REDONDEA al exceder ESCALA (no error) ✅
  - WHERE en campos NUMERIC/DECIMAL ✅
- **Documentación**: Limitación conocida de `node-firebird` para valores extremos documentada.

### ✅ FASE C: Paginación - COMPLETADA
- Corregido orden de construcción SQL en `src/query/query-generator.js`
- Parámetros ordenados correctamente según tipo de paginación (FIRST/SKIP vs ROWS/OFFSET/FETCH)
- Tests unitarios pasando (51 tests)

### 📋 FASE B: Validación Esquema Pisco - EN PROGRESO
**Análisis completado de DDL real proporcionado:**
- `TBLCONTRATO`: 80+ columnas, PK `IDCONTRATO` (VARCHAR), 8 FKs, 14 índices, 5 triggers complejos
- `TBLPAGOS`: 50+ columnas, PK `NORECIBO` (VARCHAR), 3 FKs, 9 índices, 10 triggers
- **Hallazgos críticos**:
  1. Uso de `FLOAT` en campos financieros (pérdida de precisión inherente al esquema actual)
  2. Triggers con lógica de negocio pesada (SMS, auditorías, actualizaciones cascada)
  3. Campos `COMPUTED BY` que el ORM debe tratar como read-only
  4. Generadores (`GEN_ID`) para PKs manejados por triggers `BEFORE INSERT`

**Próximo paso definido (pendiente ejecución):**
1. Crear `tests/integration/pisco_schema_mock.sql` con tablas auxiliares mínimas (TBLPERSONA, TBLPLANES, TBLZONAS, TBLBANCOS, TBLANALISTA, TBLEMPRESAS, TBLFORMAPAGO, TBLPLANILLA, TBLCAJA, TBLMENSAJESCONFIG, TBLMENSAJES, TBLMODIFICACIONES, TBLBITACORA, TBLPROCESOS, TBLFACTURA, TBLCUOTASCONTRATO, TBLRELEMPRESAPLAN)
2. Cargar triggers críticos: `TNORECIBO`, `TNOCONTRATO`, `TINSERTAMODIFICACIONCTO`, `TACTUALIZAPAGOHASTA`, `TINSERTAMODIFICACIONPAG`
3. Crear `tests/integration/pisco-integration.test.js` con modelos mapeados a columnas reales
4. Validar operaciones CRUD disparando triggers reales

## Archivos Clave Modificados
- `src/core/data-types.js`: Soporte `DECIMAL(p,s)` / `NUMERIC(p,s)`
- `src/query/query-generator.js`: Orden correcto SQL + parámetros en paginación
- `tests/integration/numeric-precision.test.js`: Tests alineados a realidad Pisco

## Comandos para Reanudar Mañana
```bash
cd "D:\Prueba De OERM FIREBIRD"
# 1. Verificar estado actual
npm run test tests/integration/numeric-precision.test.js

# 2. Continuar Fase B - Crear mock schema y tests de integración Pisco
# (Ver plan detallado arriba)
```

## Notas para la Continuación
- No cambiar driver (`node-firebird` se mantiene)
- No implementar `DecimalValue` ni librerías de precisión arbitraria
- Respetar nombres de columnas `snake_case` reales en modelos (usar `field` en definiciones)
- Tratar campos `COMPUTED BY` como `readOnly: true` en atributos del modelo
- Los triggers de Pisco disparan lógica pesada: los tests deben aislar fallos de BD de fallos de ORM