import { describe, expect, it } from 'vitest';
import { arrangeTables, findFreePosition, middleOf, sizeOf } from '../../../../src/domain/diagram/autoLayout';
import { buildDiagram } from '../../../../src/domain/diagram/diagramBuilder';
import { frameAround } from '../../../../src/domain/diagram/groupFrame';
import { boxesOf } from '../../../../src/domain/diagram/groupPlacement';
import { keepLayout } from '../../../../src/domain/diagram/layoutKeeper';
import { addGroup, addNote, moveTables, removeGroup, setTablesOfGroup } from '../../../../src/domain/diagram/layoutEdits';
import { TABLE_WIDTH, tableHeight } from '../../../../src/domain/diagram/tableSize';
import { EMPTY_LAYOUT, type Box, type TablePositions } from '../../../../src/domain/diagram/types';
import { getDialect } from '../../../../src/domain/dialects';
import { readSchema } from '../../../../src/domain/reading/schemaReader';
import { POSTGRESQL_SHOP } from '../../../samples';

const at = (tables: TablePositions) => ({ ...EMPTY_LAYOUT, tables });
const read = (sql: string) => readSchema(sql, getDialect('postgresql'));

describe('layout', () => {
    it('puts a table to the right of the ones it refers to, and none on top of another', () => {
        const diagram = buildDiagram(read(POSTGRESQL_SHOP));
        const layout = arrangeTables(diagram, []);
        for (const { from, to } of diagram.relations) expect(layout[from.tableId].x).toBeGreaterThan(layout[to.tableId].x);
        for (const a of diagram.tables) {
            for (const b of diagram.tables.filter((other) => other !== a)) {
                const isApart = Math.abs(layout[a.id].x - layout[b.id].x) >= TABLE_WIDTH || layout[a.id].y + tableHeight(a) <= layout[b.id].y || layout[b.id].y + tableHeight(b) <= layout[a.id].y;
                expect(isApart).toBe(true);
            }
        }
    });

    it('arranges tables that refer to each other in a circle', () => {
        const layout = arrangeTables(buildDiagram(read('CREATE TABLE a (id int PRIMARY KEY, b_id int); CREATE TABLE b (id int PRIMARY KEY REFERENCES a); ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b;')), []);
        expect(Object.keys(layout).sort()).toEqual(['a', 'b']);
    });

    it('leaves a table where it is while its name is typed over, and gives a new one a free place', () => {
        const before = read('CREATE TABLE users (id int, email text);');
        const after = read('CREATE TABLE peopl (id int, email text); CREATE TABLE pets (tag int);');
        const layout = keepLayout(at({ users: { x: 700, y: 50 } }), before, after).tables;
        expect(layout.peopl).toEqual({ x: 700, y: 50 });
        expect(layout.pets).not.toEqual(layout.peopl);
        expect(Object.keys(layout).sort()).toEqual(['peopl', 'pets']);
    });

    it('puts a new table in the middle of the view, or as close to it as there is room', () => {
        const [before, after] = [read('CREATE TABLE a (id int);'), read('CREATE TABLE a (id int); CREATE TABLE b (id int);')];
        const height = tableHeight(buildDiagram(before).tables[0]);
        const newPlace = (center: { x: number; y: number }) => keepLayout(at({ a: { x: 0, y: 0 } }), before, after, center).tables;

        expect(newPlace({ x: 3000, y: -2000 })).toEqual({ a: { x: 0, y: 0 }, b: { x: 3000 - TABLE_WIDTH / 2, y: -2000 - height / 2 } });
        // The middle of the view is on the lower half of `a`, so just under it is closest.
        expect(newPlace({ x: TABLE_WIDTH / 2, y: height / 2 + 10 }).b).toEqual({ x: 0, y: height + 40 });
    });

    it('puts the first tables of an empty schema in the middle of the view', () => {
        const schema = read('CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (a_id int REFERENCES a);');
        const layout = keepLayout(EMPTY_LAYOUT, read(''), schema, { x: 1000, y: 500 }).tables;
        expect(middleOf(buildDiagram(schema).tables.map((table) => ({ ...layout[table.id], ...sizeOf(table) })))).toEqual({ x: 1000, y: 500 });
    });

    it('finds a free place among many tables quickly, and never on top of one', () => {
        const { tables } = buildDiagram(read(Array.from({ length: 300 }, (_, i) => `CREATE TABLE t${i} (id int, a int);`).join('\n')));
        const [center, placed] = [{ x: 0, y: 0 }, [] as Box[]];
        const start = performance.now();
        for (const table of tables) placed.push({ ...sizeOf(table), ...findFreePosition(sizeOf(table), placed, center) });
        expect(performance.now() - start).toBeLessThan(3000);
        const isOverlapping = placed.some((a, i) => placed.slice(i + 1).some((b) => Math.abs(a.x - b.x) < TABLE_WIDTH && Math.abs(a.y - b.y) < a.height));
        expect(isOverlapping).toBe(false);
    });

    it('moves the tables under one that grew down, and leaves the others alone', () => {
        const others = 'CREATE TABLE b (id int); CREATE TABLE c (id int); CREATE TABLE beside (id int);';
        const layout = { a: { x: 0, y: 0 }, b: { x: 20, y: 110 }, c: { x: 0, y: 220 }, beside: { x: 400, y: 110 } };
        const grown = keepLayout(at(layout), read(`CREATE TABLE a (id int); ${others}`), read(`CREATE TABLE a (id int, x int, y int); ${others}`)).tables;
        expect(grown).toEqual({ a: { x: 0, y: 0 }, b: { x: 20, y: 190 }, c: { x: 0, y: 324 }, beside: { x: 400, y: 110 } });
    });
});

