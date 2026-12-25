import { toBlob } from 'html-to-image';
import type { Box } from '../../domain/diagram/types';

const MARGIN = 40;
/** Two pixels for each one on the screen, so text stays sharp when the image is made larger. */
const PIXEL_RATIO = 2;

/** Draws the whole diagram as an image, also what is not on the screen. `bounds` is the part of the diagram that has something in it. */
export async function drawDiagramImage(container: HTMLElement, bounds: Box): Promise<Blob> {
    const viewport = container.querySelector<HTMLElement>('.react-flow__viewport')!;
    const [width, height] = [Math.ceil(bounds.width + 2 * MARGIN), Math.ceil(bounds.height + 2 * MARGIN)];
    const image = await toBlob(viewport, {
        width,
        height,
        pixelRatio: PIXEL_RATIO,
        backgroundColor: getComputedStyle(container).backgroundColor,
        style: { width: `${width}px`, height: `${height}px`, transform: `translate(${MARGIN - bounds.x}px, ${MARGIN - bounds.y}px)` },
    });
    if (!image) throw new Error('The image could not be drawn.');
    return image;
}
