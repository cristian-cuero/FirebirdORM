import { QueryGenerator } from '../../../src/query/query-generator.js';
import { Op } from '../../../src/query/operators.js';
import { fn, col, literal, cast } from '../../../src/query/functions.js';
import { HasMany } from '../../../src/core/associations/has-many.js';
import { BelongsTo } from '../../../src/core/associations/belongs-to.js';

/**
 * Mock Dialect para controlar features según versión Firebird
 */
function createMockDialect(features = {}) {
  return {
    supports: (feature) => features[feature] ?? true,
    versionParts: features.versionParts || [3, 0],
  };
}

/**
 * Mock Model para tests con asociaciones reales
 */
function createMockModel(overrides = {}) {
  // 1. Definir objetos primero
  const Post = {
    tableName: 'posts',
    attributes: { id: {}, user_id: {}, title: {}, content: {} },
    name: 'Post',
    associations: new Map(),
    primaryKeyAttributes: ['id']
  };

  const User = {
    tableName: 'users',
    attributes: { id: {}, name: {}, email: {}, age: {}, active: {}, post_id: {} }, // post_id para test BelongsTo
    name: 'User',
    associations: new Map(),
    primaryKeyAttributes: ['id']
  };

  // 2. Asignar asociaciones
  // User.hasMany(Post) -> FK user_id en Post
  User.associations.set('posts', new HasMany(User, Post, {
    foreignKey: 'user_id',
    as: 'posts',
    sourceKey: 'id'
  }));

  // User.belongsTo(Post) -> FK post_id en User (para test BelongsTo JOIN)
  User.associations.set('Post', new BelongsTo(User, Post, {
    foreignKey: 'post_id',
    as: 'Post',
    targetKey: 'id'
  }));

  // Post.belongsTo(User) -> FK user_id en Post
  Post.associations.set('User', new BelongsTo(Post, User, {
    foreignKey: 'user_id',
    as: 'User',
    targetKey: 'id'
  }));

  User.associations.posts = User.associations.get('posts');
  User.associations.Post = User.associations.get('Post');
  return { ...User, ...overrides };
}