describe('groups and notes', () => {
    const SHOP = read('CREATE TABLE a (id int); CREATE TABLE b (id int); CREATE TABLE c (id int);');
    const diagram = buildDiagram(SHOP);
    const layout = addGroup(['a', 'b'], diagram)(at({ a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, c: { x: 900, y: 0 } }));
    const tablesOf = ({ groups }: typeof layout) => groups.map(({ tableIds }) => tableIds);
    /** The frame of the first group, and whether a table stands in it. */
    const isInFrame = ({ groups, tables }: typeof layout, id: string) => {
        const boxes = (ids: readonly string[]) => boxesOf(diagram.tables.filter((table) => ids.includes(table.id)), tables);
        const [frame, [box]] = [frameAround(boxes(groups[0].tableIds)), boxes([id])];
        return box.x < frame.x + frame.width && frame.x < box.x + box.width && box.y < frame.y + frame.height && frame.y < box.y + box.height;
    };

    it('keeps a table in its group wherever it is moved to', () => {
        const apart = moveTables({ b: { x: 700, y: 900 } }, diagram)(layout);
        expect(tablesOf(apart)).toEqual([['a', 'b']]);
        expect(apart.tables.b).toEqual({ x: 700, y: 900 });
        expect(tablesOf(moveTables({ a: { x: 5000, y: 0 }, b: { x: 5000, y: 200 } }, diagram)(layout))).toEqual([['a', 'b']]);
    });

    it('puts a table that is in no group in the one whose frame it is dropped in', () => {
        expect(tablesOf(moveTables({ c: { x: 10, y: 90 } }, diagram)(layout))).toEqual([['a', 'b', 'c']]);
        expect(tablesOf(moveTables({ c: { x: 900, y: 90 } }, diagram)(layout))).toEqual([['a', 'b']]);
        const two = addGroup(['c'], diagram)(layout);
        expect(tablesOf(moveTables({ c: { x: 10, y: 90 } }, diagram)(two))).toEqual([['a', 'b'], ['c']]);
    });

    it('takes tables in and lets them go when the user says so', () => {
        expect(tablesOf(setTablesOfGroup('1', ['a', 'c'], diagram)(layout))).toEqual([['a', 'c']]);
        const two = addGroup(['c'], diagram)(layout);
        expect(tablesOf(setTablesOfGroup('1', ['a', 'b', 'c'], diagram)(two))).toEqual([['a', 'b', 'c']]);
        expect(tablesOf(addGroup(['a', 'b', 'c'], diagram)(layout))).toEqual([['a', 'b', 'c']]);
        expect(tablesOf(removeGroup('1')(layout))).toEqual([]);
    });

    it('leaves the tables of a new group where they are when nothing else stands between them', () => {
        expect(layout.tables).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, c: { x: 900, y: 0 } });
    });

    it('moves the tables of a new group together when another one stands between them', () => {
        const row = at({ a: { x: 0, y: 0 }, c: { x: 400, y: 0 }, b: { x: 800, y: 0 } });
        const grouped = addGroup(['a', 'b'], diagram)(row);
        expect(grouped.tables.c).toEqual({ x: 400, y: 0 });
        expect(isInFrame(grouped, 'c')).toBe(false);
    });

    it('moves a table that leaves its group out of the frame, and leaves the others where they are', () => {
        const row = addGroup(['a', 'b', 'c'], diagram)(at({ a: { x: 0, y: 0 }, c: { x: 400, y: 0 }, b: { x: 800, y: 0 } }));
        const without = setTablesOfGroup('1', ['a', 'b'], diagram)(row);
        expect([without.tables.a, without.tables.b]).toEqual([{ x: 0, y: 0 }, { x: 800, y: 0 }]);
        expect(isInFrame(without, 'c')).toBe(false);
    });

    it('follows a table that gets another name, and lets one go that is removed', () => {
        const after = read('CREATE TABLE a (id int); CREATE TABLE bee (id int);');
        expect(tablesOf(keepLayout(layout, SHOP, after))).toEqual([['a', 'bee']]);
        expect(tablesOf(keepLayout(layout, SHOP, read('CREATE TABLE a (id int);')))).toEqual([['a']]);
    });

    it('arranges the tables of a group next to each other, with no other table in the frame', () => {
        const sql = 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id int PRIMARY KEY REFERENCES a); CREATE TABLE c (id int REFERENCES b); CREATE TABLE d (id int REFERENCES a);';
        const drawn = buildDiagram(read(sql));
        const tables = arrangeTables(drawn, [{ id: '1', title: '', color: 'blue', tableIds: ['a', 'c'] }]);
        const again = moveTables({ b: tables.b, d: tables.d }, drawn)({ ...at(tables), groups: [{ id: '1', title: '', color: 'blue', tableIds: ['a', 'c'] }] });
        expect(tablesOf(again)).toEqual([['a', 'c']]);
    });

    it('gives each note its own id', () => {
        const [first, second] = addNote({ x: 0, y: 0 })(addNote({ x: 0, y: 0 })(layout)).notes;
        expect(first.id).not.toBe(second.id);
    });
});
