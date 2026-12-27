import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { GRID_N, HALF_WORLD, WORLD_SIZE } from '../../src/config.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { worldToGrid } from '../../src/world/coordinates.js';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function createGrayscalePng(width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const raw = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width)] = 0;
    for (let x = 0; x < width; x++) {
      raw[y * (1 + width) + 1 + x] = x < 2 ? 0 : Math.round((x / (width - 1)) * 255);
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

test('the Pages artifact runs the simulator, air drops and alerts from the project URL', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) {
      errors.push(message.text());
    }
  });
  const toast = page.locator('#toast');

  await test.step('load static assets and use the HUD', async () => {
    const worker = await request.get('./src/simulation/physics-worker.js');
    expect(worker.ok()).toBe(true);
    expect(worker.headers()['content-type']).toContain('text/javascript');
    expect((await request.get('./package.json')).status()).toBe(404);
    await page.goto('./');
    await expect(toast).toContainText('Laboratorium Fizyczne');
    await page.locator('#sel-quality').selectOption('low');
    await expect(page.locator('#stat-worker')).not.toHaveText('0.0 ms');
    const dayCycleToggle = page.locator('#chk-day-cycle');
    await expect(dayCycleToggle).not.toBeChecked();
    await expect(page.locator('#day-phase')).toHaveText('Stały dzień');
    await expect(page.locator('#day-clock')).toHaveText('10:00');
    await dayCycleToggle.check();
    await expect(page.locator('#day-phase')).toHaveText('Dzień');
    await expect(page.locator('#day-clock')).not.toHaveText('08:00');
    await dayCycleToggle.uncheck();
    await expect(page.locator('#day-phase')).toHaveText('Stały dzień');
    await expect(page.locator('#day-clock')).toHaveText('10:00');

    await page.getByRole('button', { name: 'Termo FLIR' }).click();
    await expect(page.locator('#flir-legend')).toBeVisible();
    await expect(page.locator('#flir-ticks')).toContainText('≥1000');
    await expect(page.locator('#stat-hotspots')).toHaveText('0');
    await page.getByRole('button', { name: '3D Real' }).click();
    await expect(page.locator('#flir-legend')).toBeHidden();

    await page.locator('#sl-volume').evaluate(input => {
      input.value = '35';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(page.locator('#val-volume')).toHaveText('35%');
    const audio = page.getByRole('button', { name: 'Dźwięk' });
    await audio.click();
    await expect(audio).toHaveAttribute('aria-pressed', 'true');
    await audio.click();
    await expect(audio).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('dispatch a bulldozer on a drawn land route', async () => {
    const map = page.locator('#minimap-canvas');
    const { width, height } = await map.boundingBox();
    await map.click({ position: { x: width * (HALF_WORLD + 70) / WORLD_SIZE, y: height * (HALF_WORLD - 50) / WORLD_SIZE } });
    await page.locator('[data-tool="firebreak"]').click();
    await page.mouse.move(380, 290);
    await page.mouse.down();
    await expect(toast).not.toContainText('przyjął trasę');
    await page.mouse.move(402, 295, { steps: 4 });
    await page.mouse.up();
    await expect(toast).toContainText('przyjął trasę');
    await expect(page.locator('#fleet-list')).toBeVisible();
    await expect(page.locator('#unit-firebreak')).toHaveText('2/3 wolne');
    await page.locator('[data-unit-focus="1"]').first().click();
    await expect(page.locator('.fleet-row.selected')).toHaveCount(1);
    const speed = page.locator('#btn-speed');
    await speed.click();
    await speed.click();
    await expect(page.locator('#unit-firebreak')).toHaveText('3/3 wolne', { timeout: 25_000 });
    await page.locator('[data-unit-action="1"]').first().click();
    await expect(page.locator('#fleet-list')).toBeHidden();
    await speed.click();
    await page.locator('#btn-reset').click();
  });

  await test.step('fly a drawn water route, retardant sortie and helicopter drop', async () => {
    await expect(page.locator('#unit-canadair')).toHaveText('2/2 gotowe');
    await expect(page.locator('#unit-retardant')).toHaveText('2/2 gotowe');
    await expect(page.locator('#unit-heli')).toHaveText('2/2 gotowe');
    await page.locator('[data-tool="water"]').click();
    await page.mouse.move(350, 365);
    await page.mouse.down();
    await expect(toast).not.toContainText('kursie zrzutu');
    await page.mouse.move(470, 360, { steps: 3 });
    await page.mouse.up();
    await expect(toast).toContainText('kursie zrzutu wody');
    await expect(page.locator('#unit-canadair')).toContainText('1/2');

    await page.locator('[data-tool="retardant"]').click();
    await page.mouse.click(405, 375);
    await expect(toast).toContainText('kursie zrzutu retardantu');
    await expect(page.locator('#unit-retardant')).toContainText('1/2');

    await page.locator('[data-tool="heli"]').click();
    await page.mouse.click(380, 320);
    await expect(toast).toContainText('Bambi Bucket');
    await expect(page.locator('#unit-heli')).toContainText('1/2');

    const speed = page.locator('#btn-speed');
    await speed.click();
    await speed.click();
    await expect(page.locator('#unit-canadair')).toHaveText('2/2 gotowe', { timeout: 25_000 });
    await speed.click();
  });

  await test.step('switch campaigns and see a nearby strike trigger an alarm on the minimap', async () => {
    const campaignHud = {
      canyon: ['Gotowy', '2/2 gotowe', '1/1 gotowy', '2/2 wolne', '2/2 wolne'],
      storm: ['2/2 gotowe', '1/1 gotowy', '1/1 gotowy', '2/2 wolne', '3/3 wolne'],
      village: ['Gotowy', '1/1 gotowy', '1/1 gotowy', '2/2 wolne', '3/3 wolne']
    };
    for (const [id, survivors] of [['canyon', '3/3'], ['storm', '2/2'], ['village', '6/6']]) {
      await page.getByRole('button', { name: 'MISJE', exact: true }).click();
      await page.locator(`[data-mission="${id}"] button`).click();
      await expect(page.locator('#stat-buildings')).toHaveText(survivors);
      const [canadair, retardant, heli, dozer, truck] = campaignHud[id];
      await expect(page.locator('#unit-canadair')).toHaveText(canadair);
      await expect(page.locator('#unit-retardant')).toHaveText(retardant);
      await expect(page.locator('#unit-heli')).toHaveText(heli);
      await expect(page.locator('#unit-firebreak')).toHaveText(dozer);
      await expect(page.locator('#unit-truck')).toHaveText(truck);
      if (id === 'storm') {
        await expect(page.locator('#day-phase')).toHaveText('Stały dzień');
        await expect(page.locator('#current-rh')).toHaveText('18%');
        await expect(page.locator('#stat-wind')).toHaveText('26 km/h → SE');
        const dayCycleToggle = page.locator('#chk-day-cycle');
        await dayCycleToggle.check();
        await expect(page.locator('#day-phase')).toHaveText('Noc');
        await expect(page.locator('#current-rh')).toHaveText('38%');
        await expect(page.locator('#stat-wind')).toHaveText('15 km/h → SE');
        await expect(page.locator('#val-wind-speed')).toHaveText('26 km/h');
        await dayCycleToggle.uncheck();
      }
    }

    const { x, z } = MISSIONS.village.buildings[0];
    const { gx, gz } = worldToGrid(x, z);
    const margin = 24;
    const span = GRID_N - margin * 2;
    const values = [(gx - 6 - margin + 0.25) / span, (gz - margin + 0.25) / span];
    await page.locator('#btn-lightning').evaluate((button, randomValues) => {
      const random = Math.random;
      Math.random = () => randomValues.shift() ?? random();
      try {
        button.click();
      } finally {
        Math.random = random;
      }
    }, values);

    const marker = () => page.locator('#minimap-canvas').evaluate((canvas, { gx, gz }) => {
      return [...canvas.getContext('2d').getImageData(gx, gz, 1, 1).data];
    }, { gx, gz });
    await expect.poll(marker).toEqual([255, 188, 70, 255]);
    await expect(toast).toContainText('Ogień zbliża się');

    await page.locator('#btn-pause').click();
    await expect(page.locator('#btn-pause')).toHaveText('▶');
    await page.locator('#btn-reset').click();
    await expect(page.locator('#stat-time')).toHaveText('00:00');
    await expect(page.locator('#day-clock')).toHaveText('10:00');
    await expect.poll(marker).toEqual([56, 245, 157, 255]);
  });

  expect(errors).toEqual([]);
});

test('Phase 4 supports URL scenario sharing, PNG DEM import and After-Action Review', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) {
      errors.push(message.text());
    }
  });
  const toast = page.locator('#toast');

  await test.step('load scenario parameters from URL and share link', async () => {
    await page.goto('./?mission=sandbox&seed=4812&wind=24&rh=18');
    await expect(toast).toContainText('Laboratorium Fizyczne');
    await page.locator('#sel-quality').selectOption('low');
    await expect(page.locator('#val-wind-speed')).toHaveText('24 km/h');
    await expect(page.locator('#val-rh')).toHaveText('18%');
    await page.locator('#btn-share').click();
    await expect(page).toHaveURL(/seed=4812/);
    await expect(page).toHaveURL(/wind=24/);
    await expect(page).toHaveURL(/rh=18/);
  });

  await test.step('import a grayscale PNG heightmap (DEM)', async () => {
    await page.locator('#input-dem').setInputFiles({
      name: 'ridge-dem.png',
      mimeType: 'image/png',
      buffer: createGrayscalePng(16, 16)
    });
    await expect(toast).toContainText('Mapa DEM: ridge-dem');
    await expect(page.locator('#mission-badge')).toHaveText('DEM PNG');
    await expect(page.locator('#stat-worker')).not.toHaveText('0.0 ms');
  });

  await test.step('open After-Action Review chart and timelapse', async () => {
    await page.locator('#btn-lightning').click();
    await expect(page.locator('#stat-tiles')).not.toHaveText('0 / 196');
    await page.locator('#btn-aar').click();
    await expect(page.locator('#summary-modal')).toBeVisible();
    await expect(page.locator('#aar-chart')).toBeVisible();
    await expect(page.locator('#aar-timelapse')).toBeVisible();
    await expect(page.locator('#sum-spread')).toContainText('ha/min');
    const speedBtn = page.locator('#btn-aar-speed');
    await expect(speedBtn).toHaveText('8x');
    await speedBtn.click();
    await expect(speedBtn).toHaveText('16x');
    await page.locator('#btn-sum-continue').click();
    await expect(page.locator('#summary-modal')).toBeHidden();
  });

  expect(errors).toEqual([]);
});