describe('QueryGenerator', () => {
  let dialect;
  let generator;
  let model;

  beforeEach(() => {
    dialect = createMockDialect();
    generator = new QueryGenerator(dialect);
    model = createMockModel();
  });

  describe('parseWhere - Operadores básicos', () => {
    test('Igualdad simple: { name: "John" }', () => {
      const result = generator.parseWhere({ name: 'John' });
      expect(result.sql).toBe('name = ?');
      expect(result.params).toEqual(['John']);
    });

    test('Operador Op.eq explícito', () => {
      const result = generator.parseWhere({ name: { [Op.eq]: 'John' } });
      expect(result.sql).toBe('name = ?');
      expect(result.params).toEqual(['John']);
    });

    test('Desigualdad: { [Op.ne]: "John" }', () => {
      const result = generator.parseWhere({ name: { [Op.ne]: 'John' } });
      expect(result.sql).toBe('name <> ?');
      expect(result.params).toEqual(['John']);
    });

    test('Mayor que: { [Op.gt]: 18 }', () => {
      const result = generator.parseWhere({ age: { [Op.gt]: 18 } });
      expect(result.sql).toBe('age > ?');
      expect(result.params).toEqual([18]);
    });

    test('Mayor o igual: { [Op.gte]: 18 }', () => {
      const result = generator.parseWhere({ age: { [Op.gte]: 18 } });
      expect(result.sql).toBe('age >= ?');
      expect(result.params).toEqual([18]);
    });

    test('Menor que: { [Op.lt]: 65 }', () => {
      const result = generator.parseWhere({ age: { [Op.lt]: 65 } });
      expect(result.sql).toBe('age < ?');
      expect(result.params).toEqual([65]);
    });

    test('Menor o igual: { [Op.lte]: 65 }', () => {
      const result = generator.parseWhere({ age: { [Op.lte]: 65 } });
      expect(result.sql).toBe('age <= ?');
      expect(result.params).toEqual([65]);
    });

    test('LIKE: { [Op.like]: "J%" }', () => {
      const result = generator.parseWhere({ name: { [Op.like]: 'J%' } });
      expect(result.sql).toBe('name LIKE ?');
      expect(result.params).toEqual(['J%']);
    });

    test('NOT LIKE: { [Op.notLike]: "%spam%" }', () => {
      const result = generator.parseWhere({ email: { [Op.notLike]: '%spam%' } });
      expect(result.sql).toBe('email NOT LIKE ?');
      expect(result.params).toEqual(['%spam%']);
    });

    test('IN array: { [Op.in]: [1,2,3] }', () => {
      const result = generator.parseWhere({ id: { [Op.in]: [1, 2, 3] } });
      expect(result.sql).toBe('id IN (?, ?, ?)');
      expect(result.params).toEqual([1, 2, 3]);
    });

    test('NOT IN array: { [Op.notIn]: [1,2,3] }', () => {
      const result = generator.parseWhere({ id: { [Op.notIn]: [1, 2, 3] } });
      expect(result.sql).toBe('id NOT IN (?, ?, ?)');
      expect(result.params).toEqual([1, 2, 3]);
    });

    test('BETWEEN: { [Op.between]: [10, 20] }', () => {
      const result = generator.parseWhere({ age: { [Op.between]: [10, 20] } });
      expect(result.sql).toBe('age BETWEEN ? AND ?');
      expect(result.params).toEqual([10, 20]);
    });

    test('NOT BETWEEN: { [Op.notBetween]: [10, 20] }', () => {
      const result = generator.parseWhere({ age: { [Op.notBetween]: [10, 20] } });
      expect(result.sql).toBe('age NOT BETWEEN ? AND ?');
      expect(result.params).toEqual([10, 20]);
    });

    test('IS NULL: { [Op.is]: null }', () => {
      const result = generator.parseWhere({ email: { [Op.is]: null } });
      expect(result.sql).toBe('email IS NULL');
      expect(result.params).toEqual([]);
    });

    test('Igualdad con null se convierte en IS NULL', () => {
      const result = generator.parseWhere({ email: null });
      expect(result.sql).toBe('email IS NULL');
      expect(result.params).toEqual([]);
    });

    test('Desigualdad con null se convierte en IS NOT NULL', () => {
      const result = generator.parseWhere({ email: { [Op.ne]: null } });
      expect(result.sql).toBe('email IS NOT NULL');
      expect(result.params).toEqual([]);
    });
  });

  describe('parseWhere - Operadores lógicos', () => {
    test('AND explícito: { [Op.and]: [{name: "A"}, {name: "B"}] }', () => {
      const result = generator.parseWhere({
        [Op.and]: [{ name: 'A' }, { name: 'B' }]
      });
      expect(result.sql).toBe('(name = ? AND name = ?)');
      expect(result.params).toEqual(['A', 'B']);
    });

    test('OR explícito: { [Op.or]: [{name: "A"}, {name: "B"}] }', () => {
      const result = generator.parseWhere({
        [Op.or]: [{ name: 'A' }, { name: 'B' }]
      });
      expect(result.sql).toBe('(name = ? OR name = ?)');
      expect(result.params).toEqual(['A', 'B']);
    });

    test('Combinación AND/OR anidados', () => {
      const result = generator.parseWhere({
        [Op.or]: [
          { name: 'Admin' },
          { [Op.and]: [{ role: 'User' }, { active: 1 }] }
        ]
      });
      expect(result.sql).toBe('(name = ? OR (role = ? AND active = ?))');
      expect(result.params).toEqual(['Admin', 'User', 1]);
    });

    test('Múltiples condiciones en objeto raíz = AND implícito', () => {
      const result = generator.parseWhere({ name: 'John', active: 1 });
      expect(result.sql).toBe('name = ? AND active = ?');
      expect(result.params).toEqual(['John', 1]);
    });
  });

  describe('parseWhere - Expresiones especiales (fn, col, literal, cast)', () => {
    test('fn() en where: where: { age: fn("UPPER", col("name")) }', () => {
      const result = generator.parseWhere({ age: fn('UPPER', col('name')) });
      expect(result.sql).toBe('age = UPPER("name")');
      expect(result.params).toEqual([]);
    });

    test('col() en where', () => {
      const result = generator.parseWhere({ name: col('other_table.name') });
      expect(result.sql).toBe('name = "other_table"."name"');
      expect(result.params).toEqual([]);
    });

    test('literal() en where', () => {
      const result = generator.parseWhere({ created_at: literal('CURRENT_TIMESTAMP') });
      expect(result.sql).toBe('created_at = CURRENT_TIMESTAMP');
      expect(result.params).toEqual([]);
    });

    test('cast() en where', () => {
      const result = generator.parseWhere({ value: cast(col('raw_value'), 'INTEGER') });
      expect(result.sql).toBe('value = CAST("raw_value" AS INTEGER)');
      expect(result.params).toEqual([]);
    });

    test('fn() parametriza valores y recoge parámetros de funciones anidadas', () => {
      const expression = fn('COALESCE', fn('UPPER', col('name')), 'sin nombre', fn('ABS', 42));

      expect(expression.toSQL(dialect)).toBe('COALESCE(UPPER("name"), ?, ABS(?))');
      expect(expression.getParams()).toEqual(['sin nombre', 42]);
    });

    test('Fn omite parámetros aportados por Col y Literal anidados', () => {
      const expression = fn('COALESCE', col('name'), literal('CURRENT_USER'));

      expect(expression.toSQL(dialect)).toBe('COALESCE("name", CURRENT_USER)');
      expect(expression.getParams()).toEqual([]);
    });
  });

  describe('result column aliases', () => {
    test('keeps table-derived prefixes distinct for tables with similar names', () => {
      const aliases = generator._buildResultTableAliases(
        { tableName: 'PERSON_ONE' },
        [{ tableName: 'PERSON_TWO' }]
      );

      const first = aliases.get('PERSON_ONE');
      const second = aliases.get('PERSON_TWO');
      expect(first.startsWith('PER')).toBe(true);
      expect(second.startsWith('PER')).toBe(true);
      expect(first).not.toBe(second);
    });

    test('keeps aliases within Firebird 31-character limit with long names', () => {
      const tableAliases = generator._buildResultTableAliases(
        { tableName: 'accounts_with_a_very_long_temporary_suffix' },
        [{ tableName: 'profiles_with_another_long_temporary_suffix' }]
      );
      const parentAlias = generator._buildResultColumnAlias(
        tableAliases.get('accounts_with_a_very_long_temporary_suffix'),
        'a_very_long_database_column_name_that_exceeds_limit'
      );
      const childAlias = generator._buildResultColumnAlias(
        tableAliases.get('profiles_with_another_long_temporary_suffix'),
        'a_very_long_database_column_name_that_exceeds_limit'
      );

      expect(parentAlias.length).toBeLessThanOrEqual(31);
      expect(childAlias.length).toBeLessThanOrEqual(31);
      expect(parentAlias).not.toBe(childAlias);
      expect(parentAlias).toMatch(/^[A-Z0-9_$a-z]+$/);
    });

    test('keeps long column aliases distinct without exceeding 31 characters', () => {
      const tableAliases = generator._buildResultTableAliases(
        { tableName: 'invoice_details' },
        []
      );
      const tablePrefix = tableAliases.get('invoice_details');
      const usedAliases = new Set();
      const first = generator._buildUniqueResultColumnAlias(
        tablePrefix,
        'legacy_column_with_a_very_long_name_amount',
        usedAliases
      );
      const second = generator._buildUniqueResultColumnAlias(
        tablePrefix,
        'legacy_column_with_a_very_long_name_amended',
        usedAliases
      );

      expect(first.length).toBeLessThanOrEqual(31);
      expect(second.length).toBeLessThanOrEqual(31);
      expect(first).not.toBe(second);
    });

    test('adds a numeric suffix when two table prefixes collide', () => {
      const aliases = generator._buildResultTableAliases(
        { tableName: 'ABCCAT' },
        [{ tableName: 'ABCCAR' }, { tableName: 'ABCCAN' }]
      );
      const prefixes = [...aliases.values()];

      expect(new Set(prefixes).size).toBe(prefixes.length);
      expect(prefixes[0]).toBe('ABC');
      expect(prefixes[1]).toBe('ABC2');
      expect(prefixes[2]).toBe('ABC3');
    });
  });

  describe('selectQuery - Básico', () => {
    test('SELECT * simple', () => {
      const result = generator.selectQuery(model, {});
      expect(result.sql).toContain('SELECT');
      expect(result.sql).toContain('FROM users');
      expect(result.params).toEqual([]);
    });

    test('SELECT sin include devuelve campos normales sin alias cualificado', () => {
      const result = generator.selectQuery(model, { attributes: ['id', 'name'] });
      expect(result.sql).toContain('users.id');
      expect(result.sql).toContain('users.name');
      expect(result.sql).not.toContain(' AS "users.id"');
      expect(result.sql).not.toContain(' AS "users.name"');
    });

    test('SELECT con alias en attributes: [["col", "alias"]]', () => {
      const result = generator.selectQuery(model, { attributes: [['name', 'full_name']] });
      expect(result.sql).toContain('name AS "full_name"');
    });

    test('SELECT con fn en attributes', () => {
      const result = generator.selectQuery(model, { attributes: [fn('COUNT', col('id'))] });
      expect(result.sql).toContain('COUNT("id")');
    });

    test('SELECT con col en attributes', () => {
      const result = generator.selectQuery(model, { attributes: [col('other_table.name')] });
      expect(result.sql).toContain('"other_table"."name"');
    });
  });

  describe('selectQuery - WHERE', () => {
    test('WHERE simple integrado', () => {
      const result = generator.selectQuery(model, { where: { name: 'John' } });
      expect(result.sql).toContain('WHERE name = ?');
      expect(result.params).toEqual(['John']);
    });

    test('WHERE con operadores', () => {
      const result = generator.selectQuery(model, { where: { age: { [Op.gt]: 18 } } });
      expect(result.sql).toContain('WHERE age > ?');
      expect(result.params).toEqual([18]);
    });
  });

  describe('selectQuery - ORDER BY', () => {
    test('ORDER BY simple', () => {
      const result = generator.selectQuery(model, { order: [['name', 'ASC']] });
      expect(result.sql).toContain('ORDER BY users.name ASC');
    });

    test('ORDER BY multiple', () => {
      const result = generator.selectQuery(model, { order: [['name', 'ASC'], ['age', 'DESC']] });
      expect(result.sql).toContain('ORDER BY users.name ASC, users.age DESC');
    });

    test('ORDER BY con tabla explícita', () => {
      const result = generator.selectQuery(model, { order: [[model.tableName, 'name', 'DESC']] });
      expect(result.sql).toContain('ORDER BY users.name DESC');
    });
  });

  describe('selectQuery - Paginación (FB 3.0+ por defecto)', () => {
    beforeEach(() => {
      dialect = createMockDialect({ limit_offset: true, versionParts: [3, 0] });
      generator = new QueryGenerator(dialect);
      model = createMockModel();
    });

    test('LIMIT simple', () => {
      const result = generator.selectQuery(model, { limit: 10 });
      expect(result.sql).toContain('FIRST 10');
      expect(result.params).toEqual([]);
    });

    test('OFFSET simple', () => {
      const result = generator.selectQuery(model, { offset: 20 });
      expect(result.sql).toContain('SKIP 20');
      expect(result.params).toEqual([]);
    });

    test('LIMIT + OFFSET', () => {
      const result = generator.selectQuery(model, { limit: 10, offset: 20 });
      expect(result.sql).toContain('ROWS 21 TO 30');
      expect(result.params).toEqual([]);
    });
  });

  describe('selectQuery - Paginación Firebird 4+ (OFFSET/FETCH)', () => {
    beforeEach(() => {
      dialect = createMockDialect({ limit_offset: true, versionParts: [4, 0] });
      generator = new QueryGenerator(dialect);
      model = createMockModel();
    });

    test('LIMIT usa FETCH NEXT literal sin parámetros', () => {
      const result = generator.selectQuery(model, { limit: 10 });
      expect(result.sql).toContain('FETCH NEXT 10 ROWS ONLY');
      expect(result.params).toEqual([]);
    });

    test('OFFSET + LIMIT usa literales y conserva los parámetros WHERE', () => {
      const result = generator.selectQuery(model, {
        where: { active: 1 },
        offset: 20,
        limit: 10
      });
      expect(result.sql).toContain('OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY');
      expect(result.params).toEqual([1]);
    });
  });

  describe('selectQuery - Validación de paginación', () => {
    test('limit 0 genera una consulta que devuelve cero filas', () => {
      const result = generator.selectQuery(model, { limit: 0 });
      expect(result.sql).toMatch(/^SELECT FIRST 0 /);
      expect(result.params).toEqual([]);
    });

    test.each([
      ['limit', -1, undefined],
      ['limit', 1.5, undefined],
      ['limit', '10', undefined],
      ['offset', undefined, -1],
      ['offset', undefined, 2.5],
      ['offset', undefined, '20'],
      ['limit', Number.MAX_SAFE_INTEGER + 1, undefined]
    ])('rechaza valores inválidos de paginación (%s)', (_option, limit, offset) => {
      expect(() => generator.selectQuery(model, {
        ...(limit !== undefined ? { limit } : {}),
        ...(offset !== undefined ? { offset } : {})
      })).toThrow(TypeError);
    });

    test('rechaza desbordamiento al calcular el rango ROWS', () => {
      expect(() => generator.selectQuery(model, {
        limit: 10,
        offset: Number.MAX_SAFE_INTEGER
      })).toThrow(TypeError);
    });
  });

  describe('selectQuery - Paginación Firebird 2.5 (FIRST/SKIP/ROWS)', () => {
    beforeEach(() => {
      dialect = createMockDialect({ limit_offset: false, versionParts: [2, 5] });
      generator = new QueryGenerator(dialect);
      model = createMockModel();
    });

    test('LIMIT en FB 2.5 usa FIRST', () => {
      const result = generator.selectQuery(model, { limit: 10 });
      expect(result.sql).toContain('FIRST 10');
      expect(result.params).toEqual([]);
    });

    test('OFFSET en FB 2.5 usa SKIP', () => {
      const result = generator.selectQuery(model, { offset: 20 });
      expect(result.sql).toContain('SKIP 20');
      expect(result.params).toEqual([]);
    });

    test('LIMIT + OFFSET en FB 2.5 usa ROWS ... TO ...', () => {
      const result = generator.selectQuery(model, { limit: 10, offset: 20 });
      expect(result.sql).toContain('ROWS 21 TO 30');
      // ROWS 21 TO 30 (1-based), sin parámetros de paginación.
      expect(result.params).toEqual([]);
    });
  });

  describe('selectQuery - JOINs (include)', () => {
    test('LEFT JOIN básico con include (HasMany)', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts' }]
      });
      expect(result.sql).toContain('LEFT JOIN posts');
      expect(result.sql).toContain('ON users.id = posts.user_id');
    });

    test('INNER JOIN con required: true', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts', required: true }]
      });
      expect(result.sql).toContain('INNER JOIN posts');
    });

    test('Columnas con include usan alias distintos y dentro del límite de Firebird', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts' }]
      });
      const aliases = [...result.sql.matchAll(/ AS "([^"]+)"/g)].map((match) => match[1]);

      expect(aliases.length).toBeGreaterThan(0);
      expect(aliases.every((alias) => alias.length <= 31)).toBe(true);
      expect(new Set(aliases).size).toBe(aliases.length);
      expect(result.sql).toContain('users.id AS "USE_id"');
      expect(result.sql).toMatch(/posts\.id AS "[A-Za-z0-9_$]{1,31}"/);
    });

    test('Attributes específicos en include', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts', attributes: ['title'] }]
      });
      expect(result.sql).toMatch(/posts\.title AS "[A-Za-z0-9_$]{1,31}"/);
      expect(result.sql).not.toContain('posts.content');
    });

    test('BelongsTo JOIN (FK en source)', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.Post.targetModel, as: 'Post' }]
      });
      expect(result.sql).toContain('LEFT JOIN posts');
      expect(result.sql).toContain('ON posts.id = users.post_id');
    });
  });

  describe('selectQuery - Paginación directa con asociaciones', () => {
    test('HasMany + limit aplica FIRST directamente al SELECT con JOIN', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts' }],
        limit: 10,
        order: [['id', 'ASC']]
      });

      expect(result.sql).toMatch(/^SELECT FIRST 10/);
      expect(result.params).toEqual([]);
      expect(result.sql).toContain('LEFT JOIN posts');
      expect(result.sql).not.toContain(' IN (SELECT');
      expect(result.sql).toContain('ORDER BY users.id ASC');
      expect(result.params).toEqual([]);
    });

    test('BelongsTo + limit también aplica FIRST directamente al SELECT con JOIN', () => {
      const result = generator.selectQuery(model, {
        include: [{ model: model.associations.Post.targetModel, as: 'Post' }],
        limit: 10,
        order: [['id', 'ASC']]
      });

      expect(result.sql).toMatch(/^SELECT FIRST 10/);
      expect(result.params).toEqual([]);
      expect(result.sql).toContain('LEFT JOIN posts');
      expect(result.sql).not.toContain(' IN (SELECT');
      expect(result.params).toEqual([]);
    });

    test('HasMany + limit + where mantiene el orden de parámetros', () => {
      const result = generator.selectQuery(model, {
        where: { active: 1 },
        include: [{ model: model.associations.posts.targetModel, as: 'posts' }],
        limit: 10
      });

      expect(result.sql).toMatch(/^SELECT FIRST 10/);
      expect(result.params).toEqual([]);
      expect(result.sql).toContain('WHERE users.active = ?');
      expect(result.params).toEqual([1]);
    });
  });

  describe('countQuery', () => {
    test('COUNT(*) simple', () => {
      const result = generator.countQuery(model, {});
      expect(result.sql).toBe('SELECT COUNT(*) FROM users');
      expect(result.params).toEqual([]);
    });

    test('COUNT con WHERE', () => {
      const result = generator.countQuery(model, { where: { active: 1 } });
      expect(result.sql).toContain('WHERE active = ?');
      expect(result.params).toEqual([1]);
    });

    test('COUNT con JOINs', () => {
      const result = generator.countQuery(model, {
        include: [{ model: model.associations.posts.targetModel, as: 'posts' }]
      });
      expect(result.sql).toContain('LEFT JOIN posts');
    });
  });

  describe('insertQuery / updateQuery / deleteQuery', () => {
    test('insertQuery genera SQL parametrizado', () => {
      const result = generator.insertQuery(model, { name: 'John', email: 'john@test.com' });
      expect(result.sql).toBe('INSERT INTO users (name, email) VALUES (?, ?)');
      expect(result.params).toEqual(['John', 'john@test.com']);
    });

    test('updateQuery con WHERE', () => {
      const result = generator.updateQuery(model, { name: 'Jane' }, { where: { id: 1 } });
      expect(result.sql).toBe('UPDATE users SET name = ? WHERE id = ?');
      expect(result.params).toEqual(['Jane', 1]);
    });

    test('deleteQuery con WHERE', () => {
      const result = generator.deleteQuery(model, { where: { id: 1 } });
      expect(result.sql).toBe('DELETE FROM users WHERE id = ?');
      expect(result.params).toEqual([1]);
    });
  });
});