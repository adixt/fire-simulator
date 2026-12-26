import { GRID_N } from '../config.js';
import { heightMapFromImageData } from '../world/heightmap-import.js';

async function decodeImageFile(file) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = GRID_N;
    canvas.height = GRID_N;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, GRID_N, GRID_N);
    bitmap.close?.();
    return ctx.getImageData(0, 0, GRID_N, GRID_N);
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Nie udało się odczytać pliku obrazu.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = GRID_N;
    canvas.height = GRID_N;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, GRID_N, GRID_N);
    return ctx.getImageData(0, 0, GRID_N, GRID_N);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function bindDemDrop({ overlay, input, onImport, onError }) {
  let depth = 0;

  async function importFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      onError('Przeciągnij plik obrazu PNG (mapa wysokości DEM).');
      return;
    }
    try {
      const imageData = await decodeImageFile(file);
      const dem = heightMapFromImageData(imageData.data, imageData.width, imageData.height);
      onImport({ ...dem, name: file.name });
    } catch {
      onError('Nie udało się wczytać mapy wysokości z wybranego pliku.');
    }
  }

  const showOverlay = () => overlay?.classList.remove('hidden');
  const hideOverlay = () => {
    depth = 0;
    overlay?.classList.add('hidden');
  };

  window.addEventListener('dragenter', event => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    depth++;
    showOverlay();
  });
  window.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', event => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) hideOverlay();
  });
  window.addEventListener('drop', event => {
    if (!event.dataTransfer?.files?.length) {
      hideOverlay();
      return;
    }
    event.preventDefault();
    const [file] = event.dataTransfer.files;
    hideOverlay();
    void importFile(file);
  });

  if (input) {
    input.addEventListener('change', () => {
      const [file] = input.files ?? [];
      input.value = '';
      void importFile(file);
    });
  }

  return { importFile };
}
