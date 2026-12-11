import { PDFDocument } from 'pdf-lib';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

export const tests = [];
const t = (name, fn) => tests.push({ name, fn, isolatedContext: true });

async function open(page, base) {
  await page.goto(`${base}/experiments/ink-lab/index.html?fresh&lang=en`);
  await page.waitForFunction(() => window.__hn?.editor);
  await page.evaluate(() => {
    const h = window.__hn, doc = structuredClone(h.editor.getDocument()), template = doc.pages[0];
    const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#888888', '#000000'];
    doc.pages = colors.map((paper, i) => ({
      ...structuredClone(template), id: `export-${i}`, width: i % 2 ? 160 : 120, height: i % 2 ? 120 : 160,
      background: { ...template.background, kind: 'blank', paper }, strokes: [], items: [],
    }));
    h.editor.setDocument(doc);
    window.__exportFixture = structuredClone(doc);
    window.__saved = []; window.__notices = []; window.__saveCalls = 0;
    window.showSaveFilePicker = async () => {
      window.__saveCalls++;
      return { createWritable: async () => ({
        write: async file => window.__saved.push({ name: file.name, type: file.type, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) }),
        close: async () => {}, abort: async () => {},
      }) };
    };
  });
}

async function select(page, format, range) {
  await page.evaluate(format => window.__hn.openDocumentExport(format, 'custom'), format);
  await page.getByRole('textbox', { name: 'Page range', exact: true }).fill(range);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).waitFor();
}

