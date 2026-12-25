import type { Column, Constraint, Index, SchemaObject, Table, UnreadPart } from '../schema/types';
import type { ColumnMatch } from './schemaMatch';

/**
 * One difference between two versions of a schema, as a fact. How a database makes the change is in its migration writer.
 *
 * `table` is the table as it is named when the change runs: what is removed from a table goes before the renames, so it
 * has the old name there; everything else has the new one. `isTableNew`: there are no rows yet that it could fail on.
 */
export type SchemaChange =
    | { kind: 'tableAdded'; table: Table }
    | { kind: 'tableRemoved'; table: Table }
    | { kind: 'tableRenamed'; from: Table; to: Table; isConfirmed: boolean }
    | { kind: 'tableOptionsChanged'; from: Table; to: Table }
    | { kind: 'unreadPartsChanged'; table: Table; added: UnreadPart[]; removed: UnreadPart[] }
    /** `needsNewTable`: it is added to a table that is new, or refers to one. */
    | { kind: 'columnAdded'; table: Table; column: Column; needsNewTable: boolean; isTableNew?: boolean }
    | { kind: 'columnRemoved'; table: Table; column: Column }
    | { kind: 'columnRenamed'; table: Table; from: Column; to: Column; isConfirmed: boolean }
    | { kind: 'columnChanged'; table: Table; from: Column; to: Column }
    | { kind: 'constraintAdded'; table: Table; constraint: Constraint; isTableNew?: boolean }
    | { kind: 'constraintRemoved'; table: Table; constraint: Constraint }
    | { kind: 'indexAdded'; table: Table; index: Index; isTableNew?: boolean }
    | { kind: 'indexRemoved'; table: Table; index: Index }
    | { kind: 'objectAdded'; object: SchemaObject }
    | { kind: 'objectRemoved'; object: SchemaObject }
    | { kind: 'objectChanged'; from: SchemaObject; to: SchemaObject }
    /** The view is the same, but columns of a table it uses change. */
    | { kind: 'viewAffected'; view: SchemaObject }
    /** The constraint is the same, but what it stands on changes. */
    | { kind: 'constraintAffected'; from: { table: Table; constraint: Constraint }; to: { table: Table; constraint: Constraint }; why: WhyAffected }
    | { kind: 'indexAffected'; from: { table: Table; index: Index }; to: { table: Table; index: Index }; why: WhyAffected }
    /**
     * The table is made again with its rows, instead of every other change to it but its renames. What the script writes in
     * statements of its own (keys, indexes, triggers) follows as added.
     */
    | { kind: 'tableRebuilt'; from: Table; to: Table; columns: ColumnMatch[]; removedColumns: Column[] };

export type WhyAffected = 'type' | 'nullability' | 'rebuild';

export type ChangeKind = SchemaChange['kind'];

export type ChangeOf<Kind extends ChangeKind> = Extract<SchemaChange, { kind: Kind }>;
