import type { Page } from '../document/model';
import type { Bounds } from '../document/board';
import { GeometryCache } from '../document/geometry-cache';
import { ensureDocPage } from './doc-layer';
import { framePage, renderPageToCanvas } from './paint';
import { pdfExportScale, prepareExportPage } from './pdf-export';
import { t } from '../ui/i18n';

/** The existing current-view painter and 2× screen-pixel scale, with bounded allocation. */
export async function currentViewToPng(page: Page, rect: Bounds & { zoom: number }, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  const scale = pdfExportScale(rect.w, rect.h, rect.zoom * 2);
  await prepareExportPage(page, signal);
  for (const frame of page.board?.frames ?? []) {
    if (frame.doc) await ensureDocPage(framePage(frame), scale);
    signal?.throwIfAborted();
  }
  const canvas = document.createElement('canvas');
  try {
    renderPageToCanvas(canvas, page, new GeometryCache(), scale, rect);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      b => b ? resolve(b) : reject(new Error(t('exportPngFailed'))), 'image/png'));
    signal?.throwIfAborted();
    return blob;
  } finally { canvas.width = canvas.height = 0; }
}
