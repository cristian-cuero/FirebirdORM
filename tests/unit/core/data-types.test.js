import { DataTypes } from '../../../src/core/data-types.js';

describe('DataTypes', () => {
  test('CHAR usa longitud 1 por defecto y respeta longitud explícita', () => {
    expect(DataTypes.CHAR().toSql()).toBe('CHAR(1)');
    expect(DataTypes.CHAR(12).toSql()).toBe('CHAR(12)');
  });

  test('DECIMAL y NUMERIC respetan precisión y escala predeterminadas o explícitas', () => {
    expect(DataTypes.DECIMAL().toSql()).toBe('DECIMAL(18, 2)');
    expect(DataTypes.DECIMAL(15, 4).toSql()).toBe('DECIMAL(15, 4)');
    expect(DataTypes.NUMERIC().toSql()).toBe('NUMERIC(18, 2)');
    expect(DataTypes.NUMERIC(9, 3).toSql()).toBe('NUMERIC(9, 3)');
  });

  test('STRING usa longitud 255 por defecto y respeta longitud explícita', () => {
    expect(DataTypes.STRING().toSql()).toBe('VARCHAR(255)');
    expect(DataTypes.STRING(80).toSql()).toBe('VARCHAR(80)');
  });

  test('isDataType reconoce tipos exportados y rechaza otros valores', () => {
    expect(DataTypes.isDataType(DataTypes.INTEGER)).toBe(true);
    expect(DataTypes.isDataType(DataTypes.STRING(30))).toBe(true);
    expect(DataTypes.isDataType(null)).toBe(false);
    expect(DataTypes.isDataType({ key: 'INTEGER' })).toBe(false);
  });
});
