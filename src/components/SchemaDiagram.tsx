import { useMemo } from 'react';
import { buildDiagram } from '../domain/diagram/diagramBuilder';
import { keepLayout } from '../domain/diagram/layoutKeeper';
import { getDialect, type DialectId } from '../domain/dialects';
import { readSchema } from '../domain/reading/schemaReader';
import type { SchemaDocument } from '../hooks/useSchemaDocument';
import { DiagramCanvas } from './diagram/DiagramCanvas';
import { useDiagramView } from './diagram/useDiagramView';

export interface SchemaDiagramProps {
    dialect: DialectId;
    document: SchemaDocument;
    /** What the schema is called, for the image that can be saved of it. */
    name: string;
    /** Only shows it: nothing moves or can be clicked, and a page can be scrolled over it. */
    isStill?: boolean;
}

/** The diagram of a schema, to look at. */
export function SchemaDiagram({ dialect, document: { schemaSql, layout }, name, isStill = false }: SchemaDiagramProps) {
    const schema = useMemo(() => readSchema(schemaSql, getDialect(dialect)), [schemaSql, dialect]);
    const view = useDiagramView();
    return (
        <div className="shed-editor h-full min-h-0 bg-background text-foreground">
            <DiagramCanvas diagram={useMemo(() => buildDiagram(schema), [schema])} layout={useMemo(() => keepLayout(layout, undefined, schema), [layout, schema])} view={view} imageName={name} isEditable={false} isStill={isStill} />
        </div>
    );
}
