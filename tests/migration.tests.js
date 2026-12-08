'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const mm = require('mm');
const mysqlPromise = require('mysql2/promise');
let expect = null;
const { _initMigration, runModules, run } = require('../src/migration');
const { _clients } = require('../src/client');

/**
 * fake mysql2/promise connection which records what runModules does with it
 * @param {{databaseExists?: boolean, tableExists?: boolean, migrated?: string[], failOn?: string, error?: Error, collation?: string|null}} state
 * `collation` answers the column collation lookup of changeColumn: no row when it is left out
 */
function createFakeConnection(state = {}) {
  const calls = { queries: [], executed: [], values: [], begin: 0, commit: 0, rollback: 0, end: 0 };
  return {
    calls,
    // callback style connection used by QueryHandler
    connection: {
      query: (opt, callback) => {
        if (opt.sql.indexOf('SCHEMATA') > -1) {
          callback(null, [{ count: state.databaseExists === false ? 0 : 1 }]);
        } else if (opt.sql.indexOf('TABLES') > -1) {
          callback(null, [{ count: state.tableExists === false ? 0 : 1 }]);
        } else {
          callback(null, (state.migrated || []).map((filename) => ({ filename })));
        }
      }
    },
    query: async (sql) => {
      calls.queries.push(sql);
      return [{}];
    },
    execute: async (sql, values) => {
      calls.executed.push(sql);
      calls.values.push(values);
      if (state.failOn && sql.indexOf(state.failOn) > -1) {
        throw state.error;
      }
      if (sql.indexOf('information_schema.COLUMNS') > -1) {
        return [typeof state.collation === 'undefined' ? [] : [{ collation: state.collation }]];
      }
      if (sql.indexOf('SELECT COUNT(*)') > -1) {
        return [[{ count: 0 }]];
      }
      return [{ affectedRows: 1, insertId: 1 }];
    },
    beginTransaction: async () => {
      calls.begin++;
    },
    commit: async () => {
      calls.commit++;
    },
    rollback: async () => {
      calls.rollback++;
    },
    end: async () => {
      calls.end++;
    },
    destroy: () => { }
  };
}

async function catchError(promise) {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  return null;
}

