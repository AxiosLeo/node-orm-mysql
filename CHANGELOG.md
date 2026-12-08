# Changelog

## Unreleased

### Breaking

- **Several `primaryKey: true` columns now form one composite primary key, in field order.** Previously only the last of those columns became the primary key. Replaying an old migration therefore changes uniqueness from the last column to the combination. If an `AUTO_INCREMENT` column is part of that key and is not the first column, MySQL rejects the table; add `uniqIndex: true` on that column.

- **A primary key no longer also creates a unique index named after the column.** `CREATE TABLE` used to emit both `PRIMARY KEY (\`id\`)` and `UNIQUE INDEX \`id\` (\`id\` ASC) VISIBLE`. Code that refers to that index by name (`forceIndex('id')`, `dropIndexWithName(table, 'id')`) fails on tables created after this change. Drop the leftover index on existing tables:

  ```sql
  ALTER TABLE `t` DROP INDEX `id`;
  ```

  A `uniqIndex: true` column that is not the sole primary key still gets its unique index. On a single-column primary key, `uniqIndex: true` no longer adds a second index.

- **`check` passed to `createColumn`, `addColumn` or `changeColumn` now throws.** It used to be ignored. CHECK constraints are only written by `createTable`.

- **A `collate` option passed to `createTable` is now applied.** It used to be ignored. The default SQL is unchanged: `DEFAULT CHARSET=utf8mb4` with no `COLLATE` clause.

### Added

- `createTable` accepts `collate`. When set, the statement ends with `COLLATE <collate>`, for example `{ collate: 'utf8mb4_unicode_ci' }`.
- `createTable` writes CHECK constraints from a column `check` (`'expr'` or `{ name, expr }`, default name `chk_<table>_<column>`) and from table-level `checks: [{ name, expr }]`. MySQL enforces them starting with 8.0.16, and the name must be unique in the database.

### Fixed

- `migration.createTable` no longer writes `name`, `columns` and the builder fields back into the options object you pass in. Reusing one options object for two tables used to make the second table carry the first table's columns.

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
