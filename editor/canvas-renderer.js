import { ctx, dom, sourceCanvas, state } from './state.js';

const compositedCanvas = document.createElement('canvas');
const compositedCtx = compositedCanvas.getContext('2d');
const pixelateCanvas = document.createElement('canvas');
const pixelateCtx = pixelateCanvas.getContext('2d');

let cachedVersion = -1;
let cachedWidth = 0;
let cachedHeight = 0;
let rafId = null;
let pendingPreview = null;

export function invalidateCompositeCache() {
  cachedVersion = -1;
}

function drawArrow(targetCtx, x1, y1, x2, y2, lineWidth) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(12, lineWidth * 4);
  const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
  const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);

  targetCtx.save();
  targetCtx.strokeStyle = '#ef4444';
  targetCtx.fillStyle = '#ef4444';
  targetCtx.lineWidth = lineWidth;
  targetCtx.lineCap = 'round';

  targetCtx.beginPath();
  targetCtx.moveTo(x1, y1);
  targetCtx.lineTo(shaftEndX, shaftEndY);
  targetCtx.stroke();

  targetCtx.beginPath();
  targetCtx.moveTo(x2, y2);
  targetCtx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6)
  );
  targetCtx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6)
  );
  targetCtx.closePath();
  targetCtx.fill();
  targetCtx.restore();
}

function drawCallout(targetCtx, x, y, number, refWidth) {
  const radius = Math.max(14, Math.round(refWidth / 72));
  const strokeW = Math.max(2, Math.round(radius * 0.16));
  const fontSize = Math.max(13, Math.round(radius * 1.15));

  targetCtx.save();
  targetCtx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  targetCtx.shadowBlur = Math.max(4, Math.round(radius * 0.35));
  targetCtx.shadowOffsetY = 2;

  targetCtx.beginPath();
  targetCtx.arc(x, y, radius, 0, Math.PI * 2);
  targetCtx.fillStyle = '#ef4444';
  targetCtx.fill();

  targetCtx.shadowColor = 'transparent';
  targetCtx.lineWidth = strokeW;
  targetCtx.strokeStyle = '#ffffff';
  targetCtx.stroke();

  targetCtx.fillStyle = '#ffffff';
  targetCtx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  targetCtx.textAlign = 'center';
  targetCtx.textBaseline = 'middle';
  targetCtx.fillText(String(number), x, y + 1);
  targetCtx.restore();
}

export function getTextAnnotationBounds(ann, refWidth = sourceCanvas.width) {
  const content = String(ann?.text || '').trim();
  if (!content || !refWidth) return null;

  const fontSize = Math.max(16, Math.round(refWidth / 54));
  const padX = Math.max(8, Math.round(fontSize * 0.5));
  const padY = Math.max(5, Math.round(fontSize * 0.32));
  const lineHeight = Math.round(fontSize * 1.25);
  const borderW = Math.max(2, Math.round(refWidth / 500));
  const radius = Math.max(6, Math.round(fontSize * 0.35));
  const lines = content.split(/\r?\n/);

  compositedCtx.save();
  compositedCtx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const maxTextW = Math.max(...lines.map((line) => compositedCtx.measureText(line).width));
  compositedCtx.restore();

  const w = Math.round(maxTextW + padX * 2);
  const h = Math.round(lines.length * lineHeight + padY * 2);
  return {
    x: ann.x,
    y: ann.y,
    w,
    h,
    fontSize,
    padX,
    padY,
    lineHeight,
    borderW,
    radius,
    lines,
  };
}

