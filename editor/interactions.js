import {
  HANDLE_RADIUS,
  MAX_SLICES,
  MIN_CREATE_SIZE,
  MIN_CROP_SIZE,
  clampRect,
  dom,
  pushHistory,
  showToast,
  sourceCanvas,
  state,
} from './state.js';
import { getHandlePositions, render, scheduleRender } from './canvas-renderer.js';

const HANDLE_CURSORS = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

let dragState = null;
let activeTextInput = null;

function getNextCalloutNumber() {
  return (
    state.annotations.reduce(
      (max, ann) => (ann.type === 'callout' ? Math.max(max, Number(ann.number) || 0) : max),
      0
    ) + 1
  );
}

function openInlineTextInput(pt, onSidebarUpdate) {
  if (activeTextInput) {
    activeTextInput.remove();
    activeTextInput = null;
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'canvas-text-input';
  input.placeholder = 'Type label...';
  const maxLeft = Math.max(4, dom.editorCanvas.width - 140);
  const maxTop = Math.max(4, dom.editorCanvas.height - 32);
  input.style.left = `${Math.min(maxLeft, Math.max(4, Math.round(pt.displayX)))}px`;
  input.style.top = `${Math.min(maxTop, Math.max(4, Math.round(pt.displayY)))}px`;

  let settled = false;
  const commit = () => {
    if (settled) return;
    settled = true;
    const text = input.value.trim();
    if (activeTextInput === input) {
      activeTextInput = null;
    }
    input.remove();
    if (!text) return;

    pushHistory();
    state.annotations.push({
      id: state.nextAnnotationId++,
      type: 'text',
      x: Math.round(pt.nativeX),
      y: Math.round(pt.nativeY),
      text,
    });
    state.annotationsVersion += 1;
    render();
    onSidebarUpdate();
  };

  const cancel = () => {
    if (settled) return;
    settled = true;
    if (activeTextInput === input) {
      activeTextInput = null;
    }
    input.remove();
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  input.addEventListener('blur', commit);

  activeTextInput = input;
  dom.canvasWrapper.appendChild(input);
  requestAnimationFrame(() => input.focus());
}

function getPointerCoords(e) {
  const rect = dom.editorCanvas.getBoundingClientRect();
  const displayX = e.clientX - rect.left;
  const displayY = e.clientY - rect.top;
  const scaleX = sourceCanvas.width / rect.width;
  const scaleY = sourceCanvas.height / rect.height;
  return {
    displayX,
    displayY,
    nativeX: Math.max(0, Math.min(sourceCanvas.width, displayX * scaleX)),
    nativeY: Math.max(0, Math.min(sourceCanvas.height, displayY * scaleY)),
  };
}

function hitTestHandle(displayX, displayY, crop) {
  const handles = getHandlePositions(crop);
  for (const [name, pos] of Object.entries(handles)) {
    if (
      Math.abs(displayX - pos.x) <= HANDLE_RADIUS &&
      Math.abs(displayY - pos.y) <= HANDLE_RADIUS
    ) {
      return name;
    }
  }
  return null;
}

function hitTestCrop(nativeX, nativeY) {
  for (let i = state.crops.length - 1; i >= 0; i--) {
    const c = state.crops[i];
    if (c.kind === 'image') continue;
    if (nativeX >= c.x && nativeX <= c.x + c.w && nativeY >= c.y && nativeY <= c.y + c.h) {
      return i;
    }
  }
  return -1;
}

function updateHoverCursor(pt, altKey = false) {
  if (state.activeTool === 'text') {
    dom.editorCanvas.style.cursor = 'text';
    return;
  }
  if (state.activeTool === 'callout') {
    dom.editorCanvas.style.cursor = 'pointer';
    return;
  }
  if (state.activeTool !== 'crop' || state.forceCreateCrop || altKey) {
    dom.editorCanvas.style.cursor = 'crosshair';
    return;
  }

  const activeItem = state.activeCropIndex >= 0 ? state.crops[state.activeCropIndex] : null;
  if (activeItem && activeItem.kind !== 'image') {
    const handle = hitTestHandle(pt.displayX, pt.displayY, activeItem);
    if (handle) {
      dom.editorCanvas.style.cursor = HANDLE_CURSORS[handle] || 'pointer';
      return;
    }
  }

  if (hitTestCrop(pt.nativeX, pt.nativeY) >= 0) {
    dom.editorCanvas.style.cursor = 'move';
    return;
  }

  dom.editorCanvas.style.cursor = 'crosshair';
}

export function initInteractions({ onSidebarUpdate, onActiveSliceChange }) {
  dom.editorCanvas.addEventListener('mousedown', (e) => {
    if (!sourceCanvas.width || e.button !== 0) return;
    const pt = getPointerCoords(e);

    if (state.activeTool === 'callout') {
      pushHistory();
      state.annotations.push({
        id: state.nextAnnotationId++,
        type: 'callout',
        x: Math.round(pt.nativeX),
        y: Math.round(pt.nativeY),
        number: getNextCalloutNumber(),
      });
      state.annotationsVersion += 1;
      render();
      onSidebarUpdate();
      return;
    }

    if (state.activeTool === 'text') {
      openInlineTextInput(pt, onSidebarUpdate);
      return;
    }

    if (state.activeTool !== 'crop') {
      if (state.crops.length >= MAX_SLICES) {
      state.forceCreateCrop = false;
      showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
      onSidebarUpdate();
      return;
    }

    dragState = {
        mode: 'annotate',
        tool: state.activeTool,
        startNativeX: pt.nativeX,
        startNativeY: pt.nativeY,
        endNativeX: pt.nativeX,
        endNativeY: pt.nativeY,
      };
      return;
    }

    const shouldForceCreate = state.forceCreateCrop || e.altKey;
    if (!shouldForceCreate) {
      const activeItem = state.activeCropIndex >= 0 ? state.crops[state.activeCropIndex] : null;
      if (activeItem && activeItem.kind !== 'image') {
        const handle = hitTestHandle(pt.displayX, pt.displayY, activeItem);
        if (handle) {
          if (state.crops.length >= MAX_SLICES) {
      state.forceCreateCrop = false;
      showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
      onSidebarUpdate();
      return;
    }

    dragState = {
            mode: 'resize',
            handle,
            index: state.activeCropIndex,
            startNativeX: pt.nativeX,
            startNativeY: pt.nativeY,
            orig: { ...activeItem },
            historySaved: false,
          };
          return;
        }
      }

      const hitIdx = hitTestCrop(pt.nativeX, pt.nativeY);
      if (hitIdx >= 0) {
        state.activeCropIndex = hitIdx;
        if (state.crops.length >= MAX_SLICES) {
      state.forceCreateCrop = false;
      showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
      onSidebarUpdate();
      return;
    }

    dragState = {
          mode: 'move',
          index: hitIdx,
          startNativeX: pt.nativeX,
          startNativeY: pt.nativeY,
          orig: { ...state.crops[hitIdx] },
          historySaved: false,
        };
        render();
        onActiveSliceChange();
        return;
      }
    }

    if (state.crops.length >= MAX_SLICES) {
      state.forceCreateCrop = false;
      showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
      onSidebarUpdate();
      return;
    }

    dragState = {
      mode: 'create',
      startNativeX: pt.nativeX,
      startNativeY: pt.nativeY,
      currentRect: { x: pt.nativeX, y: pt.nativeY, w: 0, h: 0 },
    };
  });

  window.addEventListener('mousemove', (e) => {
    if (!sourceCanvas.width) return;
    const pt = getPointerCoords(e);

    if (!dragState) {
      if (e.target === dom.editorCanvas) {
        updateHoverCursor(pt, e.altKey);
      }
      return;
    }

    const dx = pt.nativeX - dragState.startNativeX;
    const dy = pt.nativeY - dragState.startNativeY;

    if (dragState.mode === 'annotate') {
      dragState.endNativeX = pt.nativeX;
      dragState.endNativeY = pt.nativeY;
      if (dragState.tool === 'arrow') {
        scheduleRender({
          kind: 'arrow',
          x1: Math.round(dragState.startNativeX),
          y1: Math.round(dragState.startNativeY),
          x2: Math.round(pt.nativeX),
          y2: Math.round(pt.nativeY),
        });
      } else {
        scheduleRender({
          kind: dragState.tool,
          rect: {
            x: Math.round(Math.min(dragState.startNativeX, pt.nativeX)),
            y: Math.round(Math.min(dragState.startNativeY, pt.nativeY)),
            w: Math.round(Math.abs(dx)),
            h: Math.round(Math.abs(dy)),
          },
        });
      }
      return;
    }

    if (dragState.mode === 'create') {
      dragState.currentRect = {
        x: Math.round(Math.min(dragState.startNativeX, pt.nativeX)),
        y: Math.round(Math.min(dragState.startNativeY, pt.nativeY)),
        w: Math.round(Math.abs(dx)),
        h: Math.round(Math.abs(dy)),
      };
      scheduleRender({ kind: 'crop', rect: dragState.currentRect });
      return;
    }

    if (!dragState.historySaved && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) {
      pushHistory();
      dragState.historySaved = true;
    }

    if (dragState.mode === 'move') {
      const orig = dragState.orig;
      const nx = Math.max(0, Math.min(sourceCanvas.width - orig.w, Math.round(orig.x + dx)));
      const ny = Math.max(0, Math.min(sourceCanvas.height - orig.h, Math.round(orig.y + dy)));
      state.crops[dragState.index] = { ...orig, x: nx, y: ny };
      scheduleRender();
      return;
    }

    if (dragState.mode === 'resize') {
      const o = dragState.orig;
      let left = o.x;
      let top = o.y;
      let right = o.x + o.w;
      let bottom = o.y + o.h;
      const h = dragState.handle;

      if (h.includes('w')) left = Math.min(right - MIN_CROP_SIZE, Math.max(0, Math.round(o.x + dx)));
      if (h.includes('e')) right = Math.max(left + MIN_CROP_SIZE, Math.min(sourceCanvas.width, Math.round(o.x + o.w + dx)));
      if (h.includes('n')) top = Math.min(bottom - MIN_CROP_SIZE, Math.max(0, Math.round(o.y + dy)));
      if (h.includes('s')) bottom = Math.max(top + MIN_CROP_SIZE, Math.min(sourceCanvas.height, Math.round(o.y + o.h + dy)));

      state.crops[dragState.index] = {
        ...o,
        x: left,
        y: top,
        w: right - left,
        h: bottom - top,
      };
      scheduleRender();
    }
  });

  window.addEventListener('mouseup', () => {
    if (!dragState) return;
    const current = dragState;
    dragState = null;

    if (current.mode === 'annotate') {
      const dx = current.endNativeX - current.startNativeX;
      const dy = current.endNativeY - current.startNativeY;
      if (current.tool === 'arrow') {
        if (Math.hypot(dx, dy) >= MIN_CREATE_SIZE) {
          pushHistory();
          state.annotations.push({
            id: state.nextAnnotationId++,
            type: 'arrow',
            x1: Math.round(current.startNativeX),
            y1: Math.round(current.startNativeY),
            x2: Math.round(current.endNativeX),
            y2: Math.round(current.endNativeY),
          });
          state.annotationsVersion += 1;
          onSidebarUpdate();
        }
      } else {
        const w = Math.round(Math.abs(dx));
        const h = Math.round(Math.abs(dy));
        if (w >= MIN_CREATE_SIZE && h >= MIN_CREATE_SIZE) {
          pushHistory();
          state.annotations.push({
            id: state.nextAnnotationId++,
            type: current.tool,
            x: Math.round(Math.min(current.startNativeX, current.endNativeX)),
            y: Math.round(Math.min(current.startNativeY, current.endNativeY)),
            w,
            h,
          });
          state.annotationsVersion += 1;
          onSidebarUpdate();
        }
      }
      render();
      return;
    }

    if (current.mode === 'create') {
      state.forceCreateCrop = false;
      const r = current.currentRect;
      if (r.w >= MIN_CREATE_SIZE && r.h >= MIN_CREATE_SIZE) {
        if (state.crops.length >= MAX_SLICES) {
          showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
        } else {
          pushHistory();
          state.crops.push(clampRect({ id: state.nextCropId++, kind: 'crop', ...r }));
          state.activeCropIndex = state.crops.length - 1;
        }
      }
      render();
      onSidebarUpdate();
      return;
    }

    render();
    if (current.historySaved) {
      onSidebarUpdate();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.forceCreateCrop) {
      state.forceCreateCrop = false;
      dom.editorCanvas.style.cursor = 'crosshair';
      onSidebarUpdate();
    }
  });
}
