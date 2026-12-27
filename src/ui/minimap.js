import { FLUID_N, GRID_N, HALF_WORLD, TILE_SIZE, TILES_N, WORLD_SIZE } from '../config.js';
import { TIMELAPSE_SIZE } from '../game/aar-recorder.js';
import { worldToGrid } from '../world/coordinates.js';
import { ROCK, SCREE, WETLAND } from '../world/terrain-types.js';
import { GROUND_TOOLS } from '../game/ground-route.js';

export function createMinimap(miniCanvas, { onNavigate }) {
  const miniCtx = miniCanvas.getContext('2d');
  const miniImg = miniCtx.createImageData(GRID_N, GRID_N);
  let captureCanvas;
  let captureCtx;

  function drawFireFrontArrows(stateData, crownData, windData) {
    if (!windData) return;
    const fScale = FLUID_N / GRID_N;
    miniCtx.strokeStyle = 'rgba(255, 224, 130, 0.85)';
    miniCtx.lineWidth = 1.2;
    for (let gz = 8; gz < GRID_N - 8; gz += 16) {
      for (let gx = 8; gx < GRID_N - 8; gx += 16) {
        let hot = false;
        for (let dz = -4; dz <= 4 && !hot; dz += 4) {
          for (let dx = -4; dx <= 4; dx += 4) {
            const o = ((gz + dz) * GRID_N + (gx + dx)) * 4;
            if (Math.max(stateData[o], crownData[o]) > 95) {
              hot = true;
              break;
            }
          }
        }
        if (!hot) continue;
        const fx = Math.min(FLUID_N - 1, Math.floor(gx * fScale));
        const fz = Math.min(FLUID_N - 1, Math.floor(gz * fScale));
        const wi = (fz * FLUID_N + fx) * 4;
        const wvx = (windData[wi] / 127.5 - 1.0) * 32;
        const wvz = (windData[wi + 1] / 127.5 - 1.0) * 32;
        const mag = Math.hypot(wvx, wvz);
        if (mag <= 1.2) continue;
        const ux = wvx / mag;
        const uz = wvz / mag;
        const ex = gx + ux * 7;
        const ez = gz + uz * 7;
        miniCtx.beginPath();
        miniCtx.moveTo(gx, gz);
        miniCtx.lineTo(ex, ez);
        miniCtx.lineTo(ex - ux * 2.5 - uz * 2, ez - uz * 2.5 + ux * 2);
        miniCtx.moveTo(ex, ez);
        miniCtx.lineTo(ex - ux * 2.5 + uz * 2, ez - uz * 2.5 - ux * 2);
        miniCtx.stroke();
      }
    }
  }

  function drawAirAndCameraOverlays(extras) {
    if (!extras) return;
    if (extras.camera) {
      const { x, z, yaw = 0, dist = 120 } = extras.camera;
      const { gx, gz } = worldToGrid(x, z);
      const half = Math.max(5, Math.min(22, dist * 0.085));
      miniCtx.strokeStyle = 'rgba(230, 238, 248, 0.55)';
      miniCtx.lineWidth = 1;
      miniCtx.strokeRect(gx - half, gz - half, half * 2, half * 2);
      const lx = Math.sin(yaw);
      const lz = Math.cos(yaw);
      miniCtx.beginPath();
      miniCtx.moveTo(gx, gz);
      miniCtx.lineTo(gx + lx * (half * 0.85), gz + lz * (half * 0.85));
      miniCtx.stroke();
    }

    if (extras.aircraft) {
      for (const plane of extras.aircraft) {
        const { gx, gz } = worldToGrid(plane.x, plane.z);
        if (gx < 0 || gx >= GRID_N || gz < 0 || gz >= GRID_N) continue;
        const len = Math.hypot(plane.dirX, plane.dirZ) || 1;
        const ux = plane.dirX / len;
        const uz = plane.dirZ / len;
        const px = -uz;
        const pz = ux;
        miniCtx.fillStyle = plane.type === 'water' ? '#38d9f5' : '#ff5a52';
        miniCtx.beginPath();
        miniCtx.moveTo(gx + ux * 5.2, gz + uz * 5.2);
        miniCtx.lineTo(gx - ux * 3.4 + px * 3.2, gz - uz * 3.4 + pz * 3.2);
        miniCtx.lineTo(gx - ux * 1.8, gz - uz * 1.8);
        miniCtx.lineTo(gx - ux * 3.4 - px * 3.2, gz - uz * 3.4 - pz * 3.2);
        miniCtx.closePath();
        miniCtx.fill();
      }
    }

    if (extras.helicopters) {
      for (const heli of extras.helicopters) {
        const { gx, gz } = worldToGrid(heli.x, heli.z);
        if (gx < 0 || gx >= GRID_N || gz < 0 || gz >= GRID_N) continue;
        miniCtx.strokeStyle = '#38f5b8';
        miniCtx.lineWidth = 1.4;
        miniCtx.beginPath();
        miniCtx.moveTo(gx - 3.5, gz - 3.5);
        miniCtx.lineTo(gx + 3.5, gz + 3.5);
        miniCtx.moveTo(gx + 3.5, gz - 3.5);
        miniCtx.lineTo(gx - 3.5, gz + 3.5);
        miniCtx.stroke();
        miniCtx.fillStyle = '#0a111a';
        miniCtx.fillRect(gx - 1, gz - 1, 2, 2);
      }
    }
  }

  function draw(worldData, { stateData, crownData, windData, tileMaskData }, buildingStates, viewMode, units, selectedUnitId = null, extras = null) {
    if (!worldData) return;
    const d = miniImg.data;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const o = i * 4;
      const temp = Math.max(stateData[o], crownData[o]);
      const ch = stateData[o + 1];
      const moist = stateData[o + 2];
      const ret = stateData[o + 3];
      const ember = crownData[o + 2];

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
        if (ember >= 28) {
          d[o] = 218; d[o + 1] = 92; d[o + 2] = 42; d[o + 3] = 255;
        } else {
          d[o] = 36; d[o + 1] = 34; d[o + 2] = 34; d[o + 3] = 255;
        }
      } else {
        const hShade = Math.min(45, worldData.heightMap[i] * 1.1) | 0;
        let r = 24 + hShade * 0.5;
        let g = 66 + hShade;
        let b = 32 + hShade * 0.4;
        if (moist > 92) {
          const t = Math.min(1, (moist - 92) / 110) * 0.55;
          r = r * (1 - t) + 34 * t;
          g = g * (1 - t) + 128 * t;
          b = b * (1 - t) + 168 * t;
        }
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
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

    drawFireFrontArrows(stateData, crownData, windData);

    for (const unit of units.values()) {
      const { gx, gz } = worldToGrid(unit.x, unit.z);
      if (unit.sprayTarget) {
        const target = worldToGrid(unit.sprayTarget.x, unit.sprayTarget.z);
        miniCtx.strokeStyle = 'rgba(123, 238, 255, 0.9)';
        miniCtx.lineWidth = 1.5;
        miniCtx.beginPath();
        miniCtx.moveTo(gx + 0.5, gz + 0.5);
        miniCtx.lineTo(target.gx + 0.5, target.gz + 0.5);
        miniCtx.stroke();
      }
      if (unit.id === selectedUnitId) {
        miniCtx.beginPath();
        miniCtx.arc(gx + 0.5, gz + 0.5, 4.5, 0, Math.PI * 2);
        miniCtx.strokeStyle = '#38d9f5';
        miniCtx.lineWidth = 1.5;
        miniCtx.stroke();
      }
      miniCtx.fillStyle = unit.status === 'cut-off' ? '#ff4040'
        : unit.status === 'no-water' ? '#ff5e3a'
        : (unit.status === 'refilling' || unit.status === 'defending') ? '#38d9f5'
        : `#${GROUND_TOOLS[unit.tool].color.toString(16)}`;
      miniCtx.fillRect(gx - 1, gz - 1, 3, 3);
    }

    drawAirAndCameraOverlays(extras);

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
      if (!b.destroyed && b.hp < 99.5) {
        miniCtx.fillStyle = 'rgba(10, 14, 20, 0.9)';
        miniCtx.fillRect(gx - 5, gz + 4, 10, 2);
        miniCtx.fillStyle = b.hp >= 65 ? '#38d39f' : b.hp >= 30 ? '#f5b938' : '#ff4757';
        miniCtx.fillRect(gx - 5, gz + 4, Math.max(1, Math.round(10 * Math.max(0, b.hp) / 100)), 2);
      }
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
