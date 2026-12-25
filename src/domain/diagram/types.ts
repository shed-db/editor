import type { TextRange } from '../schema/types';

/** What the diagram shows of a schema. It is drawn from the SQL and holds nothing of its own, except where the tables stand. */
export interface Diagram {
    tables: DiagramTable[];
    relations: DiagramRelation[];
}

export interface DiagramTable {
    /** The key of the table. */
    id: string;
    title: string;
    columns: DiagramColumn[];
    range: TextRange;
}

export interface DiagramColumn {
    key: string;
    name: string;
    type: string;
    isNullable: boolean;
    isPrimaryKey: boolean;
    isForeignKey: boolean;
    /** Unique by itself, so a foreign key can point at it. */
    isUnique: boolean;
    range: TextRange;
}

/** A foreign key, from the table that has it to the table it points at. */
export interface DiagramRelation {
    id: string;
    from: { tableId: string; columnKey: string };
    to: { tableId: string; columnKey: string };
    /** More than one for a key over several columns; the line is drawn between the first ones. */
    columnCount: number;
    isOneToOne: boolean;
    range: TextRange;
}

export interface Position {
    x: number;
    y: number;
}

/** Where the tables stand, by table id. It is kept next to the SQL and never written into it. */
export type DiagramLayout = Readonly<Record<string, Position>>;
