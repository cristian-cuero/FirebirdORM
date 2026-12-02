# firebird-orm

**ORM moderno, tipo Sequelize, nativo para Firebird en Node.js.**  
Cero dependencias nativas, compatible con Firebird 2.5, 3.0, 4.0 y 5.0.

> **Desarrollado por:** Cristian Stiven Cuero — PISCO COMPANY TICS  
> *Diseñado para sistemas empresariales legados y migración de Visual Basic 6.0 a Node.js.*

[![npm version](https://img.shields.io/npm/v/firebird-orm.svg)](https://www.npmjs.com/package/firebird-orm)
[![Node.js Version](https://img.shields.io/node/v/firebird-orm.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

---

## ✨ Características Principales

| Característica | Descripción |
| :--- | :--- |
| **🚀 Driver Pure JS** | Usa `node-firebird` (protocolo wire nativo). **No requiere `fbclient.dll` / `libfbclient.so`**. Funciona en Docker, Lambda, Windows, Linux, Mac sin compilar nada. |
| **🔧 API Tipo Sequelize** | `sequelize.define()`, `Model.findAll()`, `Model.create()`, `Op`, `fn`, `col`, `literal`, `Transaction`, `Hooks`. Curva de aprendizaje cero si vienes de Sequelize. |
| **🛡️ Seguridad por defecto** | **Parametrización obligatoria** en todo el API. Prevención total de SQL Injection. Utilidades `SqlEscape.ident()` / `val()` para SQL dinámico seguro. |
| **🔄 Transacciones ACID** | Pool de conexiones con **reserva exclusiva** por transacción. Soporte para `COMMIT`, `ROLLBACK`, aislamiento `SNAPSHOT` (FB 3.0+) / `READ_COMMITTED`. |
| **🪝 Hooks y Validaciones** | `beforeCreate`, `afterUpdate`, `beforeDestroy`, etc. Validaciones `allowNull`, `unique`, `validate` integradas en el ciclo de vida. |
| **📦 Migraciones CLI** | Sistema de migraciones versionado (`up`/`down`), tabla de control `firebird_orm_meta`, rollback automático en error. |
| **🔗 Relaciones Completas** | `HasMany`, `BelongsTo`, `HasOne`, `BelongsToMany`. `include` en queries genera `JOINs` automáticos (LEFT/INNER). |
| **⚡ Query Builder Avanzado** | `Op` (eq, ne, gt, like, in, between, and, or...), `fn()`, `col()`, `literal()`, `cast()`. Paginación adaptativa: `LIMIT/OFFSET` (FB 3.0+) vs `FIRST/SKIP/ROWS` (FB 2.5). |
| **🗄️ Mapeo Legacy** | Soporte nativo para **tablas existentes**: `field`, `tableName`, `timestamps: false`, `freezeTableName`. Ideal para migraciones VB6/Delphi/PowerBuilder. |
| **📊 Tipos Firebird Nativos** | `INTEGER`, `BIGINT`, `DECIMAL/NUMERIC` → **String en JS** (precisión exacta), `DATE`, `TIME`, `TIMESTAMP`, `BLOB SUB_TYPE TEXT/BINARY`, `BOOLEAN` (FB 3.0+), `CHAR`/`VARCHAR` con charset. |
| **🐳 Testing Real** | Suite de tests de integración contra Firebird 2.5, 3.0, 4.0, 5.0 reales vía Docker. |

---

## 📦 Instalación

```bash
npm install firebird-orm
# o
yarn add firebird-orm
# o
pnpm add firebird-orm
```

**Requisitos:**
*   Node.js **>= 18 LTS**
*   Acceso a servidor Firebird **2.5+** (3.0/4.0/5.0 recomendado)

---

## 🚀 Inicio Rápido (5 minutos)

### 1. Conexión e Inicialización

```javascript
// src/config/db.js
import { Sequelize } from 'firebird-orm';

export const sequelize = new Sequelize({
  host: 'localhost',
  port: 3050,           // 3053 para FB 2.5 clásico
  database: '/var/lib/firebird/data/mi_base.fdb',
  user: 'SYSDBA',
  password: 'masterkey',
  
  // Pool de conexiones (opcional, valores por defecto mostrados)
  pool: {
    min: 0,
    max: 10,
    idle: 10000,
    acquire: 30000
  }
});

// Inicializar (detecta versión FB automáticamente)
await sequelize.init();
console.log(`Conectado a Firebird ${sequelize.version}`);
```

### 2. Definir Modelos (Nuevos o Legacy)

```javascript
// src/models/Usuario.js
import { DataTypes } from 'firebird-orm';
import { sequelize } from '../config/db.js';

// Tabla NUEVA: el ORM puede crearla con sequelize.sync()
export const Usuario = sequelize.define('Usuario', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  email: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  nombre: { type: DataTypes.STRING(50), allowNull: false },
  activo: { type: DataTypes.SMALLINT, defaultValue: 1 }
}, {
  tableName: 'usuarios',
  timestamps: true // Crea created_at / updated_at automáticamente
});

// Tabla LEGACY (VB6, Delphi, etc.): NO tocamos la BD
export const ClienteLegacy = sequelize.define('ClienteLegacy', {
  // Mapeo campo a campo
  id: { type: DataTypes.INTEGER, field: 'COD_CLIENTE', primaryKey: true },
  razonSocial: { type: DataTypes.STRING(100), field: 'RAZON_SOCIAL' },
  fechaIngreso: { type: DataTypes.DATE, field: 'FEC_INGRESO' },
  limiteCredito: { 
    type: DataTypes.DECIMAL(15, 2), // Llega como STRING a JS para precisión exacta
    field: 'LIM_CREDITO',
    get() { return parseFloat(this.getDataValue('limiteCredito')); } // Helper opcional
  }
}, {
  tableName: 'CLIENTES',      // Nombre real en BD (mayúsculas)
  timestamps: false,          // La tabla legacy no tiene created_at
  freezeTableName: true       // Evita pluralización automática
});
```

### 3. CRUD Básico

```javascript
import { Usuario } from './models/Usuario.js';
import { Op, fn, col } from 'firebird-orm';

// CREATE
const nuevo = await Usuario.create({ 
  email: 'juan@empresa.com', 
  nombre: 'Juan Pérez' 
});

// READ (con Query Builder)
const usuarios = await Usuario.findAll({
  where: {
    activo: 1,
    [Op.or]: [
      { nombre: { [Op.like]: 'Juan%' } },
      { email: { [Op.iLike]: '%@empresa.com' } }
    ]
  },
  order: [['nombre', 'ASC']],
  limit: 20,
  offset: 0
});

// UPDATE
await Usuario.update({ activo: 0 }, { where: { id: nuevo.id } });

// DELETE
await Usuario.destroy({ where: { id: nuevo.id } });

// AGGREGATES
const total = await Usuario.count({ where: { activo: 1 } });
const stats = await Usuario.findOne({
  attributes: [
    [fn('COUNT', col('id')), 'total'],
    [fn('AVG', fn('CAST', col('limiteCredito'), 'DECIMAL(15,2)')), 'promedio']
  ],
  where: { activo: 1 }
});
```

### 4. Relaciones y Eager Loading

```javascript
// src/models/index.js
import { Usuario, Pedido, Producto } from './models.js';

// 1:N
Usuario.hasMany(Pedido, { foreignKey: 'usuario_id', as: 'pedidos' });
Pedido.belongsTo(Usuario, { foreignKey: 'usuario_id', as: 'usuario' });

// N:M
Pedido.belongsToMany(Producto, { through: 'pedido_productos', foreignKey: 'pedido_id' });
Producto.belongsToMany(Pedido, { through: 'pedido_productos', foreignKey: 'producto_id' });

// Query con JOIN automático
const usuariosConPedidos = await Usuario.findAll({
  include: [{
    model: Pedido,
    as: 'pedidos',
    where: { estado: 'PENDIENTE' },
    required: false, // LEFT JOIN
    include: [{ model: Producto, as: 'productos' }]
  }]
});
```

### 5. Transacciones Seguras

```javascript
import { Transaction } from 'firebird-orm';

const tx = await Transaction.start(sequelize);
try {
  const user = await Usuario.create({ email: 'tx@test.com', nombre: 'Tx User' }, { transaction: tx });
  await Pedido.create({ usuario_id: user.id, total: 100 }, { transaction: tx });
  
  // Si algo falla aquí, NADA se guarda
  await tx.commit();
} catch (err) {
  await tx.rollback();
  throw err;
}
```

### 6. SQL Nativo Seguro (Para SPs Legacy, Vistas, etc.)

```javascript
import { SqlEscape } from 'firebird-orm';

// Ejecutar SP existente (VB6/Delphi legacy)
const resultado = await sequelize.queryRaw(
  'SELECT * FROM SP_CALCULAR_TOTALES(?, ?)', 
  { replacements: [clienteId, anio] }
);

// DDL Dinámico seguro (nombres de tabla/columna variables)
const tabla = 'LOG_' + anio;
await sequelize.queryRaw(
  `SELECT * FROM ${SqlEscape.ident(tabla)} WHERE ${SqlEscape.ident('FECHA')} > ?`,
  { replacements: [fechaInicio] }
);
```

---

## 📚 Documentación Técnica Completa

Para uso en producción y migraciones complejas, consulta la **Referencia Técnica**:

| Documento | Contenido |
| :--- | :--- |
| 📖 **[API Reference](docs/API_REFERENCE.md)** | Configuración completa, `define()`, opciones de query, operadores `Op`, funciones SQL (`fn`, `col`, `literal`). |
| 🔧 **[Transacciones](docs/TRANSACTIONS.md)** | Ciclo de vida ACID, aislamiento, manejo de deadlocks, reservas de pool. |
| 📦 **[Migraciones](docs/MIGRATIONS.md)** | Esquema de migraciones, `QueryInterface`, CLI, versionado. |
| 💡 **[Ejemplos](docs/EXAMPLES.md)** | Casos de uso listos para copiar/pegar. |
| 🪝 **[Hooks y SQL Nativo](docs/HOOKS_AND_NATIVE_SQL.md)** | Ciclo de vida (before/after Create/Update/Destroy), `queryRaw` seguro con `replacements`, `SqlEscape`. |

---

## 🗺️ Roadmap / Estado

| Fase | Estado | Descripción |
| :--- | :--- | :--- |
| **0** | ✅ | Fundación: Repo, Tooling, CI, Docker Matrix |
| **1** | ✅ | Conexión: Pool, Dialect, VersionDetector, Adapter |
| **2** | ✅ | Modelos: DataTypes, Model (Proxy), Factory, `define()` |
| **3** | ✅ | Query/CRUD: QueryGenerator, Op, fn/col, Paginación FB 2.5/3+ |
| **4** | ✅ | Relaciones: HasMany, BelongsTo, HasOne, BelongsToMany, Include/JOIN |
| **5** | ✅ | Transacciones, Hooks, Validaciones |
| **6** | ✅ | Migraciones + CLI |
| **7** | ✅ | SQL Nativo (`queryRaw`), `SqlEscape`, SPs Legacy |
| **8** | ✅ | **Documentación Técnica, Testing Exhaustivo** |
| **9** | ⏳ | Build Dual (ESM/CJS), `.d.ts`, Publicación npm |

---

## 🐳 Docker para Desarrollo Local

```yaml
# docker-compose.yml (incluido en repo)
services:
  firebird-2.5:
    image: jacobalberty/firebird:2.5.9
    ports: ["3053:3050"]
    environment:
      - ISC_PASSWORD=masterkey
    volumes:
      - fb25-data:/firebird/data

  firebird-3.0:
    image: jacobalberty/firebird:3.0.10
    ports: ["3050:3050"]
    environment:
      - ISC_PASSWORD=masterkey
    volumes:
      - fb3-data:/var/lib/firebird/data

  firebird-4.0:
    image: jacobalberty/firebird:4.0.3
    ports: ["3051:3050"]
    environment:
      - ISC_PASSWORD=masterkey
    volumes:
      - fb4-data:/var/lib/firebird/data

  firebird-5.0:
    image: jacobalberty/firebird:5.0.0
    ports: ["3052:3050"]
    environment:
      - ISC_PASSWORD=masterkey
    volumes:
      - fb5-data:/var/lib/firebird/data

volumes:
  fb25-data: fb3-data: fb4-data: fb5-data:
```

```bash
docker-compose up -d
npm run test:int
```

---

## 🧪 Testing

```bash
# Unit tests (mocked, rápido)
npm run test:unit

# Integration tests (requiere Docker con FB 2.5, 3.0, 4.0, 5.0)
npm run test:int

# Todo + Coverage
npm run test
```

---

## 🤝 Contribuir

1.  Fork el repo
2.  Crea rama: `git checkout -b feature/mi-feature`
3.  Añade tests (unit + integration si toca BD)
4.  `npm run lint && npm run test`
5.  Push y abre PR

---

## 📄 Licencia

**MIT** - Libre para uso comercial, modificación, distribución. Ver `LICENSE`.

---

## 🙏 Agradecimientos

*   Equipo de **Firebird SQL** por el mejor motor embebido/servidor open source.
*   **node-firebird** (hgourvest) por la implementación pura del wire protocol.
*   **Sequelize** por la API de referencia que inspiró este diseño.


**DESAROLLADO CON ❤️ POR CRISTIAN STIVEN CUERO**