function drawTextAnnotation(targetCtx, ann, refWidth) {
  const bounds = getTextAnnotationBounds(ann, refWidth);
  if (!bounds) return;

  targetCtx.save();
  targetCtx.font = `700 ${bounds.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  targetCtx.beginPath();
  targetCtx.roundRect(bounds.x, bounds.y, bounds.w, bounds.h, bounds.radius);
  targetCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  targetCtx.fill();
  targetCtx.lineWidth = bounds.borderW;
  targetCtx.strokeStyle = '#ef4444';
  targetCtx.stroke();

  targetCtx.fillStyle = '#ffffff';
  targetCtx.textAlign = 'left';
  targetCtx.textBaseline = 'top';
  bounds.lines.forEach((line, idx) => {
    targetCtx.fillText(
      line,
      bounds.x + bounds.padX,
      bounds.y + bounds.padY + idx * bounds.lineHeight
    );
  });
  targetCtx.restore();
}

function applyPixelateBlur(targetCtx, baseCanvas, ann) {
  const x = Math.max(0, Math.round(ann.x));
  const y = Math.max(0, Math.round(ann.y));
  const w = Math.min(baseCanvas.width - x, Math.round(ann.w));
  const h = Math.min(baseCanvas.height - y, Math.round(ann.h));
  if (w < 2 || h < 2) return;

  const blockSize = Math.max(10, Math.round(Math.min(w, h) / 6));
  const smallW = Math.max(1, Math.round(w / blockSize));
  const smallH = Math.max(1, Math.round(h / blockSize));

  pixelateCanvas.width = smallW;
  pixelateCanvas.height = smallH;
  pixelateCtx.imageSmoothingEnabled = true;
  pixelateCtx.clearRect(0, 0, smallW, smallH);
  pixelateCtx.drawImage(baseCanvas, x, y, w, h, 0, 0, smallW, smallH);

  targetCtx.save();
  targetCtx.imageSmoothingEnabled = false;
  targetCtx.drawImage(pixelateCanvas, 0, 0, smallW, smallH, x, y, w, h);
  targetCtx.restore();
}

export function getCompositedCanvas() {
  if (!sourceCanvas.width || !sourceCanvas.height) return sourceCanvas;
  if (state.annotations.length === 0) return sourceCanvas;

  if (
    cachedVersion === state.annotationsVersion &&
    cachedWidth === sourceCanvas.width &&
    cachedHeight === sourceCanvas.height
  ) {
    return compositedCanvas;
  }

  compositedCanvas.width = sourceCanvas.width;
  compositedCanvas.height = sourceCanvas.height;
  compositedCtx.clearRect(0, 0, compositedCanvas.width, compositedCanvas.height);
  compositedCtx.drawImage(sourceCanvas, 0, 0);

  for (const ann of state.annotations) {
    if (ann.type === 'blur') {
      applyPixelateBlur(compositedCtx, compositedCanvas, ann);
    } else if (ann.type === 'rect') {
      compositedCtx.save();
      compositedCtx.strokeStyle = '#ef4444';
      compositedCtx.lineWidth = Math.max(3, Math.round(sourceCanvas.width / 380));
      compositedCtx.strokeRect(ann.x, ann.y, ann.w, ann.h);
      compositedCtx.restore();
    } else if (ann.type === 'arrow') {
      const lw = Math.max(3, Math.round(sourceCanvas.width / 380));
      drawArrow(compositedCtx, ann.x1, ann.y1, ann.x2, ann.y2, lw);
    } else if (ann.type === 'callout') {
      drawCallout(compositedCtx, ann.x, ann.y, ann.number, sourceCanvas.width);
    } else if (ann.type === 'text') {
      if (ann.id !== state.editingTextAnnotationId) {
        drawTextAnnotation(compositedCtx, ann, sourceCanvas.width);
      }
    }
  }

  cachedVersion = state.annotationsVersion;
  cachedWidth = sourceCanvas.width;
  cachedHeight = sourceCanvas.height;
  return compositedCanvas;
}

export function getHandlePositions(crop) {
  const x = crop.x * state.displayScale;
  const y = crop.y * state.displayScale;
  const w = crop.w * state.displayScale;
  const h = crop.h * state.displayScale;
  const mx = x + w / 2;
  const my = y + h / 2;
  return {
    nw: { x, y },
    n: { x: mx, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: my },
    se: { x: x + w, y: y + h },
    s: { x: mx, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: my },
  };
}

export function updateCanvasDisplaySize() {
  if (!sourceCanvas.width || !sourceCanvas.height) return;

  dom.canvasStage.classList.remove('zoom-100', 'zoom-width');

  if (state.zoomMode === '100') {
    dom.canvasStage.classList.add('zoom-100');
    state.displayScale = 1;
  } else if (state.zoomMode === 'width') {
    dom.canvasStage.classList.add('zoom-width');
    const maxW = Math.max(200, dom.canvasStage.clientWidth - 48);
    state.displayScale = Math.min(1, maxW / sourceCanvas.width);
  } else {
    const maxW = Math.max(200, dom.canvasStage.clientWidth - 40);
    const maxH = Math.max(200, dom.canvasStage.clientHeight - 40);
    state.displayScale = Math.min(
      1,
      maxW / sourceCanvas.width,
      maxH / sourceCanvas.height
    );
  }

  dom.editorCanvas.width = Math.max(1, Math.round(sourceCanvas.width * state.displayScale));
  dom.editorCanvas.height = Math.max(1, Math.round(sourceCanvas.height * state.displayScale));
}

export function render(preview = null) {
  if (!sourceCanvas.width) return;

  const base = getCompositedCanvas();
  const cw = dom.editorCanvas.width;
  const ch = dom.editorCanvas.height;
  const scale = state.displayScale;

  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(base, 0, 0, cw, ch);

  const previewCropRect = preview?.kind === 'crop' ? preview.rect : null;
  const hasCanvasCrops = state.crops.some((c) => c.kind !== 'image');
  if (hasCanvasCrops || previewCropRect) {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(0, 0, cw, ch);

    const drawClearBox = (rect) => {
      if (rect.w <= 0 || rect.h <= 0) return;
      const dx = rect.x * scale;
      const dy = rect.y * scale;
      const dw = rect.w * scale;
      const dh = rect.h * scale;
      ctx.drawImage(base, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
    };

    state.crops.forEach((crop) => {
      if (crop.kind !== 'image') drawClearBox(crop);
    });
    if (previewCropRect) drawClearBox(previewCropRect);
    ctx.restore();
  }

  state.crops.forEach((crop, idx) => {
    if (crop.kind === 'image') return;
    const isActive = idx === state.activeCropIndex;
    const dx = crop.x * scale;
    const dy = crop.y * scale;
    const dw = crop.w * scale;
    const dh = crop.h * scale;

    ctx.save();
    ctx.strokeStyle = isActive ? '#06b6d4' : '#818cf8';
    ctx.lineWidth = isActive ? 2.5 : 1.75;
    ctx.strokeRect(dx, dy, dw, dh);

    const label = `#${idx + 1} · ${crop.w}×${crop.h}`;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const textW = ctx.measureText(label).width;
    const badgeW = textW + 12;
    const badgeH = 20;
    const badgeY = dy >= badgeH + 4 ? dy - badgeH - 2 : dy + 4;
    const badgeX = Math.max(2, Math.min(cw - badgeW - 2, dx));

    ctx.fillStyle = isActive ? '#0891b2' : '#4f46e5';
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, badgeX + 6, badgeY + badgeH / 2);

    if (isActive) {
      const handles = getHandlePositions(crop);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0891b2';
      ctx.lineWidth = 1.5;
      for (const pos of Object.values(handles)) {
        ctx.beginPath();
        ctx.rect(pos.x - 4, pos.y - 4, 8, 8);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  });

  if (preview) {
    ctx.save();
    if (preview.kind === 'crop') {
      const r = preview.rect;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    } else if (preview.kind === 'blur') {
      const r = preview.rect;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
      ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    } else if (preview.kind === 'rect') {
      const r = preview.rect;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    } else if (preview.kind === 'arrow') {
      drawArrow(
        ctx,
        preview.x1 * scale,
        preview.y1 * scale,
        preview.x2 * scale,
        preview.y2 * scale,
        3
      );
    }
    ctx.restore();
  }
}

