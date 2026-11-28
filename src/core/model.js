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
  static associations = new Map();

  /**
   * @param {object} values - Datos iniciales de la instancia
   */
  constructor(values = {}) {
    // Normalizar claves a minúsculas para acceso case-insensitive
    // Manejar formato "tabla.campo" del driver
    this.dataValues = {};
    for (const key in values) {
      let normalizedKey = key.toLowerCase();
      // Si viene con alias "tabla.campo", quitar el prefijo
      if (normalizedKey.includes('.')) {
        normalizedKey = normalizedKey.split('.').pop();
      }
      this.dataValues[normalizedKey] = values[key];
    }

    // Proxy para acceder a dataValues directamente como propiedades (case-insensitive)
    return new Proxy(this, {
      get(target, prop) {
        if (prop in target) return target[prop];
        // Buscar en dataValues normalizado a minúsculas
        return target.dataValues[prop.toString().toLowerCase()];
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

    for (const [attrName, attrDef] of Object.entries(attributes)) {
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
      // Validar antes de insertar
      instance.validate();

      const { sql, params } = this.sequelize.dialect.queryGenerator.insertQuery(this, values);
      await this.sequelize.query(sql, params, { transaction: options.transaction });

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
        await this.constructor.sequelize.query(sql, params, options);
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
      // Normalizar claves a MAYÚSCULAS (Firebird/aliases) para buscar
      const normalizedRow = {};
      for (const key in row) normalizedRow[key.toUpperCase()] = row[key];

      const pkValue = normalizedRow[`${this.tableName.toUpperCase()}.ID`];

      let parentInstance = resultMap.get(pkValue);
      if (!parentInstance) {
        const parentData = {};
        for (const [key, value] of Object.entries(normalizedRow)) {
          if (key.startsWith(`${this.tableName.toUpperCase()}.`)) {
            const fieldName = key.split('.')[1].toLowerCase();
            parentData[fieldName] = value;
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

        const targetTable = targetModel.tableName.toUpperCase();
        const childData = {};
        let hasChildData = false;

        for (const [key, value] of Object.entries(normalizedRow)) {
          if (key.startsWith(`${targetTable}.`)) {
            const fieldName = key.split('.')[1].toLowerCase();
            childData[fieldName] = value;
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
    const source = association.source;
    const as = association.as;
    const capitalizedAs = as.charAt(0).toUpperCase() + as.slice(1);
    const isMany = association.type === 'HAS_MANY' || association.type === 'BELONGS_TO_MANY';
    const isBelongsTo = association.type === 'BELONGS_TO';

    // Getter: getPagos() / getContrato()
    source.prototype[`get${capitalizedAs}`] = async function(options = {}) {
      const target = association.target;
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
        if (association.type === 'BELONGS_TO_MANY') {
          // TODO: Implementar query a tabla intermedia
          return [];
        }
        const where = { [fk]: sourceValue };
        return isSingular ? target.findOne({ where, ...options }) : target.findAll({ where, ...options });
      }
    };

    // Solo para relaciones de colección (HasMany, BelongsToMany)
    if (isMany) {
      // addPago(pago) / addPagos([pago1, pago2])
      source.prototype[`add${capitalizedAs}`] = async function(instances, options = {}) {
        const target = association.target;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey;
        const sourceValue = this[sourceKey];

        const items = Array.isArray(instances) ? instances : [instances];
        for (const item of items) {
          if (item instanceof target) {
            item[fk] = sourceValue;
            await item.save(options);
          } else if (typeof item === 'object') {
            await target.create({ ...item, [fk]: sourceValue }, options);
          }
        }
      };

      // setPagos([pago1, pago2]) - Reemplaza toda la colección
      source.prototype[`set${capitalizedAs}`] = async function(instances, options = {}) {
        const target = association.target;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey;
        const sourceValue = this[sourceKey];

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
        const target = association.target;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey;
        const sourceValue = this[sourceKey];

        const targetPk = instance instanceof target ? instance[target.primaryKeyAttributes?.[0] || 'id'] : instance;
        const found = await target.findOne({
          where: { [fk]: sourceValue, [target.primaryKeyAttributes?.[0] || 'id']: targetPk },
          ...options
        });
        return !!found;
      };

      // countPagos()
      source.prototype[`count${capitalizedAs}`] = async function(options = {}) {
        const target = association.target;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey;
        const sourceValue = this[sourceKey];
        return target.count({ where: { [fk]: sourceValue }, ...options });
      };
    } else if (isSingular || isBelongsTo) {
      // Setter para singular: setContrato(contrato)
      source.prototype[`set${capitalizedAs}`] = async function(instance, options = {}) {
        const target = association.target;
        const fk = association.foreignKey;
        const targetKey = association.targetKey;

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
        const target = association.target;
        const fk = association.foreignKey;
        const sourceKey = association.sourceKey;
        const sourceValue = this[sourceKey];

        return target.create({ ...values, [fk]: sourceValue }, options);
      };
    }
  }
}