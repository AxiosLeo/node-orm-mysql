'use strict';

const path = require('path');
const mysqlPromise = require('mysql2/promise');
const { _list, _exists } = require('@axiosleo/cli-tool/src/helper/fs');
const { createClient, createPool, createPromiseClient } = require('./client');
const { QueryHandler } = require('./operator');
const { printer, debug } = require('@axiosleo/cli-tool');
const { _execSQL } = require('./core');
const { _render } = require('@axiosleo/cli-tool/src/helper/str');
const { _foreach } = require('@axiosleo/cli-tool/src/helper/cmd');
const { _assign } = require('@axiosleo/cli-tool/src/helper/obj');
const { TransactionHandler } = require('./transaction');
const { ManageSQLBuilder, Builder } = require('./builder');

const migrationColumns = [
  {
    name: 'id',
    type: 'int',
    length: 11,
    allowNull: false,
    autoIncrement: true,
    primaryKey: true,
  },
  {
    name: 'migration_key',
    type: 'varchar',
    length: 255,
    allowNull: false,
  },
  {
    name: 'filename',
    type: 'varchar',
    length: 255,
    allowNull: false,
    uniqIndex: true,
  },
  {
    name: 'created_at',
    type: 'datetime',
    allowNull: false,
    default: 'timestamp',
  }
];

/**
 * initialize migration
 * @param {import('./migration').Context} context 
 */
async function init(context) {
  let files = await _list(context.config.dir, false, '.js');
  if (context.action === 'down') {
    files = files.reverse();
  }
  context.files = files.filter(f => f !== '.connect.js');
  context.config.dir = path.resolve(context.config.dir);
  const connectPath = path.join(context.config.dir, '.connect.js');
  if (await _exists(connectPath)) {
    const connect = require(connectPath);
    _assign(context.connection, connect);
  }
  if (!context.task_key) {
    context.task_key = 'migrate_' + context.connection.database;
  }
  let globalConn = createClient({
    ...context.connection,
    database: 'mysql'
  });
  let handler = new QueryHandler(globalConn);

  const database = context.connection.database;
  if (!await handler.existDatabase(database)) {
    printer.yellow('will create database ' + database).println().println();
    await _execSQL(globalConn, _render('CREATE DATABASE `${database_name}` CHARACTER SET ${charset} COLLATE ${collate}', {
      database_name: database,
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci'
    }));
  }
  globalConn.end();
  const conn = createPool(context.connection, context.task_key);
  context.pool = conn;

  handler = new QueryHandler(conn);
  context.items = {};
  if (await handler.existTable(context.task_key, database)) {
    printer.yellow('table ' + context.task_key + ' already exists').println();
    const items = await handler.table(context.task_key).select();
    items.forEach(item => {
      context.items[item.filename] = true;
    });
    conn.end();
    return;
  }

  // migration table not exists
  printer.yellow('will create table ' + context.task_key).println();
  let builder = new ManageSQLBuilder({
    operator: 'create',
    target: 'table',
    name: context.task_key,
    columns: migrationColumns
  });
  let res = await _execSQL(conn, builder.sql);
  conn.end();
  if (res.serverStatus !== 2 && res.serverStatus !== 16386) {
    throw new Error('create migration table failed.');
  }
}

// column types which carry a collation
const collatedTypes = ['CHAR', 'VARCHAR', 'STRING', 'TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT'];

/**
 * whether changeColumn has to read the collation of the column before it runs
 * @param {{type?: string, collate?: string}} options
 */
function _keepsCollation(options) {
  if (!options || typeof options.type !== 'string') {
    return false;
  }
  if (typeof options.collate === 'string' && options.collate.length > 0) {
    return false;
  }
  return collatedTypes.indexOf(options.type.toUpperCase()) > -1;
}

/**
 * execute one queued statement
 * @param {TransactionHandler} transaction
 * @param {import('./migration').QueryItem} query
 * @param {boolean} [debugMode]
 */
