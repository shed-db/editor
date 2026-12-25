/**
 * What Shed understood of a schema script. It is always read from the SQL and never stored: the SQL is the schema.
 * Everything carries the range of the text it came from, so the diagram and the problems can point back into the SQL.
 */

export interface TextRange {
    start: number;
    end: number;
}

/**
 * A piece of SQL as a list of words, with spacing, comments and letter case out of the way. Two pieces that are written
 * differently and mean the same have the same words.
 */
export type SqlWords = readonly string[];

export interface Identifier {
    /** The name as the database holds it. */
    name: string;
    /** What the name is compared by: two spellings of one name share it. */
    key: string;
    /** The name as it is written in the script, quotes included. */
    sql: string;
}

/** The name of a table or another object. `key` holds the schema too, unless it is the default one. */
export interface QualifiedName extends Identifier {
    schemaName?: string;
}

/** Where a column, constraint or index is written: on a column, inside CREATE TABLE, or in a statement of its own. */
export type WrittenIn = 'column' | 'table' | 'statement';

export interface Column extends Identifier {
    type: SqlWords;
    typeSql: string;
    /** Where the type is written. Undefined for a column without one. */
    typeRange?: TextRange;
    isNullable: boolean;
    default?: SqlWords;
    defaultSql?: string;
    /** The name of the default, where a default is a constraint of its own. */
    defaultName?: Identifier;
    /** `GENERATED ...`: a computed column or an identity. */
    generated?: SqlWords;
    /** Everything else the column carries: a collation, a comment, AUTO_INCREMENT. */
    attributes: readonly SqlWords[];
    /** The whole definition, as written. */
    definitionSql: string;
    /** The definition without the keys and checks written on it, which are constraints of the table. */
    definitionWithoutConstraintsSql: string;
    writtenIn: Exclude<WrittenIn, 'column'>;
    range: TextRange;
}

export type ConstraintKind = 'primaryKey' | 'unique' | 'foreignKey' | 'check' | 'exclude';

export interface ForeignKeyTarget {
    table: QualifiedName;
    /** Keys of the columns. Empty when the script leaves them out, which means the primary key. */
    columns: readonly string[];
    onDelete?: string;
    onUpdate?: string;
}

export interface Constraint {
    kind: ConstraintKind;
    /** Undefined when the script leaves the name to the database. */
    name?: Identifier;
    /** Keys of the columns, in order. For a check: none. */
    columns: readonly string[];
    references?: ForeignKeyTarget;
    /** The condition of a check, or the body of an exclusion. */
    expression?: SqlWords;
    /** What follows the constraint: DEFERRABLE, NOT VALID. */
    options: SqlWords;
    /** The constraint as it is written in a table definition, also when the script has it on a column. */
    definitionSql: string;
    writtenIn: WrittenIn;
    /** Key of the column it is written on, when `writtenIn` is `column`. */
    onColumn?: string;
    range: TextRange;
}

export type IndexKind = 'plain' | 'unique' | 'fulltext' | 'spatial';

export interface Index {
    kind: IndexKind;
    name?: Identifier;
    /** Keys of the parts that are plain columns. */
    columns: readonly string[];
    /** Method, parts, condition and options. */
    definition: SqlWords;
    /** The statement or the table item, as written. */
    definitionSql: string;
    writtenIn: WrittenIn;
    /** Key of the column it is written on, when `writtenIn` is `column`. */
    onColumn?: string;
    range: TextRange;
}

/** A part of a table definition that Shed does not understand. It stays in the SQL and is compared as text. */
export interface UnreadPart {
    words: SqlWords;
    sql: string;
    range: TextRange;
}

export interface Table {
    name: QualifiedName;
    columns: Column[];
    constraints: Constraint[];
    indexes: Index[];
    unreadParts: UnreadPart[];
    /** What follows the closing parenthesis: ENGINE, PARTITION BY. */
    options: SqlWords;
    optionsSql: string;
    createSql: string;
    range: TextRange;
    /** The name in CREATE TABLE. */
    nameRange: TextRange;
    /** Between the parentheses. */
    bodyRange: TextRange;
}

/** Anything that is not a table: a view, a type, a function, or a statement Shed only keeps. */
export interface SchemaObject {
    /** Lower case, as in the statement: `view`, `materialized view`, `type`. `statement` for what creates nothing by name. */
    kind: string;
    label: string;
    key: string;
    nameSql: string;
    /** The table a trigger or a policy is on. */
    onTableSql?: string;
    onTableKey?: string;
    /** Written as CREATE OR REPLACE or OR ALTER, so running it again changes it. */
    isReplaceable: boolean;
    isBeforeTables: boolean;
    words: SqlWords;
    sql: string;
    range: TextRange;
}

export interface Problem {
    severity: 'error' | 'warning' | 'info';
    message: string;
    range: TextRange;
}

export interface Schema {
    tables: Table[];
    objects: SchemaObject[];
    problems: Problem[];
    /** A quote, a comment or a block is still open, so what follows it could not be read. */
    isUnfinished: boolean;
}
