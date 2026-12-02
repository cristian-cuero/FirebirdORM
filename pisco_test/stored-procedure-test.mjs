import fs from 'node:fs';
import { Sequelize } from '../src/index.js';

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
console.log('PRUEBA ADICIONAL: Ejecución de Procedimientos Almacenados');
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

const sequelize = new Sequelize(config);

try {
  await sequelize.init();
  console.log(`✓ Conectado a Firebird ${sequelize.version}`);
  console.log();

  console.log('Ejecutando procedimiento almacenado P_GEN_IDCONTRATO...');
  const result1 = await sequelize.query('SELECT * FROM P_GEN_IDCONTRATO(?)', ['']);
  console.log('   ✓ Resultado obtenido de P_GEN_IDCONTRATO:');
  console.log(result1);
  console.log();

  console.log("Ejecutando procedimiento almacenado PCONSULTASSERVICIOS('Juan', 0)...");
  try {
    const result2 = await sequelize.query('SELECT * FROM PCONSULTASSERVICIOS(?, ?)', ['Juan', 0]);
    console.log('   ✓ Resultado obtenido de PCONSULTASSERVICIOS:');
    console.log(result2);
  } catch (err) {
    console.log('   ℹ️ Nota sobre PCONSULTASSERVICIOS:', err.message);
  }
  console.log();

  console.log('✨ ¡Prueba de procedimiento almacenado completada con éxito!');
  await sequelize.close();
  process.exit(0);
} catch (error) {
  console.error('❌ Error al ejecutar procedimiento almacenado:', error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
}
