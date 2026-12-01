import { NodeFirebirdAdapter } from '../../../src/adapters/node-firebird/index.js';

describe('NodeFirebirdAdapter', () => {
  let adapter;
  let mockPool;
  let mockDb;
  let mockTransaction;
  let mockStmt;

  beforeEach(() => {
    adapter = new NodeFirebirdAdapter({ cacheStatements: true, maxCacheSize: 10 });

    mockStmt = {
      execute: jest.fn((params, cb) => cb(null, [{ '1': 1 }])),
      free: jest.fn((cb) => cb && cb(null))
    };

    mockTransaction = {
      commit: jest.fn((cb) => cb(null)),
      rollback: jest.fn((cb) => cb(null))
    };

    mockDb = {
      prepare: jest.fn((sql, cb) => cb(null, mockStmt)),
      query: jest.fn((sql, params, cb) => cb(null, [{ '1': 1 }])),
      detach: jest.fn(),
      transaction: jest.fn((config, cb) => cb(null, mockTransaction))
    };

    mockPool = {
      get: jest.fn((cb) => cb(null, mockDb)),
      destroy: jest.fn()
    };
  });

  describe('createPool', () => {
    test('should create pool with correct config', async () => {
      expect(typeof adapter.createPool).toBe('function');
    });
  });

  describe('execute with cache ENABLED (default)', () => {
    test('should get connection from pool, prepare, execute, and detach (first call: CACHE MISS)', async () => {
      const result = await adapter.execute(mockPool, 'SELECT 1', []);

      expect(mockPool.get).toHaveBeenCalled();
      expect(mockDb.prepare).toHaveBeenCalledWith('SELECT 1', expect.any(Function));
      expect(mockStmt.execute).toHaveBeenCalledWith([], expect.any(Function));
      // CACHE ENABLED: primera ejecución NO llama a free (se guarda en cache)
      expect(mockStmt.free).not.toHaveBeenCalled();
      expect(mockDb.detach).toHaveBeenCalled();
      expect(result).toEqual([{ '1': 1 }]);
    });

    test('should execute directly on reserved connection without detach (first call: CACHE MISS)', async () => {
      const result = await adapter.execute(mockDb, 'SELECT 1', []);

      expect(mockPool.get).not.toHaveBeenCalled();
      expect(mockDb.prepare).toHaveBeenCalledWith('SELECT 1', expect.any(Function));
      expect(mockStmt.execute).toHaveBeenCalledWith([], expect.any(Function));
      // CACHE ENABLED: primera ejecución NO llama a free (se guarda en cache)
      expect(mockStmt.free).not.toHaveBeenCalled();
      expect(mockDb.detach).not.toHaveBeenCalled();
      expect(result).toEqual([{ '1': 1 }]);
    });

    test('should cache statement on second execution (CACHE HIT)', async () => {
      // Primera ejecución (cache miss)
      await adapter.execute(mockDb, 'SELECT 1', []);
      expect(mockDb.prepare).toHaveBeenCalledTimes(1);
      // Primera vez NO free (se cachea)
      expect(mockStmt.free).not.toHaveBeenCalled();

      // Resetear mocks para segunda llamada
      mockDb.prepare.mockClear();
      mockStmt.execute.mockClear();
      mockStmt.free.mockClear();

      // Segunda ejecución del mismo SQL (cache hit)
      const result = await adapter.execute(mockDb, 'SELECT 1', []);

      // CACHE HIT: No se llama a prepare
      expect(mockDb.prepare).not.toHaveBeenCalled();
      // Se reutiliza el statement
      expect(mockStmt.execute).toHaveBeenCalledWith([], expect.any(Function));
      // NO se libera el statement (se queda en cache)
      expect(mockStmt.free).not.toHaveBeenCalled();
      expect(result).toEqual([{ '1': 1 }]);
    });

    test('should reject on pool get error', async () => {
      mockPool.get.mockImplementationOnce((cb) => cb(new Error('Pool exhausted')));

      await expect(adapter.execute(mockPool, 'SELECT 1', [])).rejects.toThrow('Pool exhausted');
    });

    test('should reject on prepare error', async () => {
      mockDb.prepare.mockImplementationOnce((sql, cb) => cb(new Error('Prepare failed')));

      await expect(adapter.execute(mockPool, 'SELECT 1', [])).rejects.toThrow('Prepare failed');
      expect(mockDb.detach).toHaveBeenCalled();
    });

    test('should reject on execute error', async () => {
      mockStmt.execute.mockImplementationOnce((params, cb) => cb(new Error('Execute failed')));

      await expect(adapter.execute(mockPool, 'SELECT 1', [])).rejects.toThrow('Execute failed');
      expect(mockDb.detach).toHaveBeenCalled();
    });

    test('should reject on reserved connection prepare error', async () => {
      mockDb.prepare.mockImplementationOnce((sql, cb) => cb(new Error('Prepare failed')));

      await expect(adapter.execute(mockDb, 'SELECT 1', [])).rejects.toThrow('Prepare failed');
      expect(mockDb.detach).not.toHaveBeenCalled();
    });
  });

  describe('execute with cache DISABLED', () => {
    let adapterNoCache;

    beforeEach(() => {
      adapterNoCache = new NodeFirebirdAdapter({ cacheStatements: false });
    });

    test('should use query directly (fallback) when cache disabled, not prepare', async () => {
      // Cuando cache está deshabilitado, el adapter usa db.query directamente (fallback)
      // no usa prepare, por tanto no hay statement que liberar
      await adapterNoCache.execute(mockDb, 'SELECT 1', []);

      // No se llama a prepare
      expect(mockDb.prepare).not.toHaveBeenCalled();
      // Se llama a query directamente
      expect(mockDb.query).toHaveBeenCalledWith('SELECT 1', [], expect.any(Function));

      // Reset mocks
      mockDb.query.mockClear();

      // Segunda ejecución
      await adapterNoCache.execute(mockDb, 'SELECT 1', []);

      // Siempre usa query directo
      expect(mockDb.query).toHaveBeenCalledWith('SELECT 1', [], expect.any(Function));
    });
  });

  describe('reserveConnection', () => {
    test('should get connection from pool without detach', async () => {
      const conn = await adapter.reserveConnection(mockPool);

      expect(mockPool.get).toHaveBeenCalled();
      expect(conn).toBe(mockDb);
      expect(mockDb.detach).not.toHaveBeenCalled();
    });

    test('should reject on pool get error', async () => {
      mockPool.get.mockImplementationOnce((cb) => cb(new Error('Pool exhausted')));

      await expect(adapter.reserveConnection(mockPool)).rejects.toThrow('Pool exhausted');
    });
  });

  describe('releaseConnection', () => {
    test('should call detach on valid connection', async () => {
      await adapter.releaseConnection(mockDb);
      expect(mockDb.detach).toHaveBeenCalled();
    });

    test('should handle null connection gracefully', async () => {
      await expect(adapter.releaseConnection(null)).resolves.toBeUndefined();
    });

    test('should handle connection without detach method', async () => {
      await expect(adapter.releaseConnection({})).resolves.toBeUndefined();
    });
  });

  describe('startTransaction', () => {
    test('should start native transaction and store it on connection', async () => {
      await adapter.startTransaction(mockDb);

      expect(mockDb.transaction).toHaveBeenCalledWith({}, expect.any(Function));
      expect(mockDb.__nativeTransaction).toBe(mockTransaction);
    });

    test('should reject if transaction fails to start', async () => {
      mockDb.transaction.mockImplementationOnce((config, cb) => cb(new Error('Transaction start failed')));

      await expect(adapter.startTransaction(mockDb)).rejects.toThrow('Transaction start failed');
    });

    test('should reject if transaction returns null', async () => {
      mockDb.transaction.mockImplementationOnce((config, cb) => cb(null, null));

      await expect(adapter.startTransaction(mockDb)).rejects.toThrow('Failed to start transaction');
    });
  });

  describe('commit', () => {
    test('should commit native transaction and clean up', async () => {
      mockDb.__nativeTransaction = mockTransaction;

      await adapter.commit(mockDb);

      expect(mockTransaction.commit).toHaveBeenCalledWith(expect.any(Function));
      expect(mockDb.__nativeTransaction).toBeUndefined();
    });

    test('should reject if no active transaction', async () => {
      await expect(adapter.commit(mockDb)).rejects.toThrow('No active transaction on this connection');
    });

    test('should reject on commit error and clean up', async () => {
      mockDb.__nativeTransaction = mockTransaction;
      mockTransaction.commit.mockImplementationOnce((cb) => cb(new Error('Commit failed')));

      await expect(adapter.commit(mockDb)).rejects.toThrow('Commit failed');
      expect(mockDb.__nativeTransaction).toBeUndefined();
    });
  });

  describe('rollback', () => {
    test('should rollback native transaction and clean up', async () => {
      mockDb.__nativeTransaction = mockTransaction;

      await adapter.rollback(mockDb);

      expect(mockTransaction.rollback).toHaveBeenCalledWith(expect.any(Function));
      expect(mockDb.__nativeTransaction).toBeUndefined();
    });

    test('should reject if no active transaction', async () => {
      await expect(adapter.rollback(mockDb)).rejects.toThrow('No active transaction on this connection');
    });

    test('should reject on rollback error and clean up', async () => {
      mockDb.__nativeTransaction = mockTransaction;
      mockTransaction.rollback.mockImplementationOnce((cb) => cb(new Error('Rollback failed')));

      await expect(adapter.rollback(mockDb)).rejects.toThrow('Rollback failed');
      expect(mockDb.__nativeTransaction).toBeUndefined();
    });
  });

  describe('close', () => {
    test('waits until the driver confirms pool closure', async () => {
      let destroyCallback;
      mockPool.destroy.mockImplementation((callback) => { destroyCallback = callback; });

      let closed = false;
      const closing = adapter.close(mockPool).then(() => { closed = true; });
      await Promise.resolve();
      expect(closed).toBe(false);
      expect(mockPool.destroy).toHaveBeenCalledWith(expect.any(Function));

      destroyCallback(null);
      await closing;
      expect(closed).toBe(true);
    });

    test('rejects when the pool reports a close error', async () => {
      const error = new Error('pool close failed');
      mockPool.destroy.mockImplementation((callback) => callback(error));

      await expect(adapter.close(mockPool)).rejects.toBe(error);
    });
  });

  describe('LRU Cache eviction', () => {
    test('should evict oldest statement when maxCacheSize exceeded', async () => {
      const smallCacheAdapter = new NodeFirebirdAdapter({ cacheStatements: true, maxCacheSize: 2 });

      // Preparar mocks para statements diferentes
      const stmt1 = { execute: jest.fn((p, cb) => cb(null, [])), free: jest.fn((cb) => cb && cb(null)) };
      const stmt2 = { execute: jest.fn((p, cb) => cb(null, [])), free: jest.fn((cb) => cb && cb(null)) };
      const stmt3 = { execute: jest.fn((p, cb) => cb(null, [])), free: jest.fn((cb) => cb && cb(null)) };

      mockDb.prepare
        .mockImplementationOnce((sql, cb) => cb(null, stmt1)) // SQL 1
        .mockImplementationOnce((sql, cb) => cb(null, stmt2)) // SQL 2
        .mockImplementationOnce((sql, cb) => cb(null, stmt3)); // SQL 3

      // Ejecutar 3 queries diferentes (cache size = 2)
      await smallCacheAdapter.execute(mockDb, 'SELECT 1', []);
      await smallCacheAdapter.execute(mockDb, 'SELECT 2', []);
      await smallCacheAdapter.execute(mockDb, 'SELECT 3', []);

      // El primero (stmt1) debería haber sido liberado por LRU
      expect(stmt1.free).toHaveBeenCalled();
      // stmt2 y stmt3 deberían estar en cache (no liberados aún)
      expect(stmt2.free).not.toHaveBeenCalled();
      expect(stmt3.free).not.toHaveBeenCalled();
    });
  });
});