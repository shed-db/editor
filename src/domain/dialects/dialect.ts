import type { Column, Constraint, Index, SchemaObject, SqlWords, Table } from '../schema/types';
import type { MigrationWriter } from '../migration/migrationWriter';

/**
 * Everything the editor knows about one database. Shared code is handed a `Dialect` and never asks which one it is:
 * what differs between databases is data or a function here, in the folder of that database.
 */
export interface Dialect {
    id: DialectId;
    label: string;
    lexicalRules: LexicalRules;
    naming: NamingRules;
    grammar: Grammar;
    migrationWriter: MigrationWriter;
    /** The first column of a table that is added from the diagram. */
    newIdColumn: string;
}

export type DialectId = 'postgresql' | 'mysql';

/** How the text of a script is cut into words. */
export interface LexicalRules {
    nameQuote: '"' | '`';
    stringQuotes: readonly string[];
    /** `#` starts a comment. */
    hasHashComments: boolean;
    /** `--` starts a comment only when a space follows. */
    dashCommentNeedsSpace: boolean;
    hasNestedBlockComments: boolean;
    /** `$$ ... $$` and `$tag$ ... $tag$` are strings. */
    hasDollarQuotes: boolean;
    /** Where a backslash escapes the next character: in every string, or only in E'...'. */
    backslashEscapes: 'always' | 'afterE';
    /** The client command `DELIMITER //` changes what ends a statement. */
    hasDelimiterCommand: boolean;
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
    /** One form for the spellings of a type (`int4` and `integer`). */
    canonicalType(type: SqlWords): SqlWords;
    /** The table options that are part of the schema, in one form. */
    canonicalTableOptions(options: SqlWords): SqlWords;
    /** True when the column refuses NULL without saying so. */
    impliesNotNull(column: Pick<Column, 'type' | 'generated' | 'attributes'>): boolean;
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

export type ObjectDropper = (object: SchemaObject) => string;
