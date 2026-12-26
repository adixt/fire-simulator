import { GRID_N, HALF_WORLD, TILE_SIZE, TILES_N, WORLD_SIZE } from '../config.js';
import { TIMELAPSE_SIZE } from '../game/aar-recorder.js';
import { worldToGrid } from '../world/coordinates.js';
import { ROCK, SCREE, WETLAND } from '../world/terrain-types.js';
import { GROUND_TOOLS } from '../game/ground-route.js';

export function createMinimap(miniCanvas, { onNavigate }) {
  const miniCtx = miniCanvas.getContext('2d');
  const miniImg = miniCtx.createImageData(GRID_N, GRID_N);
  let captureCanvas;
  let captureCtx;

  function draw(worldData, { stateData, crownData, tileMaskData }, buildingStates, viewMode, units) {
    if (!worldData) return;
    const d = miniImg.data;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const o = i * 4;
      const temp = Math.max(stateData[o], crownData[o]);
      const ch = stateData[o + 1];
      const ret = stateData[o + 3];

      if (worldData.bridgeMask?.[i]) {
        d[o] = 212; d[o + 1] = 178; d[o + 2] = 122; d[o + 3] = 255;
      } else if (worldData.riverMask[i]) {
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
      } else if (worldData.terrainMask[i] === ROCK) {
        d[o] = 145; d[o + 1] = 152; d[o + 2] = 170; d[o + 3] = 255;
      } else if (worldData.terrainMask[i] === SCREE) {
        d[o] = 165; d[o + 1] = 105; d[o + 2] = 74; d[o + 3] = 255;
      } else if (worldData.terrainMask[i] === WETLAND) {
        d[o] = 41; d[o + 1] = 119; d[o + 2] = 105; d[o + 3] = 255;
      } else if (ch >= 52 && ch <= 112 && crownData[o + 1] < 10 && crownData[o + 3] < 10 && stateData[o] < 22) {
        d[o] = 184; d[o + 1] = 138; d[o + 2] = 82; d[o + 3] = 255;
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

    for (const unit of units.values()) {
      const { gx, gz } = worldToGrid(unit.x, unit.z);
      miniCtx.fillStyle = unit.status === 'cut-off' ? '#ff4040'
        : (unit.status === 'refilling' || unit.status === 'defending') ? '#38d9f5'
        : `#${GROUND_TOOLS[unit.tool].color.toString(16)}`;
      miniCtx.fillRect(gx - 1, gz - 1, 3, 3);
    }

    const pulse = (Math.sin(performance.now() * 0.007) + 1) / 2;
    for (const b of buildingStates) {
      const { gx, gz } = worldToGrid(b.x, b.z);
      if (b.threatened) {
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

  function captureFrame() {
    if (!captureCanvas) {
      captureCanvas = document.createElement('canvas');
      captureCanvas.width = TIMELAPSE_SIZE;
      captureCanvas.height = TIMELAPSE_SIZE;
      captureCtx = captureCanvas.getContext('2d');
    }
    captureCtx.drawImage(miniCanvas, 0, 0, TIMELAPSE_SIZE, TIMELAPSE_SIZE);
    const data = captureCtx.getImageData(0, 0, TIMELAPSE_SIZE, TIMELAPSE_SIZE).data;
    return { width: TIMELAPSE_SIZE, height: TIMELAPSE_SIZE, data: new Uint8ClampedArray(data) };
  }

  return { draw, captureFrame };
}
