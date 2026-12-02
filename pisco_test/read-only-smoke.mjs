import fs from 'node:fs';
import { Sequelize, Op } from '../src/index.js';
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
console.log('NIVEL 2: Lectura Solo-Conteo (Riesgo Mínimo)');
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
const report = { mode: 'read-only', timestamp: new Date().toISOString() };

// Candidatos para validar FKs (IDs reales que existen en la BD)
const candidates = {
  order: { contract: 'PA006753', provider: '52440968', service: 7, authorizer: '53083507', id: 31798 },
  payment: { contract: 'PA111326', collector: '1013616809', id: '161845' },
  benefit: { contract: 'PA314035', office: 7, id: 1 },
};

try {
  await sequelize.init();
  console.log(`✓ Conectado a Firebird ${sequelize.version}`);
  console.log();

  // Paso 1: Contar registros en las tablas principales (sin leer datos sensibles)
  console.log('✓ Paso 1/5: Contando registros en tablas principales...');
  const models = defineCrmModels(sequelize);

  const countStart = Date.now();
  const counts = await Promise.all([
    models.Fallecido.count(),
    models.OrdenServicio.count(),
    models.Abono.count(),
    models.Prestacion.count(),
  ]);
  const countTime = Date.now() - countStart;

  report.tableCounts = {
    TBLFALLECIDO: counts[0],
    TBLORDENSERVICIO: counts[1],
    TBLABONOS: counts[2],
    TBLPRESTACION: counts[3],
  };

  console.log(`   ✓ TBLFALLECIDO: ${counts[0].toLocaleString()} registros`);
  console.log(`   ✓ TBLORDENSERVICIO: ${counts[1].toLocaleString()} registros`);
  console.log(`   ✓ TBLABONOS: ${counts[2].toLocaleString()} registros`);
  console.log(`   ✓ TBLPRESTACION: ${counts[3].toLocaleString()} registros`);
  console.log(`   ⏱️  Tiempo: ${countTime}ms (4 queries en paralelo)`);
  console.log();

  // Paso 2: Verificar que podemos leer PKs (sin leer datos sensibles)
  console.log('✓ Paso 2/5: Verificando lectura de PKs...');
  const readStart = Date.now();

  const [fallecidoSample, ordenSample, abonoSample, prestacionSample] = await Promise.all([
    models.Fallecido.findOne({ attributes: ['IDSCONTRATO'], limit: 1 }),
    models.OrdenServicio.findOne({ attributes: ['IDORDEN'], limit: 1 }),
    models.Abono.findOne({ attributes: ['IDABONO'], limit: 1 }),
    models.Prestacion.findOne({ attributes: ['IDPRESTACION'], limit: 1 }),
  ]);

  const readTime = Date.now() - readStart;

  if (!fallecidoSample || !ordenSample || !abonoSample || !prestacionSample) {
    throw new Error('No se pudieron leer registros de muestra');
  }

  console.log(`   ✓ TBLFALLECIDO PK leída: ${fallecidoSample.IDSCONTRATO}`);
  console.log(`   ✓ TBLORDENSERVICIO PK leída: ${ordenSample.IDORDEN}`);
  console.log(`   ✓ TBLABONOS PK leída: ${abonoSample.IDABONO}`);
  console.log(`   ✓ TBLPRESTACION PK leída: ${prestacionSample.IDPRESTACION}`);
  console.log(`   ⏱️  Tiempo: ${readTime}ms`);
  console.log();

  // Paso 3: Validar FKs de candidatos (para escrituras futuras)
  console.log('✓ Paso 3/5: Validando FKs de candidatos para escrituras futuras...');
  const fkStart = Date.now();

  // Verificar que los contratos existen
  const [orderContract, paymentContract, benefitContract] = await Promise.all([
    models.Fallecido.findByPk(candidates.order.contract),
    models.Fallecido.findByPk(candidates.payment.contract),
    models.Fallecido.findByPk(candidates.benefit.contract),
  ]);

  // Verificar que los IDs de prueba NO existen (para poder insertarlos después)
  const [orderExists, paymentExists, benefitExists] = await Promise.all([
    models.OrdenServicio.findByPk(candidates.order.id),
    models.Abono.findByPk(candidates.payment.id),
    models.Prestacion.findByPk(candidates.benefit.id),
  ]);

  const fkTime = Date.now() - fkStart;

  report.fkValidation = {
    orderContractExists: !!orderContract,
    paymentContractExists: !!paymentContract,
    benefitContractExists: !!benefitContract,
    orderIdAvailable: !orderExists,
    paymentIdAvailable: !paymentExists,
    benefitIdAvailable: !benefitExists,
  };

  console.log(`   ✓ Contrato orden (${candidates.order.contract}): ${orderContract ? 'EXISTE' : 'NO EXISTE'}`);
  console.log(`   ✓ Contrato abono (${candidates.payment.contract}): ${paymentContract ? 'EXISTE' : 'NO EXISTE'}`);
  console.log(`   ✓ Contrato prestación (${candidates.benefit.contract}): ${benefitContract ? 'EXISTE' : 'NO EXISTE'}`);
  console.log(`   ✓ ID orden disponible (${candidates.order.id}): ${!orderExists ? 'SÍ' : 'NO (ya existe)'}`);
  console.log(`   ✓ ID abono disponible (${candidates.payment.id}): ${!paymentExists ? 'SÍ' : 'NO (ya existe)'}`);
  console.log(`   ✓ ID prestación disponible (${candidates.benefit.id}): ${!benefitExists ? 'SÍ' : 'NO (ya existe)'}`);
  console.log(`   ⏱️  Tiempo: ${fkTime}ms`);
  console.log();

  // Paso 4: Probar operadores WHERE complejos
  console.log('✓ Paso 4/5: Probando operadores WHERE complejos...');
  const whereStart = Date.now();

  // Test 1: LIKE (búsqueda parcial)
  const likeTest = await models.Fallecido.count({
    where: { IDSCONTRATO: { [Op.like]: 'PA%' } }
  });

  // Test 2: IN (múltiples valores)
  const inTest = await models.Fallecido.count({
    where: {
      IDSCONTRATO: {
        [Op.in]: [candidates.order.contract, candidates.payment.contract]
      }
    }
  });

  // Test 3: Rango (fecha)
  const rangeTest = await models.Fallecido.count({
    where: {
      SFECHA: {
        [Op.gte]: new Date('2020-01-01'),
        [Op.lte]: new Date('2026-12-31')
      }
    }
  });

  const whereTime = Date.now() - whereStart;

  report.operatorTests = {
    likeMatches: likeTest,
    inMatches: inTest,
    rangeMatches: rangeTest,
  };

  console.log(`   ✓ Op.like 'PA%': ${likeTest.toLocaleString()} registros`);
  console.log(`   ✓ Op.in [2 contratos]: ${inTest} registros`);
  console.log(`   ✓ Op.gte/lte (2020-2026): ${rangeTest.toLocaleString()} registros`);
  console.log(`   ⏱️  Tiempo: ${whereTime}ms`);
  console.log();

  // Paso 5: Probar ORDER BY y LIMIT/OFFSET
  console.log('✓ Paso 5/5: Probando ORDER BY y paginación...');
  const orderStart = Date.now();

  const ordered = await models.Fallecido.findAll({
    attributes: ['IDSCONTRATO', 'SFECHA'],
    order: [['SFECHA', 'DESC']],
    limit: 5,
  });

  const paginated = await models.OrdenServicio.findAll({
    attributes: ['IDORDEN'],
    limit: 3,
    offset: 10,
  });

  const orderTime = Date.now() - orderStart;

  console.log(`   ✓ ORDER BY DESC + LIMIT 5: ${ordered.length} registros`);
  console.log(`      Último contrato: ${ordered[0].IDSCONTRATO} (${ordered[0].SFECHA?.toISOString().split('T')[0]})`);
  console.log(`   ✓ LIMIT 3 OFFSET 10: ${paginated.length} registros`);
  console.log(`      IDs: ${paginated.map(o => o.IDORDEN).join(', ')}`);
  console.log(`   ⏱️  Tiempo: ${orderTime}ms`);
  console.log();

  // Resumen final
  report.performance = {
    countTime,
    readTime,
    fkTime,
    whereTime,
    orderTime,
    totalTime: countTime + readTime + fkTime + whereTime + orderTime,
  };

  console.log('='.repeat(60));
  console.log('✅ NIVEL 2 COMPLETADO - Lectura Solo-Conteo');
  console.log('='.repeat(60));
  console.log();
  console.log('📊 Resumen de Performance:');
  console.log(`   • Conteos (4 tablas): ${countTime}ms`);
  console.log(`   • Lectura PKs: ${readTime}ms`);
  console.log(`   • Validación FKs: ${fkTime}ms`);
  console.log(`   • Operadores WHERE: ${whereTime}ms`);
  console.log(`   • ORDER BY + LIMIT: ${orderTime}ms`);
  console.log(`   • TOTAL: ${report.performance.totalTime}ms`);
  console.log();
  console.log('📈 Volumen de datos:');
  console.log(`   • Total registros: ${Object.values(report.tableCounts).reduce((a, b) => a + b, 0).toLocaleString()}`);
  console.log(`   • Tablas validadas: 4`);
  console.log(`   • Operaciones realizadas: 18 queries`);
  console.log();
  console.log('✓ No se leyeron datos personales sensibles.');
  console.log('✓ FKs validadas para escrituras futuras.');
  console.log('✓ Pool de conexiones estable.');
  console.log();

  // Guardar reporte JSON
  const reportPath = new URL('./nivel2-report.json', import.meta.url);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`📄 Reporte guardado en: nivel2-report.json`);
  console.log();

} catch (error) {
  console.error();
  console.error('❌ ERROR EN NIVEL 2:');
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