async function save(page) {
  await page.getByRole('button', { name: 'Save to device…', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.test-modal'));
  return page.evaluate(() => window.__saved.at(-1));
}

async function preserveClipboard(page) {
  await page.evaluate(async () => {
    window.__nativeClipboard = navigator.clipboard;
    window.__previousClipboard = (await Promise.all((await navigator.clipboard.read()).map(async item => {
      const entries = await Promise.all(item.types.map(async type => [type, await item.getType(type)]));
      return Object.fromEntries(entries);
    }))).filter(data => Object.keys(data).length > 0);
  });
}

async function restoreClipboard(page) {
  try {
    await page.evaluate(async () => {
      const clipboard = window.__nativeClipboard, previous = window.__previousClipboard;
      if (previous.length) await clipboard.write(previous.map(data => new ClipboardItem(data)));
      else await clipboard.writeText('');
    });
  } finally { await page.context().clearPermissions(); }
}

function zipNames(bytes) {
  const buffer = Buffer.from(bytes), names = [];
  for (let at = 0; at + 46 <= buffer.length; at++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) continue;
    const length = buffer.readUInt16LE(at + 28);
    names.push(buffer.subarray(at + 46, at + 46 + length).toString('utf8'));
    at += 45 + length + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return names;
}

t('custom export: menu, range validation and all requested expressions produce the correct PNG pages', async ({ page, base, assert, shot }) => {
  await open(page, base);
  await page.locator('.hn-more-btn').click();
  const row = page.locator('.hn-list-row').filter({ hasText: 'Export as PNG' });
  await row.click();
  const choices = page.locator('.hn-export-choices').filter({ has: row });
  await choices.getByText('Personalize…', { exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Page range', exact: true });
  const start = page.getByRole('button', { name: 'Export', exact: true });
  assert(await input.isVisible(), 'Personalize opens the text field from the real More menu');
  assert(await start.isDisabled(), 'no export before entering pages');
  for (const invalid of ['9', '4-2', '1,,2', '0']) {
    await input.fill(invalid);
    assert(await start.isDisabled() && await input.getAttribute('aria-invalid') === 'true', `${invalid} rejected`);
  }
  await input.fill('1-4');
  await shot('custom-export-page-range');
  await start.click();
  await page.getByRole('button', { name: 'Save to device…', exact: true }).waitFor();
  let file = await save(page);
  assert(zipNames(file.bytes).join('|') === [1, 2, 3, 4].map(n => `Export test p000${n}.png`).join('|'), '1-4 exports four inclusive pages');
  for (const [range, numbers] of [
    ['1-2,5-6,2', [1, 2, 5, 6]], ['-5', [1, 2, 3, 4, 5]], ['5-', [5, 6, 7, 8]], ['8', [8]],
  ]) {
    await select(page, 'png', range);
    file = await save(page);
    if (numbers.length === 1) assert(file.name === 'Export test p8.png' && file.type === 'image/png', '8 exports a single PNG, not a ZIP');
    else assert(zipNames(file.bytes).join('|') === numbers.map(n => `Export test p000${n}.png`).join('|'), `${range}: original page numbers, no duplicates`);
  }
});

t('custom export: SVG archives and PDF files use only the selected pages', async ({ page, base, assert }) => {
  await open(page, base);
  await select(page, 'svg', '6,1-2,5-6');
  const svg = await save(page);
  assert(zipNames(svg.bytes).join('|') === [1, 2, 5, 6].map(n => `Export test p000${n}.svg`).join('|'), 'SVG filenames preserve page numbers in notebook order');
  await select(page, 'pdf', '1-2,5-6');
  const pdf = await save(page);
  const loaded = await PDFDocument.load(Uint8Array.from(pdf.bytes));
  assert(loaded.getPageCount() === 4, 'PDF contains four pages, not the current page or entire notebook');
  assert(loaded.getPages().map(p => Math.round(p.getWidth())).join(',') === '120,160,120,160', 'selected PDF page sizes and ordering retained');
  await select(page, 'pdf', '8');
  const single = await save(page);
  assert((await PDFDocument.load(Uint8Array.from(single.bytes))).getPageCount() === 1, 'single-page custom PDF');
});

t('custom export: PNG, SVG and PDF copy a real PNG to the clipboard without saving', async ({ page, base, assert, shot }) => {
  await open(page, base);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await preserveClipboard(page);
  try {
    for (const format of ['png', 'svg', 'pdf']) {
      await page.evaluate(() => window.__hn.editor.setDocument(structuredClone(window.__exportFixture)));
      await select(page, format, '2,5');
      if (format === 'png') await shot('custom-export-ready');
      // Copy must use the export snapshot even when the open note has changed.
      await page.evaluate(() => {
        for (const p of window.__hn.editor.getDocument().pages) p.background.paper = '#000000';
        window.__beforeCopy = window.__hn.serialize();
      });
      await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('.test-modal'));
      const result = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        const blob = await item.getType('image/png'), bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
        const pixel = fraction => Array.from(ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height * fraction), 1, 1).data);
        const result = { type: blob.type, width: canvas.width, height: canvas.height, top: pixel(0.25), bottom: pixel(0.75),
          saveCalls: window.__saveCalls, unchanged: window.__beforeCopy === window.__hn.serialize(), notices: window.__notices };
        canvas.width = canvas.height = 0;
        return result;
      });
      assert(result.type === 'image/png' && Math.abs(result.height / result.width - 1.75) < 0.01, `${format}: mixed-size pages stacked into one image`);
      assert(result.top.join(',') === '0,255,0,255' && result.bottom.join(',') === '255,0,255,255', `${format}: only pages 2 and 5, correct order and snapshot colors`);
      assert(result.saveCalls === 0 && result.unchanged, `${format}: no file picker and no document edits`);
      assert(result.notices.includes('Image copied to clipboard.'), `${format}: success reported after writing`);
    }
    // The existing current-page route also gets clipboard support.
    await page.evaluate(() => window.__hn.openDocumentExport('png', false));
    await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.test-modal'));
    assert(await page.evaluate(() => window.__saveCalls === 0), 'current-page clipboard route never saves a file');
  } finally { await restoreClipboard(page); }
});

