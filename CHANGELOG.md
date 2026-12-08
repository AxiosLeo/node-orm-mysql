# Changelog

## 0.17.0 (2026-12-08)

### Breaking

- **Several `primaryKey: true` columns now form one composite primary key, in field order.** Previously only the last of those columns became the primary key. Replaying an old migration therefore changes uniqueness from the last column to the combination. If an `AUTO_INCREMENT` column is part of that key and is not the first column, MySQL rejects the table; add `uniqIndex: true` on that column.

- **A primary key no longer also creates a unique index named after the column.** `CREATE TABLE` used to emit both `PRIMARY KEY (\`id\`)` and `UNIQUE INDEX \`id\` (\`id\` ASC) VISIBLE`. Code that refers to that index by name (`forceIndex('id')`, `dropIndexWithName(table, 'id')`) fails on tables created after this change. Drop the leftover index on existing tables:

  ```sql
  ALTER TABLE `t` DROP INDEX `id`;
  ```

  A `uniqIndex: true` column that is not the sole primary key still gets its unique index. On a single-column primary key, `uniqIndex: true` no longer adds a second index.

- **`check` passed to `createColumn`, `addColumn` or `changeColumn` now throws.** It used to be ignored. CHECK constraints are only written by `createTable`.

- **A `collate` option passed to `createTable` is now applied.** It used to be ignored. The default SQL is unchanged: `DEFAULT CHARSET=utf8mb4` with no `COLLATE` clause.

- **A `collate` option on a column is now applied.** It used to be ignored. `createTable`, `createColumn`, `addColumn` and `changeColumn` write `COLLATE <collate>` right after the column type.

- **`changeColumn` without `collate` keeps the collation of a text column.** `MODIFY COLUMN` without `COLLATE` puts a column back on the default collation of its table, so changing the length of a `utf8mb4_bin` column used to make it case-insensitive. When the new type is `CHAR`, `VARCHAR` (`STRING`), `TINYTEXT`, `TEXT`, `MEDIUMTEXT` or `LONGTEXT`, the collation of the column is now read from `information_schema` right before the statement runs and written into it, one extra query per such call. The character set of the column is kept with it. To put a column back on the default of its table, pass that collation as `collate`.

- **A failed migration now makes `migrate()` reject and `orm-mysql migrate` exit with a non-zero code.** The error used to be printed while `migrate()` resolved and the command exited with code 0. The transaction is rolled back, the failing file is printed as `Failed migrate up: <file>` (or `down`), and the original MySQL error is thrown. Callers of `migrate()` have to handle the rejection; `migrateModules` already behaved this way.

### Added

- `createTable` accepts `collate`. When set, the statement ends with `COLLATE <collate>`, for example `{ collate: 'utf8mb4_unicode_ci' }`.
- Columns accept `collate`, for example `{ type: 'varchar', length: 16, collate: 'utf8mb4_bin' }`.
- `createTable` writes CHECK constraints from a column `check` (`'expr'` or `{ name, expr }`, default name `chk_<table>_<column>`) and from table-level `checks: [{ name, expr }]`. MySQL enforces them starting with 8.0.16, and the name must be unique in the database.
- `createIndex` accepts `{ expr, order }` as a key part and writes it as an expression in parentheses, for example `createIndex('invites', ['team_id', { expr: "IF(status = 'pending', phone_lookup, NULL)" }], { unique: true, indexName: 'uniq_invites_pending_phone' })`. Expression key parts need MySQL 8.0.13 or newer. `indexName` is required for such an index; drop it with `dropIndexWithName`.
- AI skills: new `migrations.md` covering migration files, the CLI, `migrateModules`, `createTable` and `createIndex`.

### Fixed

- `unsigned: true` together with `allowNull: false` or `primaryKey: true` produced `NOT NULL UNSIGNED`, which MySQL rejects as a syntax error. `UNSIGNED` is now written right after the type: `` `id` INT(11) UNSIGNED NOT NULL AUTO_INCREMENT ``.
- `migration.createTable` no longer writes `name`, `columns` and the builder fields back into the options object you pass in. Reusing one options object for two tables used to make the second table carry the first table's columns.
- `migration.createIndex` no longer writes into the options object you pass in either. Reusing one options object used to leave columns of the previous index in the next one when it had fewer columns.
- `skills --install=claude` now also appends `pagination.md`. The Cursor and Windsurf targets already copied it but did not list it.

## 0.16.0 (2026-11-16)

### Added

- `migrateModules(action, modules, options)` runs migration modules that are already loaded in memory, for example when the files are bundled and there is no directory to scan. `filename` is recorded in `migrate_logs`; use the name the file has on disk so the CLI and `migrateModules` recognize each other's work.
- `up` runs the modules in the given order, `down` reverts the recorded ones in reverse order. The call returns `{ executed, skipped }`.
- Each call opens its own connection and closes it before returning. Nothing is read from the file system, including `.connect.js`. `database` is required. The database is created when it does not exist, with `utf8mb4` and `utf8mb4_unicode_ci`.
- It rejects with the original error when a migration fails. Each module runs in its own transaction. Modules whose statements already finished stay applied and recorded; the failing module is not recorded. A throw while a module is still being built runs no module from that call.

## 0.15.2 (2026-06-12)

### Fixed

- **Data correctness: `IN` conditions silently matched zero rows on the transaction path.**

  In 0.15.0 / 0.15.1, `whereIn()` / `whereNotIn()` / `where(field, 'IN', array)` executed
  through `TransactionHandler` silently returned an empty result set (SELECT) or affected
  0 rows (UPDATE / DELETE), without any error. The same query worked fine through
  `QueryHandler`.

  Root cause: the SQL builder bound the whole array as a single value, producing
  `WHERE \`id\` IN (?)` with values `[[1, 2]]`. The non-transaction path uses
  `conn.query()` (client-side interpolation), which happens to expand array parameters
  into `IN (1, 2)`. The transaction path uses `conn.execute()` (server-side prepared
  statement), which never expands arrays, so the condition matched nothing.

  Fix: `Builder` now emits one placeholder per array element (`IN (?,?)`) and binds flat
  scalar values, so `query` and `execute` behave identically. The transaction path keeps
  using prepared statements (`conn.execute`).

- The same array-as-single-bind pattern was fixed in the JSON branches: `key->'$.path'`
  with `IN` / `NOT IN`, `CONTAIN` / `NOT CONTAIN` and `OVERLAPS` / `NOT OVERLAPS` now
  expand arrays into `JSON_ARRAY(?,?,...)` with scalar bindings.

- Comma-separated string values for `IN` (e.g. `whereIn('id', '1,2,3')`, documented in
  `index.d.ts`) previously threw `Value must be an array or sub-query for "IN" condition`;
  they are now split, trimmed and expanded like arrays.

### Unchanged behavior

- Empty arrays (and now empty strings) for `IN` still throw
  `Value must not be empty for "IN" condition`.
- `Query` sub-queries for `IN` still render the sub-select SQL.
