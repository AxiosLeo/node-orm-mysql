/* eslint-disable no-console */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const mysql = require('mysql2/promise');
const { migrateModules } = require('../index');

// 配置 - 使用环境变量（CI 友好），需要有建库权限的账号
const config = {
  host: process.env.MYSQL_HOST || 'localhost',
  port: parseInt(process.env.MYSQL_PORT || '3306'),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASS || '3AQqZTfmww=Ftj'
};
const baseName = process.env.MYSQL_DB || 'feature_tests';
const DB_A = `${baseName}_mm_a`;
const DB_B = `${baseName}_mm_b`;
const DB_C = `${baseName}_mm_c`;
const DB_D = `${baseName}_mm_d`;
const databases = [DB_A, DB_B, DB_C, DB_D];

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  cyan: '\x1b[36m'
};

function log(message, color = '') {
  console.log(`${color}${message}${colors.reset}`);
}

function success(message) {
  log(`✓ ${message}`, colors.green);
}

function error(message) {
  log(`✗ ${message}`, colors.red);
}

function section(message) {
  log(`\n${'='.repeat(60)}`, colors.bright);
  log(`${message}`, colors.bright);
  log(`${'='.repeat(60)}`, colors.bright);
}

const idColumn = {
  type: 'int',
  allowNull: false,
  primaryKey: true,
  autoIncrement: true
};
const nameColumn = {
  type: 'varchar',
  length: 64,
  allowNull: false
};

// 两个库的迁移清单里有同名文件 001.init.js，内容不同
const modulesA = [
  {
    filename: '001.init.js',
    up: (migration) => migration.createTable('only_in_a', { id: idColumn, name: nameColumn }),
    down: (migration) => migration.dropTable('only_in_a')
  },
  {
    filename: '002.data.js',
    up: async (migration) => migration.insertData('only_in_a', { name: 'a1' }),
    // 表不存在时这条语句会失败，用来确认 down 是反序执行
    down: async (migration) => migration.raw('DELETE FROM `only_in_a` WHERE `name` = ?', ['a1'])
  }
];
const modulesB = [
  {
    filename: '001.init.js',
    up: (migration) => migration.createTable('only_in_b', { id: idColumn, name: nameColumn }),
    down: (migration) => migration.dropTable('only_in_b')
  },
  {
    filename: '003.more.js',
    up: (migration) => migration.createTable('b_extra', { id: idColumn }),
    down: (migration) => migration.dropTable('b_extra')
  }
];

/** @type {import('mysql2/promise').Connection} */
let admin = null;

const optionsFor = (database) => ({ ...config, database });

async function tablesOf(database) {
  const [rows] = await admin.query(
    'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
    [database]
  );
  return rows.map((row) => row.name);
}

async function logsOf(database) {
  const [rows] = await admin.query(`SELECT filename FROM \`${database}\`.\`migrate_logs\` ORDER BY id`);
  return rows.map((row) => row.filename);
}

async function countOf(database, table) {
  const [rows] = await admin.query(`SELECT COUNT(*) AS c FROM \`${database}\`.\`${table}\``);
  return rows[0].c;
}

async function dropDatabases() {
  for (const database of databases) {
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
  }
}

// 测试场景 1: 同一进程连续迁移两个库
async function test1_twoDatabases() {
  section('测试场景 1: 同一进程连续迁移两个库（清单含同名文件）');

  const resA = await migrateModules('up', modulesA, optionsFor(DB_A));
  const resB = await migrateModules('up', modulesB, optionsFor(DB_B));

  assert.deepStrictEqual(resA, { executed: ['001.init.js', '002.data.js'], skipped: [] });
  assert.deepStrictEqual(resB, { executed: ['001.init.js', '003.more.js'], skipped: [] });
  success('两次调用各自执行了自己的全部迁移');

  assert.deepStrictEqual(await tablesOf(DB_A), ['migrate_logs', 'only_in_a']);
  assert.deepStrictEqual(await tablesOf(DB_B), ['b_extra', 'migrate_logs', 'only_in_b']);
  success('表各自建在自己的库里，没有串库');

  assert.deepStrictEqual(await logsOf(DB_A), ['001.init.js', '002.data.js']);
  assert.deepStrictEqual(await logsOf(DB_B), ['001.init.js', '003.more.js']);
  assert.strictEqual(await countOf(DB_A, 'only_in_a'), 1);
  success('migrate_logs 各自记录正确，同名文件互不影响');
}

