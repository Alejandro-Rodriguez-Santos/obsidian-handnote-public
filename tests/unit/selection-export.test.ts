import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GeometryCache } from '../../src/document/geometry-cache';
import { defaultBackground, type BoardFrame, type Stroke } from '../../src/document/model';
import { arrowEnds, arrowTangents, itemCorners, type Item, type ShapeItem } from '../../src/document/items';
import { DEFAULT_PEN_PARAMS } from '../../src/ink/presets';
import { selectionExportSnapshot } from '../../src/rendering/selection-export';
import { arrowHeadPoints, arrowSize } from '../../src/rendering/items-paint';
import { pdfExportScale } from '../../src/rendering/pdf-export';
import { currentViewToPng } from '../../src/rendering/view-export';

const cache = new GeometryCache();
const stroke: Stroke = { id: 'ink', tool: 'fountain', color: '#123456', params: DEFAULT_PEN_PARAMS.fountain,
  engine: 1, zoom: 1, hasPressure: false, created: 0,
  samples: [{ x: -40, y: -20, p: 0.5, t: 0 }, { x: 20, y: -20, p: 0.5, t: 100 }] };

test('selection export preserves only supplied objects and coordinates in an independent snapshot', () => {
  const items: Item[] = [
    { id: 'image', type: 'image', x: -25, y: 30, w: 40, h: 20, rot: 0.4, created: 0,
      src: 'data:image/png;base64,AAAA', natW: 40, natH: 20, crop: [0.1, 0.2, 0.5, 0.6] },
    { id: 'text-piece', type: 'text', x: 5, y: 60, w: 60, h: 30, created: 0, text: 'selected',
      size: 15, color: '#000', font: 'sans', bold: false, italic: false, align: 'left', autoWidth: true },
    { id: 'formula', type: 'formula', x: 5, y: 90, w: 50, h: 20, created: 0, latex: 'x^2', size: 14, color: '#000' },
  ];
  const selected = { strokes: [structuredClone(stroke)], items, frames: [] };
  const before = structuredClone(selected), result = selectionExportSnapshot(selected, cache)!;
  assert.deepEqual(selected, before, 'export does not mutate or realize the selection');
  assert.deepEqual(result.page.strokes, before.strokes);
  assert.deepEqual(result.page.items, before.items);
  assert.equal(result.page.doc, undefined, 'no notebook background');
  assert.equal(result.page.background.kind, 'blank');
  assert.deepEqual(result.page.board?.frames, []);
  assert.ok(result.box.w < 150 && result.box.h < 160, 'neither page size nor board margin');
  for (const point of itemCorners(items[0])) {
    assert.ok(point[0] >= result.box.x && point[0] <= result.box.x + result.box.w);
    assert.ok(point[1] >= result.box.y && point[1] <= result.box.y + result.box.h);
  }
  selected.items[1].x = 10000; selected.strokes[0].samples[0].x = 10000;
  assert.deepEqual(result.page.items, before.items);
  assert.deepEqual(result.page.strokes, before.strokes);
  assert.equal(selectionExportSnapshot({ strokes: [], items: [], frames: [] }, cache), null);
});

test('selection export bounds include connector heads, outline width and selected frames only', () => {
  const arrow: ShapeItem = { id: 'arrow', type: 'shape', kind: 'arrow', x: -50, y: 0, w: 100, h: 0,
    a: [-50, 0], b: [50, 0], stroke: '#000', strokeWidth: 8, fill: null, fillOpacity: 1,
    arrowStart: true, arrowEnd: true, head: 'open', created: 0 };
  const result = selectionExportSnapshot({ strokes: [], items: [arrow], frames: [] }, cache)!;
  const ends = arrowEnds(arrow), tangents = arrowTangents(arrow as ShapeItem & { a: [number, number]; b: [number, number] });
  for (const [yes, points] of [[ends.start, tangents.start], [ends.end, tangents.end]] as const) {
    assert.ok(yes);
    for (const [x, y] of arrowHeadPoints(points[0], points[1], arrowSize(arrow.strokeWidth))) {
      assert.ok(x - 4 >= result.box.x && x + 4 <= result.box.x + result.box.w);
      assert.ok(y - 4 >= result.box.y && y + 4 <= result.box.y + result.box.h);
    }
  }
  const frame: BoardFrame = { id: 'selected-frame', x: -300, y: -400, width: 120, height: 160, background: defaultBackground('grid') };
  const frameOnly = selectionExportSnapshot({ strokes: [], items: [], frames: [frame] }, cache)!;
  assert.deepEqual(frameOnly.box, { x: -300, y: -400, w: 120, h: 160 });
  assert.deepEqual(frameOnly.page.board?.frames, [frame]);
  frame.x = 0;
  assert.equal(frameOnly.page.board?.frames[0].x, -300);
});

test('current-view scaling retains 2× screen pixels while bounding large canvases', async () => {
  assert.equal(pdfExportScale(120, 80, 12), 12, 'not capped at document export DPI');
  for (const [w, h] of [[1000000, 1000000], [1000000, 2], [595, 842]]) {
    const scale = pdfExportScale(w, h, 48);
    assert.ok(w * scale <= 8192 && h * scale <= 8192);
    assert.ok(w * scale * h * scale <= 16_000_000 + 0.01);
  }
  const controller = new AbortController(); controller.abort();
  await assert.rejects(currentViewToPng({} as never, { x: 0, y: 0, w: 10, h: 10, zoom: 1 }, controller.signal), { name: 'AbortError' });
});
