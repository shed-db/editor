import { Prec, StateEffect, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { addColumnLine } from '../../domain/editing/columnLine';
import { applyEdit, type ReadText } from './schemaReading';

const pointAtLine = StateEffect.define<number | undefined>();

/** A small button at the end of a column that makes a line for another one under it. It shows on the line of the cursor and the one under the mouse. */
export function addColumnButton(readText: ReadText): Extension {
    const editAt = ({ state }: EditorView, position: number) => {
        const line = state.doc.lineAt(position);
        return addColumnLine(state.doc.toString(), readText(state.doc), { start: line.from, end: line.to });
    };
    const addAt = (view: EditorView, position: number): boolean => {
        const edit = editAt(view, position);
        if (edit) applyEdit(view, edit);
        return edit !== undefined;
    };

    class ButtonWidget extends WidgetType {
        eq() {
            return true;
        }

        toDOM(view: EditorView) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '+ Column';
            button.title = 'Add a column below (Ctrl+Enter)';
            button.setAttribute('aria-label', 'Add a column below');
            button.tabIndex = -1;
            // The text keeps the focus.
            button.onmousedown = (event) => event.preventDefault();
            button.onclick = () => addAt(view, view.posAtDOM(button));
            // The space before the button belongs to it, so that the cursor stays at the end of the text.
            const space = document.createElement('span');
            space.className = 'cm-add-column';
            space.append(button);
            return space;
        }
    }
    const widget = Decoration.widget({ widget: new ButtonWidget(), side: 1 });

    const buttons = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            /** Where the line under the mouse starts. */
            pointedLine?: number;

            constructor(view: EditorView) {
                this.decorations = this.place(view);
            }

            update(update: ViewUpdate) {
                const pointed = update.transactions.flatMap(({ effects }) => effects).filter((effect) => effect.is(pointAtLine));
                if (update.docChanged) this.pointedLine = undefined;
                for (const effect of pointed) this.pointedLine = effect.value;
                if (update.docChanged || update.selectionSet || update.focusChanged || pointed.length > 0) this.decorations = this.place(update.view);
            }

            place(view: EditorView): DecorationSet {
                const { doc, selection } = view.state;
                const positions = [view.hasFocus ? selection.main.head : undefined, this.pointedLine].filter((position) => position !== undefined);
                const ends = new Set(positions.filter((position) => editAt(view, position)).map((position) => doc.lineAt(position).to));
                return Decoration.set([...ends].map((end): Range<Decoration> => widget.range(end)), true);
            }

            pointAt(view: EditorView, y: number | undefined) {
                const block = y === undefined ? undefined : view.lineBlockAtHeight(y - view.documentTop);
                const isOnLine = block !== undefined && y! - view.documentTop < block.bottom;
                const line = isOnLine ? block.from : undefined;
                if (line !== this.pointedLine) view.dispatch({ effects: pointAtLine.of(line) });
            }
        },
        {
            decorations: (plugin) => plugin.decorations,
            eventHandlers: {
                mousemove(event, view) {
                    // While the user selects, nothing moves.
                    if (event.buttons === 0) this.pointAt(view, event.clientY);
                },
                mouseleave(_, view) {
                    this.pointAt(view, undefined);
                },
            },
        }
    );

    return [buttons, Prec.high(keymap.of([{ key: 'Mod-Enter', run: (view) => addAt(view, view.state.selection.main.head) }]))];
}