t('custom export: a denied clipboard write keeps the export ready for retry', async ({ page, base, assert }) => {
  await open(page, base);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await preserveClipboard(page);
  try {
    await select(page, 'png', '8');
    await page.evaluate(() => {
      const native = navigator.clipboard;
      window.__nativeClipboard = native;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        write: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); },
      } });
    });
    const copy = page.getByRole('button', { name: 'Copy to clipboard', exact: true });
    await copy.click();
    await page.waitForFunction(() => window.__notices.some(n => n.startsWith('Could not copy image:')));
    assert(await copy.isEnabled() && await page.locator('.test-modal').count() === 1, 'denial keeps the export and re-enables copy');
    assert(await page.evaluate(() => window.__saveCalls === 0 && !window.__notices.includes('Image copied to clipboard.')), 'failure neither saves nor claims success');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: window.__nativeClipboard }));
    await copy.click();
    await page.waitForFunction(() => !document.querySelector('.test-modal'));
    assert(await page.evaluate(() => window.__notices.includes('Image copied to clipboard.') && window.__saveCalls === 0), 'retry succeeds without saving');
  } finally { await restoreClipboard(page); }
});

async function selectionFixture(page, board, mode) {
  await page.evaluate(async ({ board, mode }) => {
    const ed = window.__hn.editor, doc = structuredClone(window.__exportFixture), template = doc.pages[0];
    const image = document.createElement('canvas'); image.width = image.height = 4;
    image.getContext('2d').fillStyle = '#00ff00'; image.getContext('2d').fillRect(0, 0, 4, 4);
    const stroke = (id, tool, color, y) => ({ id, tool, color, engine: 1, zoom: 1, hasPressure: false,
      params: structuredClone(ed.getSettings().pens[tool].params), created: 0,
      samples: Array.from({ length: 20 }, (_, i) => ({ x: 110 + i * 5, y, p: 0.5, t: i * 10 })) });
    const shape = { type: 'shape', kind: 'rect', created: 0, strokeWidth: 2, fillOpacity: 1, w: 20, h: 20 };
    doc.pages = [{ ...template, width: 595, height: 842, background: { ...template.background, paper: '#ff0000' },
      strokes: [{ ...stroke('ink', 'fountain', '#0000ff', 130), g: 'selected-group' }, stroke('highlight', 'highlighter', '#ffff00', 160)],
      items: [
        { id: 'image', type: 'image', x: 110, y: 180, w: 30, h: 30, created: 0, src: image.toDataURL(), natW: 4, natH: 4 },
        { id: 'text', type: 'text', x: 110, y: 225, w: 80, h: 30, created: 0, text: 'Selected', size: 15,
          color: '#000000', font: 'sans', bold: false, italic: false, align: 'left', autoWidth: true },
        { id: 'formula', type: 'formula', x: 205, y: 230, w: 45, h: 30, created: 0, latex: 'x^2', size: 14, color: '#000000' },
        { ...shape, id: 'excluded', x: 175, y: 180, stroke: '#ff0000', fill: '#ff0000' },
        // Group expansion is the lasso's decision, even outside the loop and with shapes filtered out.
        { ...shape, id: 'grouped', g: 'selected-group', x: 320, y: 190, stroke: '#ff00ff', fill: '#ff00ff' },
        { id: 'mindmap', type: 'mindmap', g: 'selected-group', x: 250, y: 270, w: 60, h: 30, created: 0,
          root: { id: 'root', text: 'Map', children: [] }, theme: 'minimal', layout: 'right', scale: 0.3 },
        { id: 'arrow', type: 'shape', kind: 'arrow', x: 120, y: 280, w: 100, h: 0, a: [120, 280], b: [220, 280],
          stroke: '#000000', strokeWidth: 2, fill: null, fillOpacity: 1, created: 0 },
      ], ...(board ? { board: { origin: [0, 0], frames: [] } } : {}),
    }];
    ed.setDocument(doc);
    await new Promise(resolve => setTimeout(resolve, 50));
    ed.setTool('lasso');
    ed.getSettings().lasso.mode = mode;
    ed.getSettings().lasso.filter.shapes = false;
    ed.setView({ x: board ? 0 : -297.5, y: 0, zoom: 1 });
    const viewport = document.querySelector('.hn-viewport');
    const points = mode === 'rect' ? [[80, 90], [290, 310]] : Array.from({ length: 41 }, (_, i) => {
      const a = i * Math.PI * 2 / 40;
      return [185 + 110 * Math.cos(a), 200 + 120 * Math.sin(a)];
    });
    for (let i = 0; i < points.length; i++) {
      const p = ed.pageToClient(0, ...points[i]);
      viewport.dispatchEvent(new PointerEvent(i ? 'pointermove' : 'pointerdown', { bubbles: true, cancelable: true,
        pointerId: 99, pointerType: 'pen', isPrimary: true, clientX: p.x, clientY: p.y, buttons: 1, pressure: 0.5 }));
    }
    const p = ed.pageToClient(0, ...points.at(-1));
    viewport.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 99,
      pointerType: 'pen', isPrimary: true, clientX: p.x, clientY: p.y, buttons: 0, pressure: 0 }));
    window.__selectionBefore = window.__hn.serialize();
  }, { board, mode });
}

