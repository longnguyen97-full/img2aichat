import { dom, pushHistory, sourceCanvas, state } from './state.js';
import { getTextAnnotationBounds, render } from './canvas-renderer.js';

let activeTextSession = null;

/**
 * Find the topmost text annotation at the given native canvas coordinates.
 */
export function hitTestTextAnnotation(nativeX, nativeY) {
  for (let i = state.annotations.length - 1; i >= 0; i--) {
    const ann = state.annotations[i];
    if (ann.type !== 'text' || ann.id === state.editingTextAnnotationId) continue;
    const bounds = getTextAnnotationBounds(ann, sourceCanvas.width);
    if (!bounds) continue;
    if (
      nativeX >= bounds.x &&
      nativeX <= bounds.x + bounds.w &&
      nativeY >= bounds.y &&
      nativeY <= bounds.y + bounds.h
    ) {
      return { annotation: ann, bounds };
    }
  }
  return null;
}

/**
 * Clamp a text annotation's top-left position within the source canvas bounds.
 */
export function clampTextAnnotationPosition(x, y, bounds) {
  const maxX = Math.max(0, sourceCanvas.width - bounds.w);
  const maxY = Math.max(0, sourceCanvas.height - bounds.h);
  return {
    x: Math.max(0, Math.min(maxX, Math.round(x))),
    y: Math.max(0, Math.min(maxY, Math.round(y))),
  };
}

/**
 * Open an inline text input on the canvas to create or edit a text annotation.
 */
export function openInlineTextInput({ pt, existingAnnotation = null, onSidebarUpdate }) {
  if (activeTextSession) {
    activeTextSession.commit();
  }

  const isEditing = Boolean(existingAnnotation);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'canvas-text-input';
  input.placeholder = 'Type label...';

  const maxLeft = Math.max(4, dom.editorCanvas.width - 140);
  const maxTop = Math.max(4, dom.editorCanvas.height - 32);
  const rawLeft = isEditing ? existingAnnotation.x * state.displayScale : pt.displayX;
  const rawTop = isEditing ? existingAnnotation.y * state.displayScale : pt.displayY;
  input.style.left = `${Math.min(maxLeft, Math.max(4, Math.round(rawLeft)))}px`;
  input.style.top = `${Math.min(maxTop, Math.max(4, Math.round(rawTop)))}px`;

  if (isEditing) {
    input.value = existingAnnotation.text || '';
    state.editingTextAnnotationId = existingAnnotation.id;
    state.annotationsVersion += 1;
    render();
  }

  let settled = false;
  const cleanup = () => {
    input.removeEventListener('blur', commit);
    if (activeTextSession?.input === input) {
      activeTextSession = null;
    }
    if (input.isConnected) {
      input.remove();
    }
  };

  const commit = () => {
    if (settled) return;
    settled = true;
    const text = input.value.trim();
    cleanup();

    if (isEditing) {
      state.editingTextAnnotationId = null;
      const liveIdx = state.annotations.findIndex((ann) => ann.id === existingAnnotation.id);
      if (liveIdx === -1) {
        state.annotationsVersion += 1;
        render();
        return;
      }
      const liveAnn = state.annotations[liveIdx];
      if (!text) {
        pushHistory();
        state.annotations.splice(liveIdx, 1);
        state.annotationsVersion += 1;
        render();
        onSidebarUpdate();
        return;
      }
      if (text !== liveAnn.text) {
        pushHistory();
        liveAnn.text = text;
        state.annotationsVersion += 1;
        render();
        onSidebarUpdate();
        return;
      }
      state.annotationsVersion += 1;
      render();
      return;
    }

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
    cleanup();
    if (isEditing) {
      state.editingTextAnnotationId = null;
      state.annotationsVersion += 1;
      render();
    }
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

  activeTextSession = { input, commit };
  dom.canvasWrapper.appendChild(input);
  requestAnimationFrame(() => {
    input.focus();
    if (isEditing) {
      input.select();
    }
  });
}
