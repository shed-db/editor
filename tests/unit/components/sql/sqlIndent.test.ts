import { insertNewlineAndIndent } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { expect, it } from 'vitest';
import { sqlIndent, sqlLanguage } from '../../../../src/components/sql/codeMirrorSetup';

/** The text after Enter is pressed at `|`, which is where the cursor is. */
function pressEnter(text: string): string {
    const position = text.indexOf('|');
    let state = EditorState.create({ doc: text.replace('|', ''), selection: { anchor: position }, extensions: [sqlLanguage('postgresql'), sqlIndent] });
    insertNewlineAndIndent({ state, dispatch: (transaction) => void (state = transaction.state) });
    const { head } = state.selection.main;
    return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
}

it.each([
    ['as far in as the line above', 'CREATE TABLE t (\n   a int,|\n);', 'CREATE TABLE t (\n   a int,\n   |\n);'],
    ['further in after an opening parenthesis', 'CREATE TABLE t (|', 'CREATE TABLE t (\n    |'],
    ['further in between two parentheses', 'CREATE TABLE t (|);', 'CREATE TABLE t (\n    |\n);'],
    ['as far in as the user goes elsewhere', 'CREATE TABLE t (\n  a int\n);\nCREATE TABLE u (|)', 'CREATE TABLE t (\n  a int\n);\nCREATE TABLE u (\n  |\n)'],
    ['as far in as tabs go', 'CREATE TABLE t (\n\ta int,|\n);', 'CREATE TABLE t (\n\ta int,\n    |\n);'],
    ['at the edge after a statement', 'CREATE TABLE t (\n    a int\n);|', 'CREATE TABLE t (\n    a int\n);\n|'],
    ['and leaves a line that is pushed down as far in as it was', 'CREATE TABLE t (\n|    a int\n);', 'CREATE TABLE t (\n\n    |a int\n);'],
])('a new line starts %s', (_, before, after) => {
    expect(pressEnter(before)).toBe(after);
});