// 测试场景 2: 重复执行全部跳过
async function test2_rerun() {
  section('测试场景 2: 重复执行全部跳过');

  const resA = await migrateModules('up', modulesA, optionsFor(DB_A));
  const resB = await migrateModules('up', modulesB, optionsFor(DB_B));

  assert.deepStrictEqual(resA, { executed: [], skipped: ['001.init.js', '002.data.js'] });
  assert.deepStrictEqual(resB, { executed: [], skipped: ['001.init.js', '003.more.js'] });
  assert.strictEqual((await logsOf(DB_A)).length, 2);
  assert.strictEqual((await logsOf(DB_B)).length, 2);
  assert.strictEqual(await countOf(DB_A, 'only_in_a'), 1);
  success('没有重复执行，数据和记录都没有变化');
}

// 测试场景 3: 某个迁移失败时抛出异常
async function test3_failure() {
  section('测试场景 3: 迁移失败时调用方收到异常');

  const ok = {
    filename: '004.ok.js',
    up: (migration) => migration.createTable('t_ok', { id: idColumn, name: nameColumn })
  };
  const bad = {
    filename: '005.bad.js',
    up: (migration) => {
      migration.insertData('t_ok', { name: 'should be rolled back' });
      migration.raw('INSERT INTO `no_such_table` (`id`) VALUES (1)');
    }
  };
  const later = {
    filename: '006.later.js',
    up: (migration) => migration.createTable('t_later', { id: idColumn })
  };

  let caught = null;
  try {
    await migrateModules('up', [...modulesB, ok, bad, later], optionsFor(DB_B));
  } catch (e) {
    caught = e;
  }
  assert.ok(caught, '应当抛出异常');
  assert.strictEqual(caught.code, 'ER_NO_SUCH_TABLE');
  success(`收到数据库原始错误: ${caught.code}`);

  assert.deepStrictEqual(await logsOf(DB_B), ['001.init.js', '003.more.js', '004.ok.js']);
  assert.strictEqual(await countOf(DB_B, 't_ok'), 0);
  assert.ok(!(await tablesOf(DB_B)).includes('t_later'));
  success('失败之前的迁移已记录，失败的迁移已回滚且未记录，之后的迁移没有执行');

  // 修正后重跑，从失败处继续
  const fixed = {
    filename: '005.bad.js',
    up: (migration) => migration.insertData('t_ok', { name: 'fixed' })
  };
  const res = await migrateModules('up', [...modulesB, ok, fixed, later], optionsFor(DB_B));
  assert.deepStrictEqual(res.executed, ['005.bad.js', '006.later.js']);
  assert.strictEqual(await countOf(DB_B, 't_ok'), 1);
  success('修正后重跑，从失败处继续');
}

// 测试场景 4: down 反序
async function test4_down() {
  section('测试场景 4: down 反序执行');

  const res = await migrateModules('down', modulesA, optionsFor(DB_A));

  assert.deepStrictEqual(res, { executed: ['002.data.js', '001.init.js'], skipped: [] });
  assert.deepStrictEqual(await tablesOf(DB_A), ['migrate_logs']);
  assert.deepStrictEqual(await logsOf(DB_A), []);
  success('按反序回退，表已删除，记录已清空');

  const again = await migrateModules('down', modulesA, optionsFor(DB_A));
  assert.deepStrictEqual(again, { executed: [], skipped: ['002.data.js', '001.init.js'] });
  success('再次 down 全部跳过');
}

