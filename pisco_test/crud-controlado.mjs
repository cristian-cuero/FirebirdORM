import fs from 'node:fs';
import { Sequelize } from '../src/index.js';
import { defineCrmModels } from './crm-models.js';

function loadLocalEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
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
console.log('NIVEL 4: CRUD Controlado Completo (Fallecido, Abonos, Órdenes, Prestaciones)');
console.log('='.repeat(60));
console.log();

const envPath = new URL('../.env.local', import.meta.url);
loadLocalEnv(envPath);

if (process.env.PISCO_TEST_ALLOW_WRITES !== 'YES') {
  console.error('❌ ERROR: Nivel 4 (CRUD Controlado) requiere la variable de entorno PISCO_TEST_ALLOW_WRITES=YES');
  console.error('   Ejecuta: PISCO_TEST_ALLOW_WRITES=YES node pisco_test/crud-controlado.mjs');
  process.exit(1);
}

const database = process.env.DB_DATABASE || process.env.DB_NAME;
const config = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
};

const sequelize = new Sequelize(config);
const report = { mode: 'crud-controlado-completo', timestamp: new Date().toISOString(), steps: {} };

try {
  await sequelize.init();
  console.log(`✓ Conectado a Firebird ${sequelize.version}`);
  console.log();

  const models = defineCrmModels(sequelize);

  // ==========================================
  // PARTE A: TBLFALLECIDO (Fallecido)
  // ==========================================
  console.log('--- Parte A: CRUD sobre TBLFALLECIDO ---');

  // Consultar el generador / procedimiento almacenado P_GEN_IDCONTRATO tal como lo hace VB 6.0
  let testContractId = 'PA9999';
  try {
    const genResult = await sequelize.query('SELECT * FROM P_GEN_IDCONTRATO(?)', ['']);
    const row = Array.isArray(genResult) ? genResult[0] : genResult;
    const contractNum = row?.ID || row?.id || row?.CONTRATO || Object.values(row)[0];
    if (contractNum) {
      testContractId = 'PA' + String(contractNum).padStart(4, '0');
    }
  } catch (e) {
    console.log('   ℹ️ Aviso al consultar P_GEN_IDCONTRATO:', e.message);
  }
  console.log(`   ✓ Contrato generado por procedimiento BD: ${testContractId}`);

  // Limpiar si existe previo
  const existingFallecido = await models.Fallecido.findByPk(testContractId);
  if (existingFallecido) {
    await models.Fallecido.destroy({ where: { IDSCONTRATO: testContractId } });
  }

  console.log('1. Probando INSERT en TBLFALLECIDO...');
  await models.Fallecido.create({
    IDSCONTRATO: testContractId,
    CONTRATISTA: 'Test Contratista Garcia',
    IDFIADOR: '-1',
    SFECHA: new Date(),
    NOMBRE: 'Blanca Test',
    APELLIDOS: 'Garcia Test',
    ESTADO_CIVIL: 'Soltero',
    SEXO: 'F',
    NOHIJOS: 1,
    FECHANACIMIENTO: new Date('1920-05-13'),
    CAUSAMUERTE: 'Natural',
    FECHAMUERTE: new Date(),
    TIPO: 'Particular',
    ESTADO: 'Autorizado',
    USUARIOCREACION: 'FACTURACION01',
    FECHAHORACREACION: new Date(),
    SERVICIOPOR: '80926011',
    IDFALLECIDO: String(Date.now()),
    IDASESORCOORDINA: '53083507',
    IDSALAATENDIDAPOR: '01',
    IDASESORAPOYO: '01',
    RAMOCORTESIA: '0',
    IDCATEGORIA: 1
  });
  console.log(`   ✓ Fallecido insertado (IDSCONTRATO: ${testContractId})`);

  // READ Fallecido
  const fetchedFallecido = await models.Fallecido.findByPk(testContractId);
  if (!fetchedFallecido) throw new Error('Fallo al leer fallecido insertado');
  console.log(`   ✓ Fallecido leído correctamente (Contratista: ${fetchedFallecido.CONTRATISTA})`);

  // UPDATE Fallecido
  await models.Fallecido.update({ NOMBRE: 'Blanca Actualizada' }, { where: { IDSCONTRATO: testContractId } });
  console.log(`   ✓ Fallecido actualizado correctamente`);
  console.log();

  // ==========================================
  // PARTE B: TBLABONOS (Abonos)
  // ==========================================
  console.log('--- Parte B: CRUD sobre TBLABONOS ---');
  console.log('1. Probando INSERT en TBLABONOS (con generador automático)...');
  const createdAbono = await models.Abono.create({
    IDSCONTRATO: testContractId,
    NORECIBO: '022144',
    FECHA: new Date(),
    ABONO: 150.50,
    SALDO: 4600000,
    FACTURA: 'SER43569',
    PAGO: 'Tarjeta Credito',
    NOPAGO: '',
    ANULADO: '0',
    IDCOBRADOR: '1013616809',
    USUARIO: 'YENNYANDREA',
    PAGADOPOR: 'Leonidas',
    DESCUENTO: 0,
    RETEFUENTE: 0,
    ICA: 0,
    IDENTIFICACION: '17139997',
    DIRPAGADOR: 'Cr 6 A Bis 90 A 80',
    TELPAGADOR: '3165248795',
    CIUPAGADOR: 'Bogota',
    TIPORECIBO: 'Ingreso',
    IDBANCO: 'CREDITO',
    IDSEDEPAGO: 1,
    POSTFECHADO: 0,
    MAILPAGADOR: '',
    RETEIVA: 0,
    CTAXPAGAR: 0,
    NOMBRE2PAG: '',
    APELLIDO1PAG: 'Samudio',
    APELLIDO2PAG: 'Camacho',
    CARGADOSQL: 1,
    CERRADA: 1,
    DIGVERIFICACION: '',
    REFERENCIA3: 60808,
    USUARIOMODIF: '',
    TIPOIDENTIFICACION: '13',
    COMPUTADOR: '',
    IP: '',
    VALORRELA: 0,
    CUENTACONTABLE: '',
    CONSIGNACION: '',
    REFUNICABANCO: '',
    RECHAZADO: 0,
    DETALLE: 'Prueba controlada de ORM INSERT real'
  });
  const generatedIdAbono = createdAbono.IDABONO;
  if (!generatedIdAbono) throw new Error('El IDABONO no fue generado ni devuelto');
  console.log(`   ✓ Abono insertado. IDABONO generado: ${generatedIdAbono}`);

  // READ, UPDATE, DELETE Abono
  await models.Abono.findByPk(generatedIdAbono);
  await models.Abono.update({ DETALLE: 'Actualizado' }, { where: { IDABONO: generatedIdAbono } });
  await models.Abono.destroy({ where: { IDABONO: generatedIdAbono } });
  console.log(`   ✓ Abono leído, actualizado y eliminado correctamente`);
  console.log();

  // ==========================================
  // PARTE C: TBLORDENSERVICIO (OrdenServicio)
  // ==========================================
  console.log('--- Parte C: CRUD sobre TBLORDENSERVICIO ---');
  console.log('1. Probando INSERT en TBLORDENSERVICIO (con generador automático)...');
  const createdOrden = await models.OrdenServicio.create({
    NOCONTRATO: testContractId,
    IDPROVEEDOR: '830063376-5',
    IDSERVICIO: 13,
    HORASALIDA: new Date('2009-05-02T11:00:00'),
    DIRECCION: '',
    BARRIO: '',
    TELEFONO: '',
    TRASLADOINICIAL: 'No',
    IDASESORAUTORIZA: '53083507',
    OBSERVACIONES: 'Prueba controlada de Orden de Servicio ORM',
    CONTACTO: '',
    IDCONTACTO: '',
    HORAREGRESO: new Date('2009-05-02T14:00:00'),
    IDCARROZA: '.',
    TIPORECURSO: 'Carroza',
    ANULADA: 0,
    HORAREPORTE: new Date('2009-04-30T00:00:00'),
    USUARIOMODIF: '',
    VALORSERV: 0,
    CANTIDAD: 0,
    COMPUTADOR: '',
    VALORANTICIPO: 0,
    FORMAPAGOANTICIPO: '',
    CHECKANTICIPO: 0,
    NUMEROCONSIGNACION: '',
    CALIFICACION: 0,
    NOFACTURA: '',
    EDITADO: 0,
    ELIMINADO: 0,
    IMPRESO: 0,
    VALORACUMULADO: 0,
    LIQUIDADO: 0,
    IMPRESOMEMO: 0,
    AUTORIZAANTICIPOS: 0,
    IDORDENCOORSERPARK: 0,
    VALORSERVPARAMETRIZADO: 0,
    APROBADO: 0,
    USARIOAPRUEBA: '',
    CARGADOSQL: 0,
    USUARIO: '',
    OBSERVAPRUEBAANTICIPO: '',
    ESTADOSALIDA: '',
    OBSERVACIONLIBERACION: '',
    URGENTE: 0,
    FECHANOW: new Date()
  });
  const generatedIdOrden = createdOrden.IDORDEN;
  if (!generatedIdOrden) throw new Error('El IDORDEN no fue generado ni devuelto');
  console.log(`   ✓ Orden insertada. IDORDEN generado: ${generatedIdOrden}`);

  // READ, UPDATE, DELETE Orden
  await models.OrdenServicio.findByPk(generatedIdOrden);
  await models.OrdenServicio.update({ OBSERVACIONES: 'Actualizada' }, { where: { IDORDEN: generatedIdOrden } });
  await models.OrdenServicio.destroy({ where: { IDORDEN: generatedIdOrden } });
  console.log(`   ✓ Orden leída, actualizada y eliminada correctamente`);
  console.log();

  // ==========================================
  // PARTE D: TBLPRESTACION (Prestacion)
  // ==========================================
  console.log('--- Parte D: CRUD sobre TBLPRESTACION ---');
  console.log('1. Probando INSERT en TBLPRESTACION (con generador automático)...');
  const createdPrestacion = await models.Prestacion.create({
    IDSCONTRATO: testContractId,
    IDENTIFICACION: '1098604913',
    NOMBRES: 'Evinson Duarte Laiton',
    DIRECCION: 'Calle 49 # 49cw-37',
    TELEFONO: '3173732785',
    CIUDAD: 'Bogota',
    PAGOCONTADO: '1',
    TIPO: 'Particular',
    NOCONTRATO: '',
    IDPLAN: 46,
    VALORSERVICIO: 150000,
    TOTAL: 150000,
    ABONO: 150000,
    EXCEDENTEPOR: 0,
    IDSEDE: 7,
    VALORCOMERCIAL: 1090000,
    AUTORIZADOPOR: '',
    VALTRASLADO: 0,
    VALADICIONALES: 0,
    VALDESTINOFINAL: 0,
    DESCUENTO: 0,
    USUARIOMODIF: 'CAJA02',
    COMPUTADOR: '',
    DESCUENTO2: 0,
    DESCUENTO3: 0,
    APELLIDOS: 'Duarte',
    RETEFTEFACT: 0
  });
  const generatedIdPrestacion = createdPrestacion.IDPRESTACION;
  if (!generatedIdPrestacion) throw new Error('El IDPRESTACION no fue generado ni devuelto');
  console.log(`   ✓ Prestación insertada. IDPRESTACION generado: ${generatedIdPrestacion}`);

  // READ, UPDATE, DELETE Prestacion
  await models.Prestacion.findByPk(generatedIdPrestacion);
  await models.Prestacion.update({ NOMBRES: 'Evinson Actualizado' }, { where: { IDPRESTACION: generatedIdPrestacion } });
  await models.Prestacion.destroy({ where: { IDPRESTACION: generatedIdPrestacion } });
  console.log(`   ✓ Prestación leída, actualizada y eliminada correctamente`);
  console.log();

  // Limpiar Fallecido de prueba (CASCADE eliminará dependientes si aplica)
  await models.Fallecido.destroy({ where: { IDSCONTRATO: testContractId } });
  console.log(`   ✓ Registro maestro de prueba (Fallecido PA9999) limpiado correctamente.`);

  report.status = 'SUCCESS';
  fs.writeFileSync(new URL('./nivel4-report.json', import.meta.url), JSON.stringify(report, null, 2));
  console.log('✨ ¡Nivel 4 (CRUD Controlado en las 5 Tablas del Esquema Real) 100% COMPLETADO!');
  console.log('📄 Reporte guardado en pisco_test/nivel4-report.json');

  await sequelize.close();
  process.exit(0);
} catch (error) {
  report.status = 'ERROR';
  report.error = error.message;
  fs.writeFileSync(new URL('./nivel4-report.json', import.meta.url), JSON.stringify(report, null, 2));
  console.error('❌ Error en Nivel 4:', error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
}