async function _execQuery(transaction, query, debugMode) {
  let sql = query.sql;
  if (query.keepCollation) {
    // MODIFY COLUMN rewrites the whole column: without COLLATE the column falls back to the table default
    const { tableName, columnName, options } = query.keepCollation;
    const [rows] = await transaction.execute(
      'SELECT COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [tableName, columnName]
    );
    const collate = rows && rows[0] ? rows[0].collation : null;
    if (typeof collate === 'string' && collate.length > 0) {
      sql = (new ManageSQLBuilder({
        operator: 'change',
        target: 'column',
        tableName,
        columnName,
        options: { ...options, collate }
      })).sql;
    }
  }
  if (debugMode) {
    debug.log(sql);
  }
  await transaction.query({ sql, values: query.values });
}

/**
 * initialize migration
 * @param {import('./migration').Context} context 
 */
async function _exec(context, queries) {
  const conn = await createPromiseClient(context.connection, context.task_key + '_transaction');
  const transaction = new TransactionHandler(conn);
  await transaction.begin();

  let current = null;
  try {
    const files = Object.keys(queries);
    await _foreach(files, async (file) => {
      current = file;
      const hasMigrated = await transaction.table(context.task_key)
        .where('migration_key', context.task_key)
        .where('filename', file)
        .count();
      if (context.action === 'up' && hasMigrated) {
        if (hasMigrated) {
          printer.yellow(`Migration file "${file}" has been migrated.`).println();
          return;
        }
      } else if (context.action === 'down' && !hasMigrated) {
        return;
      }

      const sqls = queries[file];
      await _foreach(sqls, async (query) => {
        await _execQuery(transaction, query, context.debug);
      });

      if (context.action === 'up') {
        await transaction.table(context.task_key).insert({
          migration_key: context.task_key,
          filename: file,
          created_at: new Date()
        });
        printer.green('Success migrate up: ').yellow(file).println(' ');
      } else {
        const item = await transaction.table(context.task_key)
          .where('migration_key', context.task_key)
          .where('filename', file).find();
        if (item) {
          await transaction.table(context.task_key).where('id', item.id).delete();
        }
        printer.green('Success migrate down: ').yellow(file).println(' ');
      }
    });
    current = null;
    await transaction.commit();
  } catch (e) {
    try {
      await transaction.rollback();
    } catch (err) {
      // keep the original error
    }
    if (current !== null) {
      printer.red(`Failed migrate ${context.action}: `).yellow(current).println(' ');
    }
    throw e;
  }
}

