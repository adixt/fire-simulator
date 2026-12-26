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

export function createBuildings(scene) {
  const buildModel = createBuildingModels();
  const alertMaterial = createAlertMaterial();
  const ruinsMaterial = new THREE.MeshStandardMaterial({ color: 0x1c1715, roughness: 1 });
  let objects = [];

  function build(buildings, sampleHeight) {
    for (const { model } of objects) {
      scene.remove(model);
      for (const part of model.children) {
        if (part.isMesh) part.geometry.dispose();
      }
    }

    objects = buildings.map(({ type, x, z }) => {
      const model = buildModel(type);
      const roof = new THREE.Box3().setFromObject(model).max.y;
      const alert = new THREE.Sprite(alertMaterial);
      alert.position.y = roof + 3;
      alert.visible = false;
      alert.renderOrder = 21;
      model.add(alert);
      model.position.set(x, sampleHeight(x, z) - 0.1, z);
      scene.add(model);
      return { model, alert };
    });
  }

  function markDestroyed(index) {
    const { model, alert } = objects[index];
    for (const part of model.children) {
      if (part.isMesh) part.material = ruinsMaterial;
    }
    alert.visible = false;
  }

  function updateAlerts(states, time) {
    const pulse = (Math.sin(time * 0.007) + 1) / 2;
    alertMaterial.opacity = 0.55 + pulse * 0.45;
    const size = 5 + pulse * 1.7;
    for (const [index, { alert }] of objects.entries()) {
      alert.visible = states[index].threatened;
      if (alert.visible) alert.scale.set(size, size, 1);
    }
  }

  return { build, markDestroyed, updateAlerts };
}
