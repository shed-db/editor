# shed-editor

The schema editor of Shed, as a module of its own. **The SQL is the schema.** The diagram and the migration are read from it, and
everything done on the diagram, other than moving tables, is a change to the text of the SQL.

- What you write is kept as you wrote it: comments, spacing, and SQL that no diagram can show.
- Nothing is refused. What Shed does not understand stays in the SQL, is listed as "not drawn", and goes into the migration as text.
- The migration is a draft. You can edit all of it, and Shed never replaces a script you have edited by itself.
- Where the SQL cannot say what happened (was it renamed, or removed and added?), the editor asks.

It knows PostgreSQL and MySQL. It does not log in, save or sync: the app around it does.

## Run it

| Command | What it does |
|---|---|
| `npm run dev` | The playground, on http://localhost:3100: the editor with a sample, saved in the browser |
| `npm run check` | Types and unit tests |
| `npm run test:databases` | Runs drafted migrations on real databases, up and down. PostgreSQL needs nothing (PGlite). MySQL runs when `SHED_TEST_MYSQL_URL` is set, for example `mysql://root@127.0.0.1:3306`; the tests make a database `shed_editor_test` and drop it |

## Where things are

| Folder | What belongs there | May import |
|---|---|---|
| `src/index.ts` | What an app may use. Nothing deeper is imported from outside | everything |
| `src/schema.ts` | The same for code that draws nothing: reading a script, without React | `domain` |
| `src/components/` | What is drawn. A component renders and passes on what the user does | `hooks`, `domain`, `utils` |
| `src/hooks/` | State: the open document, the migration being drafted | `domain`, `utils` |
| `src/domain/` | The rules, as plain functions: no React, no packages, no input or output | `utils` |
| `src/utils/` | Small helpers that know nothing about SQL or schemas | nothing |
| `playground/` | A small app around the editor. `services/` is where it talks to something outside, here the browser's storage | `src/index.ts` |

`tests/unit/architecture.test.ts` checks these rules. The editor itself has no `services/`, because it talks to nothing outside.

Inside `src/domain/`, in the order the SQL goes through it:

| Folder | Question it answers |
|---|---|
| `dialects/` | What is true of one database? One folder each, with the same files. Shared code never asks which database it has |
| `reading/` | What does this SQL say? Text → words → statements → a `Schema` |
| `schema/` | What is a `Schema`? The types, and questions about one |
| `diagram/` | What is drawn, and where does it stand? |
| `editing/` | What does a change on the diagram add to the SQL? |
| `comparison/` | What changed between two schemas? |
| `migration/` | Which statements make those changes, and in which order? |

A file is named for what it does or holds (`tokenizer`, `migrationDraft`), never `helpers` or `manager`.

## Use it in an app

```tsx
import { SchemaEditor } from 'shed-editor';

<SchemaEditor
    key={repositoryId}              // another key opens another schema
    dialect="postgresql"
    initialDocument={{ schemaSql, layout }}
    baselineSql={lastSavedSchemaSql} // what the migration starts from
    savedMigration={{ upSql, downSql, renames }} // only to go on with a migration that was saved
    onChange={({ document, migration }) => { /* save when the user asks */ }}
/>
```

The app needs Tailwind 4 with `@source` pointing at `shed-editor/src`, the theme colours of `shed-fe` (`--background`, `--card`, `--primary` ...), and
`shed-editor/styles.css`. `playground/` is a complete example.

## Add a database

1. A folder in `src/domain/dialects/` with the files the others have, and a line in `dialects/index.ts`. The types say what is missing.
2. Its language in `components/sql/codeMirrorSetup.ts`.
3. A test like `tests/databases/mysql.test.ts`. Whether a migration is right is for the real database to say.

## What it does not do yet

- **Diagram edits** are adding a table, a column or a foreign key. Renaming and removing are done in the SQL.
- **Left to you in the draft**, as a `TODO`: removing enum values, changing identity, serial, generated columns or collations in PostgreSQL, table options in
  PostgreSQL, and taking back a statement Shed only keeps (`ENABLE ROW LEVEL SECURITY`, `GRANT`).
- **A new PostgreSQL enum value** cannot be used in the transaction that adds it. The draft says so; run that statement first.
- **Other things that depend on a changed column**, such as a materialized view, are not dropped and made again. The database refuses the change and says why.
- **SQL mistakes** are only found when they show in the structure (an unknown table or column, an open quote). The database has the last word.
