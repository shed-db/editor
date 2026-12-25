import type { SchemaChange } from '../comparison/changes';
import type { MigrationWriter } from '../migration/migrationWriter';
import type { Column, Constraint, Index, SchemaObject, SqlWords, Table } from '../schema/types';

/**
 * Everything the editor knows about one database. Shared code is handed a `Dialect` and never asks which one it is:
 * what differs between databases is data or a function here, in the folder of that database.
 */
export interface Dialect {
    id: DialectId;
    label: string;
    lexicalRules: LexicalRules;
    naming: NamingRules;
    /** The statement with what ends it, and alone in its batch where the database wants that. */
    endStatement(sql: string): string;
    grammar: Grammar;
    migrationWriter: MigrationWriter;
    /** True for a change the database can only make by making the whole table again and copying its rows. */
    needsRebuild(change: SchemaChange): boolean;
    /** The first column of a table that is added from the diagram. */
    newIdColumn: string;
    vocabulary: Vocabulary;
    /** Missing for a database Shed can write SQL for, but not connect to. */
    catalog?: DatabaseCatalog;
}

/** What can be written, to offer it while the user types. It is no rule: what is not here is read all the same. */
export interface Vocabulary {
    /** The types most columns have, the most used first. */
    commonTypes: readonly Hint[];
    otherTypes: readonly Hint[];
    /** What can be said about a column after its type. */
    columnClauses: readonly Hint[];
    /** What can stand between the columns of a table: its keys and checks. */
    tableItems: readonly Hint[];
    /** What can follow the table and column of a REFERENCES. */
    referenceActions: readonly Hint[];
}

export interface Hint {
    /** What is written. In an empty pair of parentheses goes what the user writes next. */
    sql: string;
    /** What it is for, in a few words. */
    meaning: string;
}

export type DialectId = 'postgresql' | 'mysql' | 'sqlite' | 'mssql' | 'oracle';

/** How the text of a script is cut into words. */
export interface LexicalRules {
    /** What a quoted name is closed with, by what opens it. */
    nameQuotes: Readonly<Record<string, string>>;
    stringQuotes: readonly string[];
    /** `#` starts a comment. */
    hasHashComments: boolean;
    /** `--` starts a comment only when a space follows. */
    dashCommentNeedsSpace: boolean;
    hasNestedBlockComments: boolean;
    /** `$$ ... $$` and `$tag$ ... $tag$` are strings. */
    hasDollarQuotes: boolean;
    /** `q'[it's]'` is a string. */
    hasCustomQuotes: boolean;
    /** Where a backslash escapes the next character: in every string, only in E'...', or nowhere. */
    backslashEscapes: 'always' | 'afterE' | 'never';
    /** The client command `DELIMITER //` changes what ends a statement. */
    hasDelimiterCommand: boolean;
    /** A line with only this ends a statement too. */
    batchLine?: 'GO' | '/';
    /** A function, procedure, trigger or package ends at the batch line only: every semicolon is part of it. */
    routinesNeedBatchLine: boolean;
}

export interface NamingRules {
    /** Left out of the key of a name, because writing it changes nothing. */
    defaultSchema?: string;
    /** The name the database stores for one written without quotes. */
    foldUnquoted(name: string): string;
    /** What names are compared by. */
    keyOf(name: string): string;
    /** The name as it has to be written: quoted only when it must be. */
    write(name: string): string;
}

export interface Grammar {
    /** Words that end the type of a column and start the next thing said about it. */
    columnClauseWords: ReadonlySet<string>;
    /** Words that start something other than a column inside CREATE TABLE. */
    tableItemWords: ReadonlySet<string>;
    /** False when a column may be written without a type. */
    columnsNeedType: boolean;
    /** Single words that say how a key, a check or an index is kept: CLUSTERED, ENABLE. */
    keyQualifiers: ReadonlySet<string>;
    /** What such words and options say, without what the database does anyway. */
    canonicalKeyOptions(kind: Constraint['kind'] | 'index', options: SqlWords): SqlWords;
    /** One form for the spellings of what else is said about a column. Empty when it is so anyway. */
    canonicalAttribute(attribute: SqlWords): SqlWords;
    /** One ADD of ALTER TABLE is followed by everything it adds: `ADD a int, b int`. */
    addTakesList: boolean;
    /** False when a foreign key can only be written inside CREATE TABLE. There it may name a table that is created further down. */
    canAddForeignKeys: boolean;
    /** One form for the spellings of a type (`int4` and `integer`). */
    canonicalType(type: SqlWords): SqlWords;
    /** The table options that are part of the schema, in one form. */
    canonicalTableOptions(options: SqlWords): SqlWords;
    /** True when the column refuses NULL without saying so. */
    impliesNotNull(column: Pick<Column, 'type' | 'generated' | 'attributes'>): boolean;
    /** True when rows get a value in the column without being given one: a counter, a computed column. */
    fillsItself(column: Column, table: Table): boolean;
    /** False when the database gives every primary key the same name, whatever the script says. */
    keepsPrimaryKeyName: boolean;
    /** False when a column cannot be renamed while a check uses it, so the check has to be taken off and put back. */
    checksFollowRenames: boolean;
    /** What to tell the user about REFERENCES written on a column, when the database treats it differently. */
    inlineReferencesWarning?: string;
    /** True when dropping these columns takes the constraint or index away with them. */
    dropsWithColumns(item: Constraint | Index, removedColumns: readonly string[]): boolean;
}

/** The name the database gives a constraint or index that the script does not name. */
export interface DefaultNames {
    constraint(table: Table, constraint: Constraint): string;
    index(table: Table, index: Index): string;
}

/** Runs one query that only reads, and gives its rows as lists of values. */
export type RunQuery = (sql: string) => Promise<readonly (readonly unknown[])[]>;

/** How the schema of a real database is read back, and what has to be known to compare it with a script that a person wrote. */
export interface DatabaseCatalog {
    /** Writes what is in the database as a script. Of the schemas next to the one of the connection, it reads the ones it is given. */
    readScript(query: RunQuery, otherSchemas: readonly string[]): Promise<string>;
    /** True for an object that `readScript` writes when the database has it. */
    readsObject(object: SchemaObject): boolean;
    /** Takes out of an expression what only the database writes: casts, character sets, prefixes. */
    plainExpression(words: SqlWords): SqlWords;
    /** Brings the constraints and indexes of a table to one kind, where the database does not keep them apart. */
    plainKeys?(table: Table): Pick<Table, 'constraints' | 'indexes'>;
    /** True for an index the database made by itself for something else. */
    isImpliedIndex(index: Index, table: Table): boolean;
    /** True when it writes out the options of a table that nobody chose, so one that a script does not mention is no difference. */
    writesAllOptions: boolean;
    /** False when each change to the structure stays, also when a later one fails. */
    hasTransactionalDdl: boolean;
    /** Runs before a script in its transaction, so that two of them cannot run at once. */
    lockSql?: string;
    rowRules: RowRules;
}

/** What rows can stand in the way of, where it differs between databases. */
export interface RowRules {
    /** The number of characters in a column, as SQL. */
    lengthOf(columnSql: string): string;
    /** A condition that is true for a value that does not become the other type. Undefined when every value does, or nobody can tell. */
    doesNotConvert(columnSql: string, type: SqlWords): string | undefined;
    /** True where a unique key takes only one row without a value. */
    uniqueCountsNulls: boolean;
    /** True where rows get an empty value in a new column that refuses NULL, instead of the change failing. */
    fillsRequiredColumns: boolean;
}

export type ObjectDropper = (object: SchemaObject) => string;
