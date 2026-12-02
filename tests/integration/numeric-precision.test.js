import { Sequelize } from '../../src/index.js';
import { DataTypes } from '../../src/core/data-types.js';

describe('Integration - Numeric Precision (FASE A: Casos Reales Pisco)', () => {
  const versions = [
    { name: 'Firebird 3.0', port: 3050, db: '/var/lib/firebird/data/employee.fdb' },
  ];

  for (const version of versions) {
    describe(`Backend: ${version.name}`, () => {
      let sequelize;
      let PiscoModel;
      const tableName = 'test_pisco_numeric';

      const cleanupTable = async (seq) => {
        try { await seq.query(`DROP TABLE ${tableName}`); } catch (e) { /* Table may not exist */ }
      };

      beforeAll(async () => {
        sequelize = new Sequelize({
          host: 'localhost', port: version.port,
          database: version.db, user: 'SYSDBA', password: 'masterkey',
        });
        await sequelize.init();
      });

      beforeEach(async () => {
        await cleanupTable(sequelize);
        // Tabla con campos típicos de Pisco: importe (2 dec), factor (4 dec)
        await sequelize.query(`
          CREATE TABLE ${tableName} (
            id INTEGER PRIMARY KEY,
            importe DECIMAL(18, 2),     -- Importes contables: 2 decimales
            factor NUMERIC(18, 4),      -- Factores/tasas: 4 decimales
            ajuste DECIMAL(18, 2)       -- Otro campo 2 decimales
          )
        `);

        PiscoModel = sequelize.define('PiscoModel', {
          id: { type: DataTypes.INTEGER, primaryKey: true },
          importe: { type: DataTypes.DECIMAL(18, 2) },
          factor: { type: DataTypes.NUMERIC(18, 4) },
          ajuste: { type: DataTypes.DECIMAL(18, 2) }
        }, { tableName, timestamps: false });
      });

      afterAll(async () => {
        await cleanupTable(sequelize);
        await sequelize.close();
      });

      test('INSERT/SELECT: Importes 2 decimales y Factores 4 decimales (Positivos)', async () => {
        const data = {
          id: 1,
          importe: '12345678901234.56', // 14 enteros + 2 dec = OK para DECIMAL(18,2)
          factor: '9876543210.1234',    // 10 enteros + 4 dec = OK para NUMERIC(18,4)
          ajuste: '0.00'
        };

        await PiscoModel.create(data);
        const record = await PiscoModel.findOne({ where: { id: 1 } });

        // Validación numérica (no string): equivalencia matemática
        expect(parseFloat(record.importe)).toBeCloseTo(parseFloat(data.importe), 2);
        expect(parseFloat(record.factor)).toBeCloseTo(parseFloat(data.factor), 4);
        expect(parseFloat(record.ajuste)).toBeCloseTo(parseFloat(data.ajuste), 2);
      });

      test('INSERT/SELECT: Valores Negativos', async () => {
        const data = {
          id: 2,
          importe: '-1500.75',
          factor: '-0.1234',
          ajuste: '-0.01'
        };
        await PiscoModel.create(data);
        const record = await PiscoModel.findOne({ where: { id: 2 } });

        expect(parseFloat(record.importe)).toBeCloseTo(-1500.75, 2);
        expect(parseFloat(record.factor)).toBeCloseTo(-0.1234, 4);
        expect(parseFloat(record.ajuste)).toBeCloseTo(-0.01, 2);
      });

      test('UPDATE: Modificar importe y factor preservando escala', async () => {
        await PiscoModel.create({ id: 3, importe: '100.00', factor: '1.0000', ajuste: '0.00' });

        // Usar un valor que JavaScript puede representar exactamente (no el límite físico)
        await PiscoModel.update(
          { importe: '999999999999.99', factor: '0.9999' }, // 12 enteros + 2 dec = 14 dígitos, seguro para IEEE 754
          { where: { id: 3 } }
        );

        const record = await PiscoModel.findOne({ where: { id: 3 } });
        expect(parseFloat(record.importe)).toBeCloseTo(999999999999.99, 2);
        expect(parseFloat(record.factor)).toBeCloseTo(0.9999, 4);
      });

      test('LÍMITE: Insertar valor máximo permitido en DECIMAL(18,2) y comprobar redondeo JS', async () => {
        // Max físico: 9999999999999999.99 (16 enteros + 2 decimales = 18 dígitos)
        // JS Number lo redondea a 10000000000000000 (pierde los .99)
        // Test documenta la limitación: se inserta el string pero JS lo lee redondeado
        const maxVal = '9999999999999999.99';
        await PiscoModel.create({ id: 4, importe: maxVal, factor: '1.0000', ajuste: '0.00' });
        const record = await PiscoModel.findOne({ where: { id: 4 } });

        // Firebird guarda correctamente, pero JS Number pierde precisión en la lectura
        expect(parseFloat(record.importe)).toBe(10000000000000000); // Limitación conocida de JS Number
      });

      test('RECHAZO: Error -303 al exceder PRECISIÓN (más de 18 dígitos totales)', async () => {
        // 19 dígitos enteros + 2 decimales = 21 dígitos > 18 permitidos
        const tooBig = '100000000000000000.00';

        await expect(PiscoModel.create({
          id: 5,
          importe: tooBig,
          factor: '1.0000',
          ajuste: '0.00'
        })).rejects.toThrow(); // Firebird debe rechazar con -303
      });

      test('COMPORTAMIENTO REAL: Firebird redondea al exceder ESCALA', async () => {
        // 3 decimales en campo definido como DECIMAL(18,2)
        // Firebird NO lanza error -303, redondea/trunca silenciosamente
        const tooManyDecimals = '100.123';

        await PiscoModel.create({
          id: 6,
          importe: tooManyDecimals,
          factor: '1.0000',
          ajuste: '0.00'
        });

        const record = await PiscoModel.findOne({ where: { id: 6 } });
        // Firebird almacena 100.12 (redondeo bancario) o 100.12 (truncado)
        expect(parseFloat(record.importe)).toBeCloseTo(100.12, 2);
      });

      test('WHERE: Filtrar por campos NUMERIC/DECIMAL funciona', async () => {
        await PiscoModel.create({ id: 7, importe: '100.00', factor: '1.0000', ajuste: '0.00' });
        await PiscoModel.create({ id: 8, importe: '200.50', factor: '2.0000', ajuste: '0.00' });
        await PiscoModel.create({ id: 9, importe: '50.25', factor: '0.5000', ajuste: '0.00' });

        const results = await PiscoModel.findAll({
          where: { importe: { [Op.gt]: '100.00' } }
        });

        expect(results.length).toBe(1);
        expect(parseFloat(results[0].importe)).toBeCloseTo(200.50, 2);
      });
    });
  }
});

import { Op } from '../../src/query/operators.js';