jest.mock('node-firebird', () => ({
  pool: jest.fn()
}));

import { pool } from 'node-firebird';
import { NodeFirebirdAdapter } from '../../../src/adapters/node-firebird/index.js';

describe('NodeFirebirdAdapter connection encoding', () => {
  beforeEach(() => {
    pool.mockReset();
  });

  test('passes NONE to node-firebird for legacy databases', async () => {
    const mockPool = {};
    pool.mockReturnValue(mockPool);
    const adapter = new NodeFirebirdAdapter();

    const result = await adapter.createPool({
      host: 'localhost',
      port: 3050,
      database: '/data/legacy.fdb',
      user: 'SYSDBA',
      password: 'masterkey',
      max: 5,
      encoding: 'NONE'
    });

    expect(pool).toHaveBeenCalledWith(5, expect.objectContaining({
      host: 'localhost',
      port: 3050,
      database: '/data/legacy.fdb',
      user: 'SYSDBA',
      password: 'masterkey',
      encoding: 'NONE'
    }));
    expect(result).toBe(mockPool);
  });

  test('keeps UTF-8 as the default connection encoding', async () => {
    pool.mockReturnValue({});
    const adapter = new NodeFirebirdAdapter();

    await adapter.createPool({
      host: 'localhost',
      database: '/data/utf8.fdb'
    });

    expect(pool).toHaveBeenCalledWith(10, expect.objectContaining({
      encoding: 'UTF-8'
    }));
  });
});