async function chooseSelectionFormat(page, format) {
  await page.locator('.hn-lasso-bar').getByRole('button', { name: 'Export selection', exact: true }).click();
  await page.locator('.hn-selection-export').getByRole('button', { name: `Export as ${format.toUpperCase()}`, exact: true }).click();
  // Fail promptly with the export error instead of hiding a Modal lifecycle regression
  // behind a 30-second timeout while waiting for the ready button.
  await page.waitForFunction(() => {
    const modal = document.querySelector('.test-modal');
    return modal?.textContent.includes('Export failed:') || [...(modal?.querySelectorAll('button') ?? [])].some(b => b.textContent === 'Copy to clipboard');
  });
  const failure = await page.locator('.test-modal p').filter({ hasText: 'Export failed:' }).allTextContents();
  if (failure.length) throw new Error(failure.join(' '));
  await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).waitFor();
}

async function pngPixels(page, file) {
  return page.evaluate(async file => {
    const blob = file ? new Blob([Uint8Array.from(file.bytes)], { type: file.type }) : await (await navigator.clipboard.read())[0].getType('image/png');
    const bitmap = await createImageBitmap(blob), canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = { red: 0, green: 0, blue: 0, magenta: 0, dark: 0 };
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r > 240 && g < 20 && b < 20) colors.red++;
      if (r < 20 && g > 240 && b < 20) colors.green++;
      if (r < 20 && g < 20 && b > 240) colors.blue++;
      if (r > 240 && g < 20 && b > 240) colors.magenta++;
      if (r < 20 && g < 20 && b < 20) colors.dark++;
    }
    const result = { width: canvas.width, height: canvas.height, colors };
    canvas.width = canvas.height = 0;
    return result;
  }, file);
}

t('selection export: both lasso shapes, notebooks and boards save PNG/SVG/PDF and copy only selected objects', async ({ page, base, assert, shot }) => {
  await open(page, base);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await preserveClipboard(page);
  try {
    for (const board of [false, true]) for (const mode of ['free', 'rect']) for (const format of ['png', 'svg', 'pdf']) {
      await selectionFixture(page, board, mode);
      const label = `${board ? 'board' : 'notebook'}/${mode}/${format}`;
      const picked = await page.evaluate(() => {
        const s = window.__hn.editor.lasso.selection;
        return { strokes: [...s.strokeIds], items: [...s.itemIds] };
      });
      assert(picked.strokes.length === 2 && picked.items.includes('grouped') && picked.items.includes('image') &&
        picked.items.includes('text') && picked.items.includes('formula') && picked.items.includes('arrow') && picked.items.includes('mindmap') && !picked.items.includes('excluded'), `${label}: actual lasso filters and group expansion`);
      if (!board && mode === 'free' && format === 'png') await shot('selection-export-floating-bar');
      await chooseSelectionFormat(page, format);
      const file = await save(page);
      assert(file.name === `Export test selection.${format}`, `${label}: a selection file, no page/ZIP export`);
      if (format === 'png') {
        const png = await pngPixels(page, file);
        assert(png.width < 1500 && png.height < 1000 && !png.colors.red && png.colors.green && png.colors.blue && png.colors.magenta && png.colors.dark, `${label}: tight content, including ink/image/text/grouped shape, no page or excluded red object`);
      } else if (format === 'svg') {
        const svg = Buffer.from(file.bytes).toString();
        assert(svg.includes('Selected') && svg.includes('>Map</tspan>') && svg.includes('data:image/png') && !svg.includes('#ff0000') && svg.includes('#0000ff'), `${label}: standalone selected vector/text/image/mind-map objects`);
      } else {
        const pdf = await PDFDocument.load(Uint8Array.from(file.bytes));
        assert(pdf.getPageCount() === 1 && pdf.getPage(0).getWidth() < 350 && pdf.getPage(0).getHeight() < 250, `${label}: selection-sized PDF, not the notebook or view`);
      }
      await chooseSelectionFormat(page, format);
      const saves = await page.evaluate(() => {
        window.__hn.editor.getDocument().pages[0].strokes[0].color = '#ff0000';
        window.__copyBefore = window.__hn.serialize();
        return window.__saveCalls;
      });
      await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('.test-modal'));
      const png = await pngPixels(page);
      assert(!png.colors.red && png.colors.green && png.colors.blue && png.colors.magenta && png.colors.dark, `${label}: clipboard is PNG of the same snapshot with no selection controls`);
      assert(await page.evaluate(saves => window.__saveCalls === saves && window.__hn.serialize() === window.__copyBefore, saves), `${label}: copy neither saves nor edits the document`);
    }
  } finally { await restoreClipboard(page); }
});

