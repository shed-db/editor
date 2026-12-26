# shed-editor

The schema editor of Shed, as a module of its own. **The SQL is the schema.** The diagram and the migration are read from it, and
everything done on the diagram, other than moving tables, is a change to the text of the SQL.

- What you write is kept as you wrote it: comments, spacing, and SQL that no diagram can show.
- Nothing is refused. What Shed does not understand stays in the SQL, is listed as "not drawn", and goes into the migration as text.
- The migration is a draft. You can edit all of it, and Shed never replaces a script you have edited by itself.
- Where the SQL cannot say what happened (was it renamed, or removed and added?), the editor asks.

While you write, it helps with what comes next:

- **Another column**: the `+` at the end of a column, on the line of the cursor and the one under the mouse, or `Ctrl+Enter`.
- **Types**: a list opens after the name of a column, and when you select a type that is there. The types you made yourself are in it.
- **Tables and columns**: after `REFERENCES`, in keys, checks and indexes, and in `ALTER TABLE` and `INSERT INTO`.
- **What fits there**: `NOT NULL`, `DEFAULT`, `ON DELETE CASCADE` and the like, each with what it does. `Tab` or `Enter` takes one, `Ctrl+Space` opens the list.

It knows PostgreSQL, MySQL, SQLite, SQL Server and Oracle. It does not log in, save or sync: the app around it does.

## Run it

| Command | What it does |
|---|---|
| `npm run dev` | The playground, on http://localhost:3100: the editor with a sample, saved in the browser |
| `npm run check` | Types and unit tests |
| `npm run test:databases` | Runs drafted migrations on real databases, up and down, and everything the editor suggests. PostgreSQL (PGlite) and SQLite need nothing. MySQL runs when `SHED_TEST_MYSQL_URL` is set, for example `mysql://root@127.0.0.1:3306`, and SQL Server when `SHED_TEST_LOCALDB` names a LocalDB instance, for example `MSSQLLocalDB`; the tests make a database `shed_editor_test` there and drop it. Oracle has no such test yet: only the text of its migrations is checked, by the unit tests |

## Where things are

| Folder | What belongs there | May import |
|---|---|---|
| `src/index.ts` | What an app may use. Nothing deeper is imported from outside | everything |
| `src/schema.ts` | The same for code that draws nothing: what a script says, without React | `domain` |
| `src/database.ts` | The same for code that works with a real database: reading its schema, updating it, following it | `domain` |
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
| `editing/` | What does a change on the diagram, or the button in the text, add to the SQL? |
| `suggestions/` | Where in the SQL is the cursor, and what can come there? |
| `comparison/` | What changed between two schemas? |
| `migration/` | Which statements make those changes, and in which order? |
| `database/` | How does a script become what a database has, or the other way round? What can the rows lose? |

A file is named for what it does or holds (`tokenizer`, `migrationDraft`), never `helpers` or `manager`.

## Use it in an app

```tsx
import { SchemaEditor } from 'shed-editor';

<SchemaEditor
    key={repositoryId}              // another key opens another schema
    dialect="postgresql"
    name="shop"                     // for the image of the diagram
    initialDocument={{ schemaSql, layout }}
    baselineSql={lastSavedSchemaSql} // what the migration starts from
    savedMigration={{ upSql, downSql, renames }} // only to go on with a migration that was saved
    onChange={({ document, migration }) => { /* save when the user asks */ }}
/>
```

The app needs Tailwind 4 with `@source` pointing at `shed-editor/src`, `shed-editor/styles.css`, and a theme that gives these colors, each with its
`-foreground` where there is text on it: `background`, `card`, `primary`, `muted`, `accent`, `band` (behind the tabs), `wood` and `wood-surface` (keys and
notes), `border`, `warning`, `destructive`. The fonts are `--font-sans`, `--font-mono` and `--font-display`. `playground/` is a complete example, with
light and dark.

`layout` holds what SQL cannot say: where the tables stand, groups and notes. Store it next to the SQL. A table stays in its group wherever it is
moved to; only the user takes it out. One that is in no group joins the one whose frame it is dropped in.

Undo and redo go over all of it in one order: the SQL, the diagram, and what the user said about the migration. The history is the one of the text
editor (`components/sql/stepHistory.ts`); something new next to the text joins it as a `HistoryPart` in `components/useStepHistory.ts`. What is typed in a
script of the migration has the history of its own editor.

Also for an app: `SchemaDiagram` (the diagram alone, only to look at, with an image to download; with `isStill` it is a picture that the page scrolls
over), `SqlText` (SQL in color, only to read), `SqlScriptEditor` (the text editor alone, for other
scripts; it suggests the `tables` it is given), `RenameQuestions`, and the `ref` of `SchemaEditor`, with which something else, such as an AI, reads the SQL and puts other SQL in its place
as one step the user can undo.

## Use it with a database

`shed-editor/database` never connects to anything: it is handed a function that runs a query and gives the rows.

```ts
const tools = databaseTools('postgresql'); // undefined for Oracle, which it cannot read yet

const inDatabase = await tools.readScript(query, schemaSql); // the schema of the database, as a script
const update = tools.planUpdate(inDatabase, schemaSql, { answers, dropped }); // makes the database what the script says
const followed = tools.follow(schemaSql, inDatabase, { answers, leftOut });   // makes the script what the database has
```

- `questions` are what only a person knows (was it renamed?). Pass the answers in and plan again.
- What only the database has is left alone, unless it is in `dropped`.
- `rowChecks` are queries that count the rows a change would lose or fail on. Ask them before you run the script.
- `known` (what the script said and how the database wrote it, from when the two were the same) keeps a view that comes back in other words from being
  taken for a change.

## Add a database

1. A folder in `src/domain/dialects/` with the files the others have, and a line in `dialects/index.ts`. The types say what is missing.
2. Its language in `components/sql/codeMirrorSetup.ts`. What the editor suggests for it is in its `vocabulary.ts`.
3. A test like `tests/databases/sqlite.test.ts`: a list of changes, and a query that says what is in the database. Whether a migration is right is for the real database to say.

## What it does not do yet

- **Diagram edits** are adding a table, a column or a foreign key. Renaming and removing are done in the SQL.
- **Left to you in the draft**, as a `TODO`: removing enum values, changing identity, serial, generated columns or collations in PostgreSQL, table options in
  PostgreSQL, and taking back a statement Shed only keeps (`ENABLE ROW LEVEL SECURITY`, `GRANT`).
- **Also left to you**: in Oracle, making a column that exists count, and dropping foreign keys and checks without a name; in SQL Server, dropping several checks
  without a name that are not on a column of their own.
- **SQLite makes a table again** for most changes to it, and SQL Server does when a column starts or stops counting. Rows go along, and the draft says what to look out for.
- **A new PostgreSQL enum value** cannot be used in the transaction that adds it. The draft says so; run that statement first.
- **Other things that depend on a changed column**, such as a materialized view, are not dropped and made again. The database refuses the change and says why.
- **SQL mistakes** are only found when they show in the structure (an unknown table or column, an open quote). The database has the last word.
