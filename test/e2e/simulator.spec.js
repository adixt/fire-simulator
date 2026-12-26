import { expect, test } from '@playwright/test';
import { GRID_N, HALF_WORLD, WORLD_SIZE } from '../../src/config.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { worldToGrid } from '../../src/world/coordinates.js';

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
    await expect(page.locator('#day-phase')).toHaveText('Dzień');
    await expect(page.locator('#day-clock')).not.toHaveText('08:00');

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
    await map.click({ position: { x: width * (HALF_WORLD - 85) / WORLD_SIZE, y: height * (HALF_WORLD + 70) / WORLD_SIZE } });
    await page.locator('[data-tool="firebreak"]').click();
    await page.mouse.move(380, 290);
    await page.mouse.down();
    await expect(toast).not.toContainText('przyjął trasę');
    await page.mouse.move(402, 295, { steps: 4 });
    await page.mouse.up();
    await expect(toast).toContainText('Buldożer przyjął trasę');
    await expect(page.locator('#unit-firebreak')).toHaveText('Gotowy');
    await page.locator('#btn-reset').click();
  });

  await test.step('fly a drawn water route and a quick retardant sortie', async () => {
    await page.locator('[data-tool="water"]').click();
    await page.mouse.move(350, 365);
    await page.mouse.down();
    await expect(toast).not.toContainText('kursie zrzutu');
    await page.mouse.move(470, 360, { steps: 3 });
    await page.mouse.up();
    await expect(toast).toContainText('kursie zrzutu wody');
    await expect(page.locator('#unit-canadair')).toHaveText('Nalot');

    await page.locator('[data-tool="retardant"]').click();
    await page.mouse.click(405, 375);
    await expect(toast).toContainText('kursie zrzutu retardantu');
    const speed = page.locator('#btn-speed');
    await speed.click();
    await speed.click();
    await expect(page.locator('#unit-canadair')).toHaveText('Gotowy', { timeout: 25_000 });
    await speed.click();
  });

  await test.step('switch campaigns and see a nearby strike trigger an alarm on the minimap', async () => {
    for (const [id, survivors] of [['canyon', '3/3'], ['storm', '2/2'], ['village', '6/6']]) {
      await page.getByRole('button', { name: 'MISJE', exact: true }).click();
      await page.locator(`[data-mission="${id}"] button`).click();
      await expect(page.locator('#stat-buildings')).toHaveText(survivors);
      if (id === 'storm') {
        await expect(page.locator('#day-phase')).toHaveText('Noc');
        await expect(page.locator('#current-rh')).toHaveText('38%');
        await expect(page.locator('#stat-wind')).toHaveText('15 km/h → SE');
        await expect(page.locator('#val-wind-speed')).toHaveText('26 km/h');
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
