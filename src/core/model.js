import { DatabaseError, ValidationError } from './errors.js';
import { HasMany } from './associations/has-many.js';
import { BelongsTo } from './associations/belongs-to.js';
import { HasOne } from './associations/has-one.js';
import { BelongsToMany } from './associations/belongs-to-many.js';

/**
 * Clase base para todos los modelos del ORM.
 * Incluye AssociationMixin para definir relaciones entre modelos.
 */
export class Model {
  /**
   * Mapa de asociaciones registradas para este modelo.
   * Clave: alias de la asociación (ej: 'pagos', 'contrato')
   * Valor: Objeto con metadata completa de la asociación.
   * @type {Map<string, object>}
   */
  static get associations() {
    if (!this._associations) {
      this._associations = new Map();
    }
    return this._associations;
  }
  static set associations(map) {
    this._associations = map;
  }

  /**
   * @param {object} values - Datos iniciales de la instancia
   */
  constructor(values = {}) {
    // Normalizar claves y traducir nombres físicos de columna (field) al atributo canónico del modelo.
    this.dataValues = {};
    const attributes = this.constructor.attributes || {};
    const fieldsToAttributes = new Map();
    for (const [attributeName, attribute] of Object.entries(attributes)) {
      const physicalField = attribute?.field || attributeName;
      fieldsToAttributes.set(physicalField.toLowerCase(), attributeName);
      fieldsToAttributes.set(attributeName.toLowerCase(), attributeName);
    }

    for (const key in values) {
      let normalizedKey = key.toLowerCase();
      // Para alias cualificado "tabla.campo", usar la última parte como campo.
      if (normalizedKey.includes('.')) normalizedKey = normalizedKey.split('.').pop();
      const attributeName = fieldsToAttributes.get(normalizedKey) || key;
      this.dataValues[attributeName] = values[key];
    }

    // Aplicar valores por defecto (defaultValue) si no vienen en values
    for (const [attributeName, attribute] of Object.entries(attributes)) {
      const val = this.dataValues[attributeName];
      if ((val === undefined || val === null) && attribute?.defaultValue !== undefined) {
        this.dataValues[attributeName] = typeof attribute.defaultValue === 'function'
          ? attribute.defaultValue()
          : attribute.defaultValue;
      }
    }

    // Proxy para acceder a dataValues directamente como propiedades (case-insensitive)
    return new Proxy(this, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(target.dataValues, prop)) {
          return target.dataValues[prop];
        }
        // Buscar en dataValues de forma case-insensitive
        const lowerProp = prop.toString().toLowerCase();
        for (const [key, val] of Object.entries(target.dataValues)) {
          if (key.toLowerCase() === lowerProp) {
            return val;
          }
        }
        return undefined;
      },
      set(target, prop, value) {
        if (prop in target) {
          target[prop] = value;
        } else {
          target.dataValues[prop.toString().toLowerCase()] = value;
        }
        return true;
      },
    });
  }

  /**
   * Método para obtener los datos puros
   */
  toJSON() {
    return { ...this.dataValues };
  }

  /**
   * Dispara un hook si existe
   */
  static async triggerHook(hookName, instanceOrValues, options = {}) {
    const hook = this.hooks[hookName];
    if (hook && typeof hook === 'function') {
      await hook(instanceOrValues, options);
    }
  }

  /**
   * Valida la instancia según las definiciones de los atributos
   * @throws {ValidationError} Si alguna validación falla
   */
  validate() {
    const attributes = this.constructor.attributes;
    const pk = this.constructor.primaryKeyAttribute;

    for (const [attrName, attrDef] of Object.entries(attributes)) {
      // Clave primaria generada por la BD se omite de validación allowNull obligatoria
      if (attrName === pk) continue;

      const value = this.dataValues[attrName];

      // Validación allowNull
      if (attrDef.allowNull === false && (value === null || value === undefined)) {
        throw new ValidationError(`${attrName} no puede ser nulo (allowNull: false)`);
      }
    }
  }

  /**
   * Inserta un nuevo registro
   */
  static async create(values, options = {}) {
    try {
      await this.triggerHook('beforeCreate', values, options);

      const instance = new this(values);
      // Validar siempre antes de insertar
      instance.validate();

      const { sql, params } = this.sequelize.dialect.queryGenerator.insertQuery(this, values);
      const result = await this.sequelize.query(sql, params, { transaction: options.transaction });

      // Si la BD regresó el PK generado (vía RETURNING), asignarlo a la instancia
      if (result) {
        const row = Array.isArray(result) ? result[0] : result;
        if (row && typeof row === 'object') {
          const pk = this.primaryKeyAttribute;
          const pkField = this.attributes[pk]?.field || pk;

          // Buscar el PK en el resultado (puede venir con nombre físico o lógico)
          for (const [key, val] of Object.entries(row)) {
            const upperKey = key.toUpperCase();
            if (upperKey === pk.toUpperCase() || upperKey === pkField.toUpperCase()) {
              // Asignar solo una vez, usando el nombre lógico del atributo
              if (instance.dataValues[pk] !== val) {
                instance.dataValues[pk] = val;
                instance[pk] = val;
              }
            }
          }
        }
      }

      await this.triggerHook('afterCreate', instance, options);
      return instance;
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new DatabaseError(`Error al insertar en ${this.tableName}: ${error.message}`);
    }
  }

  /**
   * Actualiza registros
   */
  static async update(values, options) {
    try {
      await this.triggerHook('beforeUpdate', values, options);
      const { sql, params } = this.sequelize.dialect.queryGenerator.updateQuery(this, values, options);
      const result = await this.sequelize.query(sql, params, options);
      await this.triggerHook('afterUpdate', values, options);
      return result;
    } catch (error) {
      throw new DatabaseError(`Error al actualizar en ${this.tableName}: ${error.message}`);
    }
  }

  /**
   * Elimina registros
   */
  static async destroy(options) {
    try {
      await this.triggerHook('beforeDestroy', options);
      const { sql, params } = this.sequelize.dialect.queryGenerator.deleteQuery(this, options);
      const result = await this.sequelize.query(sql, params, options);
      await this.triggerHook('afterDestroy', options);
      return result;
    } catch (error) {
      throw new DatabaseError(`Error al eliminar en ${this.tableName}: ${error.message}`);
    }
  }

  /**
   * Busca registros
   */
  static async findAll(options = {}) {
    try {
      const { sql, params } = this.sequelize.dialect.queryGenerator.selectQuery(this, options);
      // Pasamos options para soporte de transaction
      const rows = await this.sequelize.query(sql, params, options);

      if (options.include && rows.length > 0) {
        return this.groupIncludes(rows, options);
      }

      return rows.map(row => new this(row));
    } catch (error) {
      throw new DatabaseError(`Error al consultar ${this.tableName}: ${error.message}`);
    }
  }

  /**
   * Busca un único registro
   */
  static async findOne(options = {}) {
    const results = await this.findAll({ ...options, limit: 1 });
    return results[0] || null;
  }

  /**
   * Busca por clave primaria
   */
  static async findByPk(id, options = {}) {
    // Usar el nombre real de la columna de la PK (field o el nombre del atributo)
    const pkAttrName = this.primaryKeyAttribute;
    const pkAttr = this.attributes[pkAttrName];
    const pkColumn = pkAttr?.field || pkAttrName;
    return this.findOne({ ...options, where: { [pkColumn]: id } });
  }

  /**
   * Cuenta registros
   */
  static async count(options = {}) {
    try {
      const { sql, params } = this.sequelize.dialect.queryGenerator.countQuery(this, options);
      const results = await this.sequelize.query(sql, params, options);
      // Firebird devuelve COUNT en primera columna (COUNT, count, o nombre del alias)
      const firstRow = results[0] || {};
      const countValue = firstRow.COUNT ?? firstRow.count ?? Object.values(firstRow)[0] ?? 0;
      return parseInt(countValue, 10);
    } catch (error) {
      throw new DatabaseError(`Error al contar ${this.tableName}: ${error.message}`);
    }
  }

  /**
   * Guarda una instancia (INSERT o UPDATE según si tiene PK)
   */
  async save(options = {}) {
    try {
      await this.constructor.triggerHook('beforeSave', this, options);

      // Validar
      this.validate();

      const primaryKey = this.constructor.primaryKeyAttribute;
      const pkValue = this[primaryKey];

      if (pkValue !== undefined && pkValue !== null) {
        // UPDATE
        const { sql, params } = this.constructor.sequelize.dialect.queryGenerator.updateQuery(this.constructor, this.dataValues, { where: { [primaryKey]: pkValue } });
        await this.constructor.sequelize.query(sql, params, options);
      } else {
        // INSERT
        const { sql, params } = this.constructor.sequelize.dialect.queryGenerator.insertQuery(this.constructor, this.dataValues);
        const result = await this.constructor.sequelize.query(sql, params, options);

        // Si la BD regresó el PK generado (vía RETURNING), asignarlo a la instancia
        if (result && result.length > 0) {
          const row = Array.isArray(result) ? result[0] : result;
          if (row && typeof row === 'object') {
            const pkAttrDef = this.constructor.attributes[primaryKey];
            const pkField = pkAttrDef?.field || primaryKey;

            for (const [key, val] of Object.entries(row)) {
              const upperKey = key.toUpperCase();
              if (upperKey === primaryKey.toUpperCase() || upperKey === pkField.toUpperCase()) {
                // Asignar solo una vez, usando el nombre lógico del atributo
                if (this.dataValues[primaryKey] !== val) {
                  this.dataValues[primaryKey] = val;
                  this[primaryKey] = val;
                }
              }
            }
          }
        }
      }

      await this.constructor.triggerHook('afterSave', this, options);
      return this;
    } catch (error) {
      throw new DatabaseError(`Error al guardar: ${error.message}`);
    }
  }

  /**
   * Agrupa filas aplanadas de un JOIN en objetos anidados.
   */
  static groupIncludes(rows, options) {
    const resultMap = new Map();

    // Pre-procesar includes para obtener las asociaciones reales
    const includesWithAssoc = (options.include || []).map(include => {
      const targetModel = include.model || include;
      const optionsAs = include.as || include.model?.as;

      // Buscar la asociación registrada en el modelo
      let association = this.associations?.get(optionsAs);

      if (!association && !optionsAs) {
        // Fallback: buscar por targetModel
        for (const assoc of this.associations.values()) {
          if (assoc.targetModel === targetModel) {
            association = assoc;
            break;
          }
        }
      }

      return { targetModel, association, isCollection: association?.isCollection?.() ?? false, alias: association?.as };
    });

    for (const row of rows) {
      // Normalizar claves a MAYÚSCULAS. Los alias cortos usan prefijos derivados
      // de las tablas; se resuelven mediante el mapa de alias generado para el SELECT.
      const normalizedRow = {};
      for (const key in row) normalizedRow[key.toUpperCase()] = row[key];

      const { aliasesByTable } = this.sequelize.dialect.queryGenerator._buildResultColumnAliases(
        this,
        options.include || []
      );
      const parentColumnAliases = aliasesByTable.get(this.tableName);
      const primaryKeyField = this.attributes[this.primaryKeyAttribute]?.field || this.primaryKeyAttribute || 'id';
      const pkAlias = parentColumnAliases.get(primaryKeyField);
      const pkValue = normalizedRow[pkAlias.toUpperCase()];

      let parentInstance = resultMap.get(pkValue);
      if (!parentInstance) {
        const parentData = {};
        for (const [attributeName, attribute] of Object.entries(this.attributes)) {
          const fieldName = attribute?.field || attributeName;
          const columnAlias = parentColumnAliases.get(fieldName);
          if (Object.prototype.hasOwnProperty.call(normalizedRow, columnAlias.toUpperCase())) {
            parentData[attributeName.toLowerCase()] = normalizedRow[columnAlias.toUpperCase()];
          }
        }
        parentInstance = new this(parentData);
        // Inicializar arrays/objetos para cada relación usando el alias real
        for (const inc of includesWithAssoc) {
          if (inc.alias) {
            parentInstance.dataValues[inc.alias] = inc.isCollection ? [] : null;
          }
        }
        resultMap.set(pkValue, parentInstance);
      }

      // Procesar cada include con su asociación real
      for (const { targetModel, association, isCollection, alias } of includesWithAssoc) {
        if (!alias) continue;

        const targetColumnAliases = aliasesByTable.get(targetModel.tableName);
        const childData = {};
        let hasChildData = false;

        for (const [attributeName, attribute] of Object.entries(targetModel.attributes)) {
          const fieldName = attribute?.field || attributeName;
          const columnAlias = targetColumnAliases.get(fieldName);
          if (Object.prototype.hasOwnProperty.call(normalizedRow, columnAlias.toUpperCase())) {
            const value = normalizedRow[columnAlias.toUpperCase()];
            childData[attributeName.toLowerCase()] = value;
            if (value !== null) hasChildData = true;
          }
        }

        if (hasChildData) {
          // Usar el alias real de la asociación (no hardcoded plural)
          if (isCollection) {
            if (!parentInstance.dataValues[alias]) parentInstance.dataValues[alias] = [];
            parentInstance.dataValues[alias].push(new targetModel(childData));
          } else {
            parentInstance.dataValues[alias] = new targetModel(childData);
          }
        }
      }
    }
    return Array.from(resultMap.values());
  }

  // ============================================================
  // ASSOCIATION MIXIN - Métodos estáticos para definir relaciones
  // ============================================================

  /**
   * Define una relación Uno-a-Muchos (HasMany).
   * Ej: Contrato.hasMany(Pago, { foreignKey: 'IDSCONTRATO' })
   * La FK vive en el modelo DESTINO (Pago).
   *
   * @param {Model} target - Modelo destino (ej: Pago)
   * @param {object} options
   * @param {string} [options.foreignKey] - Nombre de la FK en el modelo destino (ej: 'IDSCONTRATO'). Por defecto: 'sourceModelNameId' en minúsculas.
   * @param {string} [options.as] - Alias para el include (ej: 'pagos'). Por defecto: nombre del modelo destino en plural/minúsculas.
   * @param {string} [options.sourceKey] - Clave primaria en el modelo origen (ej: 'IDSCONTRATO'). Por defecto: PK del origen.
   * @param {boolean} [options.onDelete] - Comportamiento ON DELETE (CASCADE, SET NULL, RESTRICT). Solo informativo para migraciones.
   */
  static hasMany(target, options = {}) {
    const association = new HasMany(this, target, {
      ...options,
      as: options.as,
      foreignKey: options.foreignKey,
      sourceKey: options.sourceKey,
    });

    // Override alias por compatibilidad si se pasó options.as
    if (options.as) association.as = options.as;

    this.associations.set(association.as, association);
    this._addAssociationAccessors(association);

    return association;
  }

  /**
   * Define una relación Inversa Uno-a-Uno (BelongsTo).
   * Ej: Pago.belongsTo(Contrato, { foreignKey: 'IDSCONTRATO' })
   * La FK vive en EL MISMO modelo (Pago).
   *
   * @param {Model} target - Modelo destino/padre (ej: Contrato)
   * @param {object} options
   * @param {string} [options.foreignKey] - Nombre de la FK en ESTE modelo (ej: 'IDSCONTRATO'). Por defecto: 'targetModelNameId'.
   * @param {string} [options.as] - Alias para el include (ej: 'contrato'). Por defecto: nombre del modelo destino en minúsculas.
   * @param {string} [options.targetKey] - Clave primaria en el modelo destino (ej: 'IDSCONTRATO'). Por defecto: PK del destino.
   * @param {boolean} [options.allowNull] - Si la FK puede ser nula. Default true.
   */
  static belongsTo(target, options = {}) {
    const association = new BelongsTo(this, target, {
      ...options,
      as: options.as,
      foreignKey: options.foreignKey,
      targetKey: options.targetKey,
    });

    if (options.as) association.as = options.as;

    this.associations.set(association.as, association);
    this._addAssociationAccessors(association);

    return association;
  }

  /**
   * Define una relación Uno-a-Uno (HasOne).
   * Similar a HasMany pero la FK vive en el destino y se espera 0 o 1 registro.
   *
   * @param {Model} target - Modelo destino
   * @param {object} options - Mismas opciones que hasMany
   */
  static hasOne(target, options = {}) {
    const association = new HasOne(this, target, {
      ...options,
      as: options.as,
      foreignKey: options.foreignKey,
      sourceKey: options.sourceKey,
      // has-one es colección de tamaño 1
      isOne: true,
    });

    if (options.as) association.as = options.as;

    this.associations.set(association.as, association);
    this._addAssociationAccessors(association, true);
    return association;
  }

  /**
   * Define una relación Muchos-a-Muchos (BelongsToMany).
   * Requiere una tabla intermedia (through).
   *
   * @param {Model} target - Modelo destino
   * @param {object} options
   * @param {string|Model} options.through - Tabla intermedia (nombre string o Modelo)
   * @param {string} [options.foreignKey] - FK en tabla intermedia apuntando a origen
   * @param {string} [options.otherKey] - FK en tabla intermedia apuntando a destino
   * @param {string} [options.as] - Alias
   */
  static belongsToMany(target, options = {}) {
    if (!options.through) {
      throw new Error('belongsToMany requiere opción "through" (tabla intermedia)');
    }

    const association = new BelongsToMany(this, target, {
      ...options,
      as: options.as,
      foreignKey: options.foreignKey,
      otherKey: options.otherKey,
    });

    if (options.as) association.as = options.as;

    this.associations.set(association.as, association);
    this._addAssociationAccessors(association);

    return association;
  }

  /**
   * Añade métodos de acceso dinámicos a las instancias del modelo origen.
   * Ej: hasMany('pagos') -> instancia.getPagos(), instancia.addPago(), instancia.setPagos(), instancia.hasPago()
   *
   * @param {object} association - Metadata de la asociación
   * @param {boolean} isSingular - Si es HAS_ONE/BELONGS_TO (devuelve objeto único)
   */
  static _addAssociationAccessors(association, isSingular = false) {
    const source = association.sourceModel;
    const as = association.as;
    const capitalizedAs = as.charAt(0).toUpperCase() + as.slice(1);
    const isMany = association instanceof HasMany || association instanceof BelongsToMany;
    const isBelongsTo = association instanceof BelongsTo;

    // Getter: getPagos() / getContrato()
    source.prototype[`get${capitalizedAs}`] = async function(options = {}) {
      const target = association.targetModel;
      const fk = association.foreignKey;
      const sourceKey = association.sourceKey || association.targetKey;

      if (isBelongsTo) {
        // BelongsTo: La FK está en THIS instancia, buscamos el target por su PK
        const targetValue = this[fk];
        if (targetValue === null || targetValue === undefined) return isSingular ? null : [];
        return target.findByPk(targetValue, options);
      } else {
        // HasMany / HasOne / BelongsToMany: La FK está en target, filtramos por this[sourceKey]
        const sourceValue = this[sourceKey];
        if (association instanceof BelongsToMany) {
          const throughTable = typeof association.through === 'string'
            ? association.through
            : association.through.tableName;
          const otherKey = association.otherKey;
          const sql =
            `SELECT ${target.tableName}.* FROM ${target.tableName} ` +
            `INNER JOIN ${throughTable} ON ${target.tableName}.${association.targetKey} = ${throughTable}.${otherKey} ` +
            `WHERE ${throughTable}.${fk} = ?`;
          const rows = await this.constructor.sequelize.query(sql, [sourceValue], options);
          return rows.map((row) => new target(row));
        }
        const where = { [fk]: sourceValue };
        return isSingular ? target.findOne({ where, ...options }) : target.findAll({ where, ...options });
      }
    };

    // Solo para relaciones de colección (HasMany, BelongsToMany)
    if (isMany) {
      // addPago(pago) / addPagos([pago1, pago2])
      source.prototype[`add${capitalizedAs}`] = async function(instances, options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey || association.targetKey;
        const sourceValue = this[sourceKey];

        const items = Array.isArray(instances) ? instances : [instances];
        for (const item of items) {
          let targetInstance;
          if (item instanceof target) {
            targetInstance = item;
          } else if (item && typeof item === 'object') {
            targetInstance = await target.create(item, options);
          } else {
            continue;
          }

          if (association instanceof BelongsToMany) {
            const throughTable = typeof association.through === 'string'
              ? association.through
              : association.through.tableName;
            const sql = `INSERT INTO ${throughTable} (${fk}, ${association.otherKey}) VALUES (?, ?)`;
            await this.constructor.sequelize.query(
              sql,
              [sourceValue, targetInstance[association.targetKey]],
              options
            );
          } else {
            targetInstance[fk] = sourceValue;
            await targetInstance.save(options);
          }
        }
      };

      // setPagos([pago1, pago2]) - Reemplaza toda la colección
      source.prototype[`set${capitalizedAs}`] = async function(instances, options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey || association.targetKey;
        const sourceValue = this[sourceKey];

        if (association instanceof BelongsToMany) {
          const throughTable = typeof association.through === 'string'
            ? association.through
            : association.through.tableName;
          await this.constructor.sequelize.query(
            `DELETE FROM ${throughTable} WHERE ${fk} = ?`,
            [sourceValue],
            options
          );
          if (instances && instances.length > 0) {
            await this[`add${capitalizedAs}`](instances, options);
          }
          return;
        }

        // 1. Desasociar actuales (SET NULL o DELETE según onDelete)
        const current = await target.findAll({ where: { [fk]: sourceValue } });
        for (const item of current) {
          if (association.onDelete === 'CASCADE') {
            await item.destroy(options);
          } else {
            item[fk] = null;
            await item.save(options);
          }
        }

        // 2. Asociar nuevos
        if (instances && instances.length > 0) {
          await this[`add${capitalizedAs}`](instances, options);
        }
      };

      // hasPago(pago) - Verifica si un item está en la colección
      source.prototype[`has${capitalizedAs}`] = async function(instance, options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey || association.targetKey;
        const sourceValue = this[sourceKey];

        const targetPk = instance instanceof target
          ? instance[target.primaryKeyAttribute || 'id']
          : instance;
        if (association instanceof BelongsToMany) {
          const throughTable = typeof association.through === 'string'
            ? association.through
            : association.through.tableName;
          const rows = await this.constructor.sequelize.query(
            `SELECT 1 FROM ${throughTable} WHERE ${fk} = ? AND ${association.otherKey} = ?`,
            [sourceValue, targetPk],
            options
          );
          return rows.length > 0;
        }

        const found = await target.findOne({
          where: { [fk]: sourceValue, [target.primaryKeyAttribute || 'id']: targetPk },
          ...options
        });
        return !!found;
      };

      // countPagos()
      source.prototype[`count${capitalizedAs}`] = async function(options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey || association.targetKey;
        const sourceValue = this[sourceKey];
        if (association instanceof BelongsToMany) {
          const throughTable = typeof association.through === 'string'
            ? association.through
            : association.through.tableName;
          const rows = await this.constructor.sequelize.query(
            `SELECT COUNT(*) AS CNT FROM ${throughTable} WHERE ${fk} = ?`,
            [sourceValue],
            options
          );
          const firstRow = rows[0] || {};
          const count = firstRow.COUNT ?? firstRow.count ?? Object.values(firstRow)[0] ?? 0;
          return parseInt(count, 10);
        }
        return target.count({ where: { [fk]: sourceValue }, ...options });
      };
    } else if (isSingular || isBelongsTo) {
      // Setter para singular: setContrato(contrato)
      source.prototype[`set${capitalizedAs}`] = async function(instance, options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const targetKey = association.targetModelKey;

        if (instance === null || instance === undefined) {
          this[fk] = null;
          return this.save(options);
        }

        if (instance instanceof target) {
          this[fk] = instance[targetKey];
        } else if (typeof instance === 'object') {
          const created = await target.create(instance, options);
          this[fk] = created[targetKey];
        }
        return this.save(options);
      };

      // Create para singular: createContrato({ nombre: 'X' })
      source.prototype[`create${capitalizedAs}`] = async function(values, options = {}) {
        const target = association.targetModel;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey || association.targetKey;
        const sourceValue = this[sourceKey];

        return target.create({ ...values, [fk]: sourceValue }, options);
      };
    }
  }
}