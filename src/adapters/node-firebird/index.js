import { pool } from 'node-firebird';
import { IDriverAdapter } from '../../core/driver-adapter.js';

/**
 * Adaptador para el driver 'node-firebird'
 * Implementa Prepared Statement Cache por conexión física.
 * Usa WeakMap para permitir Garbage Collection automático de conexiones muertas.
 * @implements {IDriverAdapter}
 */
export class NodeFirebirdAdapter extends IDriverAdapter {
  /**
   * @param {object} config
   * @param {boolean} config.cacheStatements - Habilitar cache de statements
   * @param {number} config.maxCacheSize - Máximo statements por conexión
   */
  constructor(config = {}) {
    super();
    this.cacheEnabled = config.cacheStatements !== false;
    this.maxCacheSize = config.maxCacheSize || 100;

    // WeakMap: Clave = conexión física (db), Valor = Map<SQL, Statement>
    // WeakMap permite que el GC limpie la entrada si la conexión 'db' muere
    // y nadie más la referencia, evitando fugas de memoria definitivas.
    this._stmtCache = new WeakMap();
  }

  /**
   * Crea un pool de conexiones usando node-firebird
   * @param {object} config
   */
  async createPool(config) {
    return pool(config.max || 10, {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
    });
  }

  /**
   * Obtiene o crea el cache de statements para una conexión física específica.
   * @param {object} db - Conexión física de node-firebird
   * @returns {Map<string, object>} Cache de statements
   */
  _getConnCache(db) {
    let connCache = this._stmtCache.get(db);
    if (!connCache) {
      connCache = new Map();
      this._stmtCache.set(db, connCache);
    }
    return connCache;
  }

  /**
   * Ejecuta una consulta SQL usando Prepared Statement Cache con fallback a query directo.
   * Si el driver soporta db.prepare -> usa cache de prepared statements (performance óptimo).
   * Si NO soporta prepare -> usa db.query directo (compatibilidad).
   * @param {object} connection - Pool o conexión reservada (db)
   * @param {string} sql
   * @param {Array<any>} params
   */
  async execute(connection, sql, params = []) {
    return new Promise((resolve, reject) => {
      const isPool = typeof connection.get === 'function';

      const executeWithCache = (db, resCb, rejCb) => {
        const safeParams = Array.isArray(params) ? params : [];

        // Verificar si el driver soporta prepared statements (db.prepare)
        const supportsPrepare = typeof db.prepare === 'function';

        // Si la consulta contiene RETURNING o no hay support/cache -> query directo
        if (sql.toUpperCase().includes('RETURNING') || !supportsPrepare || !this.cacheEnabled) {
          return this._executeQueryDirect(db, sql, safeParams, resCb, rejCb);
        }

        const connCache = this._getConnCache(db);
        const stmt = connCache.get(sql);

        // CACHE HIT: Statement ya preparado para esta conexión
        if (stmt) {
          return this._executePrepared(stmt, safeParams, resCb, rejCb);
        }

        // CACHE MISS: Preparar nuevo statement
        db.prepare(sql, (err, newStmt) => {
          if (err) return rejCb(err);

          // Guardar en cache con control de tamaño LRU
          this._addToCache(connCache, sql, newStmt);

          this._executePrepared(newStmt, safeParams, resCb, rejCb);
        });
      };

      if (isPool) {
        connection.get((err, db) => {
          if (err) return reject(err);

          // Envolvemos resolve/reject para garantizar que db.detach() se invoque
          // ÚNICAMENTE después de que la consulta (prepare + execute) haya finalizado.
          let detached = false;
          const safeDetach = () => {
            if (!detached) {
              detached = true;
              if (typeof db.detach === 'function') {
                db.detach();
              }
            }
          };

          const handleResolve = (res) => {
            safeDetach();
            resolve(res);
          };

          const handleReject = (err) => {
            safeDetach();
            reject(err);
          };

          executeWithCache(db, handleResolve, handleReject);
        });
      } else {
        // Conexión reservada (transacción)
        const executor = connection.__nativeTransaction || connection;
        executeWithCache(executor, resolve, reject);
      }
    });
  }

  /**
   * Ejecuta un statement ya preparado.
   */
  _executePrepared(stmt, params, resolve, reject) {
    stmt.execute(params, (err, result) => {
      if (err) return reject(err);

      // Normalizar resultados
      if (Array.isArray(result)) {
        result = result.map(row => {
          const newRow = { ...row };
          for (const key in newRow) {
            const val = newRow[key];
            if (Buffer.isBuffer(val)) {
              newRow[key] = val.toString('utf8');
            }
          }
          return newRow;
        });
      }
      resolve(result);
    });
  }

