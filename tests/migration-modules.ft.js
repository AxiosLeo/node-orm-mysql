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
    // code 建成 utf8mb4_bin，随后不写 collate 改长度：排序规则要沿用
    '002.more.js': [
      '\'use strict\';',
      'module.exports = {',
      '  up: (migration) => {',
      '    migration.createTable(\'c_second\', {',
      '      id: { type: \'int\', unsigned: true, primaryKey: true, autoIncrement: true },',
      '      code: { type: \'varchar\', length: 16, allowNull: false, collate: \'utf8mb4_bin\' }',
      '    });',
      '    migration.changeColumn(\'c_second\', \'code\', { type: \'varchar\', length: 32, allowNull: false });',
      '  },',
      '  down: (migration) => migration.dropTable(\'c_second\')',
      '};',
      ''
    ].join('\n')
  };
  // 第一条语句能执行，第二条失败：整份迁移回滚，命令行以非零退出
  const badFile = [
    '\'use strict\';',
    'module.exports = {',
    '  up: (migration) => {',
    '    migration.insertData(\'c_second\', [{ code: \'kept\' }]);',
    '    migration.raw(\'INSERT INTO `no_such_table` (`id`) VALUES (1)\', []);',
    '  },',
    '  down: (migration) => migration.raw(\'DELETE FROM `c_second`\', [])',
    '};',
    ''
  ].join('\n');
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

    const [columnRows] = await admin.query(
      'SELECT COLUMN_NAME AS column_name, COLUMN_TYPE AS column_type, COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = \'c_second\'',
      [DB_C]
    );
    const columnOf = (name) => columnRows.find((item) => item.column_name === name);
    assert.strictEqual(columnOf('code').column_type, 'varchar(32)');
    assert.strictEqual(columnOf('code').collation, 'utf8mb4_bin');
    assert.ok(columnOf('id').column_type.indexOf('unsigned') > -1, `c_second.id was created as ${columnOf('id').column_type}`);
    success('命令行方式下，changeColumn 不写 collate 时沿用列原有的 utf8mb4_bin');

    fs.writeFileSync(path.join(dir, '003.bad.js'), badFile);
    let failure = null;
    try {
      cli('up');
    } catch (err) {
      failure = err;
    }
    assert.ok(failure, 'the command was expected to fail');
    assert.ok(typeof failure.status === 'number' && failure.status !== 0, `exit code was ${failure.status}`);
    const failureOutput = `${failure.stdout}${failure.stderr}`;
    assert.ok(failureOutput.indexOf('no_such_table') > -1, `database error is missing in the output: ${failureOutput}`);
    assert.ok(failureOutput.indexOf('Failed migrate up') > -1 && failureOutput.indexOf('003.bad.js') > -1,
      `failed file is missing in the output: ${failureOutput}`);
    assert.deepStrictEqual(await logsOf(DB_C), ['001.init.js', '002.more.js']);
    assert.strictEqual(await countOf(DB_C, 'c_second'), 0);
    success(`迁移失败时命令行退出码为 ${failure.status}，输出里有数据库错误和失败的文件，失败的迁移没有记录也没有留下数据`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 测试场景 6: 排序规则、主键、CHECK 和表达式索引
async function test6_createTableSql() {
  section('测试场景 6: 排序规则、主键、CHECK 和表达式索引');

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
      migration.createTable('invites', {
        // unsigned 与 NOT NULL 同时出现
        id: { type: 'int', unsigned: true, primaryKey: true, autoIncrement: true },
        team_id: { type: 'int', unsigned: true, allowNull: false },
        phone_lookup: { type: 'varchar', length: 64, allowNull: false },
        status: {
          type: 'varchar',
          length: 16,
          allowNull: false,
          collate: 'utf8mb4_bin',
          check: 'status IN (\'pending\', \'accepted\', \'revoked\')'
        }
      });
      migration.createIndex(
        'invites',
        ['team_id', { expr: 'IF(status = \'pending\', phone_lookup, NULL)' }],
        { unique: true, indexName: 'uniq_invites_pending_phone' }
      );
      // 列排序规则在 ADD COLUMN 和 MODIFY COLUMN 里也要能执行
      migration.addColumn('invites', 'role', {
        type: 'varchar',
        length: 16,
        allowNull: false,
        default: 'member',
        collate: 'utf8mb4_bin'
      });
      migration.changeColumn('labeled', 'name', {
        type: 'varchar',
        length: 32,
        allowNull: false,
        collate: 'utf8mb4_bin'
      });
      // 不写 collate 改长度：role 沿用 utf8mb4_bin，phone_lookup 沿用表的默认排序规则
      migration.changeColumn('invites', 'role', {
        type: 'varchar',
        length: 32,
        allowNull: false,
        default: 'member'
      });
      migration.changeColumn('invites', 'phone_lookup', {
        type: 'varchar',
        length: 96,
        allowNull: false
      });
    },
    down: (migration) => {
      migration.dropIndexWithName('invites', 'uniq_invites_pending_phone');
      migration.dropTable('invites');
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
  assert.deepStrictEqual(checkRows.map((row) => row.name), [
    'chk_invites_status',
    'chk_membership_ids',
    'chk_membership_role'
  ]);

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

  const [columnRows] = await admin.query(
    'SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, COLUMN_TYPE AS column_type, COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (\'invites\', \'labeled\')',
    [DB_D]
  );
  const columnOf = (table, column) => {
    const row = columnRows.find((item) => item.table_name === table && item.column_name === column);
    assert.ok(row, `missing column ${table}.${column}`);
    return row;
  };
  const columnCollation = (table, column) => columnOf(table, column).collation;
  assert.strictEqual(columnCollation('invites', 'status'), 'utf8mb4_bin');
  assert.strictEqual(columnCollation('labeled', 'name'), 'utf8mb4_bin');
  success('列排序规则 utf8mb4_bin 在建表、加列、改列里都已生效');

  assert.strictEqual(columnOf('invites', 'role').column_type, 'varchar(32)');
  assert.strictEqual(columnCollation('invites', 'role'), 'utf8mb4_bin');
  assert.strictEqual(columnOf('invites', 'phone_lookup').column_type, 'varchar(96)');
  assert.strictEqual(columnCollation('invites', 'phone_lookup'), charsetDefault);
  success(`changeColumn 不写 collate 时沿用列原有的排序规则：utf8mb4_bin 的列不变，未指定的列仍为 ${charsetDefault}`);

  for (const column of ['id', 'team_id']) {
    const columnType = columnOf('invites', column).column_type;
    assert.ok(columnType.indexOf('unsigned') > -1, `invites.${column} was created as ${columnType}`);
  }
  success('unsigned 与 NOT NULL 同时出现的列可以建出来');

  const [inviteIndexes] = await admin.query(
    'SELECT INDEX_NAME AS name, SEQ_IN_INDEX AS seq, COLUMN_NAME AS column_name, EXPRESSION AS expression, NON_UNIQUE AS non_unique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = \'invites\' ORDER BY INDEX_NAME, SEQ_IN_INDEX',
    [DB_D]
  );
  assert.deepStrictEqual(inviteIndexes.map((row) => `${row.name}:${row.seq}:${row.column_name}:${row.non_unique}`), [
    'PRIMARY:1:id:0',
    'uniq_invites_pending_phone:1:team_id:0',
    'uniq_invites_pending_phone:2:null:0'
  ]);
  assert.ok(`${inviteIndexes[2].expression}`.indexOf('phone_lookup') > -1,
    `expression key part was stored as ${inviteIndexes[2].expression}`);
  success('表达式唯一索引已建立，第二个键是表达式');

  const insertInvite = async (teamId, phone, status) => {
    try {
      await admin.query(
        `INSERT INTO \`${DB_D}\`.\`invites\` (\`team_id\`, \`phone_lookup\`, \`status\`) VALUES (?, ?, ?)`,
        [teamId, phone, status]
      );
      return 'ok';
    } catch (err) {
      return err.code;
    }
  };
  assert.strictEqual(await insertInvite(1, '13800000000', 'pending'), 'ok');
  assert.strictEqual(await insertInvite(1, '13800000000', 'pending'), 'ER_DUP_ENTRY');
  success('同一团队同一手机号的第二条 pending 被唯一索引拒绝');

  assert.strictEqual(await insertInvite(1, '13800000000', 'accepted'), 'ok');
  assert.strictEqual(await insertInvite(1, '13800000000', 'accepted'), 'ok');
  assert.strictEqual(await insertInvite(1, '13800000000', 'revoked'), 'ok');
  assert.strictEqual(await insertInvite(2, '13800000000', 'pending'), 'ok');
  assert.strictEqual(await insertInvite(1, '13900000000', 'pending'), 'ok');
  assert.strictEqual(await countOf(DB_D, 'invites'), 6);
  success('非 pending 的重复记录、其他团队或其他手机号的 pending 可以写入');

  // status 是 utf8mb4_bin，CHECK 里的比较区分大小写
  assert.strictEqual(await insertInvite(3, '13800000000', 'PENDING'), 'ER_CHECK_CONSTRAINT_VIOLATED');
  assert.strictEqual(await insertInvite(3, '13800000000', 'unknown'), 'ER_CHECK_CONSTRAINT_VIOLATED');
  success('utf8mb4_bin 列上的 CHECK 区分大小写，非法 status 被拒绝');

  const down = await migrateModules('down', modules, optionsFor(DB_D));
  assert.deepStrictEqual(down.executed, ['001.ddl.js']);
  assert.deepStrictEqual(await tablesOf(DB_D), ['migrate_logs']);
  success('dropIndexWithName 可以删除表达式索引');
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
    { name: '测试场景 6: 排序规则、主键、CHECK 和表达式索引', fn: test6_createTableSql },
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
