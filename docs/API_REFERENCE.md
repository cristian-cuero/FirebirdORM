# Referencia de API de FirebirdORM

Esta guía explica los conceptos y métodos principales de FirebirdORM. Está escrita para desarrolladores que conocen JavaScript, pero que pueden no haber utilizado antes este ORM.

> **Importante:** FirebirdORM 0.1.1 ofrece una API inspirada en Sequelize, pero no es una implementación idéntica. Comprueba las funciones dependientes del servidor en la versión de Firebird que utiliza tu aplicación.

## Contenido

1. [Conceptos básicos](#1-conceptos-básicos)
2. [Conexión](#2-conexión)
3. [Definir un modelo](#3-definir-un-modelo)
4. [Claves primarias manuales y autogeneradas](#4-claves-primarias-manuales-y-autogeneradas)
5. [Tipos de datos](#5-tipos-de-datos)
6. [Consultas](#6-consultas)
7. [Insertar, actualizar y eliminar](#7-insertar-actualizar-y-eliminar)
8. [SQL nativo](#8-sql-nativo)
9. [Transacciones](#9-transacciones)
10. [Relaciones](#10-relaciones)
11. [Validaciones y hooks](#11-validaciones-y-hooks)
12. [Buenas prácticas para bases heredadas](#12-buenas-prácticas-para-bases-heredadas)

## 1. Conceptos básicos

- **Base de datos:** contiene tablas, columnas, índices, triggers y procedimientos almacenados de Firebird.
- **Modelo:** clase JavaScript que representa una tabla.
- **Atributo:** propiedad declarada en un modelo que representa una columna.
- **Instancia:** objeto que representa una fila concreta.
- **Consulta:** operación que lee o modifica datos.
- **Asociación:** relación entre dos modelos, por ejemplo un contrato y sus órdenes.

El ORM traduce operaciones sobre modelos a sentencias SQL de Firebird. No crea ni modifica automáticamente una tabla existente solo por definir un modelo.

## 2. Conexión

### 2.1 Crear la instancia

En un proyecto que ya tenga instalado el paquete:

```javascript
import { Sequelize } from '@cristian_cuero/firebird-orm';

const sequelize = new Sequelize({
  host: 'localhost',
  port: 3050,
  database: '/ruta/servidor/empresa.fdb',
  user: 'SYSDBA',
  password: process.env.FIREBIRD_PASSWORD
});
```

La ruta de `database` debe ser accesible para el servidor Firebird. No tiene por qué ser una ruta del computador donde corre Node.js.

### 2.2 Inicializar

```javascript
await sequelize.init();
console.log('Versión Firebird:', sequelize.version);
```

Llama a `init()` antes de ejecutar consultas. La inicialización prepara la conexión y detecta información del servidor.

### 2.3 Cerrar

```javascript
await sequelize.close();
```

Cierra el pool cuando la aplicación termina. En un servidor web normalmente se hace durante el apagado controlado del proceso, no después de cada consulta.

### 2.4 Opciones de conexión

| Opción | Descripción |
|---|---|
| `host` | Dirección o nombre del servidor Firebird. |
| `port` | Puerto TCP del servicio Firebird; normalmente 3050. |
| `database` | Ruta de la base de datos vista desde el servidor. |
| `user` | Usuario de Firebird. |
| `password` | Contraseña. |
| `encoding` | Charset de conexión que recibe `node-firebird`. Por defecto es `UTF-8`; para bases heredadas con `CHARACTER SET NONE`, configura `NONE`. También admite otros charsets soportados por `node-firebird`, como `WIN1252` o `ISO8859_1`. |
| `pool` | Configuración del conjunto de conexiones. |
| `logging` | Configuración de registro SQL, según el soporte de la versión instalada. |

**Codificación:** `encoding` configura el charset del cliente Firebird, no modifica el charset ni los datos de la base. Su valor predeterminado es `UTF-8`. Si la base y sus columnas usan `CHARACTER SET NONE`, configura `encoding: 'NONE'` para evitar que el driver intente interpretar esos bytes como UTF-8:

```javascript
const sequelize = new Sequelize({
  host: 'localhost',
  port: 3050,
  database: '/ruta/servidor/empresa.fdb',
  user: 'SYSDBA',
  password: process.env.FIREBIRD_PASSWORD,
  encoding: 'NONE'
});
```

En ese modo, `node-firebird` trata los datos como bytes de un solo byte; esto es adecuado para datos heredados compatibles con Latin-1/Windows-1252 en el rango de caracteres usado. `NONE` no permite deducir cuál era la codificación histórica real: si hay caracteres fuera de ese rango, confirma primero cómo fueron escritos. Para bases UTF8 conserva `UTF-8`; para bases WIN1252 usa `WIN1252`.

No guardes contraseñas en el repositorio. Usa variables de entorno o un gestor de secretos.

## 3. Definir un modelo

La función `define()` registra un modelo en la instancia de Sequelize.

```javascript
import { DataTypes } from '@cristian_cuero/firebird-orm';

const Cliente = sequelize.define('Cliente', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    field: 'IDCLIENTE'
  },
  nombre: {
    type: DataTypes.STRING(80),
    allowNull: false,
    field: 'NOMBRE'
  },
  telefono: {
    type: DataTypes.STRING(20),
    field: 'TELEFONO'
  }
}, {
  tableName: 'TBLCLIENTES',
  timestamps: false
});
```

En este ejemplo:

- `Cliente` es el nombre del modelo en JavaScript.
- `TBLCLIENTES` es la tabla física de Firebird.
- `id`, `nombre` y `telefono` son los atributos JavaScript.
- `field` especifica el nombre exacto de cada columna física.
- `allowNull: false` indica que el atributo no debe recibir un valor nulo.
- `timestamps: false` indica que la tabla no utiliza columnas automáticas de fecha de creación o actualización.

### 3.1 Opciones de atributo utilizadas habitualmente

| Opción | Significado |
|---|---|
| `type` | Tipo de dato del atributo. |
| `field` | Nombre físico de la columna en Firebird. |
| `primaryKey` | Indica que el atributo forma parte de la clave primaria. |
| `autoGenerated` | Indica que la PK se genera al omitirla del INSERT, según el mecanismo soportado. |
| `allowNull` | Controla si el atributo acepta `null`. |
| `defaultValue` | Valor por defecto definido para el atributo. |
| `unique` | Indica una restricción de unicidad cuando se utiliza en operaciones de definición de esquema. |

No todas las opciones de definición de esquema se aplican automáticamente a una tabla que ya existe. El modelo describe la tabla; no modifica su DDL por sí solo.

### 3.2 Opciones del modelo

| Opción | Uso |
|---|---|
| `tableName` | Nombre físico exacto de la tabla. |
| `timestamps` | Desactiva o activa la gestión de campos de tiempo del modelo. Para tablas heredadas sin esos campos, utiliza `false`. |

Si el esquema de la base de datos ya existe, define el modelo para que coincida con él. No cambies nombres o tipos solo para que se vean más bonitos en JavaScript.

## 4. Claves primarias manuales y autogeneradas

Este concepto es fundamental. `primaryKey` y `autoGenerated` no significan lo mismo.

### 4.1 Clave primaria manual

Utiliza `primaryKey: true` cuando tu aplicación proporciona el valor que se insertará.

```javascript
const Contrato = sequelize.define('Contrato', {
  idContrato: {
    type: DataTypes.STRING(15),
    primaryKey: true,
    field: 'IDSCONTRATO'
  },
  contratista: {
    type: DataTypes.STRING(60),
    field: 'CONTRATISTA'
  }
}, {
  tableName: 'TBLFALLECIDO',
  timestamps: false
});

await Contrato.create({
  idContrato: 'PA000123',
  contratista: 'Empresa de ejemplo'
});
```

El ORM incluye el identificador proporcionado en el INSERT. Esto aplica aunque el valor se haya calculado previamente usando un procedimiento almacenado o consultando un generador.

### 4.2 Clave primaria autogenerada por la base de datos

Utiliza `autoGenerated: true` cuando se cumplen estas condiciones:

1. La columna es la clave primaria.
2. La base de datos puede generar su valor cuando el INSERT no incluye esa columna.
3. El mecanismo de INSERT utilizado por el ORM puede recuperar el valor generado en el servidor.

```javascript
const Abono = sequelize.define('Abono', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoGenerated: true,
    field: 'IDABONO'
  },
  importe: {
    type: DataTypes.DECIMAL(18, 2),
    field: 'ABONO'
  }
}, {
  tableName: 'TBLABONOS',
  timestamps: false
});

// No se proporciona id.
const creado = await Abono.create({
  importe: 125000
});

// Si Firebird devuelve la PK mediante el mecanismo soportado,
// el atributo id de la instancia contiene el valor retornado.
console.log(creado.id);
```

En este escenario el ORM omite la PK del INSERT. Firebird debe tener configurado el trigger, identity o mecanismo correspondiente. La recuperación del identificador depende del soporte de la sentencia y de la versión del servidor.

### 4.3 Caso especial: procedimiento almacenado que entrega el identificador

Supongamos que la base de datos tiene un procedimiento que genera el consecutivo del contrato y la aplicación agrega un prefijo:

```javascript
// La forma exacta de leer el resultado depende de las columnas
// que devuelva el procedimiento almacenado.
const filas = await sequelize.queryRaw(
  'SELECT * FROM P_GEN_IDCONTRATO(?)',
  { replacements: [''] }
);

const consecutivo = filas[0].IDGENERADO;
const idContrato = `PA${consecutivo}`;

await Contrato.create({
  idContrato,
  contratista: 'Empresa de ejemplo'
});
```

La PK sigue siendo manual para el ORM porque el identificador completo se entrega al INSERT. No declares `autoGenerated: true` solo porque el consecutivo provenga de Firebird.

### 4.4 Tabla de decisión

| Situación real | Configuración |
|---|---|
| La aplicación calcula o recibe la PK y la envía al INSERT. | `primaryKey: true` |
| Un procedimiento se ejecuta antes y la aplicación pasa el resultado al INSERT. | `primaryKey: true` |
| Un trigger genera la PK cuando la columna se omite del INSERT. | `primaryKey: true, autoGenerated: true` |
| Una columna identity genera la PK al omitirla del INSERT y el ORM puede recuperar el valor. | `primaryKey: true, autoGenerated: true` |

No confundas una secuencia o generador que se consulta previamente con una columna que se genera automáticamente durante el INSERT.

## 5. Tipos de datos

Utiliza los tipos disponibles en `DataTypes` y hazlos coincidir con el DDL real de Firebird.

| Tipo del ORM | Uso habitual |
|---|---|
| `DataTypes.STRING(n)` | Texto de longitud variable. |
| `DataTypes.CHAR(n)` | Texto de longitud fija. |
| `DataTypes.TEXT` | Texto largo. |
| `DataTypes.INTEGER` | Entero de 32 bits. |
| `DataTypes.SMALLINT` | Entero pequeño. |
| `DataTypes.BIGINT` | Entero grande. |
| `DataTypes.FLOAT` | Número aproximado de precisión simple. |
| `DataTypes.DOUBLE` | Número aproximado de doble precisión. |
| `DataTypes.DECIMAL(p, s)` | Número decimal con precisión y escala definidas. |
| `DataTypes.NUMERIC(p, s)` | Número numérico con precisión y escala definidas. |
| `DataTypes.DATE` | Fecha. |
| `DataTypes.TIME` | Hora. |
| `DataTypes.DATEONLY` | Fecha sin componente de hora, según el mapeo del ORM. |
| `DataTypes.TIMESTAMP` | Fecha y hora. |
| `DataTypes.BOOLEAN` | Booleano, sujeto a la versión de Firebird. |
| `DataTypes.BLOB` | Datos grandes, texto o binarios según configuración. |

### 5.1 NUMERIC y DECIMAL: precisión

El driver `node-firebird` puede entregar valores numéricos como `Number` de JavaScript. `Number` utiliza punto flotante binario y no representa exactamente todos los decimales ni todos los enteros grandes.

Para importes cotidianos puede ser suficiente según las reglas de negocio y el rango de valores. Para valores financieros extremos o que requieran precisión decimal exacta, no conviertas ciegamente a `Number`. Valida la estrategia de lectura y escritura con datos representativos y, si es necesario, utiliza conversiones SQL explícitas a texto o parámetros tipados.

No se debe afirmar que todos los `DECIMAL`/`NUMERIC` se reciben como cadenas exactas sin comprobar el comportamiento real del driver y la versión utilizada.

## 6. Consultas

### 6.1 findAll

Obtiene las filas que cumplen las condiciones:

```javascript
const clientes = await Cliente.findAll({
  where: { activo: 1 },
  order: [['nombre', 'ASC']],
  limit: 20,
  offset: 0
});
```

### 6.2 findOne

Devuelve el primer registro que coincide o `null`:

```javascript
const cliente = await Cliente.findOne({
  where: { nombre: 'María' }
});
```

### 6.3 findByPk

Busca por clave primaria:

```javascript
const cliente = await Cliente.findByPk(25);
```

### 6.4 count

Cuenta los registros que coinciden:

```javascript
const total = await Cliente.count({
  where: { activo: 1 }
});
```

### 6.5 Operadores

Importa `Op` desde el paquete:

```javascript
import { Op } from '@cristian_cuero/firebird-orm';

const filas = await Cliente.findAll({
  where: {
    activo: 1,
    edad: { [Op.gte]: 18 },
    nombre: { [Op.like]: 'A%' }
  }
});
```

Los operadores disponibles se encuentran en el módulo de operadores del proyecto. Algunos operadores SQL pueden depender de la versión de Firebird; confirma su soporte antes de usarlos. Ejemplos habituales:

| Operador | Significado |
|---|---|
| `Op.eq` | Igual. |
| `Op.ne` | Distinto. |
| `Op.gt` | Mayor que. |
| `Op.gte` | Mayor o igual que. |
| `Op.lt` | Menor que. |
| `Op.lte` | Menor o igual que. |
| `Op.like` | Coincidencia LIKE. |
| `Op.in` | Pertenece a una lista. |
| `Op.notIn` | No pertenece a una lista. |
| `Op.between` | Dentro de un rango. |
| `Op.and` | Condiciones AND. |
| `Op.or` | Condiciones OR. |

No asumas que los operadores no enumerados aquí están implementados.

## 7. Insertar, actualizar y eliminar

### 7.1 create

```javascript
const nuevo = await Cliente.create({
  nombre: 'Ana',
  activo: 1
});
```

Devuelve una instancia del modelo. Si la PK es autogenerada, el resultado depende de que el servidor y el mecanismo de INSERT permitan recuperar el valor.

### 7.2 update

```javascript
const resultado = await Cliente.update(
  { activo: 0 },
  { where: { id: 25 } }
);
```

Incluye siempre un `where` cuando quieras modificar registros concretos. Antes de ejecutar una actualización masiva, confirma cuántas filas puede afectar.

### 7.3 destroy

```javascript
const eliminados = await Cliente.destroy({
  where: { id: 25 }
});
```

DELETE es destructivo. Ejecuta primero una consulta SELECT con el mismo filtro y utiliza una base de pruebas mientras desarrollas.

### 7.4 save

Una instancia puede guardarse después de modificar sus atributos:

```javascript
const cliente = await Cliente.findByPk(25);

if (cliente) {
  cliente.nombre = 'Nombre actualizado';
  await cliente.save();
}
```

Comprueba el comportamiento de los campos modificados y de la PK con las pruebas de la versión concreta que estés utilizando.

## 8. SQL nativo

El ORM no pretende sustituir SQL. Para consultas complejas, reportes o procedimientos almacenados utiliza `queryRaw()`.

### 8.1 SELECT parametrizado

```javascript
const filas = await sequelize.queryRaw(
  'SELECT IDCLIENTE, NOMBRE FROM TBLCLIENTES WHERE ACTIVO = ?',
  { replacements: [1] }
);
```

Cada `?` corresponde a un valor del array `replacements`, en el mismo orden.

### 8.2 Procedimiento seleccionable

```javascript
const resultado = await sequelize.queryRaw(
  'SELECT * FROM P_CONSULTAR_CLIENTES(?)',
  { replacements: ['ACTIVO'] }
);
```

### 8.3 Procedimiento ejecutable

```javascript
await sequelize.queryRaw(
  'EXECUTE PROCEDURE P_ACTUALIZAR_CLIENTE(?, ?)',
  { replacements: [25, 'Nuevo nombre'] }
);
```

La sintaxis depende de si el procedimiento devuelve filas o ejecuta una acción.

### 8.4 Seguridad

No concatenes valores recibidos del usuario:

```javascript
// Incorrecto: vulnerable a inyección SQL.
const sql = "SELECT * FROM TBLCLIENTES WHERE NOMBRE = '" + nombre + "'";
```

Utiliza parámetros:

```javascript
const filas = await sequelize.queryRaw(
  'SELECT * FROM TBLCLIENTES WHERE NOMBRE = ?',
  { replacements: [nombre] }
);
```

Los parámetros representan valores, no nombres de tabla o columna. Para identificadores dinámicos, utiliza una lista permitida y las utilidades de escape de identificadores que estén exportadas por la versión instalada.

## 9. Transacciones

Una transacción permite que varias operaciones se confirmen juntas o se reviertan juntas.

```javascript
import { Transaction } from '@cristian_cuero/firebird-orm';

const tx = await Transaction.start(sequelize);

try {
  await Cliente.create(
    { nombre: 'Cliente temporal', activo: 1 },
    { transaction: tx }
  );

  await sequelize.queryRaw(
    'UPDATE TBLRESUMEN SET TOTAL = TOTAL + ? WHERE ID = ?',
    { replacements: [1, 1], transaction: tx }
  );

  await tx.commit();
} catch (error) {
  await tx.rollback();
  throw error;
}
```

Es imprescindible pasar `{ transaction: tx }` a cada operación que deba formar parte de la misma unidad de trabajo. Una consulta que no recibe la transacción puede ejecutarse fuera de ella.

Consulta [TRANSACTIONS.md](TRANSACTIONS.md) para más detalles.

## 10. Relaciones

Las asociaciones describen cómo se relacionan los modelos. Deben definirse después de crear los modelos.

Ejemplo de un contrato que tiene varias órdenes:

```javascript
Contrato.hasMany(OrdenServicio, {
  foreignKey: 'NOCONTRATO',
  sourceKey: 'IDSCONTRATO',
  as: 'ordenes'
});

OrdenServicio.belongsTo(Contrato, {
  foreignKey: 'NOCONTRATO',
  targetKey: 'IDSCONTRATO',
  as: 'contrato'
});
```

Consulta con asociación:

```javascript
const contrato = await Contrato.findOne({
  where: { IDSCONTRATO: 'PA000123' },
  include: [{
    model: OrdenServicio,
    as: 'ordenes',
    required: false
  }]
});
```

Con `required: false` se solicita una relación opcional (LEFT JOIN en el patrón de consulta). Revisa los ejemplos de asociaciones y valida la forma de los resultados en tu modelo.

No asumas que todas las operaciones de asociaciones avanzadas de Sequelize están implementadas.

## 11. Validaciones y hooks

Las validaciones permiten comprobar datos antes de enviarlos a Firebird. Por ejemplo:

```javascript
const Persona = sequelize.define('Persona', {
  nombre: {
    type: DataTypes.STRING(80),
    allowNull: false
  }
}, {
  tableName: 'TBLPERSONAS',
  timestamps: false
});
```

Los hooks permiten ejecutar lógica alrededor de ciertas operaciones del modelo. Su disponibilidad y argumentos deben revisarse en el código de la versión instalada; no los uses como sustituto de restricciones y reglas que deban garantizarse en la base de datos.

## 12. Buenas prácticas para bases heredadas

1. Empieza mapeando las tablas existentes; no cambies el esquema como primer paso.
2. Usa `tableName` para el nombre físico y `field` para las columnas que tengan otro nombre.
3. Desactiva `timestamps` si la tabla no tiene esos campos.
4. Declara cada PK según el comportamiento real del INSERT: manual o autogenerada.
5. Conserva procedimientos almacenados que contienen lógica de negocio importante hasta que exista una migración validada.
6. Usa SQL parametrizado para reportes y operaciones específicas.
7. Prueba CRUD y transacciones en una copia de la base de datos.
8. Valida la compatibilidad en la versión de Firebird que realmente utiliza tu aplicación.
9. Mide consultas con datos y condiciones representativas; no atribuyas automáticamente toda latencia al ORM.

---

Para ejemplos completos consulta [EXAMPLES.md](EXAMPLES.md). Para conocer el estado y las limitaciones documentadas consulta [SESSION_STATE.md](SESSION_STATE.md).