  /**
   * Prepara, ejecuta y libera inmediatamente (modo sin cache).
   */
  _prepareExecuteFree(db, sql, params, resolve, reject) {
    db.prepare(sql, (err, stmt) => {
      if (err) return reject(err);
      stmt.execute(params, (err, result) => {
        stmt.free(() => {}); // Liberar inmediatamente
        if (err) return reject(err);

        if (Array.isArray(result)) {
          result = result.map(row => {
            const newRow = { ...row };
            for (const key in newRow) {
              const val = newRow[key];
              if (Buffer.isBuffer(val)) newRow[key] = val.toString('utf8');
            }
            return newRow;
          });
        }
        resolve(result);
      });
    });
  }

  /**
   * Ejecuta query directo (db.query) para drivers que no soportan prepare.
   * Usado como fallback de compatibilidad.
   */
  _executeQueryDirect(db, sql, params, resolve, reject) {
    db.query(sql, params, (err, result) => {
      if (err) return reject(err);

      if (Array.isArray(result)) {
        result = result.map(row => {
          const newRow = { ...row };
          for (const key in newRow) newRow[key] = newRow[key];
          return newRow;
        });
      }
      resolve(result);
    });
  }

  /**
   * Añade statement al cache con política LRU (Least Recently Used).
   * Si se llena, libera el statement menos usado recientemente.
   */
  _addToCache(connCache, sql, stmt) {
    // Si ya existe, actualizar (mover al final implícitamente al setear)
    if (connCache.has(sql)) {
      // Opcional: liberar el viejo si se va a reemplazar, pero aquí solo actualizamos ref
      connCache.set(sql, stmt);
      return;
    }

    // Control de tamaño: LRU simple eliminando la primera entrada (la más vieja)
    if (connCache.size >= this.maxCacheSize) {
      const firstKey = connCache.keys().next().value;
      const oldStmt = connCache.get(firstKey);
      if (oldStmt) {
        // Liberar recursos en servidor Firebird
        oldStmt.free(() => {});
      }
      connCache.delete(firstKey);
    }

    connCache.set(sql, stmt);
  }

  /**
   * Limpia el cache de una conexión física específica.
   * Se llama al hacer detach (devolver al pool) o close.
   * @param {object} db - Conexión física
   */
  _clearConnCache(db) {
    const connCache = this._stmtCache.get(db);
    if (connCache) {
      for (const stmt of connCache.values()) {
        stmt.free(() => {}); // Liberar todos los statements de esta conexión
      }
      connCache.clear();
      this._stmtCache.delete(db);
    }
  }

  /**
   * Reserva una conexión del pool para transacciones.
   * @param {object} poolInstance
   * @returns {Promise<object>} Conexión reservada
   */
  async reserveConnection(poolInstance) {
    return new Promise((resolve, reject) => {
      poolInstance.get((err, db) => {
        if (err) return reject(err);
        resolve(db);
      });
    });
  }

  /**
   * Libera una conexión reservada y la devuelve al pool.
   * Limpia el cache de statements de esa conexión para evitar fugas.
   * @param {object} connection - Conexión reservada
   */
  async releaseConnection(connection) {
    if (connection && typeof connection.detach === 'function') {
      // IMPORTANTE: Limpiar statements preparados ANTES de devolver al pool.
      // Si no lo hacemos, el statement queda "colgado" en una conexión
      // que vuelve al pool, y si otra request la usa, el statement es inválido.
      this._clearConnCache(connection);
      connection.detach();
    }
  }

  /**
   * Inicia una transacción nativa en la conexión reservada
   * @param {object} connection - Conexión reservada
   */
  async startTransaction(connection) {
    return new Promise((resolve, reject) => {
      connection.transaction({}, (err, fb) => {
        if (err) return reject(err);
        if (!fb) return reject(new Error('Failed to start transaction'));
        connection.__nativeTransaction = fb;
        resolve();
      });
    });
  }

  /**
   * Confirma la transacción nativa
   * @param {object} connection - Conexión con transacción activa
   */
  async commit(connection) {
    const tx = connection.__nativeTransaction;
    if (!tx) throw new Error('No active transaction on this connection');
    return new Promise((resolve, reject) => {
      tx.commit(err => {
        delete connection.__nativeTransaction;
        if (err) return reject(err);
        resolve();
      });
    });
  }

  /**
   * Revierte la transacción nativa
   * @param {object} connection - Conexión con transacción activa
   */
  async rollback(connection) {
    const tx = connection.__nativeTransaction;
    if (!tx) throw new Error('No active transaction on this connection');
    return new Promise((resolve, reject) => {
      tx.rollback(err => {
        delete connection.__nativeTransaction;
        if (err) return reject(err);
        resolve();
      });
    });
  }

  /**
   * Cierra el pool completamente.
   * Limpia TODOS los caches de TODAS las conexiones.
   * @param {object} poolInstance
   */
  async close(poolInstance) {
    // WeakMap no es iterable directamente; los statements se liberan al cerrar
    // cada conexión del pool. No resolver hasta que el driver confirme el cierre.
    this._stmtCache = new WeakMap();

    return new Promise((resolve, reject) => {
      poolInstance.destroy((error) => {
        if (error) return reject(error);
        resolve();
      });
    });
  }
}