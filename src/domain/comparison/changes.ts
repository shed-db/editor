import type { Column, Constraint, Index, SchemaObject, Table, UnreadPart } from '../schema/types';

/**
 * One difference between two versions of a schema, as a fact. How a database makes the change is in its migration writer.
 *
 * `table` is the table as it is named when the change runs: what is removed from a table goes before the renames, so it
 * has the old name there; everything else has the new one.
 */
export type SchemaChange =
    | { kind: 'tableAdded'; table: Table }
    | { kind: 'tableRemoved'; table: Table }
    | { kind: 'tableRenamed'; from: Table; to: Table; isConfirmed: boolean }
    | { kind: 'tableOptionsChanged'; from: Table; to: Table }
    | { kind: 'unreadPartsChanged'; table: Table; added: UnreadPart[]; removed: UnreadPart[] }
    /** `needsNewTable`: it is added to a table that is new, or refers to one. */
    | { kind: 'columnAdded'; table: Table; column: Column; needsNewTable: boolean }
    | { kind: 'columnRemoved'; table: Table; column: Column }
    | { kind: 'columnRenamed'; table: Table; from: Column; to: Column; isConfirmed: boolean }
    | { kind: 'columnChanged'; table: Table; from: Column; to: Column }
    | { kind: 'constraintAdded'; table: Table; constraint: Constraint }
    | { kind: 'constraintRemoved'; table: Table; constraint: Constraint }
    | { kind: 'indexAdded'; table: Table; index: Index }
    | { kind: 'indexRemoved'; table: Table; index: Index }
    | { kind: 'objectAdded'; object: SchemaObject }
    | { kind: 'objectRemoved'; object: SchemaObject }
    | { kind: 'objectChanged'; from: SchemaObject; to: SchemaObject }
    /** The view is the same, but columns of a table it uses change. */
    | { kind: 'viewAffected'; view: SchemaObject };

export type ChangeKind = SchemaChange['kind'];

export type ChangeOf<Kind extends ChangeKind> = Extract<SchemaChange, { kind: Kind }>;