describe('migration test case', () => {
  before(async function () {
    const chai = await import('chai');
    expect = chai.expect;
  });

  describe('addColumn method', () => {
    it('should add column to queries with basic options', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'email', {
        type: 'varchar',
        length: 255
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`email` VARCHAR(255)');
      expect(queries[file][0].values).to.be.an('array');
    });

    it('should add column with all options', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'age', {
        type: 'int',
        length: 11,
        unsigned: true,
        allowNull: false,
        default: 0,
        comment: 'User age',
        autoIncrement: false,
        primaryKey: false,
        uniqIndex: false
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`age` INT(11)');
      expect(queries[file][0].sql).to.include('UNSIGNED');
      expect(queries[file][0].sql).to.include('NOT NULL');
      expect(queries[file][0].sql).to.include('DEFAULT 0');
      expect(queries[file][0].sql).to.include('COMMENT \'User age\'');
    });

    it('should add column with nullable and default null', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'bio', {
        type: 'text',
        allowNull: true,
        default: null
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`bio` TEXT');
      expect(queries[file][0].sql).to.include('DEFAULT NULL');
    });

    it('should add column with timestamp default', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'created_at', {
        type: 'datetime',
        default: 'timestamp'
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`created_at` DATETIME');
      expect(queries[file][0].sql).to.include('DEFAULT CURRENT_TIMESTAMP');
    });

    it('should add column with auto increment', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'id', {
        type: 'int',
        autoIncrement: true,
        primaryKey: true
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`id` INT(11)');
      expect(queries[file][0].sql).to.include('NOT NULL');
      expect(queries[file][0].sql).to.include('AUTO_INCREMENT');
    });

    it('should add column with after clause', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'middle_name', {
        type: 'varchar',
        length: 100,
        after: 'first_name'
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][0].sql).to.include('`middle_name` VARCHAR(100)');
      expect(queries[file][0].sql).to.include('AFTER `first_name`');
    });

    it('should add multiple columns to same file', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.addColumn('users', 'email', { type: 'varchar', length: 255 });
      migrationObj.addColumn('users', 'phone', { type: 'varchar', length: 20 });

      expect(queries[file].length).to.be.equal(2);
      expect(queries[file][0].sql).to.include('`email`');
      expect(queries[file][1].sql).to.include('`phone`');
    });
  });

  describe('createTable method', () => {
    it('does not write back into the shared options or the column definitions', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);
      const columns = {
        id: { type: 'int', primaryKey: true },
        org_id: {
          type: 'int',
          references: { table: 'orgs', column: 'id' }
        }
      };
      const options = {
        collate: 'utf8mb4_unicode_ci',
        checks: [{ name: 'chk_t_a_id', expr: '`id` > 0' }]
      };
      const columnsBefore = JSON.stringify(columns);
      const optionsBefore = JSON.stringify(options);

      migrationObj.createTable('t_a', columns, options);
      migrationObj.createTable('t_b', {
        id: { type: 'int', primaryKey: true },
        other: { type: 'int' }
      }, options);

      expect(JSON.stringify(columns)).to.be.equal(columnsBefore);
      expect(JSON.stringify(options)).to.be.equal(optionsBefore);
      expect(queries[file][0].sql).to.include('CREATE TABLE `t_a`');
      expect(queries[file][0].sql).to.include('`org_id`');
      expect(queries[file][0].sql).to.not.include('`other`');
      expect(queries[file][0].sql).to.include('COLLATE utf8mb4_unicode_ci');
      expect(queries[file][1].sql).to.include('CREATE TABLE `t_b`');
      expect(queries[file][1].sql).to.include('`other`');
      expect(queries[file][1].sql).to.not.include('`org_id`');
      expect(queries[file][1].sql).to.include('COLLATE utf8mb4_unicode_ci');
      expect(queries[file][1].sql).to.include('CONSTRAINT `chk_t_a_id`');
    });
  });

  describe('createIndex method', () => {
    it('does not write back into the shared options', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);
      const options = { unique: true };

      migrationObj.createIndex('t', ['a', 'b'], options);
      migrationObj.createIndex('t', ['c'], options);

      expect(options).to.deep.equal({ unique: true });
      expect(queries[file][0].sql).to.be.equal('CREATE UNIQUE INDEX `idx_t_a_b` ON `t` (`a`, `b`) VISIBLE');
      expect(queries[file][1].sql).to.be.equal('CREATE UNIQUE INDEX `idx_t_c` ON `t` (`c`) VISIBLE');
    });

    it('requires indexName when a key part is an expression', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);
      const columns = ['team_id', { expr: 'IF(status = \'pending\', phone_lookup, NULL)' }];

      expect(() => migrationObj.createIndex('invites', columns, { unique: true }))
        .to.throw('indexName is required when an index key part is an expression.');
      expect(queries[file].length).to.be.equal(0);

      migrationObj.createIndex('invites', columns, { unique: true, indexName: 'uniq_invites_pending_phone' });
      expect(queries[file][0].sql).to.be.equal(
        'CREATE UNIQUE INDEX `uniq_invites_pending_phone` ON `invites` (`team_id`, (IF(status = \'pending\', phone_lookup, NULL))) VISIBLE'
      );
    });
  });

  describe('changeColumn method', () => {
    it('marks a text column without collate so that its collation is read before the statement runs', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);
      const options = { type: 'varchar', length: 32, allowNull: false };

      migrationObj.changeColumn('users', 'role', options);
      expect(options).to.deep.equal({ type: 'varchar', length: 32, allowNull: false });
      // a later change of the caller's object must not reach the queued item
      options.length = 64;
      migrationObj.changeColumn('users', 'bio', { type: 'TEXT' });

      expect(queries[file][0].sql).to.be.equal('ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) NOT NULL');
      expect(queries[file][0].keepCollation).to.deep.equal({
        tableName: 'users',
        columnName: 'role',
        options: { type: 'varchar', length: 32, allowNull: false }
      });
      expect(queries[file][1].keepCollation).to.deep.equal({
        tableName: 'users',
        columnName: 'bio',
        options: { type: 'TEXT' }
      });
    });

    it('does not mark a column with an explicit collate or without a text type', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.changeColumn('users', 'role', { type: 'varchar', length: 32, collate: 'utf8mb4_bin' });
      migrationObj.changeColumn('users', 'age', { type: 'int', allowNull: false });

      expect(queries[file][0].sql).to.be.equal('ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) COLLATE utf8mb4_bin');
      expect(queries[file][0]).to.not.have.property('keepCollation');
      expect(queries[file][1].sql).to.be.equal('ALTER TABLE `users` MODIFY COLUMN `age` INT(11) NOT NULL');
      expect(queries[file][1]).to.not.have.property('keepCollation');
    });
  });

  describe('raw method', () => {
    it('should add raw SQL to queries', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.raw('SELECT * FROM users WHERE id = ?', [1]);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('SELECT * FROM users WHERE id = ?');
      expect(queries[file][0].values).to.deep.equal([1]);
    });

    it('should add raw SQL with multiple values', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.raw('INSERT INTO users (name, email) VALUES (?, ?)', ['John', 'john@example.com']);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('INSERT INTO users (name, email) VALUES (?, ?)');
      expect(queries[file][0].values).to.deep.equal(['John', 'john@example.com']);
    });

    it('should add raw SQL with empty values array', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.raw('CREATE INDEX idx_test ON users (name)', []);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('CREATE INDEX idx_test ON users (name)');
      expect(queries[file][0].values).to.deep.equal([]);
    });

    it('should add multiple raw SQL statements', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.raw('UPDATE users SET status = ? WHERE id = ?', ['active', 1]);
      migrationObj.raw('DELETE FROM logs WHERE created_at < ?', [new Date('2020-01-01')]);

      expect(queries[file].length).to.be.equal(2);
      expect(queries[file][0].sql).to.be.equal('UPDATE users SET status = ? WHERE id = ?');
      expect(queries[file][0].values).to.deep.equal(['active', 1]);
      expect(queries[file][1].sql).to.be.equal('DELETE FROM logs WHERE created_at < ?');
      expect(queries[file][1].values[0]).to.be.instanceOf(Date);
    });

    it('should add raw SQL with complex values', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      const values = [1, 'test', null, true, false, 123.45];
      migrationObj.raw('INSERT INTO test VALUES (?, ?, ?, ?, ?, ?)', values);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('INSERT INTO test VALUES (?, ?, ?, ?, ?, ?)');
      expect(queries[file][0].values).to.deep.equal(values);
    });

    it('should add raw SQL with JSON values', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      const jsonData = { key: 'value', nested: { data: 123 } };
      migrationObj.raw('UPDATE users SET metadata = ? WHERE id = ?', [JSON.stringify(jsonData), 1]);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('UPDATE users SET metadata = ? WHERE id = ?');
      expect(queries[file][0].values[0]).to.be.a('string');
      expect(queries[file][0].values[1]).to.be.equal(1);
    });

    it('should add raw SQL mixed with other migration methods', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.raw('SET FOREIGN_KEY_CHECKS = 0', []);
      migrationObj.addColumn('users', 'email', { type: 'varchar', length: 255 });
      migrationObj.raw('SET FOREIGN_KEY_CHECKS = 1', []);

      expect(queries[file].length).to.be.equal(3);
      expect(queries[file][0].sql).to.be.equal('SET FOREIGN_KEY_CHECKS = 0');
      expect(queries[file][1].sql).to.include('ALTER TABLE `users` ADD COLUMN');
      expect(queries[file][2].sql).to.be.equal('SET FOREIGN_KEY_CHECKS = 1');
    });
  });

  describe('createForeignKey method', () => {
    it('should create foreign key with auto-generated name', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.createForeignKey('orders', {
        columnName: 'user_id',
        references: {
          table: 'users',
          column: 'id',
          onDelete: 'CASCADE',
          onUpdate: 'RESTRICT'
        }
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('orders');
      expect(queries[file][0].sql).to.include('FOREIGN KEY');
      expect(queries[file][0].sql).to.include('fk_orders_user_id');
    });

    it('should create foreign key with custom name', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.createForeignKey('orders', {
        foreignKey: 'fk_custom_key',
        columnName: 'user_id',
        references: {
          table: 'users',
          column: 'id'
        }
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('fk_custom_key');
    });

    it('should accept deprecated reference/tableName/columnName format', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.createForeignKey('orders', {
        columnName: 'user_id',
        reference: {
          tableName: 'users',
          columnName: 'id',
          onDelete: 'CASCADE',
          onUpdate: 'RESTRICT'
        }
      });

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.include('FOREIGN KEY');
      expect(queries[file][0].sql).to.include('fk_orders_user_id');
      expect(queries[file][0].sql).to.include('`users`');
      expect(queries[file][0].sql).to.include('`id`');
      expect(queries[file][0].sql).to.include('CASCADE');
      expect(queries[file][0].sql).to.include('RESTRICT');
    });
  });

  describe('dropTable method', () => {
    it('should drop table', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropTable('users');

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('DROP TABLE `users`');
    });
  });

  describe('dropColumn method', () => {
    it('should drop column with table as first param', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropColumn('users', 'email');

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('ALTER TABLE `users` DROP COLUMN `email`');
    });

    it('should drop multiple columns separately', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropColumn('users', 'email');
      migrationObj.dropColumn('users', 'phone');

      expect(queries[file].length).to.be.equal(2);
      expect(queries[file][0].sql).to.include('DROP COLUMN `email`');
      expect(queries[file][1].sql).to.include('DROP COLUMN `phone`');
    });
  });

  describe('dropIndex method', () => {
    it('should drop index by columns with auto-generated name', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropIndex('users', ['email']);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('DROP INDEX `idx_users_email` ON `users`');
    });

    it('should drop index by multiple columns', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropIndex('users', ['first_name', 'last_name']);

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('DROP INDEX `idx_users_first_name_last_name` ON `users`');
    });
  });

  describe('dropIndexWithName method', () => {
    it('should drop index by explicit name', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropIndexWithName('users', 'idx_custom_name');

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('DROP INDEX `idx_custom_name` ON `users`');
    });
  });

  describe('dropForeignKey method', () => {
    it('should drop foreign key with table as first param', () => {
      const queries = {};
      const file = 'test_migration.js';
      queries[file] = [];
      const migrationObj = _initMigration(file, queries);

      migrationObj.dropForeignKey('orders', 'fk_orders_user_id');

      expect(queries[file].length).to.be.equal(1);
      expect(queries[file][0].sql).to.be.equal('ALTER TABLE `orders` DROP FOREIGN KEY `fk_orders_user_id`');
    });
  });

  describe('runModules method', () => {
    const options = { host: '127.0.0.1', port: 3306, user: 'root', password: 'pwd', database: 'db_a' };
    const createModules = () => [
      {
        filename: '001.users.js',
        up: (migration) => migration.raw('CREATE TABLE `users` (`id` INT)'),
        down: (migration) => migration.raw('DROP TABLE `users`')
      },
      {
        filename: '002.orders.js',
        up: async (migration) => migration.raw('CREATE TABLE `orders` (`id` INT)'),
        down: async (migration) => migration.raw('DROP TABLE `orders`')
      }
    ];
    let conn = null;
    let connectOptions = null;
    const useConnection = (state) => {
      conn = createFakeConnection(state);
      connectOptions = null;
      mm(mysqlPromise, 'createConnection', async (opts) => {
        connectOptions = opts;
        return conn;
      });
    };

    afterEach(() => {
      mm.restore();
    });

    it('should reject invalid arguments before connecting', async () => {
      useConnection();
      let err = await catchError(runModules('sideways', createModules(), options));
      expect(err.message).to.be.equal('Unknown migration action sideways.');

      err = await catchError(runModules('up', {}, options));
      expect(err.message).to.be.equal('modules must be an array.');

      err = await catchError(runModules('up', [{ filename: '', up: () => { } }], options));
      expect(err.message).to.be.equal('modules[0].filename is required.');

      const modules = createModules();
      modules[1].filename = modules[0].filename;
      err = await catchError(runModules('up', modules, options));
      expect(err.message).to.be.equal('Duplicate migration filename "001.users.js".');

      err = await catchError(runModules('up', createModules(), { host: '127.0.0.1' }));
      expect(err.message).to.be.equal('options.database is required.');

      expect(connectOptions).to.be.equal(null);
    });

    it('should run pending modules in the given order and close the connection', async () => {
      useConnection({ migrated: ['001.users.js'] });
      const result = await runModules('UP', createModules(), options);

      expect(result).to.be.deep.equal({ executed: ['002.orders.js'], skipped: ['001.users.js'] });
      expect(connectOptions).to.be.deep.equal({ host: '127.0.0.1', port: 3306, user: 'root', password: 'pwd' });
      expect(conn.calls.queries).to.be.deep.equal(['USE `db_a`']);
      expect(conn.calls.executed.length).to.be.equal(3);
      expect(conn.calls.executed[1]).to.be.equal('CREATE TABLE `orders` (`id` INT)');
      expect(conn.calls.executed[2]).to.include('INSERT INTO `migrate_logs`');
      expect(conn.calls.begin).to.be.equal(1);
      expect(conn.calls.commit).to.be.equal(1);
      expect(conn.calls.rollback).to.be.equal(0);
      expect(conn.calls.end).to.be.equal(1);
    });

    it('should create the database and the migration table when they are missing', async () => {
      useConnection({ databaseExists: false, tableExists: false });
      const result = await runModules('up', [], options);

      expect(result).to.be.deep.equal({ executed: [], skipped: [] });
      expect(conn.calls.queries.length).to.be.equal(3);
      expect(conn.calls.queries[0]).to.be.equal('CREATE DATABASE `db_a` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
      expect(conn.calls.queries[1]).to.be.equal('USE `db_a`');
      expect(conn.calls.queries[2]).to.include('CREATE TABLE `migrate_logs`');
      expect(conn.calls.end).to.be.equal(1);
    });

    it('should run migrated modules in reverse order for down', async () => {
      useConnection({ migrated: ['001.users.js', '002.orders.js'] });
      const result = await runModules('down', createModules(), options);

      expect(result).to.be.deep.equal({ executed: ['002.orders.js', '001.users.js'], skipped: [] });
      const sqls = conn.calls.executed.filter((sql) => sql.indexOf('SET TRANSACTION') < 0);
      expect(sqls.length).to.be.equal(4);
      expect(sqls[0]).to.be.equal('DROP TABLE `orders`');
      expect(sqls[1]).to.include('DELETE FROM `migrate_logs`');
      expect(sqls[2]).to.be.equal('DROP TABLE `users`');
      expect(sqls[3]).to.include('DELETE FROM `migrate_logs`');
      expect(conn.calls.commit).to.be.equal(2);
      expect(conn.calls.end).to.be.equal(1);
    });

    it('should skip modules which are not migrated for down', async () => {
      useConnection({ migrated: ['001.users.js'] });
      const result = await runModules('down', createModules(), options);

      expect(result).to.be.deep.equal({ executed: ['001.users.js'], skipped: ['002.orders.js'] });
    });

    it('should throw the original error and stop when a migration fails', async () => {
      const error = new Error('Table \'users\' already exists');
      useConnection({ failOn: 'CREATE TABLE `users`', error });
      const err = await catchError(runModules('up', createModules(), options));

      expect(err).to.be.equal(error);
      expect(conn.calls.rollback).to.be.equal(1);
      expect(conn.calls.commit).to.be.equal(0);
      expect(conn.calls.end).to.be.equal(1);
      expect(conn.calls.executed.some((sql) => sql.indexOf('INSERT INTO `migrate_logs`') > -1)).to.be.equal(false);
      expect(conn.calls.executed.some((sql) => sql.indexOf('`orders`') > -1)).to.be.equal(false);
    });

    it('should not execute anything when a pending module has no function for the action', async () => {
      useConnection();
      const modules = createModules();
      delete modules[1].up;
      const err = await catchError(runModules('up', modules, options));

      expect(err.message).to.be.equal('Migration file "002.orders.js" must have a function named up.');
      expect(conn.calls.executed.length).to.be.equal(0);
      expect(conn.calls.begin).to.be.equal(0);
      expect(conn.calls.end).to.be.equal(1);
    });

    const changeRole = () => [{
      filename: '003.role.js',
      up: (migration) => migration.changeColumn('users', 'role', { type: 'varchar', length: 32, allowNull: false })
    }];
    const lookup = 'information_schema.COLUMNS';

    it('should keep the collation of a column changed without collate', async () => {
      useConnection({ collation: 'utf8mb4_bin' });
      await runModules('up', changeRole(), options);

      const at = conn.calls.executed.findIndex((sql) => sql.indexOf(lookup) > -1);
      expect(at).to.be.above(-1);
      expect(conn.calls.values[at]).to.be.deep.equal(['users', 'role']);
      expect(conn.calls.executed[at + 1]).to.be.equal(
        'ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) COLLATE utf8mb4_bin NOT NULL'
      );
    });

    it('should run the statement as written when the column has no collation to keep', async () => {
      // the column is not found
      useConnection();
      await runModules('up', changeRole(), options);
      let at = conn.calls.executed.findIndex((sql) => sql.indexOf(lookup) > -1);
      expect(conn.calls.executed[at + 1]).to.be.equal('ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) NOT NULL');

      // the column has no collation, e.g. it is not a text column yet
      useConnection({ collation: null });
      await runModules('up', changeRole(), options);
      at = conn.calls.executed.findIndex((sql) => sql.indexOf(lookup) > -1);
      expect(conn.calls.executed[at + 1]).to.be.equal('ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) NOT NULL');
    });
  });

  describe('run method', () => {
    const taskKey = 'migrate_logs_unit';
    let conn = null;
    let dir = null;
    const createContext = (state, files) => {
      conn = createFakeConnection(state);
      mm(mysqlPromise, 'createConnection', async () => conn);
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orm-mysql-run-'));
      Object.keys(files).forEach((name) => fs.writeFileSync(path.join(dir, name), files[name]));
      return {
        action: 'up',
        files: Object.keys(files),
        items: {},
        task_key: taskKey,
        config: { dir },
        connection: { host: '127.0.0.1', port: 3306, user: 'root', password: 'pwd', database: 'db_a' }
      };
    };

    afterEach(() => {
      mm.restore();
      // the connection is cached by name, the next test needs its own
      delete _clients[taskKey + '_transaction'];
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
        dir = null;
      }
    });

    it('should keep the collation of a column changed without collate', async () => {
      const context = createContext({ collation: 'utf8mb4_bin' }, {
        '001.role.js': [
          '\'use strict\';',
          'module.exports = {',
          '  up: (migration) => migration.changeColumn(\'users\', \'role\', { type: \'varchar\', length: 32, allowNull: false })',
          '};',
          ''
        ].join('\n')
      });
      await run(context);

      const at = conn.calls.executed.findIndex((sql) => sql.indexOf('information_schema.COLUMNS') > -1);
      expect(at).to.be.above(-1);
      expect(conn.calls.values[at]).to.be.deep.equal(['users', 'role']);
      expect(conn.calls.executed[at + 1]).to.be.equal(
        'ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(32) COLLATE utf8mb4_bin NOT NULL'
      );
      expect(conn.calls.executed[at + 2]).to.include('INSERT INTO `' + taskKey + '`');
      expect(conn.calls.commit).to.be.equal(1);
      expect(conn.calls.rollback).to.be.equal(0);
    });

    it('should throw the original error and roll back when a statement fails', async () => {
      const error = new Error('Table \'db_a.no_such_table\' doesn\'t exist');
      const context = createContext({ failOn: 'no_such_table', error }, {
        '001.bad.js': [
          '\'use strict\';',
          'module.exports = {',
          '  up: (migration) => migration.raw(\'INSERT INTO `no_such_table` (`id`) VALUES (1)\')',
          '};',
          ''
        ].join('\n')
      });
      const err = await catchError(run(context));

      expect(err).to.be.equal(error);
      expect(conn.calls.rollback).to.be.equal(1);
      expect(conn.calls.commit).to.be.equal(0);
      expect(conn.calls.executed.some((sql) => sql.indexOf('INSERT INTO `' + taskKey + '`') > -1)).to.be.equal(false);
    });
  });
});

