# 📘 Guía Definitiva de Ejemplos — firebird-orm

> **Autor:** Cristian Stiven Cuero — PISCO COMPANY TICS  
> **Propósito:** Guía paso a paso diseñada para que cualquier desarrollador (incluso sin experiencia previa en ORMs) aprenda a utilizar todas las capacidades de `firebird-orm` en proyectos con Firebird 2.5, 3.0, 4.0 y 5.0.

---

## Índice de Contenidos
1. [Conexión a la Base de Datos](#1-conexión-a-la-base-de-datos)
2. [Definición de Modelos (Mapeo Legacy)](#2-definición-de-modelos-mapeo-legacy)
3. [Creación de Registros (INSERT con Generadores de BD)](#3-creación-de-registros-insert-con-generadores-de-bd)
4. [Lectura y Consultas con Operadores (`Op`)](#4-lectura-y-consultas-con-operadores-op)
5. [Relaciones y Eager Loading (`JOINs` automáticos)](#5-relaciones-y-eager-loading-joins-automáticos)
6. [Actualización de Registros (`UPDATE`)](#6-actualización-de-registros-update)
7. [Eliminación de Registros (`DELETE`)](#7-eliminación-de-registros-delete)
8. [Transacciones ACID (Seguridad Financiera / Operativa)](#8-transacciones-acid-seguridad-financiera--operativa)
9. [Procedimientos Almacenados y Consultas Nativas (SPs Legacy)](#9-procedimientos-almacenados-y-consultas-nativas-sps-legacy)

---

## 1. Conexión a la Base de Datos

Para conectar tu aplicación Node.js con Firebird, instancia `Sequelize` con tus credenciales. El ORM gestiona automáticamente el pool de conexiones en segundo plano.

```javascript
import { Sequelize } from 'firebird-orm';

// Inicializar la conexión
const sequelize = new Sequelize({
  host: 'localhost',
  port: 3050,
  database: '/ruta/a/tu/base/de_datos.fdb',
  user: 'SYSDBA',
  password: 'masterkey'
});

async function probarConexion() {
  try {
    await sequelize.init();
    console.log(`¡Conectado exitosamente a Firebird versión ${sequelize.version}!`);
  } catch (error) {
    console.error('Error al conectar:', error);
  }
}

probarConexion();
```

---

## 2. Definición de Modelos (Mapeo Legacy)

En sistemas heredados (como bases de datos migradas desde Visual Basic 6.0), los nombres de tablas y columnas suelen estar en MAYÚSCULAS. `firebird-orm` te permite mapear columnas físicas a atributos lógicos legibles mediante la propiedad `field`.

```javascript
import { Sequelize, DataTypes } from 'firebird-orm';

const sequelize = new Sequelize({ /* config */ });

// Definir el modelo Cliente (espejo de la tabla CLIENTES)
export const Cliente = sequelize.define('Cliente', {
  id: { 
    type: DataTypes.INTEGER, 
    primaryKey: true, 
    field: 'IDCLIENTE' // Columna real en Firebird
  },
  nombre: { 
    type: DataTypes.STRING(80), 
    allowNull: false, 
    field: 'NOMBRE_CLIENTE' 
  },
  limiteCredito: { 
    type: DataTypes.DOUBLE, 
    defaultValue: 0.0, 
    field: 'LIMITE_CREDITO' 
  },
  estado: { 
    type: DataTypes.CHAR(1), 
    defaultValue: '1', 
    field: 'ESTADO_REG' 
  }
}, {
  tableName: 'CLIENTES',     // Nombre exacto de la tabla en la BD
  timestamps: false          // Evita buscar columnas created_at / updated_at automáticas
});
```

---

## 3. Creación de Registros (INSERT con Generadores de BD)

Si tu tabla en Firebird utiliza un **Generador (Generator) y un Trigger** (por ejemplo, `GEN_IDABONO`) para asignar la llave primaria automáticamente, **no envíes la llave primaria**. El ORM la omitirá en el INSERT, la base de datos la generará, y el ORM la recuperará y asignará de vuelta a tu instancia mediante la cláusula `RETURNING`.

```javascript
import { Abono } from './models/abono.js';

async function crearNuevoAbono() {
  try {
    // Al no enviar IDABONO, el trigger/generador de Firebird lo asigna
    const nuevoAbono = await Abono.create({
      IDSCONTRATO: 'PA006753',
      NORECIBO: '022144',
      ABONO: 150500.00,
      IDCOBRADOR: '1013616809',
      USUARIO: 'YENNYANDREA',
      DETALLE: 'Pago de cuota inicial'
    });

    // ¡El ID generado por la BD viene listo en la instancia!
    console.log(`¡Abono creado con éxito! ID asignado por Firebird: ${nuevoAbono.IDABONO}`);
  } catch (error) {
    console.error('Error al insertar abono:', error);
  }
}
```

---

## 4. Lectura y Consultas con Operadores (`Op`)

Puedes buscar registros usando filtros exactos, operadores avanzados (`Op`), ordenamiento y paginación.

```javascript
import { Cliente } from './models/cliente.js';
import { Op } from 'firebird-orm';

async function buscarClientes() {
  // 1. Buscar por Clave Primaria (findByPk)
  const clientePorId = await Cliente.findByPk(15);
  console.log('Cliente encontrado por ID:', clientePorId?.nombre);

  // 2. Buscar uno solo que cumpla una condición (findOne)
  const clienteActivo = await Cliente.findOne({
    where: { estado: '1' }
  });

  // 3. Buscar múltiples registros con operadores complejos (findAll)
  const clientesFiltrados = await Cliente.findAll({
    where: {
      estado: '1',
      [Op.or]: [
        { nombre: { [Op.like]: '%GARCIA%' } },
        { limiteCredito: { [Op.gt]: 500000 } }
      ]
    },
    order: [['nombre', 'ASC']], // Ordenar alfabéticamente
    limit: 10,                   // Paginación: máximo 10 registros
    offset: 0                    // Desde el registro 0
  });

  console.log(`Se encontraron ${clientesFiltrados.length} clientes.`);
}
```

---

## 5. Relaciones y Eager Loading (`JOINs` automáticos)

Define relaciones entre modelos (como contratos y órdenes de servicio) y tráelos en una sola consulta optimizada mediante `include`.

```javascript
import { Contrato, OrdenServicio } from './models/index.js';

// Definir relación 1 a N (Un contrato tiene muchas órdenes de servicio)
Contrato.hasMany(OrdenServicio, { foreignKey: 'NOCONTRATO', sourceKey: 'IDSCONTRATO', as: 'ordenes' });
OrdenServicio.belongsTo(Contrato, { foreignKey: 'NOCONTRATO', targetKey: 'IDSCONTRATO', as: 'contrato' });

async function consultarContratoConOrdenes() {
  // Eager Loading: Trae el contrato junto con sus órdenes asociadas en un solo SQL JOIN
  const contrato = await Contrato.findOne({
    where: { IDSCONTRATO: 'PA006753' },
    include: [{
      model: OrdenServicio,
      as: 'ordenes',
      required: false, // FALSE = LEFT JOIN, TRUE = INNER JOIN
      limit: 5         // Límite opcional de órdenes relacionadas
    }]
  });

  console.log(`Contrato: ${contrato.IDSCONTRATO}`);
  console.log(`Órdenes cargadas: ${contrato.ordenes.length}`);
  if (contrato.ordenes.length > 0) {
    console.log(`Primera orden ID: ${contrato.ordenes[0].IDORDEN}`);
  }
}
```

---

## 6. Actualización de Registros (`UPDATE`)

Modifica uno o varios registros cumpliendo una condición `WHERE`.

```javascript
import { Cliente } from './models/cliente.js';

async function actualizarCliente() {
  try {
    // Actualizar el límite de crédito de los clientes inactivos
    const [filasAfectadas] = await Cliente.update(
      { limiteCredito: 0.0, estado: '0' },
      { 
        where: { id: 15 } 
      }
    );

    console.log(`Se actualizaron ${filasAfectadas} registros correctamente.`);
  } catch (error) {
    console.error('Error al actualizar:', error);
  }
}
```

---

## 7. Eliminación de Registros (`DELETE`)

Borra registros de la base de datos aplicando filtros de seguridad obligatorios.

```javascript
import { Cliente } from './models/cliente.js';

async function eliminarCliente() {
  try {
    const filasBorradas = await Cliente.destroy({
      where: { id: 999 }
    });

    console.log(`Se eliminaron ${filasBorradas} registros.`);
  } catch (error) {
    console.error('Error al eliminar:', error);
  }
}
```

---

## 8. Transacciones ACID (Seguridad Financiera / Operativa)

Para operaciones críticas (como registrar un pago y descontar saldo simultáneamente), utiliza transacciones. Si ocurre cualquier error, se ejecuta un `ROLLBACK` automático.

```javascript
import { Sequelize, Transaction } from 'firebird-orm';
import { Abono } from './models/abono.js';
import { Contrato } from './models/contrato.js';

const sequelize = new Sequelize({ /* config */ });

async function realizarTransaccionSegura() {
  // Iniciar transacción con aislamiento ACID
  const tx = await Transaction.start(sequelize);

  try {
    // 1. Crear el abono dentro de la transacción
    const abono = await Abono.create({
      IDSCONTRATO: 'PA006753',
      ABONO: 500000.0,
      IDCOBRADOR: '001',
      USUARIO: 'ADMIN'
    }, { transaction: tx });

    // 2. Actualizar el saldo del contrato
    await Contrato.update(
      { saldoActual: 1500000.0 },
      { where: { IDSCONTRATO: 'PA006753' }, transaction: tx }
    );

    // Si todo sale bien, confirmamos la transacción
    await tx.commit();
    console.log('¡Transacción completada y confirmada con éxito!');
  } catch (error) {
    // Si algo falla, revertimos todos los cambios
    await tx.rollback();
    console.error('Error en la transacción, se aplicó ROLLBACK:', error.message);
  }
}
```

---

## 9. Procedimientos Almacenados y Consultas Nativas (SPs Legacy)

Para ejecutar procedimientos almacenados heredados de Visual Basic 6.0 (como generación de números de contrato o consultas complejas con parámetros), utiliza `sequelize.query()`.

```javascript
import { Sequelize } from 'firebird-orm';

const sequelize = new Sequelize({ /* config */ });

async function ejecutarProcedimientosLegados() {
  try {
    // 1. Ejecutar procedimiento que genera un número de contrato (ej: P_GEN_IDCONTRATO)
    const resultadoGen = await sequelize.query('SELECT * FROM P_GEN_IDCONTRATO(?)', ['']);
    console.log('Resultado del generador de contratos:', resultadoGen);

    // 2. Ejecutar procedimiento con múltiples parámetros de entrada (ej: PCONSULTASSERVICIOS)
    const servicios = await sequelize.query('SELECT * FROM PCONSULTASSERVICIOS(?, ?)', ['Juan', 0]);
    console.log(`Servicios encontrados: ${servicios.length}`);
  } catch (error) {
    console.error('Error al ejecutar SP:', error);
  }
}
```

## 10. Gestión del Pool de Conexiones y Apagado Seguro

`firebird-orm` utiliza un sistema robusto de **Pool de Conexiones** (basado en `node-firebird`) optimizado para entornos de alta concurrencia. Las conexiones se obtienen del pool automáticamente en cada consulta y se liberan de forma segura (`safeDetach`) al resolverse la promesa, evitando fugas de memoria o agotamiento de conexiones.

### Configuración y Cierre del Pool

Puedes configurar el tamaño máximo del pool y cerrar ordenadamente las conexiones al apagar tu servidor Node.js (por ejemplo, en un evento de cierre graceful):

```javascript
import { Sequelize } from 'firebird-orm';

const sequelize = new Sequelize({
  host: 'localhost',
  port: 3050,
  database: '/ruta/a/tu/base/de_datos.fdb',
  user: 'SYSDBA',
  password: 'masterkey',
  pool: {
    max: 10 // Máximo de conexiones simultáneas en el pool (por defecto: 10)
  }
});

async function iniciarServidor() {
  await sequelize.init();
  console.log('Servidor iniciado y conectado a Firebird.');
}

// Cierre ordenado (Graceful Shutdown) al apagar la aplicación
async function apagarServidor() {
  try {
    await sequelize.close();
    console.log('Pool de conexiones cerrado correctamente. Aplicación finalizada.');
  } catch (error) {
    console.error('Error al cerrar el pool:', error);
  }
}

// Escuchar señales de apagado del sistema operativo (SIGINT / SIGTERM)
process.on('SIGINT', async () => {
  await apagarServidor();
  process.exit(0);
});
```

---
> **¿Dudas o soporte adicional?** Consulta los demás archivos de la carpeta `docs/` o contacta al equipo de desarrollo en **PISCO COMPANY TICS**.