t('selection export: a previewed partial text selection exports without realizing the split', async ({ page, base, assert }) => {
  await open(page, base);
  await selectionFixture(page, false, 'rect');
  await page.evaluate(() => {
    const ed = window.__hn.editor, pg = ed.getDocument().pages[0], original = pg.items.find(it => it.id === 'text');
    const part = { ...original, id: 'preview', text: 'Sel', w: 35 };
    ed.lasso.setSelection({ pageId: pg.id, strokeIds: new Set(), itemIds: new Set(['preview']) }, null,
      { pageId: pg.id, base: pg.items, items: pg.items.flatMap(it => it === original ? [part, { ...original, id: 'rest', text: 'ected', x: 145 }] : [it]) });
    window.__selectionBefore = window.__hn.serialize();
  });
  await chooseSelectionFormat(page, 'svg');
  const file = await save(page), svg = Buffer.from(file.bytes).toString();
  assert(svg.includes('>Sel</tspan>') && !svg.includes('ected') && !svg.includes('Selected'), 'exports only the previewed text fragment');
  assert(await page.evaluate(() => window.__hn.serialize() === window.__selectionBefore), 'no set-items operation or undo change caused by export');
});

t('selection export: a selected board frame does not pull in unselected objects on its paper', async ({ page, base, assert }) => {
  await open(page, base);
  await selectionFixture(page, true, 'rect');
  await page.evaluate(() => {
    const ed = window.__hn.editor, doc = structuredClone(ed.getDocument()), pg = doc.pages[0];
    pg.strokes = [];
    pg.items = [{ ...pg.items.find(it => it.id === 'excluded'), x: -280, y: -80 }];
    pg.board.frames = [{ id: 'frame', x: -300, y: -100, width: 120, height: 160,
      background: { ...pg.background, kind: 'blank', paper: '#00ff00' } }];
    ed.setDocument(doc); ed.setView({ x: -400, y: -200, zoom: 1 });
    ed.lasso.setSelection({ pageId: pg.id, strokeIds: new Set(), itemIds: new Set(), frameIds: new Set(['frame']) });
    window.__selectionBefore = window.__hn.serialize();
  });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await preserveClipboard(page);
  try {
    for (const format of ['png', 'svg', 'pdf']) {
      await chooseSelectionFormat(page, format);
      await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('.test-modal'));
      const png = await pngPixels(page);
      assert(!png.colors.red && png.colors.green && Math.abs(png.height / png.width - 4 / 3) < 0.01, `${format}: frame paper only, negative origin and tight bounds retained`);
    }
    assert(await page.evaluate(() => window.__saveCalls === 0 && window.__hn.serialize() === window.__selectionBefore), 'frame-only copies do not write files or modify the board');
  } finally { await restoreClipboard(page); }
});

