# Migrations

A migration is a JavaScript file that exports `up` and `down`. Both receive a `migration` object, and each method call on it queues one SQL statement. Nothing is sent to MySQL until the function returns, so the methods return nothing and cannot read data.

## Migration File

```javascript
"use strict";

/**
 * @param {import('@axiosleo/orm-mysql').MigrationInterface} migration
 */
function up(migration) {
  migration.createTable("teams", {
    id: { type: "int", primaryKey: true, autoIncrement: true },
    name: { type: "varchar", length: 64, allowNull: false },
    created_at: { type: "datetime", allowNull: false, default: "timestamp" },
  });
}

/**
 * @param {import('@axiosleo/orm-mysql').MigrationInterface} migration
 */
function down(migration) {
  migration.dropTable("teams");
}

module.exports = { up, down };
```

`up` and `down` may be `async`.

## Running Migrations

### CLI

```bash
# Create <unix timestamp>.<name>.js with empty up/down
npx orm-mysql generate <name> [dir]

# Apply the files that are not recorded yet
npx orm-mysql migrate up [dir] --host=localhost --port=3306 --user=root --pass=pwd --db=mydb

# Revert EVERY recorded file, newest first
npx orm-mysql migrate down [dir] --host=localhost --port=3306 --user=root --pass=pwd --db=mydb
```

- `dir` defaults to the current directory. A `.connect.js` in that directory exporting `{ host, port, user, password, database }` overrides the command-line connection options.
- The database is created when it does not exist, with `utf8mb4` and `utf8mb4_unicode_ci`.
- Applied files are recorded by file name in the `migrate_logs` table.
- An applied file prints `Success migrate up: <file>`. When a migration fails, the command prints `Failed migrate up: <file>` and the MySQL error, then exits with a non-zero code.

### From Code

`migrateModules` runs migrations that are already loaded, for example when the files are bundled and there is no directory to scan. It returns the file names it executed and skipped.

```javascript
const { migrateModules } = require("@axiosleo/orm-mysql");

const modules = [
  // `filename` is what gets recorded in `migrate_logs`; keep the name the file has on disk
  // so the CLI and `migrateModules` recognize each other's work
  { filename: "1706764048.init.js", ...require("./migration/1706764048.init.js") },
];

const { executed, skipped } = await migrateModules("up", modules, {
  host: "localhost",
  port: 3306,
  user: "root",
  password: "pwd",
  database: "mydb",
});
```

- `up` runs the modules in the given order, `down` reverts the recorded ones in reverse order.
- It rejects with the original MySQL error when a migration fails. Migrations before the failing one stay applied and recorded.
- Each call opens its own connection and closes it before returning. `.connect.js` is not read.
- `migrate(action, dir, options)` is the function behind the CLI: it scans `dir` and resolves with nothing. It rejects with the original MySQL error when a migration fails. It leaves its connection open, so a script that calls it has to end the process itself; prefer `migrateModules` in application code.

### When a Migration Fails

Statements run inside a transaction, but MySQL commits a DDL statement on its own, together with everything before it. A failure is therefore rolled back only when no DDL statement ran before it in the same transaction. `migrateModules` uses one transaction per file, the CLI one for the whole run.

Otherwise the statements before the failing one stay applied, including data changes made after a DDL statement. The failed file is not recorded. Undo the applied statements by hand, or adjust the file, before running it again. Keep each file small.

With the CLI, a file that printed `Success` earlier in the same run is rolled back together with the failing one, unless a DDL statement committed it in between. `migrate_logs` tells which files are applied.

## Methods

| Method | Statement |
|--------|-----------|
| `createTable(table, columns, options?)` | `CREATE TABLE` |
| `addColumn(table, column, { type, ...options })` | `ALTER TABLE ... ADD COLUMN` |
| `createColumn(column, type, table, options?)` | Same statement as `addColumn`; note the argument order |
| `changeColumn(table, column, { type, ...options })` | `ALTER TABLE ... MODIFY COLUMN` |
| `dropColumn(table, column)` | `ALTER TABLE ... DROP COLUMN` |
| `createIndex(table, columns, options?)` | `CREATE [UNIQUE] INDEX` |
| `dropIndex(table, columns)` | `DROP INDEX` with the default name built from `columns` |
| `dropIndexWithName(table, indexName)` | `DROP INDEX` |
| `createForeignKey(table, { columnName, references, foreignKey? })` | `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY` |
| `dropForeignKey(table, name)` | `ALTER TABLE ... DROP FOREIGN KEY` |
| `renameTable(oldName, newName)` | `RENAME TABLE` |
| `dropTable(table)` | `DROP TABLE` |
| `insertData(table, rows)` | `INSERT INTO` with bound values |
| `raw(sql, values)` | The statement as written; pass `[]` when it has no placeholders |