test('Sandbox firefighting workflow ignites a wildfire, dispatches truck and helicopter, and extinguishes it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) {
      errors.push(message.text());
    }
  });
  const toast = page.locator('#toast');

  await page.goto('./?mission=sandbox&seed=1337&wind=14&rh=28');
  await expect(toast).toContainText('Laboratorium Fizyczne');
  await page.locator('#sel-quality').selectOption('low');

  await page.locator('[data-tool="ignite"]').click();
  await page.mouse.click(380, 320);
  await expect(page.locator('#stat-tiles')).not.toHaveText('0 / 196');
  await expect(page.locator('#stat-power')).not.toHaveText('0.0 MW');

  await page.locator('[data-tool="truck"]').click();
  await page.mouse.click(405, 345);
  await expect(page.locator('#unit-truck')).toHaveText('3/4 wolne');
  await expect(page.locator('#fleet-list')).toBeVisible();

  await page.locator('[data-tool="heli"]').click();
  await page.mouse.click(380, 320);
  await expect(toast).toContainText('Bambi Bucket');
  await expect(page.locator('#unit-heli')).toContainText('1/2');

  const speed = page.locator('#btn-speed');
  await speed.click();
  await speed.click();
  await expect(page.locator('#unit-heli')).toHaveText('2/2 gotowe', { timeout: 25_000 });
  await speed.click();

  await page.locator('#btn-extinguish-all').click();
  await expect(page.locator('#stat-tiles')).toHaveText('0 / 196');
  await expect(page.locator('#stat-power')).toHaveText('0.0 MW');

  expect(errors).toEqual([]);
});