t('selection export: SVG embeds local attachment blob images instead of temporary URLs', async ({ page, base, assert }) => {
  await open(page, base);
  await selectionFixture(page, false, 'rect');
  await page.evaluate(async () => {
    const ed = window.__hn.editor, pg = ed.getDocument().pages[0], image = pg.items.find(it => it.type === 'image');
    image.src = URL.createObjectURL(await (await fetch(image.src)).blob());
    ed.lasso.setSelection({ pageId: pg.id, strokeIds: new Set(), itemIds: new Set([image.id]) });
  });
  await chooseSelectionFormat(page, 'svg');
  const svg = Buffer.from((await save(page)).bytes).toString();
  assert(svg.includes('href="data:image/png;base64,') && !svg.includes('blob:'), 'saved SVG remains standalone after the attachment blob URL expires');
});

t('selection export: regression for Obsidian Modal selection capture through the contextual menu', async ({ page, base, assert }) => {
  await open(page, base);
  for (const mode of ['free', 'rect']) for (const format of ['png', 'svg', 'pdf']) {
    await selectionFixture(page, false, mode);
    // A real DOM selection is unrelated to the lasso's exported object snapshot.
    await page.evaluate(() => {
      const input = document.createElement('textarea'); input.id = 'modal-focus-regression';
      input.value = 'DOM selection, not drawing objects'; document.body.append(input); input.focus(); input.select();
    });
    await chooseSelectionFormat(page, format);
    const file = await save(page);
    assert(file.name === `Export test selection.${format}` && file.bytes.length > 0, `${mode}/${format}: the real menu callback reaches export-ready after Modal.open captures focus`);
    assert(await page.evaluate(() => window.__hn.serialize() === window.__selectionBefore), 'export does not modify the source drawing');
    await page.locator('#modal-focus-regression').evaluate(el => el.remove());
  }
});

// Opt-in only: copied user material never becomes a committed fixture or a screenshot.
// The path must resolve inside the locally excluded, repository-local test vault.
if (process.env.HN_EXPORT_FIXTURE) t('private selection export fixture: real copied ink through both lasso menus and all formats', async ({ page, base, assert }) => {
  const repo = await realpath('.'), root = await realpath('test-vault-private-lasso'), fixture = await realpath(process.env.HN_EXPORT_FIXTURE);
  if (!root.startsWith(repo + path.sep) || !fixture.startsWith(root + path.sep)) throw new Error('Private fixture must be inside the repository-local isolated test vault');
  const text = await readFile(fixture, 'utf8');
  await open(page, base);
  // Never put private handwriting on the OS clipboard: exercise the same ClipboardItem
  // and promised PNG path with an in-memory sink confined to this isolated context.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    write: async ([item]) => { window.__privateCopiedPng = await item.getType('image/png'); },
  } }));
  for (const mode of ['free', 'rect']) for (const format of ['png', 'svg', 'pdf']) {
    await page.evaluate(({ text, mode }) => {
      const h = window.__hn, ed = h.editor;
      h.loadDocumentText(text);
      const index = ed.getDocument().pages.findIndex(pg => pg.strokes.some(s => s.samples.length));
      if (index < 0) throw new Error('Private fixture contains no selectable ink');
      const pg = ed.getDocument().pages[index], ink = pg.strokes.find(s => s.samples.length);
      const [x0, y0, x1, y1] = ed.cache.get(ink).bbox;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const rx = (x1 - x0) / 2 * Math.SQRT2 + 12, ry = (y1 - y0) / 2 * Math.SQRT2 + 12;
      ed.setTool('lasso'); ed.getSettings().lasso.mode = mode;
      const rect = ed.rects.find(r => r.page.id === pg.id);
      ed.setView({ x: rect.x + cx - 180, y: rect.y + cy - 180, zoom: 1 });
      const points = mode === 'rect' ? [[cx - rx, cy - ry], [cx + rx, cy + ry]] : Array.from({ length: 41 }, (_, i) => {
        const a = i * Math.PI * 2 / 40; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
      });
      // Exercise the lasso's own picking and contextual bar, not openSelectionExport directly.
      ed.lasso.pointerBegin(rect, ...points[0], 91);
      for (const point of points.slice(1)) ed.lasso.pointerMove(rect, ...point);
      ed.lasso.pointerEnd(rect, true);
      if (!ed.lasso.selection?.strokeIds.has(ink.id)) throw new Error('Private fixture ink was not selected');
      window.__selectionBefore = h.serialize();
    }, { text, mode });
    await chooseSelectionFormat(page, format);
    const file = await save(page);
    assert(file.type === ({ png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' })[format] && file.bytes.length > 0,
      `${mode}/${format}: private copied ink reaches export-ready and explicit in-memory saving`);
    assert(await page.evaluate(() => window.__hn.serialize() === window.__selectionBefore), 'private fixture drawing remains unchanged');
    await chooseSelectionFormat(page, format);
    const saves = await page.evaluate(() => window.__saveCalls);
    await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.test-modal'));
    assert(await page.evaluate(saves => window.__privateCopiedPng?.type === 'image/png' && window.__privateCopiedPng.size > 0 &&
      window.__saveCalls === saves && window.__hn.serialize() === window.__selectionBefore, saves),
      `${mode}/${format}: private PNG copy stays in browser memory with no file or document changes`);
  }
});