// 测试场景 5: 与目录方式（命令行）交替使用
async function test5_cliInterop() {
  section('测试场景 5: 与命令行目录方式交替使用');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orm-mysql-mm-'));
  const files = {
    '001.init.js': [
      '\'use strict\';',
      'module.exports = {',
      '  up: (migration) => migration.createTable(\'c_first\', { id: { type: \'int\', allowNull: false, primaryKey: true, autoIncrement: true } }),',
      '  down: (migration) => migration.dropTable(\'c_first\')',
      '};',
      ''
    ].join('\n'),
    '002.more.js': [
      '\'use strict\';',
      'module.exports = {',
      '  up: (migration) => migration.createTable(\'c_second\', { id: { type: \'int\', allowNull: false, primaryKey: true, autoIncrement: true } }),',
      '  down: (migration) => migration.dropTable(\'c_second\')',
      '};',
      ''
    ].join('\n')
  };
  Object.keys(files).forEach((name) => fs.writeFileSync(path.join(dir, name), files[name]));
  const modules = Object.keys(files).map((filename) => ({ filename, ...require(path.join(dir, filename)) }));
  const cli = (action) => execFileSync(process.execPath, [
    path.join(__dirname, '../bin/orm-mysql.js'), 'migrate', action, dir,
    `--host=${config.host}`, `--port=${config.port}`, `--user=${config.user}`,
    `--pass=${config.password}`, `--db=${DB_C}`
  ], { encoding: 'utf8' });

  try {
    const res = await migrateModules('up', modules, optionsFor(DB_C));
    assert.deepStrictEqual(res.executed, ['001.init.js', '002.more.js']);

    let output = cli('up');
    assert.strictEqual(output.split('has been migrated').length - 1 >= 2, true);
    assert.ok(output.indexOf('Success migrate up') < 0);
    assert.deepStrictEqual(await logsOf(DB_C), ['001.init.js', '002.more.js']);
    success('migrateModules 执行过的迁移，命令行识别为已执行');

    output = cli('down');
    assert.deepStrictEqual(await tablesOf(DB_C), ['migrate_logs']);
    assert.deepStrictEqual(await logsOf(DB_C), []);
    success('命令行可以回退 migrateModules 执行的迁移');

    cli('up');
    assert.deepStrictEqual(await tablesOf(DB_C), ['c_first', 'c_second', 'migrate_logs']);
    const again = await migrateModules('up', modules, optionsFor(DB_C));
    assert.deepStrictEqual(again, { executed: [], skipped: ['001.init.js', '002.more.js'] });
    success('命令行执行过的迁移，migrateModules 识别为已执行');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 测试场景 6: createTable 的排序规则、主键和 CHECK
async function test6_createTableSql() {
  section('测试场景 6: createTable 的排序规则、主键和 CHECK');

  const modules = [{
    filename: '001.ddl.js',
    up: (migration) => {
      migration.createTable('membership', {
        account_id: { type: 'int', allowNull: false, primaryKey: true },
        org_id: { type: 'int', allowNull: false, primaryKey: true },
        role: {
          type: 'varchar',
          length: 16,
          allowNull: false,
          check: '`role` IN (\'admin\',\'user\')'
        }
      }, {
        checks: [{ name: 'chk_membership_ids', expr: '`account_id` <> `org_id`' }]
      });
      migration.createTable('labeled', {
        id: { type: 'int', allowNull: false, primaryKey: true },
        name: { type: 'varchar', length: 32, allowNull: false }
      }, {
        collate: 'utf8mb4_unicode_ci'
      });
    },
    down: (migration) => {
      migration.dropTable('labeled');
      migration.dropTable('membership');
    }
  }];

  const res = await migrateModules('up', modules, optionsFor(DB_D));
  assert.deepStrictEqual(res.executed, ['001.ddl.js']);

  const [schemaRows] = await admin.query(
    'SELECT DEFAULT_COLLATION_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
    [DB_D]
  );
  const [charsetRows] = await admin.query(
    'SELECT DEFAULT_COLLATE_NAME AS name FROM information_schema.CHARACTER_SETS WHERE CHARACTER_SET_NAME = \'utf8mb4\''
  );
  const [tableRows] = await admin.query(
    'SELECT TABLE_NAME AS name, TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (\'membership\', \'labeled\')',
    [DB_D]
  );
  const collationOf = (name) => {
    const row = tableRows.find((item) => item.name === name);
    assert.ok(row, `missing table ${name}`);
    return row.collation;
  };
  const schemaCollation = schemaRows[0].name;
  const charsetDefault = charsetRows[0].name;
  assert.strictEqual(schemaCollation, 'utf8mb4_unicode_ci');
  assert.notStrictEqual(charsetDefault, 'utf8mb4_unicode_ci',
    `utf8mb4 default collation was ${charsetDefault}; MySQL 8 was expected to default to utf8mb4_0900_ai_ci`);
  assert.strictEqual(collationOf('membership'), charsetDefault,
    `membership collation ${collationOf('membership')} did not follow the utf8mb4 default ${charsetDefault} (database is ${schemaCollation})`);
  assert.strictEqual(collationOf('labeled'), 'utf8mb4_unicode_ci');
  success(`默认表排序规则 ${charsetDefault}，显式 collate 为 utf8mb4_unicode_ci`);

  const [membershipIndexes] = await admin.query(
    'SELECT INDEX_NAME AS name, SEQ_IN_INDEX AS seq, COLUMN_NAME AS column_name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = \'membership\' ORDER BY INDEX_NAME, SEQ_IN_INDEX',
    [DB_D]
  );
  assert.deepStrictEqual(membershipIndexes.map((row) => `${row.name}:${row.seq}:${row.column_name}`), [
    'PRIMARY:1:account_id',
    'PRIMARY:2:org_id'
  ]);
  const [labeledIndexes] = await admin.query(
    'SELECT INDEX_NAME AS name, SEQ_IN_INDEX AS seq, COLUMN_NAME AS column_name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = \'labeled\' ORDER BY INDEX_NAME, SEQ_IN_INDEX',
    [DB_D]
  );
  assert.deepStrictEqual(labeledIndexes.map((row) => `${row.name}:${row.seq}:${row.column_name}`), [
    'PRIMARY:1:id'
  ]);
  success('主键列只有 PRIMARY，复合主键顺序与字段顺序一致');

  const [checkRows] = await admin.query(
    'SELECT CONSTRAINT_NAME AS name FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? ORDER BY CONSTRAINT_NAME',
    [DB_D]
  );
  assert.deepStrictEqual(checkRows.map((row) => row.name), ['chk_membership_ids', 'chk_membership_role']);

  await admin.query(
    `INSERT INTO \`${DB_D}\`.\`membership\` (\`account_id\`, \`org_id\`, \`role\`) VALUES (1, 2, 'admin')`
  );
  const rejected = [];
  for (const values of [[1, 2, 'guest'], [3, 3, 'admin']]) {
    try {
      await admin.query(
        `INSERT INTO \`${DB_D}\`.\`membership\` (\`account_id\`, \`org_id\`, \`role\`) VALUES (?, ?, ?)`,
        values
      );
      rejected.push(null);
    } catch (err) {
      rejected.push(err);
    }
  }
  assert.strictEqual(rejected[0] && rejected[0].code, 'ER_CHECK_CONSTRAINT_VIOLATED');
  assert.strictEqual(rejected[1] && rejected[1].code, 'ER_CHECK_CONSTRAINT_VIOLATED');
  success('CHECK 约束已生效，违反约束的插入被拒绝');
}

// 测试场景 7: 调用结束后没有残留连接
async function test7_noConnectionLeft() {
  section('测试场景 7: 调用结束后没有残留连接');

  let left = -1;
  for (let i = 0; i < 20 && left !== 0; i++) {
    const marks = databases.map(() => '?').join(', ');
    const [rows] = await admin.query(
      `SELECT COUNT(*) AS c FROM information_schema.PROCESSLIST WHERE DB IN (${marks})`,
      databases
    );
    left = rows[0].c;
    if (left !== 0) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.strictEqual(left, 0);
  success('服务端没有指向测试库的连接');
}

async function runAllTests() {
  const tests = [
    { name: '测试场景 1: 同一进程连续迁移两个库', fn: test1_twoDatabases },
    { name: '测试场景 2: 重复执行全部跳过', fn: test2_rerun },
    { name: '测试场景 3: 迁移失败时调用方收到异常', fn: test3_failure },
    { name: '测试场景 4: down 反序执行', fn: test4_down },
    { name: '测试场景 5: 与命令行目录方式交替使用', fn: test5_cliInterop },
    { name: '测试场景 6: createTable 的排序规则、主键和 CHECK', fn: test6_createTableSql },
    { name: '测试场景 7: 调用结束后没有残留连接', fn: test7_noConnectionLeft }
  ];

  let passed = 0;
  let failed = 0;

  admin = await mysql.createConnection(config);
  try {
    await dropDatabases();
    for (const test of tests) {
      try {
        await test.fn();
        passed++;
      } catch (err) {
        failed++;
        error(`${test.name} 失败`);
        console.error(err);
      }
    }
    await dropDatabases();
  } finally {
    await admin.end();
  }

  console.log('\n');
  log(`总测试数: ${tests.length}`, colors.bright);
  log(`通过: ${passed}`, colors.green);
  log(`失败: ${failed}`, failed > 0 ? colors.red : colors.green);
  console.log('\n');

  // 失败时退出码非零；成功时不调用 process.exit，有连接没关会让进程挂住而暴露出来
  if (failed > 0) {
    process.exit(1);
  }
}

// 运行测试
if (require.main === module) {
  runAllTests().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}

module.exports = {
  test1_twoDatabases,
  test2_rerun,
  test3_failure,
  test4_down,
  test5_cliInterop,
  test6_createTableSql,
  test7_noConnectionLeft,
  runAllTests
};
