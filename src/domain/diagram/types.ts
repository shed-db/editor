import type { TextRange } from '../schema/types';

/** What the diagram shows of a schema. It is drawn from the SQL and holds nothing of its own. */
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

export interface Size {
    width: number;
    height: number;
}

export interface Box extends Size, Position {}

/** Where the tables stand, by table id. */
export type TablePositions = Readonly<Record<string, Position>>;

export const GROUP_COLORS = ['green', 'blue', 'purple', 'amber', 'red', 'gray'] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

/** Tables that belong together. A frame with the title is drawn around them. A table is in one group at most. */
export interface DiagramGroup {
    id: string;
    title: string;
    color: GroupColor;
    tableIds: readonly string[];
}

/** A text on the diagram, for whoever reads it. */
export interface DiagramNote {
    id: string;
    text: string;
    position: Position;
}

/** What the user made of the diagram. It is kept next to the SQL and never written into it. */
export interface DiagramLayout {
    tables: TablePositions;
    groups: readonly DiagramGroup[];
    notes: readonly DiagramNote[];
}

export const EMPTY_LAYOUT: DiagramLayout = { tables: {}, groups: [], notes: [] };