t('current-view export: the More action offers save/copy with the original PNG framing and no automatic write', async ({ page, base, assert }) => {
  await open(page, base);
  await selectionFixture(page, true, 'rect');
  await page.evaluate(async () => {
    const ed = window.__hn.editor;
    ed.lasso.clear(); ed.setView({ x: 80, y: 100, zoom: 2 });
    window.__viewBefore = { ...ed.viewRect };
    window.__viewDoc = structuredClone(ed.getDocument());
    window.__viewReference = await window.__hn.viewPngReference();
  });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await preserveClipboard(page);
  try {
    await page.locator('.hn-more-btn').click();
    await page.getByRole('button', { name: 'Export the current view as PNG', exact: true }).click();
    await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).waitFor();
    assert(await page.evaluate(() => window.__saveCalls === 0), 'opening the view export never writes a file or opens a picker');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); },
    } }));
    await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
    await page.waitForFunction(() => window.__notices.some(n => n.startsWith('Could not copy image:')));
    assert(await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).isEnabled(), 'denied view copy remains ready for retry');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: window.__nativeClipboard }));
    await page.evaluate(() => {
      const ed = window.__hn.editor;
      ed.setView({ x: -2000, y: -2000, zoom: 0.5 });
      ed.getDocument().pages[0].items = [];
      window.__copyBefore = window.__hn.serialize();
    });
    await page.getByRole('button', { name: 'Copy to clipboard', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.test-modal'));
    const png = await pngPixels(page), r = await page.evaluate(() => window.__viewBefore);
    assert(png.width === Math.round(r.w * r.zoom * 2) && png.height === Math.round(r.h * r.zoom * 2), 'same current-view dimensions at 2× screen pixels');
    assert(png.colors.red && png.colors.green && png.colors.blue, 'view export includes the visible background and unselected objects, not just the lasso snapshot');
    assert(await page.evaluate(() => window.__saveCalls === 0 && window.__copyBefore === window.__hn.serialize()), 'view copy has no vault/device write and no document changes');
    // Saving remains an explicit choice and produces PNG only.
    await page.evaluate(() => {
      const ed = window.__hn.editor; ed.setDocument(window.__viewDoc); ed.setView({ x: 80, y: 100, zoom: 2 });
    });
    await page.locator('.hn-more-btn').click();
    await page.getByRole('button', { name: 'Export the current view as PNG', exact: true }).click();
    await page.getByRole('button', { name: 'Save to device…', exact: true }).waitFor();
    const file = await save(page), saved = await pngPixels(page, file);
    assert(file.name === 'Export test view.png' && file.type === 'image/png' && saved.width === png.width && saved.height === png.height, 'explicit save is the same PNG view');
    assert(await page.evaluate(async file => {
      const expected = new Uint8Array(await window.__viewReference.arrayBuffer());
      return expected.length === file.bytes.length && expected.every((value, i) => value === file.bytes[i]);
    }, file), 'PNG is byte-identical to the original current-view painter, including framing');
  } finally { await restoreClipboard(page); }
});
