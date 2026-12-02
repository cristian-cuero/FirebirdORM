import { Op } from './operators.js';
import { Fn, Col, Literal, Cast } from './functions.js';

/**
 * Generador de consultas SQL para Firebird.
 * Adapta SQL según versión detectada (Dialect).
 */
export class QueryGenerator {
  constructor(dialect) {
    this.dialect = dialect;
  }

  /**
   * INSERT query
   */
  insertQuery(model, data) {
    const pk = model.primaryKeyAttribute;
    const pkField = model.attributes[pk]?.field || pk;

    const filteredData = { ...data };
    let omitPkInInsert = false;
    if (pk && (filteredData[pk] === undefined || filteredData[pk] === null) && (filteredData[pkField] === undefined || filteredData[pkField] === null)) {
      delete filteredData[pk];
      delete filteredData[pkField];
      omitPkInInsert = true;
    }

    const keys = Object.keys(filteredData);
    let sql = `INSERT INTO ${model.tableName} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;

    if (omitPkInInsert && pkField) {
      sql += ` RETURNING ${pkField}`;
    }

    return { sql, params: Object.values(filteredData) };
  }

  /**
   * UPDATE query
   */
  updateQuery(model, data, options) {
    const keys = Object.keys(data);
    const setClause = keys.map(key => `${key} = ?`).join(', ');
    const where = this.parseWhere(options.where);
    const sql = `UPDATE ${model.tableName} SET ${setClause} WHERE ${where.sql}`;
    return { sql, params: [...Object.values(data), ...where.params] };
  }

  /**
   * DELETE query
   */
  deleteQuery(model, options) {
    const where = this.parseWhere(options.where);
    const sql = `DELETE FROM ${model.tableName} WHERE ${where.sql}`;
    return { sql, params: where.params };
  }

  /**
   * SELECT query con soporte para:
   * - columns explícitas
   * - where con operadores (Op)
   * - include (JOINs básicos)
   * - order
   * - limit/offset (paginación adaptada a versión FB)
   */
  selectQuery(model, options = {}) {
    const hasIncludes = Boolean(options.include?.length);
    // Firebird limita identificadores a 31 caracteres; mantener aliases cortos
    // en eager loading y el formato histórico tabla.campo en consultas normales.
    const resultAliases = hasIncludes
      ? this._buildResultColumnAliases(model, options.include)
      : null;
    const tableAliases = resultAliases?.tableAliases || null;
    const usedResultColumnAliases = new Set();
    const formatResultColumn = (tableName, field) => {
      if (!hasIncludes) return `${tableName}.${field}`;
      const alias = resultAliases.aliasesByTable
        .get(tableName)
        ?.get(field) || this._buildUniqueResultColumnAlias(
          tableAliases.get(tableName),
          field,
          usedResultColumnAliases
        );
      return `${tableName}.${field} AS "${alias}"`;
    };

    // 1. Columnas a seleccionar
    let columns = options.attributes
      ? options.attributes.map(attr =>
          typeof attr === 'string'
            ? formatResultColumn(model.tableName, model.attributes[attr]?.field || attr)
            : this._formatAttribute(attr, model.tableName)
        )
      : Object.keys(model.attributes).map(key => formatResultColumn(model.tableName, model.attributes[key]?.field || key));

    // 2. JOINs (include)
    let joins = '';
    if (options.include) {
      const { joinSql, joinColumns } = this._buildJoins(
        model,
        options.include,
        tableAliases || this._buildResultTableAliases(model, options.include),
        usedResultColumnAliases,
        resultAliases?.aliasesByTable
      );
      joins = joinSql;
      columns = [...columns, ...joinColumns];
    }

    // 3. WHERE (calificado con model.tableName solo si hay includes para evitar ambigüedades)
    const where = this.parseWhere(options.where, hasIncludes ? model.tableName : null);
    const whereClause = where.sql ? ` WHERE ${where.sql}` : '';

    // 4. ORDER BY
    const orderClause = this._buildOrderClause(model, options.order);

    // 5. LIMIT/OFFSET (paginación)
    // Si hay include + limit, necesitamos subquery para aplicar el limit solo al modelo principal
    const needsSubquery = hasIncludes && (options.limit || options.offset);

    let sql;
    let params = [...where.params]; // Parámetros base (WHERE)

    if (needsSubquery) {
      // Estrategia con subquery: limitar el modelo principal antes del JOIN
      const pagination = this._buildPagination(options.limit, options.offset);
      const pkField = model.attributes[model.primaryKeyAttribute]?.field || model.primaryKeyAttribute;

      // Subquery: SELECT PK FROM tabla WHERE ... ORDER BY ... LIMIT/OFFSET
      let subquerySql = `SELECT ${pkField} FROM ${model.tableName}${whereClause}${orderClause}`;
      let subqueryParams = [...where.params];

      if (pagination.sql) {
        const pagSql = pagination.sql.trim();
        if (pagSql.startsWith('FIRST') || pagSql.startsWith('SKIP')) {
          subquerySql = subquerySql.replace('SELECT', `SELECT ${pagSql}`);
          subqueryParams = [...pagination.params, ...subqueryParams];
        } else {
          subquerySql += ` ${pagSql}`;
          subqueryParams = [...subqueryParams, ...pagination.params];
        }
      }

      // Query principal: SELECT cols FROM tabla WHERE PK IN (subquery) + JOINs
      sql = `SELECT ${columns.join(', ')} FROM ${model.tableName}${joins} WHERE ${model.tableName}.${pkField} IN (${subquerySql})`;
      params = subqueryParams;

    } else {
      // Estrategia normal: sin subquery
      const pagination = this._buildPagination(options.limit, options.offset);
      sql = `SELECT ${columns.join(', ')} FROM ${model.tableName}${joins}${whereClause}${orderClause}`;

      if (pagination.sql) {
        const pagSql = pagination.sql.trim();
        if (pagSql.startsWith('FIRST') || pagSql.startsWith('SKIP')) {
          sql = sql.replace('SELECT', `SELECT ${pagSql}`);
          params = [...pagination.params, ...params];
        } else {
          sql += ` ${pagSql}`;
          params = [...params, ...pagination.params];
        }
      }
    }

    this._logSql('SELECT', sql, params);

    return { sql, params };
  }

  _logSql(context, sql, params) {
    this.dialect?.logger?.debug?.(`[QueryGenerator:${context}]`, { sql, params });
  }

  /**
   * Construye cláusula ORDER BY
   * Acepta formatos: [['field', 'ASC']], [['table', 'field', 'ASC']], ['field']
   */
  _buildOrderClause(model, order) {
    if (!order || !order.length) return '';

    const orderParts = order.map(item => {
      // Si es array de 3 elementos: [table, field, direction]
      if (Array.isArray(item) && item.length === 3) {
        const [table, field, direction] = item;
        const dir = direction?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        return `${table}.${field} ${dir}`;
      }
      // Si es array de 2 elementos: [field, direction] o [table, field]
      if (Array.isArray(item) && item.length === 2) {
        const [field, direction] = item;
        const dir = direction?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        // Si field contiene un punto, asumimos que es "table.field"
        if (field.includes('.')) {
          return `${field} ${dir}`;
        }
        return `${model.tableName}.${field} ${dir}`;
      }
      // String simple: 'field' o 'table.field'
      if (typeof item === 'string') {
        if (item.includes('.')) {
          return `${item} ASC`;
        }
        return `${model.tableName}.${item} ASC`;
      }
      return '';
    }).filter(Boolean);

    return orderParts.length ? ` ORDER BY ${orderParts.join(', ')}` : '';
  }

  /**
   * Parsea objeto where a SQL + params
   * Soporta operadores de Op, nesting AND/OR, y valores especiales (null, arrays)
   */
  parseWhere(where, defaultTableName = null) {
    if (!where || Object.keys(where).length === 0) {
      return { sql: '', params: [] };
    }

    const conditions = [];
    const params = [];

    for (const [key, value] of Object.entries(where)) {
      // Operadores lógicos especiales
      if (key === Op.and || key === '$and') {
        const subConditions = value.map(w => this.parseWhere(w, defaultTableName));
        conditions.push(`(${subConditions.map(c => c.sql).filter(s => s).join(' AND ')})`);
        subConditions.forEach(c => params.push(...c.params));
        continue;
      }
      if (key === Op.or || key === '$or') {
        const subConditions = value.map(w => this.parseWhere(w, defaultTableName));
        conditions.push(`(${subConditions.map(c => c.sql).filter(s => s).join(' OR ')})`);
        subConditions.forEach(c => params.push(...c.params));
        continue;
      }

      // Si hay defaultTableName y el campo no tiene punto ni es literal/función, calificarlo
      let fieldKey = key;
      if (defaultTableName && !key.includes('.') && !key.startsWith('$')) {
        fieldKey = `${defaultTableName}.${key}`;
      }

      // Campo normal con posible operador
      const condition = this._parseCondition(fieldKey, value);
      if (condition.sql) {
        conditions.push(condition.sql);
        params.push(...condition.params);
      }
    }

    return { sql: conditions.join(' AND '), params };
  }

  /**
   * Parsea una condición individual: campo -> valor/operador
   */
  _parseCondition(field, value) {
    // Si el valor es un objeto con operadores: { [Op.gt]: 10, [Op.lt]: 20 }
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Fn) && !(value instanceof Col) && !(value instanceof Literal) && !(value instanceof Cast)) {
      const ops = [];
      const opParams = [];

      for (const [op, opValue] of Object.entries(value)) {
        const parsed = this._parseOperator(field, op, opValue);
        if (parsed.sql) {
          ops.push(parsed.sql);
          opParams.push(...parsed.params);
        }
      }

      return { sql: ops.join(' AND '), params: opParams };
    }

    // Valor simple (igualdad)
    return this._parseOperator(field, Op.eq, value);
  }

  /**
   * Parsea un operador específico
   */
  _parseOperator(field, operator, value) {
    const params = [];

    // Manejar Fn, Col, Literal, Cast como valores
    const isSpecial = value instanceof Fn || value instanceof Col || value instanceof Literal || value instanceof Cast;

    switch (operator) {
      case Op.eq:
      case '=':
        if (value === null) return { sql: `${field} IS NULL`, params: [] };
        if (isSpecial) return { sql: `${field} = ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} = ?`, params: [value] };

      case Op.ne:
      case '<>':
        if (value === null) return { sql: `${field} IS NOT NULL`, params: [] };
        if (isSpecial) return { sql: `${field} <> ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} <> ?`, params: [value] };

      case Op.gt:
      case '>':
        if (isSpecial) return { sql: `${field} > ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} > ?`, params: [value] };

      case Op.gte:
      case '>=':
        if (isSpecial) return { sql: `${field} >= ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} >= ?`, params: [value] };

      case Op.lt:
      case '<':
        if (isSpecial) return { sql: `${field} < ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} < ?`, params: [value] };

      case Op.lte:
      case '<=':
        if (isSpecial) return { sql: `${field} <= ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} <= ?`, params: [value] };

      case Op.like:
        if (isSpecial) return { sql: `${field} LIKE ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} LIKE ?`, params: [value] };

      case Op.notLike:
        if (isSpecial) return { sql: `${field} NOT LIKE ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} NOT LIKE ?`, params: [value] };

      case Op.in:
        if (Array.isArray(value) && value.length > 0) {
          const placeholders = value.map(() => '?').join(', ');
          return { sql: `${field} IN (${placeholders})`, params: value };
        }
        return { sql: '1=0', params: [] }; // IN vacío = false

      case Op.notIn:
        if (Array.isArray(value) && value.length > 0) {
          const placeholders = value.map(() => '?').join(', ');
          return { sql: `${field} NOT IN (${placeholders})`, params: value };
        }
        return { sql: '1=1', params: [] }; // NOT IN vacío = true

      case Op.between:
        if (Array.isArray(value) && value.length === 2) {
          if (isSpecial) {
            // No soportado fácilmente, fallback
          }
          return { sql: `${field} BETWEEN ? AND ?`, params: value };
        }
        return { sql: '1=0', params: [] };

      case Op.notBetween:
        if (Array.isArray(value) && value.length === 2) {
          return { sql: `${field} NOT BETWEEN ? AND ?`, params: value };
        }
        return { sql: '1=1', params: [] };

      case Op.is:
        if (value === null) return { sql: `${field} IS NULL`, params: [] };
        return { sql: `${field} IS ?`, params: [value] };

      default:
        // Operador desconocido: tratar como igualdad
        if (isSpecial) return { sql: `${field} = ${value.toSQL(this.dialect)}`, params: value.getParams() };
        return { sql: `${field} = ?`, params: [value] };
    }
  }

  /**
   * Assigns a short, deterministic alias prefix to each result table.
   * Prefixes retain table-name characters and are unique within the SELECT.
   */
  _buildResultTableAliases(model, includes) {
    const tableNames = [model.tableName];
    const collect = (parentModel, nestedIncludes) => {
      for (const include of nestedIncludes) {
        const targetModel = include.model || include;
        tableNames.push(targetModel.tableName);
        if (include.include) collect(targetModel, include.include);
      }
    };
    collect(model, includes);

    const aliases = new Map();
    const used = new Set();
    for (const tableName of tableNames) {
      if (aliases.has(tableName)) continue;
      const words = String(tableName).split(/[^a-zA-Z0-9]+/).filter(Boolean);
      const readable = (words.map(word => word.slice(0, 3)).join('') || 'T').toUpperCase();
      const base = readable.slice(0, 8);
      let prefix = base;
      let index = 2;
      while (used.has(prefix)) {
        const suffix = String(index++);
        prefix = `${base.slice(0, 8 - suffix.length)}${suffix}`;
      }
      used.add(prefix);
      aliases.set(tableName, prefix);
    }
    return aliases;
  }

  /** Builds a readable result-column alias, capped at Firebird's 31-character identifier limit. */
  _buildResultColumnAlias(tablePrefix, field) {
    const prefix = String(tablePrefix || 'T').replace(/[^a-zA-Z0-9_$]/g, '').slice(0, 8) || 'T';
    const normalizedField = String(field).replace(/[^a-zA-Z0-9_$]/g, '_');
    const availableFieldLength = Math.max(1, 31 - prefix.length - 1);
    return `${prefix}_${normalizedField.slice(0, availableFieldLength)}`;
  }

  /** Builds unique aliases for every selected table column, preserving table/attribute order. */
  _buildResultColumnAliases(model, includes) {
    const tableAliases = this._buildResultTableAliases(model, includes);
    const aliasesByTable = new Map();
    const usedAliases = new Set();
    const visit = (currentModel, currentIncludes) => {
      const fields = Object.entries(currentModel.attributes || {}).map(
        ([attributeName, attribute]) => attribute?.field || attributeName
      );
      aliasesByTable.set(currentModel.tableName, new Map());
      for (const field of fields) {
        const alias = this._buildUniqueResultColumnAlias(
          tableAliases.get(currentModel.tableName),
          field,
          usedAliases
        );
        aliasesByTable.get(currentModel.tableName).set(field, alias);
      }

      for (const include of currentIncludes) {
        const targetModel = include.model || include;
        visit(targetModel, include.include || []);
      }
    };
    visit(model, includes);
    return { tableAliases, aliasesByTable };
  }

  /** Adds a numeric suffix until the generated column alias is unique in this SELECT. */
  _buildUniqueResultColumnAlias(tablePrefix, field, usedAliases) {
    const baseAlias = this._buildResultColumnAlias(tablePrefix, field);
    let alias = baseAlias;
    let index = 2;

    while (usedAliases.has(alias.toUpperCase())) {
      const suffix = `_${index++}`;
      alias = `${baseAlias.slice(0, 31 - suffix.length)}${suffix}`;
    }

    usedAliases.add(alias.toUpperCase());
    return alias;
  }

  /**
   * Construye JOINs desde include usando la metadata de Association
   * Soporta dos formatos:
   *   1. include: [Post] (modelo directo)
   *   2. include: [{ model: Post, as: 'posts', required: true }] (objeto de opciones)
   */
  _buildJoins(
    model,
    includes,
    resultTableAliases = this._buildResultTableAliases(model, includes),
    usedResultColumnAliases = new Set(),
    resultAliasesByTable = null
  ) {
    let joinSql = '';
    const joinColumns = [];

    for (const include of includes) {
      const targetModel = include.model || include;
      const options = include.model ? include : {};

      // Buscar la asociación por alias (options.as) o nombre del modelo
      let association = model.associations?.get(options.as);

      if (!association && !options.as) {
        // Si no hay alias, intentar encontrar por targetModel
        for (const assoc of model.associations.values()) {
          if (assoc.targetModel === targetModel) {
            association = assoc;
            break;
          }
        }
      }

      if (!association) {
        throw new Error(
          `Asociación no definida: ${model.name} -> ${options.as || targetModel.name}. ` +
          `Debes registrar la relación usando .hasMany(), .belongsTo(), .hasOne() o .belongsToMany() antes de usar include.`
        );
      }

      // Usar la lógica de la Association (instancia de HasMany, BelongsTo, etc.)
      const joinType = options.required ? 'INNER JOIN' : (association.joinType || 'LEFT JOIN');

      // Manejo especial para BelongsToMany (tabla intermedia)
      if (association.constructor.name === 'BelongsToMany') {
        const throughTable = association.through;
        const sourceFk = association.foreignKey;     // ej: student_id
        const targetFk = association.otherKey;       // ej: course_id
        const sourcePk = association.sourceKey || 'id';
        const targetPk = association.targetKey || 'id';

        // JOIN 1: source -> through
        joinSql += ` ${joinType} ${throughTable} ON ${model.tableName}.${sourcePk} = ${throughTable}.${sourceFk}`;
        // JOIN 2: through -> target
        joinSql += ` ${joinType} ${targetModel.tableName} ON ${throughTable}.${targetFk} = ${targetModel.tableName}.${targetPk}`;

        this._logSql('BelongsToMany', joinSql, []);
      } else if (association.constructor.name === 'HasOne') {
        const joinCondition = association.getJoinCondition();
        this._logSql('HasOne JoinCondition', joinCondition, []);
        joinSql += ` ${joinType} ${targetModel.tableName} ON ${joinCondition}`;
      } else {
        const joinCondition = association.getJoinCondition();
        joinSql += ` ${joinType} ${targetModel.tableName} ON ${joinCondition}`;
      }

      this._logSql('JOIN', joinSql, []);

      // Columnas del modelo relacionado, con alias cortos y deterministas.
      const attrs = options.attributes || Object.keys(targetModel.attributes);
      for (const attr of attrs) {
        const field = targetModel.attributes[attr]?.field || attr;
        const alias = resultAliasesByTable?.get(targetModel.tableName)?.get(field)
          || this._buildUniqueResultColumnAlias(
            resultTableAliases.get(targetModel.tableName),
            field,
            usedResultColumnAliases
          );
        joinColumns.push(`${targetModel.tableName}.${field} AS "${alias}"`);
      }

      // Nested includes (recursividad)
      if (options.include) {
        const nested = this._buildJoins(
          targetModel,
          options.include,
          resultTableAliases,
          usedResultColumnAliases,
          resultAliasesByTable
        );
        joinSql += nested.joinSql;
        joinColumns.push(...nested.joinColumns);
      }
    }

    return { joinSql, joinColumns };
  }

  /**
   * Formatea atributo para SELECT (maneja fn, col, literal, cast, alias)
   */
  _formatAttribute(attr, defaultTable) {
    if (attr instanceof Fn) return `${attr.toSQL(this.dialect)}`;
    if (attr instanceof Col) return `${attr.toSQL(this.dialect)}`;
    if (attr instanceof Literal) return `${attr.toSQL(this.dialect)}`;
    if (attr instanceof Cast) return `${attr.toSQL(this.dialect)}`;

    // Array [expression, alias]
    if (Array.isArray(attr)) {
      const [expr, alias] = attr;
      if (expr instanceof Fn) return `${expr.toSQL(this.dialect)} AS "${alias}"`;
      if (expr instanceof Col) return `${expr.toSQL(this.dialect)} AS "${alias}"`;
      if (expr instanceof Literal) return `${expr.toSQL(this.dialect)} AS "${alias}"`;
      if (expr instanceof Cast) return `${expr.toSQL(this.dialect)} AS "${alias}"`;
      return `${defaultTable}.${expr} AS "${alias}"`;
    }

    return `${defaultTable}.${attr} AS "${defaultTable}.${attr}"`;
  }

  /**
   * Construye cláusula de paginación según versión Firebird
   * FB 2.5: FIRST n SKIP m
   * FB 3.0+: LIMIT n OFFSET m (o ROWS m TO n)
   */
  _buildPagination(limit, offset) {
    const params = [];

    if (!limit && !offset) return { sql: '', params: [] };

    const supportsLimitOffset = this.dialect?.supports?.('limit_offset') ?? false;
    // Corregido: LIMIT/OFFSET no es estándar en Firebird. Usar FIRST/SKIP siempre.
    const supportsOffsetFetch = this.dialect?.versionParts && this.dialect.versionParts[0] >= 4;

    if (supportsOffsetFetch) {
      // Firebird 4+: OFFSET ... ROWS FETCH NEXT ... ROWS ONLY
      let sql = '';
      if (offset) {
        sql += ` OFFSET ? ROWS`;
        params.push(offset);
      }
      if (limit) {
        sql += ` FETCH NEXT ? ROWS ONLY`;
        params.push(limit);
      }
      return { sql, params };
    } else {
      // Firebird 2.5/3.0: FIRST/SKIP
      let sql = '';
      if (limit && offset) {
        sql += ` ROWS ? TO ?`;
        params.push(offset + 1, offset + limit);
      } else if (limit) {
        sql += ` FIRST ?`;
        params.push(limit);
      } else if (offset) {
        sql += ` SKIP ?`;
        params.push(offset);
      }
      return { sql, params };
    }
  }

  /**
   * SELECT COUNT(*)
   */
  countQuery(model, options = {}) {
    const where = this.parseWhere(options.where);
    const joins = options.include ? this._buildJoins(model, options.include).joinSql : '';
    const sql = `SELECT COUNT(*) FROM ${model.tableName}${joins}${where.sql ? ` WHERE ${where.sql}` : ''}`;
    return { sql, params: where.params };
  }
}