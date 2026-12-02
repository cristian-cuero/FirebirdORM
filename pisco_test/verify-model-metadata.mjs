import fs from 'node:fs';
import { Sequelize } from '../src/index.js';
import { defineCrmModels } from './crm-models.js';

function loadLocalEnv(filePath) {
  const contents = fs.readFileSync(filePath, 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

console.log('='.repeat(60));
console.log('NIVEL 1: Validación de Conexión y Metadatos');
console.log('='.repeat(60));
console.log();

// Cargar configuración
const envPath = new URL('../.env.local', import.meta.url);
try {
  loadLocalEnv(envPath);
} catch (err) {
  console.error('❌ No se pudo cargar .env.local:', err.message);
  process.exit(2);
}

const database = process.env.DB_DATABASE || process.env.DB_NAME;
const config = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
};

const missingConfig = Object.entries(config)
  .filter(([key, value]) => key !== 'port' && !value)
  .map(([key]) => key);
if (missingConfig.length) {
  console.error(`❌ Faltan variables: ${missingConfig.join(', ')}`);
  process.exit(2);
}

console.log('📋 Configuración:');
console.log(`   Host: ${config.host}:${config.port}`);
console.log(`   Base de datos: ${config.database}`);
console.log(`   Usuario: ${config.user}`);
console.log();

const sequelize = new Sequelize(config);
const models = defineCrmModels(sequelize);

const expected = {
  Fallecido: 152,
  OrdenServicio: 73,
  Abono: 50,
  Prestacion: 37,
};

try {
  // 1. Validar modelos en memoria (sin conexión)
  console.log('✓ Paso 1/4: Validando estructura de modelos en memoria...');
  for (const [name, model] of Object.entries(models)) {
    const actual = Object.keys(model.attributes).length;
    if (actual !== expected[name]) {
      throw new Error(`${name}: esperaba ${expected[name]} columnas, encontré ${actual}`);
    }
    console.log(`   ✓ ${name}: ${actual} columnas`);
  }
  console.log();

  // 2. Conectar a Firebird
  console.log('✓ Paso 2/4: Conectando a Firebird...');
  await sequelize.init();
  console.log(`   ✓ Conexión exitosa`);
  console.log(`   ✓ Versión Firebird: ${sequelize.version}`);
  console.log();

  // 3. Validar pool de conexiones
  console.log('✓ Paso 3/4: Validando pool de conexiones...');
  const poolConfig = sequelize.connectionManager.config;
  console.log(`   ✓ Pool min: ${poolConfig.min}`);
  console.log(`   ✓ Pool max: ${poolConfig.max}`);
  console.log(`   ✓ Cache statements: ${poolConfig.cacheStatements}`);
  console.log(`   ✓ Cache size: ${poolConfig.maxCacheSize}`);
  console.log();

  // 4. Validar que las tablas existen (sin leer datos)
  console.log('✓ Paso 4/4: Validando existencia de tablas...');
  const expectedTables = ['TBLFALLECIDO', 'TBLORDENSERVICIO', 'TBLABONOS', 'TBLPRESTACION', 'TBLEMPLEADOS'];

  // Usar una sola query para validar todas las tablas (más eficiente)
  const tableList = expectedTables.map(t => `'${t}'`).join(', ');
  const sql = `
    SELECT RDB$RELATION_NAME
    FROM RDB$RELATIONS
    WHERE RDB$RELATION_NAME IN (${tableList})
      AND RDB$SYSTEM_FLAG = 0
  `;
  const result = await sequelize.query(sql);

  const foundTables = new Set(result.map(row => row.RDB$RELATION_NAME?.trim()));

  for (const tableName of expectedTables) {
    if (!foundTables.has(tableName)) {
      throw new Error(`Tabla ${tableName} no existe en la base de datos`);
    }
    console.log(`   ✓ ${tableName} existe`);
  }
  console.log();

  console.log('='.repeat(60));
  console.log('✅ NIVEL 1 COMPLETADO - Conexión y metadatos validados');
  console.log('='.repeat(60));
  console.log();
  console.log('📊 Resumen:');
  console.log(`   • Modelos definidos: ${Object.keys(models).length}`);
  console.log(`   • Columnas totales: ${Object.values(expected).reduce((a, b) => a + b, 0)}`);
  console.log(`   • Tablas verificadas: ${expectedTables.length}`);
  console.log(`   • Pool disponible: ${poolConfig.max} conexiones`);
  console.log();
  console.log('✓ El ORM está listo para operaciones de lectura.');
  console.log();

} catch (error) {
  console.error();
  console.error('❌ ERROR EN VALIDACIÓN:');
  console.error('   ', error.message);
  if (error.stack && process.env.DEBUG) {
    console.error();
    console.error('Stack trace:');
    console.error(error.stack);
  }
  process.exit(1);
} finally {
  if (sequelize.connectionManager) {
    await sequelize.close();
    console.log('✓ Conexión cerrada correctamente.');
  }
}
