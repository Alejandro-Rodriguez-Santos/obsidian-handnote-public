import type { GeometryCache } from '../document/geometry-cache';
import { contentBounds, type Bounds } from '../document/board';
import { arrowEnds, arrowTangents, isLine, itemBounds, type Item } from '../document/items';
import { defaultBackground, type BoardFrame, type Page, type Stroke } from '../document/model';
import { arrowHeadPoints, arrowSize, assetDataUrl, getImage } from './items-paint';
import { cachedStrokeBox } from './paint';

export interface SelectionExport {
  page: Page;
  box: Bounds;
}

/** Snapshot exactly what the lasso selected, including previewed text splits and selected frames.
 * No spatial picking here: unselected objects inside the rectangle must stay out of the export.
 * The synthetic board keeps original coordinates without quantizing or transforming any object.
 */
export function selectionExportSnapshot(selected: { strokes: Stroke[]; items: Item[]; frames: BoardFrame[] }, cache: GeometryCache): SelectionExport | null {
  const page: Page = {
    id: 'selection-export', width: 1, height: 1, background: defaultBackground('blank'),
    board: { origin: [0, 0], frames: selected.frames }, strokes: selected.strokes, items: selected.items,
  };
  const content = contentBounds(page, cachedStrokeBox(cache));
  if (!content) return null;
  let box: Bounds = content;
  const grow = (b: Bounds) => {
    const x = Math.min(box.x, b.x), y = Math.min(box.y, b.y);
    box = { x, y, w: Math.max(box.x + box.w, b.x + b.w) - x, h: Math.max(box.y + box.h, b.y + b.h) - y };
  };
  for (const it of page.items) {
    if (it.type !== 'shape') continue;
    const b = itemBounds(it), pad = it.strokeWidth / 2;
    grow({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 });
    if (!isLine(it)) continue;
    const ends = arrowEnds(it), tangent = arrowTangents(it);
    for (const [enabled, points] of [[ends.start, tangent.start], [ends.end, tangent.end]] as const) {
      if (!enabled) continue;
      for (const [x, y] of arrowHeadPoints(points[0], points[1], arrowSize(it.strokeWidth))) {
        grow({ x: x - pad, y: y - pad, w: pad * 2, h: pad * 2 });
      }
    }
  }
  // Round outwards; a minimum dimension also handles a single horizontal/vertical connector.
  const x = Math.floor(box.x), y = Math.floor(box.y);
  box = { x, y, w: Math.max(1, Math.ceil(box.x + box.w) - x), h: Math.max(1, Math.ceil(box.y + box.h) - y) };
  return structuredClone({ page, box });
}

/** Attachment images have already been loaded by prepareExportPage. Embed their local blob
 * bytes in selection SVGs, rather than leaving a vault-relative path or temporary blob URL.
 * Only app-local blob URLs are fetched here; never issue a new remote image request.
 */
export async function selectionImageHrefs(page: Page, signal: AbortSignal): Promise<Map<string, string>> {
  const hrefs = new Map<string, string>();
  for (const item of page.items) {
    signal.throwIfAborted();
    if (item.type !== 'image' || hrefs.has(item.src)) continue;
    const data = assetDataUrl(item.src) ?? (item.src.startsWith('data:') ? item.src : null);
    if (data) { hrefs.set(item.src, data); continue; }
    const loaded = getImage(item.src)?.src;
    if (loaded?.startsWith('data:')) { hrefs.set(item.src, loaded); continue; }
    if (!loaded?.startsWith('blob:')) continue;
    const blob = await (await fetch(loaded, { signal })).blob();
    const href = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    signal.throwIfAborted(); hrefs.set(item.src, href);
  }
  return hrefs;
}
