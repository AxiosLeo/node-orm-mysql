'use strict';

/**
 * @type {Chai.ExpectStatic}
 */
let expect = null;
const { Builder, ManageSQLBuilder } = require('../src/builder');
const { Query } = require('../src/operator');

describe('builder test case', () => {
  before(async function () {
    const chai = await import('chai');
    expect = chai.expect;
  });
  it('select table should be ok', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [],
      operator: null,
      data: null,
      groupField: [],
      having: []
    };
    options.tables.push({ table: 'table1', alias: 't1' });
    options.operator = 'select';
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1`');
  });

  it('where should be ok', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: []
    };
    options.conditions.push({
      key: 't1.id',
      opt: '=',
      value: 1,
    }, {
      key: null,
      opt: 'AND',
      value: 1,
    }, {
      key: null,
      opt: 'OR',
      value: null
    }, {
      key: 'id',
      opt: '>',
      value: 1,
    });
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1` WHERE `t1`.`id` = ? AND ? OR `id` > ?');
  });
  it('find should be ok', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'find',
      data: null,
      groupField: [],
      having: []
    };
    options.conditions.push({
      key: 't1.id',
      opt: '=',
      value: 1,
    });
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1` WHERE `t1`.`id` = ?  LIMIT 1');
  });
  it('sub query should be ok', () => {
    let query = new Query('count', '> 0 AS has_children');
    query.table('table2', 't2').where('t2.parent_id', '`t1`.`id`');
    let options = {
      sql: '',
      attrs: ['t1.id', 't1.name', 't1.parent_id', query],
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: []
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT `t1`.`id`,`t1`.`name`,`t1`.`parent_id`,' +
      // Sub query
      '(SELECT COUNT(*) AS count FROM `table2` AS `t2` WHERE `t2`.`parent_id` = `t1`.`id`) > 0 AS `has_children` ' +
      'FROM `table1` AS `t1`'
    );

    // without alias
    query = new Query('count');
    query.table('table2', 't2').where('t2.parent_id', '`t1`.`id`');
    options = {
      sql: '',
      attrs: ['t1.id', 't1.name', 't1.parent_id', query],
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: []
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT `t1`.`id`,`t1`.`name`,`t1`.`parent_id`,' +
      // Sub query
      '(SELECT COUNT(*) AS count FROM `table2` AS `t2` WHERE `t2`.`parent_id` = `t1`.`id`) ' +
      'FROM `table1` AS `t1`'
    );
  });

  it('Build sql with suffix', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: [],
      suffix: 'FOR UPDATE'
    };
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1` FOR UPDATE');
  });

  it('update operation without data will throw error', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'update',
      data: null,
      groupField: [],
      having: []
    };
    expect(() => {
      (new Builder(options)).sql;
    }).to.throw('Data is required for update operation');
  });

  it('update operation without condition will throw error', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'update',
      data: { test: 123 },
      groupField: [],
      having: []
    };
    expect(() => {
      (new Builder(options)).sql;
    }).to.throw('At least one condition is required for update operation');
  });

  it('delete operation without condition will throw error', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'delete',
      data: null,
      groupField: [],
      having: []
    };
    expect(() => {
      (new Builder(options)).sql;
    }).to.throw('At least one where condition is required for delete operation');
  });

  it('delete operation success', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'delete',
      data: null,
      groupField: [],
      having: []
    };
    options.conditions.push({
      key: 't1.id',
      opt: '=',
      value: 1,
    });
    expect((new Builder(options)).sql).to.be.equal('DELETE FROM `table1` AS `t1` WHERE `t1`.`id` = ?');
  });

  it('count operation with throw error', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'count',
      data: null,
      groupField: [],
      having: [{ key: 't1.id', opt: '>', value: 1 }]
    };
    expect(() => {
      (new Builder(options)).sql;
    }).to.throw('"HAVING" is not allowed without "GROUP BY"');
  });

  it('count operation success', () => {
    const options = {
      sql: '',
      values: [],
      attrs: ['count'],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'count',
      data: null,
      groupField: ['t1.id'],
      having: [{ key: 't1.id', opt: '>', value: 1 }]
    };
    expect((new Builder(options)).sql).to.be.equal('SELECT COUNT(*) AS count FROM `table1` AS `t1` GROUP BY `t1`.`id` HAVING `t1`.`id` > ?');
  });

  it('build sql with invalid operator will throw error', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'invalid',
      data: null,
      groupField: [],
      having: []
    };
    expect(() => {
      (new Builder(options)).sql;
    }).to.throw('Unsupported \'invalid\' operation.');
  });

  it('build manage sql', () => {
    let options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: []
    };
    expect((new ManageSQLBuilder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1`');

    // create index
    options = {
      operator: 'create',
      target: 'index',
      table: 'table1',
      name: 'idx_table1_id',
      columns: ['id'],
    };
    expect((new ManageSQLBuilder(options)).sql).to.be.equal('CREATE INDEX `idx_table1_id` ON `table1` (`id`) VISIBLE');
  });

  it('build with join', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: [],
      joins: [
        {
          table: 'table2',
          alias: 't2',
          self_column: 't1.id',
          foreign_column: 't2.t1_id',
          join_type: 'left'
        }
      ]
    };
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` AS `t1` LEFT JOIN `table2` AS `t2` ON `t1`.`id` = `t2`.`t1_id`');
  });

  it('build with join using subquery', () => {
    const subQuery = new Query('select');
    subQuery.table('table3', 't3').where('t3.status', 1);

    const options = {
      sql: '',
      values: [],
      conditions: [],
      orders: [],
      tables: [{ table: 'table1', alias: 't1' }],
      operator: 'select',
      data: null,
      groupField: [],
      having: [],
      joins: [
        {
          table: subQuery,
          alias: 't2',
          self_column: 't1.id',
          foreign_column: 't2.t1_id',
          join_type: 'left'
        }
      ]
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT * FROM `table1` AS `t1` LEFT JOIN (SELECT * FROM `table3` AS `t3` WHERE `t3`.`status` = ?) AS `t2` ON `t1`.`id` = `t2`.`t1_id`'
    );
  });

  it('test insert operation', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      tables: [{ table: 'table1' }],
      operator: 'insert',
      data: { name: 'test', age: 18 }
    };
    expect((new Builder(options)).sql).to.be.equal(
      'INSERT INTO `table1`(`name`,`age`) VALUES (?,?)'
    );
  });

  it('test batch insert operation', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      tables: [{ table: 'table1' }],
      operator: 'insert',
      data: [
        { name: 'test1', age: 18 },
        { name: 'test2', age: 20 }
      ]
    };
    expect((new Builder(options)).sql).to.be.equal(
      'INSERT INTO `table1`(`name`,`age`) VALUES (?,?),(?,?)'
    );
  });

  it('test insert with on duplicate key update', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [],
      tables: [{ table: 'table1' }],
      operator: 'insert',
      data: { id: 1, name: 'test', age: 18 },
      keys: ['id']
    };
    expect((new Builder(options)).sql).to.be.equal(
      'INSERT INTO `table1`(`id`,`name`,`age`) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `name` = VALUES(`name`),`age` = VALUES(`age`)'
    );
  });

  it('test incrBy operation', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [{ key: 'id', opt: '=', value: 1 }],
      tables: [{ table: 'table1' }],
      operator: 'incrBy',
      attrs: ['count'],
      increment: 1
    };
    expect((new Builder(options)).sql).to.be.equal(
      'UPDATE `table1` SET `count` = `count` + ? WHERE `id` = ?'
    );
  });

  it('test condition with JSON field', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [{
        key: 'data->$.name',
        opt: '=',
        value: 'test'
      }],
      tables: [{ table: 'table1' }],
      operator: 'select'
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT * FROM `table1` WHERE JSON_EXTRACT(`data`, \'$.name\') = ?'
    );
  });

  it('test condition with IN operator', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [{
        key: 'id',
        opt: 'in',
        value: [1, 2, 3]
      }],
      tables: [{ table: 'table1' }],
      operator: 'select'
    };
    const builder = new Builder(options);
    expect(builder.sql).to.be.equal(
      'SELECT * FROM `table1` WHERE `id` IN (?,?,?)'
    );
    expect(builder.values).to.deep.equal([1, 2, 3]);
  });

  describe('IN condition placeholder expansion (regression for transaction/execute path)', () => {
    const buildOptions = (conditions) => ({
      sql: '',
      values: [],
      conditions,
      tables: [{ table: 'table1' }],
      operator: 'select'
    });

    it('should expand array value into one placeholder per element', () => {
      const builder = new Builder(buildOptions([{ key: 'id', opt: 'in', value: [1, 2] }]));
      expect(builder.sql).to.be.equal('SELECT * FROM `table1` WHERE `id` IN (?,?)');
      expect(builder.values).to.deep.equal([1, 2]);
      builder.values.forEach((v) => expect(v).to.not.be.an('array'));
    });

    it('should expand single element array', () => {
      const builder = new Builder(buildOptions([{ key: 'id', opt: 'in', value: [42] }]));
      expect(builder.sql).to.be.equal('SELECT * FROM `table1` WHERE `id` IN (?)');
      expect(builder.values).to.deep.equal([42]);
    });

    it('should expand NOT IN the same way', () => {
      const builder = new Builder(buildOptions([{ key: 'id', opt: 'not in', value: [1, 2, 3] }]));
      expect(builder.sql).to.be.equal('SELECT * FROM `table1` WHERE `id` NOT IN (?,?,?)');
      expect(builder.values).to.deep.equal([1, 2, 3]);
    });

    it('should split comma separated string and bind each element', () => {
      const builder = new Builder(buildOptions([{ key: 'name', opt: 'in', value: 'a, b' }]));
      expect(builder.sql).to.be.equal('SELECT * FROM `table1` WHERE `name` IN (?,?)');
      expect(builder.values).to.deep.equal(['a', 'b']);
    });

    it('should throw for empty array', () => {
      expect(() => {
        new Builder(buildOptions([{ key: 'id', opt: 'in', value: [] }]));
      }).to.throw('Value must not be empty for "IN" condition');
    });

    it('should throw for empty string', () => {
      expect(() => {
        new Builder(buildOptions([{ key: 'id', opt: 'in', value: '' }]));
      }).to.throw('Value must not be empty for "IN" condition');
    });

    it('should throw for non-array, non-string, non-query value', () => {
      expect(() => {
        new Builder(buildOptions([{ key: 'id', opt: 'in', value: 1 }]));
      }).to.throw('Value must be an array or sub-query for "IN" condition');
    });

    it('should keep sub-query behavior unchanged', () => {
      const subQuery = new Query('select');
      subQuery.table('table2').attr('id').where('status', 1);
      const builder = new Builder(buildOptions([{ key: 'id', opt: 'in', value: subQuery }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE `id` IN (SELECT `id` FROM `table2` WHERE `status` = ?)'
      );
      expect(builder.values).to.deep.equal([1]);
    });

    it('should expand array inside JSON_ARRAY for JSON path IN condition', () => {
      const builder = new Builder(buildOptions([{ key: 'data->$.id', opt: 'in', value: [1, 2] }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE JSON_CONTAINS(JSON_ARRAY(?,?), JSON_EXTRACT(`data`, \'$.id\'))'
      );
      expect(builder.values).to.deep.equal([1, 2]);
    });

    it('should expand array inside JSON_ARRAY for JSON path NOT IN condition', () => {
      const builder = new Builder(buildOptions([{ key: 'data->$.id', opt: 'not in', value: [1, 2] }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE JSON_CONTAINS(JSON_ARRAY(?,?), JSON_EXTRACT(`data`, \'$.id\'))=0'
      );
      expect(builder.values).to.deep.equal([1, 2]);
    });

    it('should expand array inside JSON_ARRAY for JSON path CONTAIN condition', () => {
      const builder = new Builder(buildOptions([{ key: 'tags->$', opt: 'contain', value: ['a', 'b'] }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE JSON_CONTAINS(`tags`, JSON_ARRAY(?,?), \'$\')'
      );
      expect(builder.values).to.deep.equal(['a', 'b']);
    });

    it('should expand array inside JSON_ARRAY for JSON path OVERLAPS condition', () => {
      const builder = new Builder(buildOptions([{ key: 'data->$.tags', opt: 'overlaps', value: ['a', 'b', 'c'] }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE JSON_OVERLAPS(JSON_EXTRACT(`data`, \'$.tags\'), JSON_ARRAY(?,?,?))'
      );
      expect(builder.values).to.deep.equal(['a', 'b', 'c']);
    });

    it('should keep scalar value behavior for JSON path CONTAIN condition', () => {
      const builder = new Builder(buildOptions([{ key: 'tags->$', opt: 'contain', value: 'a' }]));
      expect(builder.sql).to.be.equal(
        'SELECT * FROM `table1` WHERE JSON_CONTAINS(`tags`, JSON_ARRAY(?), \'$\')'
      );
      expect(builder.values).to.deep.equal(['a']);
    });
  });

  it('test condition with BETWEEN operator', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [{
        key: 'age',
        opt: 'between',
        value: [18, 30]
      }],
      tables: [{ table: 'table1' }],
      operator: 'select'
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT * FROM `table1` WHERE `age` BETWEEN ? AND ?'
    );
  });

  it('test condition with CONTAIN operator', () => {
    const options = {
      sql: '',
      values: [],
      conditions: [{
        key: 'name',
        opt: 'contain',
        value: 'test'
      }],
      tables: [{ table: 'table1' }],
      operator: 'select'
    };
    expect((new Builder(options)).sql).to.be.equal(
      'SELECT * FROM `table1` WHERE `name` LIKE CONCAT(\'%\', ?, \'%\')'
    );
  });

  it('test ManageSQLBuilder create table', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        id: {
          type: 'int',
          primaryKey: true,
          autoIncrement: true,
          comment: 'Primary Key'
        },
        name: {
          type: 'varchar',
          length: 255,
          allowNull: false,
          comment: 'User Name'
        },
        status: {
          type: 'tinyint',
          default: 1,
          comment: 'Status'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('CREATE TABLE `test_table`');
    expect(sql).to.include('`id` INT(11) NOT NULL AUTO_INCREMENT COMMENT \'Primary Key\'');
    expect(sql).to.include('`name` VARCHAR(255) NOT NULL COMMENT \'User Name\'');
    expect(sql).to.include('`status` TINYINT(4) DEFAULT 1 COMMENT \'Status\'');
    expect(sql).to.include('PRIMARY KEY (`id`)');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - with length and precision', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        price: {
          type: 'decimal',
          length: 2,
          precision: 10,
          allowNull: false,
          comment: 'Price'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('CREATE TABLE `test_table`');
    expect(sql).to.include('`price` DECIMAL(10, 2) NOT NULL COMMENT \'Price\'');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - with length only (default precision)', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        amount: {
          type: 'decimal',
          precision: 15,
          comment: 'Amount'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('CREATE TABLE `test_table`');
    expect(sql).to.include('`amount` DECIMAL(15, 6) COMMENT \'Amount\'');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - without length (default 10,6)', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        total: {
          type: 'decimal',
          comment: 'Total'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('CREATE TABLE `test_table`');
    expect(sql).to.include('`total` DECIMAL(10, 6) COMMENT \'Total\'');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - with scale option', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        price: {
          type: 'decimal',
          scale: 4,
          precision: 12,
          comment: 'Price'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('`price` DECIMAL(12, 4) COMMENT \'Price\'');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - scale takes priority over length', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        amount: {
          type: 'decimal',
          length: 2,
          scale: 8,
          precision: 16,
          comment: 'Amount'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('`amount` DECIMAL(16, 8) COMMENT \'Amount\'');
  });

  it('test ManageSQLBuilder create table with DECIMAL type - scale without length or precision', () => {
    const options = {
      operator: 'create',
      target: 'table',
      name: 'test_table',
      columns: {
        rate: {
          type: 'decimal',
          scale: 3,
          comment: 'Rate'
        }
      }
    };

    const sql = (new ManageSQLBuilder(options)).sql;
    expect(sql).to.include('`rate` DECIMAL(10, 3) COMMENT \'Rate\'');
  });

  it('test force index', () => {
    // Test with string index name in SELECT
    const options = {
      sql: '',
      values: [],
      conditions: [],
      tables: [{ table: 'table1' }],
      operator: 'select',
      forceIndex: 'idx_table1_id'
    };
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(idx_table1_id)');

    // Test with string index name in UPDATE
    options.operator = 'update';
    options.data = { name: 'test' };
    options.conditions = [{ key: 'id', opt: '=', value: 1 }];
    expect((new Builder(options)).sql).to.be.equal('UPDATE `table1` FORCE INDEX(idx_table1_id) SET `name` = ? WHERE `id` = ?');

    // Test with array of index names
    options.operator = 'select';
    options.forceIndex = ['idx_table1_id', 'idx_table1_name'];
    options.conditions = [];
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(idx_table1_id,idx_table1_name)');

    // Test with PRIMARY index (string)
    options.forceIndex = 'PRIMARY';
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(PRIMARY)');

    // Test with PRIMARY index (lowercase string - should be converted to PRIMARY)
    options.forceIndex = 'primary';
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(PRIMARY)');

    // Test without forceIndex (should not include FORCE INDEX)
    delete options.forceIndex;
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1`');

    // Test with null forceIndex
    options.forceIndex = null;
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1`');

    // Test with undefined forceIndex
    options.forceIndex = void 0;
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1`');

    // Test with empty string forceIndex
    options.forceIndex = '';
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1`');

    // Test with empty array forceIndex
    options.forceIndex = [];
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1`');

    // Test with array containing single index
    options.forceIndex = ['idx_table1_id'];
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(idx_table1_id)');

    // Test with array containing multiple indices
    options.forceIndex = ['idx_table1_id', 'idx_table1_status', 'idx_table1_created'];
    expect((new Builder(options)).sql).to.be.equal('SELECT * FROM `table1` FORCE INDEX(idx_table1_id,idx_table1_status,idx_table1_created)');

    // Test UPDATE with array of indices
    options.operator = 'update';
    options.data = { name: 'test' };
    options.conditions = [{ key: 'id', opt: '=', value: 1 }];
    options.forceIndex = ['idx_table1_id', 'idx_table1_name'];
    expect((new Builder(options)).sql).to.be.equal('UPDATE `table1` FORCE INDEX(idx_table1_id,idx_table1_name) SET `name` = ? WHERE `id` = ?');

    // Test UPDATE with PRIMARY index
    options.forceIndex = 'PRIMARY';
    expect((new Builder(options)).sql).to.be.equal('UPDATE `table1` FORCE INDEX(PRIMARY) SET `name` = ? WHERE `id` = ?');

    // Test UPDATE without forceIndex
    delete options.forceIndex;
    expect((new Builder(options)).sql).to.be.equal('UPDATE `table1` SET `name` = ? WHERE `id` = ?');
  });

  describe('ManageSQLBuilder renderSingleColumn', () => {
    it('should handle VARCHAR type without length (default 255)', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'description',
        type: 'varchar'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`description` VARCHAR(255)');
    });

    it('should handle UNSIGNED attribute', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'age',
        type: 'int',
        unsigned: true
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`age` INT(11) UNSIGNED');
    });

    it('should throw error when PRIMARY KEY has default value', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'id',
        type: 'int',
        primaryKey: true,
        default: 1
      };
      expect(() => {
        (new ManageSQLBuilder(options)).sql;
      }).to.throw('Primary key can not have default value.');
    });

    it('should handle default value as null', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'status',
        type: 'int',
        default: null
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`status` INT(11) DEFAULT NULL');
    });

    it('should handle default value as timestamp', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'created_at',
        type: 'timestamp',
        default: 'timestamp'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('DEFAULT CURRENT_TIMESTAMP');
    });

    it('should handle default value as TIMESTAMP', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'created_at',
        type: 'timestamp',
        default: 'TIMESTAMP'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('DEFAULT CURRENT_TIMESTAMP');
    });

    it('should handle default value as CURRENT_TIMESTAMP', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'updated_at',
        type: 'timestamp',
        default: 'CURRENT_TIMESTAMP'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('DEFAULT CURRENT_TIMESTAMP');
    });

    it('should handle default value as string', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'name',
        type: 'varchar',
        default: 'default_name'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('DEFAULT \'default_name\'');
    });

    it('should handle default value as number', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'count',
        type: 'int',
        default: 0
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('DEFAULT 0');
    });

    it('should handle onUpdate attribute', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'updated_at',
        type: 'timestamp',
        onUpdate: 'CURRENT_TIMESTAMP'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('ON UPDATE CURRENT_TIMESTAMP');
    });

    it('should handle after attribute', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'description',
        type: 'varchar',
        after: 'name'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('AFTER `name`');
    });

    it('should handle INT type without length (default 11)', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'id',
        type: 'int'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`id` INT(11)');
    });

    it('should handle TINYINT type without length (default 4)', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'status',
        type: 'tinyint'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`status` TINYINT(4)');
    });

    it('should handle DECIMAL with scale option (no length)', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'price',
        type: 'decimal',
        scale: 4,
        precision: 12
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`price` DECIMAL(12, 4)');
    });

    it('should handle DECIMAL with scale taking priority over length', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'amount',
        type: 'decimal',
        length: 2,
        scale: 5,
        precision: 14
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`amount` DECIMAL(14, 5)');
    });

    it('should handle DECIMAL with scale and default precision', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'rate',
        type: 'decimal',
        scale: 3
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`rate` DECIMAL(10, 3)');
    });
  });

  describe('ManageSQLBuilder other methods', () => {
    it('should handle createColumn', () => {
      const options = {
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'new_column',
        type: 'varchar',
        length: 100
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('ALTER TABLE `test_table` ADD COLUMN');
      expect(sql).to.include('`new_column` VARCHAR(100)');
    });

    it('should throw error when createColumn table is missing', () => {
      const options = {
        operator: 'create',
        target: 'column',
        name: 'new_column',
        type: 'varchar'
      };
      expect(() => {
        (new ManageSQLBuilder(options)).sql;
      }).to.throw('Table name is required');
    });

    it('should handle createIndex with unique', () => {
      const options = {
        operator: 'create',
        target: 'index',
        table: 'test_table',
        name: 'idx_unique_name',
        columns: ['name'],
        unique: true
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('CREATE UNIQUE INDEX');
      expect(sql).to.include('`idx_unique_name`');
    });

    it('should handle createIndex with visible false', () => {
      const options = {
        operator: 'create',
        target: 'index',
        table: 'test_table',
        name: 'idx_name',
        columns: ['name'],
        visible: false
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('INVISIBLE');
    });

    it('should handle createIndex with order desc', () => {
      const options = {
        operator: 'create',
        target: 'index',
        table: 'test_table',
        name: 'idx_name',
        columns: ['name desc']
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('`name` DESC');
    });

    it('should handle dropIndex with columns', () => {
      const options = {
        operator: 'drop',
        target: 'index',
        table: 'test_table',
        columns: ['name']
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.be.equal('DROP INDEX `idx_test_table_name` ON `test_table`');
    });

    it('should handle dropIndex with multiple columns', () => {
      const options = {
        operator: 'drop',
        target: 'index',
        table: 'test_table',
        columns: ['first_name', 'last_name']
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.be.equal('DROP INDEX `idx_test_table_first_name_last_name` ON `test_table`');
    });

    it('should handle dropIndexWithName', () => {
      const options = {
        operator: 'drop',
        target: 'indexWithName',
        table: 'test_table',
        name: 'idx_custom_name'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.be.equal('DROP INDEX `idx_custom_name` ON `test_table`');
    });

    it('should handle dropForeignKey', () => {
      const options = {
        operator: 'drop',
        target: 'foreignKey',
        table: 'test_table',
        name: 'fk_test'
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.be.equal('ALTER TABLE `test_table` DROP FOREIGN KEY `fk_test`');
    });

    it('should handle createForeignKey with deprecated reference (singular) option', () => {
      const builder = new ManageSQLBuilder({
        operator: 'create',
        target: 'foreignKey',
        name: 'fk_orders_user_id',
        table: 'orders',
        column: 'user_id',
        reference: {
          tableName: 'users',
          columnName: 'id',
          onDelete: 'CASCADE',
          onUpdate: 'RESTRICT'
        }
      });
      const sql = builder.sql;
      expect(sql).to.include('ALTER TABLE `orders`');
      expect(sql).to.include('FOREIGN KEY (`user_id`)');
      expect(sql).to.include('REFERENCES `users` (`id`)');
      expect(sql).to.include('ON DELETE CASCADE');
      expect(sql).to.include('ON UPDATE RESTRICT');
    });

    it('should handle createColumns with uniqIndex', () => {
      const options = {
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: {
            type: 'int',
            primaryKey: true
          },
          email: {
            type: 'varchar',
            length: 255,
            uniqIndex: true
          }
        }
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('UNIQUE INDEX `email`');
    });

    it('should handle createColumns with reference', () => {
      const options = {
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: {
            type: 'int',
            primaryKey: true
          },
          user_id: {
            type: 'int',
            references: {
              table: 'users',
              column: 'id',
              onDelete: 'CASCADE',
              onUpdate: 'RESTRICT'
            }
          }
        }
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('FOREIGN KEY');
      expect(sql).to.include('ON DELETE CASCADE');
      expect(sql).to.include('ON UPDATE RESTRICT');
    });

    it('should handle createColumns with reference default actions', () => {
      const options = {
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: {
            type: 'int',
            primaryKey: true
          },
          user_id: {
            type: 'int',
            references: {
              table: 'users',
              column: 'id'
            }
          }
        }
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('ON DELETE NO ACTION');
      expect(sql).to.include('ON UPDATE NO ACTION');
    });

    it('should handle createColumns with legacy reference property', () => {
      const options = {
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: {
            type: 'int',
            primaryKey: true
          },
          user_id: {
            type: 'int',
            reference: {
              table: 'users',
              column: 'id',
              onDelete: 'CASCADE',
              onUpdate: 'RESTRICT'
            }
          }
        }
      };
      const sql = (new ManageSQLBuilder(options)).sql;
      expect(sql).to.include('FOREIGN KEY');
      expect(sql).to.include('ON DELETE CASCADE');
      expect(sql).to.include('ON UPDATE RESTRICT');
    });
  });

  describe('ManageSQLBuilder createTable primary key, collation and CHECK', () => {
    const membership = () => ({
      operator: 'create',
      target: 'table',
      name: 'membership',
      columns: {
        account_id: { type: 'int', allowNull: false, primaryKey: true },
        org_id: { type: 'int', allowNull: false, primaryKey: true },
        role: {
          type: 'varchar',
          length: 16,
          allowNull: false,
          check: '`role` IN (\'admin\',\'user\')'
        }
      },
      checks: [{ name: 'chk_membership_ids', expr: '`account_id` <> `org_id`' }]
    });

    it('keeps the default table options and does not add a unique index for the primary key', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: { type: 'int', primaryKey: true, autoIncrement: true }
        }
      })).sql;
      expect(sql).to.be.equal(
        'CREATE TABLE `test_table` ( `id` INT(11) NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`) ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
      );
    });

    it('does not add a unique index when the only primary key column also sets uniqIndex', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'test_table',
        columns: {
          id: { type: 'int', primaryKey: true, uniqIndex: true },
          email: { type: 'varchar', length: 255, uniqIndex: true }
        }
      })).sql;
      expect(sql).to.include('PRIMARY KEY (`id`)');
      expect(sql).to.not.include('UNIQUE INDEX `id`');
      expect(sql).to.include('UNIQUE INDEX `email` (`email` ASC) VISIBLE');
    });

    it('writes a composite primary key and a unique index for a member column that sets uniqIndex', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'membership',
        columns: {
          account_id: { type: 'int', allowNull: false, primaryKey: true },
          id: { type: 'int', primaryKey: true, autoIncrement: true, uniqIndex: true }
        }
      })).sql;
      expect(sql).to.include('PRIMARY KEY (`account_id`, `id`)');
      expect(sql).to.not.include('UNIQUE INDEX `account_id`');
      expect(sql).to.include('UNIQUE INDEX `id` (`id` ASC) VISIBLE');
    });

    it('appends COLLATE only when collate is set', () => {
      const withCollate = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'test_table',
        collate: 'utf8mb4_unicode_ci',
        columns: { id: { type: 'int', primaryKey: true } }
      })).sql;
      expect(withCollate.endsWith('ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci')).to.be.equal(true);

      const otherCharset = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'test_table',
        charset: 'latin1',
        columns: { id: { type: 'int', primaryKey: true } }
      })).sql;
      expect(otherCharset.endsWith('ENGINE=InnoDB DEFAULT CHARSET=latin1')).to.be.equal(true);
      expect(otherCharset).to.not.include('COLLATE');

      const charsetBypass = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'test_table',
        charset: 'utf8mb4 COLLATE utf8mb4_unicode_ci',
        columns: { id: { type: 'int', primaryKey: true } }
      })).sql;
      expect(charsetBypass.endsWith('DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci')).to.be.equal(true);
    });

    it('writes column and table CHECK constraints', () => {
      const sql = (new ManageSQLBuilder(membership())).sql;
      expect(sql).to.be.equal(
        'CREATE TABLE `membership` ( `account_id` INT(11) NOT NULL, `org_id` INT(11) NOT NULL, `role` VARCHAR(16) NOT NULL, PRIMARY KEY (`account_id`, `org_id`), CONSTRAINT `chk_membership_role` CHECK (`role` IN (\'admin\',\'user\')), CONSTRAINT `chk_membership_ids` CHECK (`account_id` <> `org_id`) ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
      );
    });

    it('rejects a CHECK name that is empty, too long, contains a backtick, or is duplicated', () => {
      const build = (extra) => new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 't',
        columns: { id: { type: 'int', primaryKey: true } },
        ...extra
      });
      expect(() => build({ checks: [{ name: '', expr: '`id` > 0' }] }).sql)
        .to.throw('CHECK constraint name is required.');
      expect(() => build({ checks: [{ name: 'bad`name', expr: '`id` > 0' }] }).sql)
        .to.throw('must not contain a backtick.');
      expect(() => build({ checks: [{ name: 'n'.repeat(65), expr: '`id` > 0' }] }).sql)
        .to.throw('exceeds 64 characters.');
      expect(() => build({
        columns: {
          id: { type: 'int', primaryKey: true, check: { name: 'chk_same', expr: '`id` > 0' } }
        },
        checks: [{ name: 'chk_same', expr: '`id` < 10' }]
      }).sql).to.throw('Duplicate CHECK constraint name "chk_same".');
    });

    it('tells the caller to name a CHECK constraint when the default name is too long', () => {
      const table = 't'.repeat(30);
      const column = 'c'.repeat(30);
      expect(() => (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: table,
        columns: { [column]: { type: 'int', check: '`c` > 0' } }
      })).sql).to.throw('Specify check.name explicitly.');
    });

    it('rejects check on ALTER TABLE paths', () => {
      expect(() => (new ManageSQLBuilder({
        operator: 'create',
        target: 'column',
        table: 'test_table',
        name: 'amount',
        type: 'int',
        check: '`amount` > 0'
      })).sql).to.throw('CHECK constraints are only supported in createTable.');

      expect(() => (new ManageSQLBuilder({
        operator: 'change',
        target: 'column',
        tableName: 'test_table',
        columnName: 'amount',
        options: { type: 'int', check: '`amount` > 0' }
      })).sql).to.throw('CHECK constraints are only supported in createTable.');
    });
  });

  describe('ManageSQLBuilder column collation', () => {
    it('writes the column collation right after the type in createTable', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'invites',
        collate: 'utf8mb4_unicode_ci',
        columns: {
          id: { type: 'int', primaryKey: true },
          status: { type: 'varchar', length: 16, allowNull: false, collate: 'utf8mb4_bin' },
          note: { type: 'varchar', length: 32 }
        }
      })).sql;
      expect(sql).to.be.equal(
        'CREATE TABLE `invites` ( `id` INT(11) NOT NULL, `status` VARCHAR(16) COLLATE utf8mb4_bin NOT NULL, `note` VARCHAR(32), PRIMARY KEY (`id`) ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci'
      );
    });

    it('writes the column collation when a column is added', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'column',
        table: 'invites',
        name: 'role',
        type: 'varchar',
        length: 16,
        allowNull: false,
        default: 'user',
        collate: 'utf8mb4_bin'
      })).sql;
      expect(sql).to.be.equal(
        'ALTER TABLE `invites` ADD COLUMN `role` VARCHAR(16) COLLATE utf8mb4_bin NOT NULL DEFAULT \'user\''
      );
    });

    it('writes the column collation when a column is changed', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'change',
        target: 'column',
        tableName: 'invites',
        columnName: 'status',
        options: { type: 'varchar', length: 16, allowNull: false, collate: 'utf8mb4_bin' }
      })).sql;
      expect(sql).to.be.equal(
        'ALTER TABLE `invites` MODIFY COLUMN `status` VARCHAR(16) COLLATE utf8mb4_bin NOT NULL'
      );
    });
  });

  describe('ManageSQLBuilder UNSIGNED position', () => {
    it('writes UNSIGNED before NOT NULL', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'column',
        table: 'orders',
        name: 'qty',
        type: 'int',
        unsigned: true,
        allowNull: false,
        default: 0
      })).sql;
      expect(sql).to.be.equal('ALTER TABLE `orders` ADD COLUMN `qty` INT(11) UNSIGNED NOT NULL DEFAULT 0');
    });

    it('writes UNSIGNED before NOT NULL on an auto increment primary key', () => {
      const sql = (new ManageSQLBuilder({
        operator: 'create',
        target: 'table',
        name: 'orders',
        columns: {
          id: { type: 'int', unsigned: true, primaryKey: true, autoIncrement: true }
        }
      })).sql;
      expect(sql).to.be.equal(
        'CREATE TABLE `orders` ( `id` INT(11) UNSIGNED NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`) ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
      );
    });
  });

  describe('ManageSQLBuilder createIndex key parts', () => {
    const build = (columns, extra = {}) => new ManageSQLBuilder({
      operator: 'create',
      target: 'index',
      table: 'invites',
      name: 'idx_invites',
      columns,
      ...extra
    });

    it('keeps the output for plain column names', () => {
      expect(build(['team_id', 'created_at desc']).sql).to.be.equal(
        'CREATE INDEX `idx_invites` ON `invites` (`team_id`, `created_at` DESC) VISIBLE'
      );
    });

    it('writes an expression key part as given, wrapped in parentheses', () => {
      const sql = build(
        ['team_id', { expr: 'IF(status = \'pending\', phone_lookup, NULL)' }],
        { name: 'uniq_invites_pending_phone', unique: true }
      ).sql;
      expect(sql).to.be.equal(
        'CREATE UNIQUE INDEX `uniq_invites_pending_phone` ON `invites` (`team_id`, (IF(status = \'pending\', phone_lookup, NULL))) VISIBLE'
      );
    });

    it('writes the order of an expression key part', () => {
      expect(build([{ expr: 'LOWER(`phone_lookup`)', order: 'desc' }, { expr: '`team_id` + 1', order: 'asc' }]).sql).to.be.equal(
        'CREATE INDEX `idx_invites` ON `invites` ((LOWER(`phone_lookup`)) DESC, (`team_id` + 1) ASC) VISIBLE'
      );
    });

    it('rejects a key part without an expression, of a wrong type, or with an unknown order', () => {
      expect(() => build([{}]).sql).to.throw('Index key part expression is required.');
      expect(() => build([{ expr: '  ' }]).sql).to.throw('Index key part expression is required.');
      expect(() => build(['team_id', 1]).sql).to.throw('Index key part must be a column name or { expr, order }.');
      expect(() => build([['team_id']]).sql).to.throw('Index key part must be a column name or { expr, order }.');
      expect(() => build([{ expr: '`team_id` + 1', order: 'DESC' }]).sql)
        .to.throw('Index key part order must be "asc" or "desc".');
    });
  });
});