## createTable

```javascript
migration.createTable("team_members", {
  team_id: {
    type: "int",
    allowNull: false,
    primaryKey: true,
    references: { table: "teams", column: "id", onDelete: "CASCADE" },
  },
  user_id: { type: "int", allowNull: false, primaryKey: true },
  role: {
    type: "varchar",
    length: 16,
    allowNull: false,
    default: "member",
    collate: "utf8mb4_bin",
    check: "role IN ('owner', 'admin', 'member')",
  },
  joined_at: { type: "datetime", allowNull: false, default: "timestamp" },
}, {
  collate: "utf8mb4_unicode_ci",
  checks: [{ name: "chk_team_members_ids", expr: "team_id > 0 AND user_id > 0" }],
});
```

```sql
CREATE TABLE `team_members` (
  `team_id` INT(11) NOT NULL,
  `user_id` INT(11) NOT NULL,
  `role` VARCHAR(16) COLLATE utf8mb4_bin NOT NULL DEFAULT 'member',
  `joined_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`team_id`, `user_id`),
  CONSTRAINT `fk_team_members_team_id` FOREIGN KEY (`team_id`) REFERENCES `teams` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `chk_team_members_role` CHECK (role IN ('owner', 'admin', 'member')),
  CONSTRAINT `chk_team_members_ids` CHECK (team_id > 0 AND user_id > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci
```

### Column Options

| Option | Effect |
|--------|--------|
| `type` | Required. Case-insensitive at run time; the TypeScript types list the upper-case names. Default lengths: `INT(11)`, `VARCHAR(255)`, `TINYINT(4)`, `DECIMAL(10, 6)` |
| `length` | `(n)` after the type. For `DECIMAL` it is the scale |
| `precision` | `DECIMAL` precision |
| `collate` | `COLLATE <collate>` right after the type |
| `allowNull: false` | `NOT NULL`. Columns are nullable unless this or `primaryKey` is set |
| `unsigned` | `UNSIGNED` right after the type |
| `default` | A string is quoted, a number is written as is, `null` gives `DEFAULT NULL`, `"timestamp"` gives `DEFAULT CURRENT_TIMESTAMP`. Throws on a primary key column |
| `onUpdate` | `ON UPDATE <value>`, for example `"CURRENT_TIMESTAMP"` |
| `autoIncrement` | `AUTO_INCREMENT` |
| `comment` | `COMMENT '<comment>'` |
| `primaryKey` | The column joins the `PRIMARY KEY` |
| `uniqIndex` | A unique index named after the column |
| `references` | `{ table, column, onDelete?, onUpdate? }` gives the foreign key `fk_<table>_<column>`. Actions: `RESTRICT`, `CASCADE`, `SET NULL`, `NO ACTION` (default) |
| `check` | A CHECK constraint, see below |

### Table Options

| Option | Effect |
|--------|--------|
| `engine` | `InnoDB` (default), `MyISAM` or `MEMORY` |
| `charset` | Default `utf8mb4` |
| `collate` | Appends `COLLATE <collate>` |
| `checks` | Table-level CHECK constraints: `[{ name, expr }]` |

### Primary Key

- One `primaryKey: true` column gives a single-column `PRIMARY KEY`. No extra unique index is created for it.
- Several `primaryKey: true` columns give one composite key, in the order the columns are written.
- MySQL rejects a composite key whose `AUTO_INCREMENT` column is not the first column. Add `uniqIndex: true` to that column.

### Collation

- Without `collate`, the statement only sets `DEFAULT CHARSET=utf8mb4`. MySQL 8.0 then uses `utf8mb4_0900_ai_ci` for the table, whatever the collation of the database is.
- Table `collate` sets the collation for every text column of the table.
- Column `collate` overrides it for one column. Use `utf8mb4_bin` for values that must compare case-sensitively, such as status codes and permission names.

### CHECK Constraints

- Column `check` takes an expression, or `{ name, expr }`. The default name is `chk_<table>_<column>`.
- Table `checks` holds constraints over several columns. `name` is required.
- A constraint name must be unique in the whole database and at most 64 characters. When the default name is too long, set `name`.
- MySQL enforces CHECK from 8.0.16.
- CHECK is only written by `createTable`. `addColumn`, `createColumn` and `changeColumn` throw when `check` is set.

## Columns on an Existing Table

```javascript
migration.addColumn("teams", "code", { type: "varchar", length: 32, collate: "utf8mb4_bin", after: "id" });
// `code` stays utf8mb4_bin: the collation is kept when `collate` is left out
migration.changeColumn("teams", "code", { type: "varchar", length: 64, allowNull: false });
migration.dropColumn("teams", "code");
```

- `after` places the column behind another one. The TypeScript types declare it only for `createColumn`.
- `changeColumn` writes the complete column definition. Repeat every option you want to keep; whatever is left out is reset, for example `allowNull`, `default` and `comment`.
- The collation is the exception. When `collate` is left out and the new type is `char`, `varchar`, `string`, `tinytext`, `text`, `mediumtext` or `longtext`, the column keeps the collation it has, and with it its character set. The collation is read from the database right before the statement runs, one extra query. Set `collate` to change it; to go back to the default of the table, name that collation.
- `primaryKey`, `uniqIndex` and `references` create no key here. `primaryKey` only adds `NOT NULL`. Use `createIndex` and `createForeignKey`.

## createIndex

```javascript
// CREATE INDEX `idx_team_members_user_id` ON `team_members` (`user_id`) VISIBLE
migration.createIndex("team_members", ["user_id"]);

// CREATE UNIQUE INDEX `uniq_teams_name` ON `teams` (`name`, `created_at` DESC) VISIBLE
migration.createIndex("teams", ["name", "created_at desc"], { unique: true, indexName: "uniq_teams_name" });
```

- A key part is a column name, optionally followed by `asc` or `desc`.
- The default name is `idx_<table>_<key parts joined by _>`, and an `asc` / `desc` suffix becomes part of it. Set `indexName` when a key part has an order.
- `dropIndex(table, columns)` builds the same default name, so pass the same `columns`. Use `dropIndexWithName` for an index created with `indexName`.

### Expression Key Parts

A key part can be `{ expr, order? }`. The expression is written as given and the library adds the parentheses MySQL requires. This needs MySQL 8.0.13 or newer.

```javascript
migration.createTable("invites", {
  id: { type: "int", primaryKey: true, autoIncrement: true },
  team_id: { type: "int", allowNull: false },
  phone_lookup: { type: "varchar", length: 64, allowNull: false },
  status: {
    type: "varchar",
    length: 16,
    allowNull: false,
    collate: "utf8mb4_bin",
    check: "status IN ('pending', 'accepted', 'revoked')",
  },
});

// CREATE UNIQUE INDEX `uniq_invites_pending_phone` ON `invites` (`team_id`, (IF(status = 'pending', phone_lookup, NULL))) VISIBLE
migration.createIndex(
  "invites",
  ["team_id", { expr: "IF(status = 'pending', phone_lookup, NULL)" }],
  { unique: true, indexName: "uniq_invites_pending_phone" }
);
```

A unique index does not compare rows whose expression is `NULL`. The index above allows one `pending` invite per team and phone, and any number of invites in another status.

- `indexName` is required when a key part is an expression; `createIndex` throws without it.
- Drop the index with `dropIndexWithName("invites", "uniq_invites_pending_phone")`.
- `order` is `"asc"` or `"desc"`.
- MySQL rejects an expression that is only a column name. Write the column as a string instead.

## Data and Raw SQL

```javascript
migration.insertData("teams", [{ name: "Core" }, { name: "Support" }]);
migration.raw("UPDATE `teams` SET `name` = ? WHERE `name` = ?", ["Platform", "Core"]);
```

Use `raw` for what the methods do not cover:

```javascript
// CHECK on an existing table
migration.raw("ALTER TABLE `invites` ADD CONSTRAINT `chk_invites_team` CHECK (team_id > 0)", []);
migration.raw("ALTER TABLE `invites` DROP CHECK `chk_invites_team`", []);

// Change the primary key of an existing table
migration.raw("ALTER TABLE `admin_permissions` DROP PRIMARY KEY, ADD PRIMARY KEY (`admin_id`, `permission`)", []);
```

## Known Limits

- `enum` and `set` columns cannot be written: there is no option for the value list. Use `varchar` with a `check`.
- A string `default` and a `comment` are put between single quotes without escaping. They must not contain a single quote.
- The `fulltext` and `spatial` options of `createIndex` have no effect; a plain index is created.
- Tables created with 0.16.0 or earlier have a unique index named after the primary key column next to the primary key. Remove it with `raw`:

  ```javascript
  migration.raw("ALTER TABLE `orgs` DROP INDEX `id`", []);
  ```
