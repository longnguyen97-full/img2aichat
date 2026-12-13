import { MAX_SLICES, pushHistory, showToast, state } from './state.js';
import { loadImage } from './stitcher.js';

export function isExternalImageItem(item) {
  return Boolean(item && item.kind === 'image');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function createExternalImageItem(file) {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);
  return {
    id: state.nextCropId++,
    kind: 'image',
    w: img.naturalWidth,
    h: img.naturalHeight,
    dataUrl,
    imageEl: img,
    name: file.name || 'image',
  };
}

export async function addExternalImageFiles(files, { render, renderSidebar }) {
  const imageFiles = Array.from(files || []).filter(
    (f) => f && typeof f.type === 'string' && f.type.startsWith('image/')
  );
  if (imageFiles.length === 0) {
    showToast('Drop one or more image files (PNG, JPG, WebP).');
    return 0;
  }

  const remaining = MAX_SLICES - state.crops.length;
  if (remaining <= 0) {
    showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
    return 0;
  }

  const created = [];
  let skippedByLimit = 0;
  for (const file of imageFiles) {
    if (created.length >= remaining) {
      skippedByLimit += 1;
      continue;
    }
    try {
      created.push(await createExternalImageItem(file));
    } catch {
      // Skip unreadable image file
    }
  }

  if (created.length === 0) {
    showToast('Failed to load dropped image(s).');
    return 0;
  }

  pushHistory();
  state.crops.push(...created);
  state.activeCropIndex = state.crops.length - 1;
  state.forceCreateCrop = false;
  state.filmstripMinimized = false;
  render();
  renderSidebar();
  if (skippedByLimit > 0) {
    showToast(
      `Added ${created.length} external image${created.length > 1 ? 's' : ''} (max ${MAX_SLICES} slices reached)`
    );
  } else {
    showToast(`Added ${created.length} external image${created.length > 1 ? 's' : ''} to Slices`);
  }
  return created.length;
}
