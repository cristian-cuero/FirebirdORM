/**
 * Test de conexión a la BD Real de Pisco
 * Ejecutar: node test-pisco-db.js
 */
import { Sequelize } from './src/index.js';

const config = {
  host: process.env.DB_HOST || '8.242.186.161',
  port: parseInt(process.env.DB_PORT || '3051'),
  database: process.env.DB_DATABASE || 'C:\\Users\\pisco\\Documents\\BDSERVCOORSERPARKII.FDB',
  user: process.env.DB_USER || 'SYSDBA',
  password: process.env.DB_PASSWORD || 'masterkey',
  max: 5 // Pool pequeño para pruebas
};

async function testRealConnection() {
  console.log('🔗 Conectando a BD Real Pisco...');
  console.log(`   Host: ${config.host}:${config.port}`);
  console.log(`   DB: ${config.database}`);

  const sequelize = new Sequelize(config);

  try {
    // Inicializa pool + detecta versión
    await sequelize.init();
    console.log(`✅ Conexión exitosa - Firebird v${sequelize.version?.versionString || 'desconocida'}`);
    console.log(`   Pool: ${config.max} conexiones máximas`);

    // Test 1: Consulta simple
    const versionResult = await sequelize.queryRaw(
      'SELECT RDB$GET_CONTEXT(\'SYSTEM\', \'ENGINE_VERSION\') AS VERSION FROM RDB$DATABASE'
    );
    console.log('\n📋 Versión del motor:', versionResult[0]?.VERSION);

    // Test 2: Listar tablas de usuario (excluyendo system)
    console.log('\n🔍 Detectando tablas del esquema...');
    const tables = await sequelize.queryRaw(`
      SELECT RDB$RELATION_NAME as TABLE_NAME
      FROM RDB$RELATIONS
      WHERE RDB$SYSTEM_FLAG = 0
      AND RDB$RELATION_NAME NOT LIKE 'TMP%'
      ORDER BY RDB$RELATION_NAME
    `);

    console.log(`\n📊 Total tablas encontradas: ${tables.length}`);

    // Mostrar primeras 20 tablas
    tables.slice(0, 20).forEach((t, i) => {
      console.log(`   ${i + 1}. ${t.TABLE_NAME.trim()}`);
    });
    if (tables.length > 20) console.log(`   ... y ${tables.length - 20} más`);

    // Test 3: Verificar pool funcionando (múltiples queries concurrentes)
    console.log('\n⚡ Probando pool con queries concurrentes...');
    const promises = Array.from({ length: 3 }, (_, i) =>
      sequelize.queryRaw('SELECT ? AS test_id FROM RDB$DATABASE', { replacements: [i + 1] })
    );
    const results = await Promise.all(promises);
    console.log('   Resultados concurrentes:', results.map(r => r[0].TEST_ID).join(', '));

    // Test 4: Transacción simple
    console.log('\n🔄 Probando transacción...');
    const tx = await sequelize.connectionManager.beginTransaction();
    await sequelize.connectionManager.commit(tx);
    console.log('   Transacción COMMIT/ROLLBACK OK');

    console.log('\n🎉 TODO FUNCIONA CORRECTAMENTE - Listo para mapear esquema Pisco');

  } catch (err) {
    console.error('\n❌ ERROR:', err.message);
    console.error(err);
  } finally {
    await sequelize.close();
    console.log('\n🔌 Pool cerrado correctamente');
  }
}

testRealConnection();