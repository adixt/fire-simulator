import { GRID_N, HALF_WORLD, TILE_SIZE, TILES_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';

export function createMinimap(miniCanvas, { onNavigate }) {
  const miniCtx = miniCanvas.getContext('2d');
  const miniImg = miniCtx.createImageData(GRID_N, GRID_N);

  function draw(worldData, { stateData, crownData, tileMaskData }, buildingStates, viewMode) {
    if (!worldData) return;
    const d = miniImg.data;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const o = i * 4;
      const temp = Math.max(stateData[o], crownData[o]);
      const ch = stateData[o + 1];
      const ret = stateData[o + 3];

      if (worldData.riverMask[i]) {
        d[o] = 28; d[o + 1] = 95; d[o + 2] = 155; d[o + 3] = 255;
      } else if (temp > 55) {
        d[o] = 255;
        d[o + 1] = Math.min(255, Math.max(30, (temp - 55) * 1.4)) | 0;
        d[o + 2] = temp > 190 ? 180 : 10;
        d[o + 3] = 255;
      } else if (ret > 50) {
        d[o] = 205; d[o + 1] = 48; d[o + 2] = 42; d[o + 3] = 255;
      } else if (worldData.roadMask[i]) {
        d[o] = 158; d[o + 1] = 132; d[o + 2] = 102; d[o + 3] = 255;
      } else if (ch > 65) {
        d[o] = 36; d[o + 1] = 34; d[o + 2] = 34; d[o + 3] = 255;
      } else {
        const hShade = Math.min(45, worldData.heightMap[i] * 1.1) | 0;
        d[o] = 24 + hShade * 0.5;
        d[o + 1] = 66 + hShade;
        d[o + 2] = 32 + hShade * 0.4;
        d[o + 3] = 255;
      }
    }
    miniCtx.putImageData(miniImg, 0, 0);

    if (viewMode === 'tiles') {
      miniCtx.strokeStyle = 'rgba(56, 217, 245, 0.75)';
      miniCtx.lineWidth = 1;
      for (let tz = 0; tz < TILES_N; tz++) {
        for (let tx = 0; tx < TILES_N; tx++) {
          if (tileMaskData[tz * TILES_N + tx] > 0) {
            miniCtx.strokeRect(tx * TILE_SIZE, tz * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          }
        }
      }
    }

    for (const b of buildingStates) {
      const { gx, gz } = worldToGrid(b.x, b.z);
      if (b.threatened) {
        const pulse = (Math.sin(performance.now() * 0.007) + 1) / 2;
        miniCtx.beginPath();
        miniCtx.arc(gx + 0.5, gz + 0.5, 5 + pulse * 2.5, 0, Math.PI * 2);
        miniCtx.strokeStyle = `rgba(255, 188, 70, ${0.5 + pulse * 0.5})`;
        miniCtx.lineWidth = 1.5;
        miniCtx.stroke();
      }
      miniCtx.fillStyle = b.destroyed ? '#ff3b3b' : b.threatened ? '#ffbc46' : '#38f59d';
      miniCtx.fillRect(gx - 2, gz - 2, 5, 5);
    }
  }

  miniCanvas.addEventListener('pointerdown', (e) => {
    const rect = miniCanvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const nz = (e.clientY - rect.top) / rect.height;
    const wx = -HALF_WORLD + nx * WORLD_SIZE;
    const wz = -HALF_WORLD + nz * WORLD_SIZE;
    onNavigate(wx, wz);
  });

  return { draw };
}