function _initMigration(file, queries = {}) {
  const migration = {};
  let baseAttr = {
    writable: true,
    enumerable: true,
    configurable: true
  };
  Object.defineProperty(migration, 'createTable', {
    value: function (table, columns, options = {}) {
      // copy: the same options object is often reused for the next table
      const builder = new ManageSQLBuilder(_assign({}, options, {
        operator: 'create',
        target: 'table',
        name: table,
        columns
      }));
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'createColumn', {
    value: function (name, type, table, options = {}) {
      _assign(options, {
        operator: 'create',
        target: 'column',
        table,
        name,
        type
      });
      const builder = new ManageSQLBuilder(options);
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'addColumn', {
    value: function (tableName, columnName, options = {}) {
      _assign(options, {
        operator: 'create',
        target: 'column',
        table: tableName,
        name: columnName
      });
      const builder = new ManageSQLBuilder(options);
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'createIndex', {
    value: function (table, columns, options = {}) {
      let name = options.indexName;
      if (!name) {
        if (Array.isArray(columns) && columns.some((column) => typeof column !== 'string')) {
          throw new Error('indexName is required when an index key part is an expression.');
        }
        name = 'idx_' + table + '_' + columns.join('_');
      }
      // copy: the same options object is often reused for the next index
      const builder = new ManageSQLBuilder({
        ...options,
        operator: 'create',
        target: 'index',
        name,
        table,
        columns
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'createForeignKey', {
    value: function (table, options = {}) {
      const refs = options.references || options.reference;
      if (refs) {
        if (refs.tableName && !refs.table) {
          refs.table = refs.tableName;
        }
        if (refs.columnName && !refs.column) {
          refs.column = refs.columnName;
        }
      }
      _assign(options, {
        operator: 'create',
        target: 'foreignKey',
        name: options.foreignKey ? options.foreignKey : 'fk_' + table + '_' + options.columnName,
        table: table,
        column: options.columnName,
        references: refs
      });
      const builder = new ManageSQLBuilder(options);
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'dropTable', {
    value: function (table) {
      const builder = new ManageSQLBuilder({
        operator: 'drop',
        target: 'table',
        name: table
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'dropColumn', {
    value: function (table, name) {
      const builder = new ManageSQLBuilder({
        operator: 'drop',
        target: 'column',
        name,
        table
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'dropIndex', {
    value: function (table, columns) {
      const builder = new ManageSQLBuilder({
        operator: 'drop',
        target: 'index',
        columns,
        table
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'dropIndexWithName', {
    value: function (table, name) {
      const builder = new ManageSQLBuilder({
        operator: 'drop',
        target: 'indexWithName',
        name,
        table
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'dropForeignKey', {
    value: function (table, name) {
      const builder = new ManageSQLBuilder({
        operator: 'drop',
        target: 'foreignKey',
        name,
        table
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'insertData', {
    value: function (table, data) {
      const builder = new Builder({
        operator: 'insert',
        tables: [{ table }],
        data
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'raw', {
    value: function (sql, values) {
      queries[file].push({ sql, values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'renameTable', {
    value: function (oldTableName, newTableName) {
      const builder = new ManageSQLBuilder({
        operator: 'rename',
        target: 'table',
        oldName: oldTableName,
        newName: newTableName
      });
      queries[file].push({ sql: builder.sql, values: builder.values });
    }, ...baseAttr
  });

  Object.defineProperty(migration, 'changeColumn', {
    value: function (tableName, columnName, options) {
      const builder = new ManageSQLBuilder({
        operator: 'change',
        target: 'column',
        tableName,
        columnName,
        options
      });
      const query = { sql: builder.sql, values: builder.values };
      if (_keepsCollation(options)) {
        // plain data, not a function: the directory based run deep clones the queued items
        query.keepCollation = { tableName, columnName, options: { ...options } };
      }
      queries[file].push(query);
    }, ...baseAttr
  });

  return migration;
}

/**
 * initialize migration
 * @param {import('./migration').Context} context 
 */
async function run(context) {
  const { files } = context;
  const queries = {};
  await _foreach(files, async (file) => {
    if (context.action === 'up' && context.items[file]) {
      printer.yellow(`Migration file "${file}" has been migrated.`).println();
      return;
    } else if (context.action === 'down' && !context.items[file]) {
      return;
    }
    const scriptPath = path.join(context.config.dir, file);
    const script = require(scriptPath);
    queries[file] = [];

    const migration = _initMigration(file, queries);

    switch (context.action) {
      case 'up': {
        if (typeof script.up !== 'function') {
          throw new Error(`Migration file "${file}" must have a function named up.`);
        }
        await script.up(migration);
        break;
      }
      case 'down': {
        if (typeof script.down !== 'function') {
          throw new Error(`Migration file "${file}" must have a function named down.`);
        }
        await script.down(migration);
        break;
      }
      default: {
        throw new Error(`Unknown migration action ${context.action}.`);
      }
    }
  });
  await _exec(context, queries);
}

async function end(context) {
  printer.yellow('Done').println(' ');
}

/**
 * @param {{filename: string, up?: Function, down?: Function}[]} modules
 */
function _checkModules(modules) {
  if (!Array.isArray(modules)) {
    throw new Error('modules must be an array.');
  }
  const names = {};
  modules.forEach((item, index) => {
    if (!item || typeof item.filename !== 'string' || !item.filename.length) {
      throw new Error(`modules[${index}].filename is required.`);
    }
    if (names[item.filename]) {
      throw new Error(`Duplicate migration filename "${item.filename}".`);
    }
    names[item.filename] = true;
  });
}

/**
 * create the database and the migration table when they are missing
 * @param {import('mysql2/promise').Connection} conn connection without a default database
 * @param {string} database
 * @param {string} taskKey
 */
async function _prepareModules(conn, database, taskKey) {
  const handler = new QueryHandler(conn.connection);
  const databaseName = mysqlPromise.escapeId(database);
  if (!await handler.existDatabase(database)) {
    printer.yellow('will create database ' + database).println().println();
    await conn.query(`CREATE DATABASE ${databaseName} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  }
  await conn.query(`USE ${databaseName}`);

  if (await handler.existTable(taskKey, database)) {
    printer.yellow('table ' + taskKey + ' already exists').println();
    return;
  }
  printer.yellow('will create table ' + taskKey).println();
  const builder = new ManageSQLBuilder({
    operator: 'create',
    target: 'table',
    name: taskKey,
    columns: migrationColumns
  });
  await conn.query(builder.sql);
}

/**
 * execute one migration module and record it, in its own transaction
 * @param {import('mysql2/promise').Connection} conn
 * @param {{action: 'up'|'down', taskKey: string, file: string, queries: {sql: string, values?: any[]}[], debug?: boolean}} task
 */
async function _execModule(conn, task) {
  const { action, taskKey, file } = task;
  const transaction = new TransactionHandler(conn);
  await transaction.begin();
  try {
    for (const query of task.queries) {
      await _execQuery(transaction, query, task.debug);
    }
    if (action === 'up') {
      await transaction.table(taskKey).insert({
        migration_key: taskKey,
        filename: file,
        created_at: new Date()
      });
    } else {
      await transaction.table(taskKey)
        .where('migration_key', taskKey)
        .where('filename', file)
        .delete();
    }
    await transaction.commit();
  } catch (e) {
    try {
      await transaction.rollback();
    } catch (err) {
      // keep the original error
    }
    printer.red(`Failed migrate ${action}: `).yellow(file).println(' ');
    throw e;
  }
  printer.green(`Success migrate ${action}: `).yellow(file).println(' ');
}

/**
 * Run migrations from in-memory modules instead of a directory.
 *
 * Unlike the directory based migration, this
 * - never reads the file system (no directory scan, no `.connect.js`)
 * - uses its own connection and closes it before returning, so different
 *   databases can be migrated one after another in the same process
 * - throws when a migration fails
 *
 * @param {'up'|'down'|'UP'|'DOWN'} action
 * @param {{filename: string, up?: Function, down?: Function}[]} modules
 * @param {{host?: string, port?: number, user?: string, password?: string, database: string, debug?: boolean}} options
 * @returns {Promise<{executed: string[], skipped: string[]}>}
 */
async function runModules(action, modules, options = {}) {
  action = `${action}`.toLowerCase();
  if (action !== 'up' && action !== 'down') {
    throw new Error(`Unknown migration action ${action}.`);
  }
  _checkModules(modules);
  if (!options.database) {
    throw new Error('options.database is required.');
  }
  const taskKey = 'migrate_logs';
  const list = action === 'down' ? modules.slice().reverse() : modules.slice();
  const result = { executed: [], skipped: [] };

  const conn = await mysqlPromise.createConnection({
    host: options.host || 'localhost',
    port: options.port || 3306,
    user: options.user || 'root',
    password: options.password || ''
  });
  try {
    await _prepareModules(conn, options.database, taskKey);

    const handler = new QueryHandler(conn.connection);
    const rows = await handler.table(taskKey).select();
    const migrated = {};
    rows.forEach((row) => {
      migrated[row.filename] = true;
    });

    // build every pending module before executing any of them
    const queries = {};
    const pending = [];
    for (const item of list) {
      const file = item.filename;
      if (action === 'up' && migrated[file]) {
        printer.yellow(`Migration file "${file}" has been migrated.`).println();
        result.skipped.push(file);
        continue;
      }
      if (action === 'down' && !migrated[file]) {
        result.skipped.push(file);
        continue;
      }
      if (typeof item[action] !== 'function') {
        throw new Error(`Migration file "${file}" must have a function named ${action}.`);
      }
      queries[file] = [];
      await item[action](_initMigration(file, queries));
      pending.push(file);
    }

    for (const file of pending) {
      await _execModule(conn, {
        action,
        taskKey,
        file,
        queries: queries[file],
        debug: options.debug
      });
      result.executed.push(file);
    }
  } finally {
    try {
      await conn.end();
    } catch (err) {
      conn.destroy();
    }
  }
  printer.yellow('Done').println(' ');
  return result;
}

module.exports = {
  init,
  run,
  _initMigration,
  end,
  // not a workflow step, see the step list in index.js
  runModules
};
