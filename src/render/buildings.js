import * as THREE from 'three';
import { createBuildingModels } from './building-models.js';

function createAlertMaterial() {
  const icon = document.createElement('canvas');
  icon.width = icon.height = 64;
  const ctx = icon.getContext('2d');
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fillStyle = '#171105';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffbc46';
  ctx.stroke();
  ctx.fillStyle = '#ffbc46';
  ctx.fillRect(29, 15, 6, 21);
  ctx.fillRect(29, 42, 6, 6);
  const map = new THREE.CanvasTexture(icon);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true });
}

function drawHealthBar(ctx, texture, hp) {
  const ratio = Math.max(0, Math.min(1, hp / 100));
  ctx.clearRect(0, 0, 64, 14);
  ctx.fillStyle = 'rgba(10, 14, 20, 0.88)';
  ctx.fillRect(1, 2, 62, 10);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 2, 62, 10);
  ctx.fillStyle = hp >= 65 ? '#38d39f' : hp >= 30 ? '#f5b938' : '#ff4757';
  ctx.fillRect(3, 4, Math.round(58 * ratio), 6);
  texture.needsUpdate = true;
}

function createHealthBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 14;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  drawHealthBar(ctx, map, 100);
  const material = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(5.4, 1.15, 1);
  sprite.visible = false;
  sprite.renderOrder = 22;
  return { sprite, ctx, map, material };
}

export function createBuildings(scene) {
  const buildModel = createBuildingModels();
  const alertMaterial = createAlertMaterial();
  const ruinsMaterial = new THREE.MeshStandardMaterial({ color: 0x1c1715, roughness: 1 });
  let objects = [];

  function build(buildings, sampleHeight) {
    for (const { model, hpTex, hpMat } of objects) {
      scene.remove(model);
      for (const part of model.children) {
        if (part.isMesh) part.geometry.dispose();
      }
      hpTex?.dispose();
      hpMat?.dispose();
    }

    objects = buildings.map(({ type, x, z }) => {
      const model = buildModel(type);
      const roof = new THREE.Box3().setFromObject(model).max.y;
      const hp = createHealthBar();
      hp.sprite.position.y = roof + 1.35;
      model.add(hp.sprite);
      const alert = new THREE.Sprite(alertMaterial);
      alert.position.y = roof + 3.45;
      alert.visible = false;
      alert.renderOrder = 21;
      model.add(alert);
      model.position.set(x, sampleHeight(x, z) - 0.1, z);
      scene.add(model);
      return { model, alert, hpBar: hp.sprite, hpCtx: hp.ctx, hpTex: hp.map, hpMat: hp.material, lastHp: 100 };
    });
  }

  function markDestroyed(index) {
    const { model, alert, hpBar } = objects[index];
    for (const part of model.children) {
      if (part.isMesh) part.material = ruinsMaterial;
    }
    alert.visible = false;
    hpBar.visible = false;
  }

  function updateAlerts(states, time) {
    const pulse = (Math.sin(time * 0.007) + 1) / 2;
    alertMaterial.opacity = 0.55 + pulse * 0.45;
    const size = 5 + pulse * 1.7;
    for (const [index, entry] of objects.entries()) {
      const state = states[index];
      entry.alert.visible = state.threatened;
      if (entry.alert.visible) entry.alert.scale.set(size, size, 1);

      const showBar = !state.destroyed && (state.hp < 99.5 || (state.threatened && state.hp < 100));
      entry.hpBar.visible = showBar;
      if (showBar) {
        const rounded = Math.round(state.hp);
        if (rounded !== entry.lastHp) {
          entry.lastHp = rounded;
          drawHealthBar(entry.hpCtx, entry.hpTex, state.hp);
        }
      }
    }
  }

  return { build, markDestroyed, updateAlerts };
}