export function scheduleRender(preview = null) {
  pendingPreview = preview;
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    render(pendingPreview);
  });
}

export function getCropCanvas(crop, maxWidth = 0) {
  if (crop.kind === 'image' && crop.imageEl) {
    const scale = maxWidth > 0 && crop.w > maxWidth ? maxWidth / crop.w : 1;
    const outW = Math.max(1, Math.round(crop.w * scale));
    const outH = Math.max(1, Math.round(crop.h * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    c.getContext('2d').drawImage(crop.imageEl, 0, 0, crop.w, crop.h, 0, 0, outW, outH);
    return c;
  }

  const base = getCompositedCanvas();
  const scale = maxWidth > 0 && crop.w > maxWidth ? maxWidth / crop.w : 1;
  const outW = Math.max(1, Math.round(crop.w * scale));
  const outH = Math.max(1, Math.round(crop.h * scale));

  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  c.getContext('2d').drawImage(base, crop.x, crop.y, crop.w, crop.h, 0, 0, outW, outH);
  return c;
}

export function getExportCanvas(cropOrNull, maxWidth = 0) {
  if (cropOrNull) {
    return getCropCanvas(cropOrNull, maxWidth);
  }
  const base = getCompositedCanvas();
  if (maxWidth > 0 && base.width > maxWidth) {
    const scale = maxWidth / base.width;
    const outW = maxWidth;
    const outH = Math.max(1, Math.round(base.height * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    c.getContext('2d').drawImage(base, 0, 0, base.width, base.height, 0, 0, outW, outH);
    return c;
  }
  return base;
}

export function canvasToBlob(canvas, mimeType = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export image.'));
      },
      mimeType,
      quality
    );
  });
}

export function exportCanvasToDataUrl(canvas, format = 'png') {
  if (format === 'webp') {
    return canvas.toDataURL('image/webp', 0.9);
  }
  if (format === 'jpeg') {
    return canvas.toDataURL('image/jpeg', 0.9);
  }
  return canvas.toDataURL('image/png');
}
