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
console.log('NIVEL 3: Eager Loading con Esquema Real (Riesgo Bajo)');
console.log('='.repeat(60));
console.log();

const envPath = new URL('../.env.local', import.meta.url);
loadLocalEnv(envPath);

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

const sequelize = new Sequelize(config);
const report = { mode: 'eager-loading', timestamp: new Date().toISOString() };

try {
  await sequelize.init();
  console.log(`✓ Conectado a Firebird ${sequelize.version}`);
  console.log();

  // Usar modelos y relaciones ya definidas en crm-models.js
  console.log('✓ Paso 1/5: Cargando modelos y relaciones desde crm-models.js...');
  const models = defineCrmModels(sequelize);
  console.log('   ✓ Modelos cargados: Fallecido, OrdenServicio, Abono, Prestacion');
  console.log();

  // Paso 2: HasMany - Cargar contrato con sus órdenes
  console.log('✓ Paso 2/5: HasMany - Cargando contrato con órdenes (JOIN)...');
  const hasManyStart = Date.now();

  const contratoConOrdenes = await models.Fallecido.findOne({
    where: { IDSCONTRATO: 'PA006753' },
    include: [{
      model: models.OrdenServicio,
      as: 'ordenesServicio',
      attributes: ['IDORDEN', 'NOCONTRATO', 'IDSERVICIO'],
      limit: 10,
      required: false
    }],
    attributes: ['IDSCONTRATO', 'NOMBRE', 'APELLIDOS', 'SFECHA']
  });

  const hasManyTime = Date.now() - hasManyStart;

  if (!contratoConOrdenes) {
    throw new Error('Contrato PA006753 no encontrado');
  }

  report.hasMany = {
    contract: contratoConOrdenes.IDSCONTRATO,
    name: `${contratoConOrdenes.NOMBRE || ''} ${contratoConOrdenes.APELLIDOS || ''}`.trim(),
    orderCount: contratoConOrdenes.ordenesServicio?.length || 0,
    time: hasManyTime,
  };

  console.log(`   ✓ Contrato: ${contratoConOrdenes.IDSCONTRATO}`);
  console.log(`   ✓ Nombre: ${report.hasMany.name || '[sin nombre]'}`);
  console.log(`   ✓ Órdenes cargadas: ${report.hasMany.orderCount}`);
  if (contratoConOrdenes.ordenesServicio && contratoConOrdenes.ordenesServicio.length > 0) {
    console.log(`   ✓ Primera orden ID: ${contratoConOrdenes.ordenesServicio[0].IDORDEN}`);
  }
  console.log(`   ⏱️  Tiempo: ${hasManyTime}ms`);
  console.log();

  // Paso 3: BelongsTo - Cargar orden con su contrato
  console.log('✓ Paso 3/5: BelongsTo - Cargando orden con contrato (JOIN inverso)...');
  const belongsToStart = Date.now();

  const ordenConContrato = await models.OrdenServicio.findOne({
    where: { NOCONTRATO: 'PA006753' },
    include: [{
      model: models.Fallecido,
      as: 'fallecido',
      attributes: ['IDSCONTRATO', 'NOMBRE', 'APELLIDOS']
    }],
    attributes: ['IDORDEN', 'NOCONTRATO', 'IDSERVICIO'],
    limit: 1
  });

  const belongsToTime = Date.now() - belongsToStart;

  if (!ordenConContrato) {
    throw new Error('No se encontraron órdenes para contrato PA006753');
  }

  report.belongsTo = {
    orderId: ordenConContrato.IDORDEN,
    contract: ordenConContrato.fallecido?.IDSCONTRATO,
    name: `${ordenConContrato.fallecido?.NOMBRE || ''} ${ordenConContrato.fallecido?.APELLIDOS || ''}`.trim(),
    time: belongsToTime,
  };

  console.log(`   ✓ Orden ID: ${ordenConContrato.IDORDEN}`);
  console.log(`   ✓ Contrato relacionado: ${report.belongsTo.contract}`);
  console.log(`   ✓ Nombre: ${report.belongsTo.name || '[sin nombre]'}`);
  console.log(`   ⏱️  Tiempo: ${belongsToTime}ms`);
  console.log();

  // Paso 4: HasOne y HasMany independientes
  console.log('✓ Paso 4/5: Validando Abonos y Prestaciones (HasMany / HasOne)...');
  const relationsStart = Date.now();

  const [contratoAbonos, contratoPrestacion] = await Promise.all([
    models.Fallecido.findOne({
      where: { IDSCONTRATO: 'PA006753' },
      include: [{
        model: models.Abono,
        as: 'abonos',
        attributes: ['IDABONO', 'ABONO'],
        limit: 5,
        required: false
      }],
      attributes: ['IDSCONTRATO']
    }),
    models.Fallecido.findOne({
      where: { IDSCONTRATO: 'PA006753' },
      include: [{
        model: models.Prestacion,
        as: 'prestacion',
        attributes: ['IDPRESTACION', 'VALORSERVICIO'],
        required: false
      }],
      attributes: ['IDSCONTRATO']
    })
  ]);

  const relationsTime = Date.now() - relationsStart;

  report.relations = {
    abonosCount: contratoAbonos?.abonos?.length || 0,
    hasPrestacion: !!contratoPrestacion?.prestacion,
    time: relationsTime
  };

  console.log(`   ✓ Abonos cargados: ${report.relations.abonosCount}`);
  console.log(`   ✓ Prestación asociada: ${report.relations.hasPrestacion ? 'SÍ' : 'NO'}`);
  console.log(`   ⏱️  Tiempo: ${relationsTime}ms`);
  console.log();

  // Paso 5: Performance con volumen (20 contratos con órdenes)
  console.log('✓ Paso 5/5: Performance con volumen - 20 contratos con órdenes...');
  const volumeStart = Date.now();

  const contratosPaginados = await models.Fallecido.findAll({
    include: [{
      model: models.OrdenServicio,
      as: 'ordenesServicio',
      attributes: ['IDORDEN'],
      limit: 3,
      required: false
    }],
    attributes: ['IDSCONTRATO'],
    limit: 20,
    order: [['IDSCONTRATO', 'ASC']]
  });

  const volumeTime = Date.now() - volumeStart;
  const totalOrdenesCargadas = contratosPaginados.reduce((sum, c) => sum + (c.ordenesServicio?.length || 0), 0);

  report.volume = {
    contractsLoaded: contratosPaginados.length,
    totalOrdersLoaded: totalOrdenesCargadas,
    avgOrdersPerContract: (totalOrdenesCargadas / contratosPaginados.length).toFixed(2),
    time: volumeTime,
    avgTimePerContract: (volumeTime / contratosPaginados.length).toFixed(2)
  };

  console.log(`   ✓ Contratos cargados: ${report.volume.contractsLoaded}`);
  console.log(`   ✓ Total órdenes: ${report.volume.totalOrdersLoaded}`);
  console.log(`   ✓ Promedio órdenes/contrato: ${report.volume.avgOrdersPerContract}`);
  console.log(`   ⏱️  Tiempo total: ${volumeTime}ms`);
  console.log(`   ⏱️  Tiempo/contrato: ${report.volume.avgTimePerContract}ms`);
  console.log();

  // Resumen final
  console.log('='.repeat(60));
  console.log('✅ NIVEL 3 COMPLETADO - Eager Loading con Esquema Real');
  console.log('='.repeat(60));
  console.log();
  console.log('📊 Resumen de Performance:');
  console.log(`   • HasMany (ordenesServicio): ${hasManyTime}ms`);
  console.log(`   • BelongsTo (fallecido): ${belongsToTime}ms`);
  console.log(`   • Abonos / Prestación: ${relationsTime}ms`);
  console.log(`   • Volumen (20 contratos): ${volumeTime}ms`);
  console.log();
  console.log('✓ JOINs con esquema real validados exitosamente.');
  console.log();

  const reportPath = new URL('./nivel3-report.json', import.meta.url);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`📄 Reporte guardado en: nivel3-report.json`);
  console.log();

} catch (error) {
  console.error();
  console.error('❌ ERROR EN NIVEL 3:');
  console.error('   ', error.message);
  if (error.stack && process.env.DEBUG) {
    console.error();
    console.error('Stack trace:');
    console.error(error.stack);
  }
  process.exit(1);
} finally {
  await sequelize.close();
  console.log('✓ Conexión cerrada correctamente.');
}
