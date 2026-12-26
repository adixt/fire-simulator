import * as THREE from 'three';

export function createDaylight(scene, uniforms) {
  const hemisphere = new THREE.HemisphereLight(0xbbe0ff, 0x3b4d32, 0.85);
  const sunlight = new THREE.DirectionalLight(0xfff1d6, 1.55);
  scene.add(hemisphere, sunlight);

  const daySky = new THREE.Color(0x8db6d8);
  const nightSky = new THREE.Color(0x192641);
  const twilightSky = new THREE.Color(0xff9a64);
  const fireSky = new THREE.Color(0xab5132);
  const smokeSky = new THREE.Color(0x575253);
  const dayAmbient = new THREE.Color().setRGB(0.33, 0.36, 0.41);
  const nightAmbient = new THREE.Color().setRGB(0.045, 0.075, 0.16);
  const sunColor = new THREE.Color(0xfff4e3);
  const warmSun = new THREE.Color(0xff995d);
  const direction = uniforms.uSunDir.value;
  const disk = new THREE.Mesh(
    new THREE.SphereGeometry(8, 12, 8),
    new THREE.MeshBasicMaterial({ color: sunColor, fog: false, toneMapped: false })
  );
  scene.add(disk);

  return function setDaylight({ sunAngle, elevation, daylight, twilight }, power, thermalView) {
    direction.set(Math.cos(sunAngle), elevation, 0.32).normalize();
    sunlight.position.copy(direction).multiplyScalar(260);
    sunlight.color.copy(sunColor).lerp(warmSun, twilight * 0.9);
    sunlight.intensity = daylight * (0.25 + 1.3 * Math.max(0, elevation));
    hemisphere.intensity = 0.12 + daylight * 0.73;
    uniforms.uAmbientLight.value.copy(nightAmbient).lerp(dayAmbient, daylight);
    uniforms.uSunLight.value.copy(sunlight.color).multiplyScalar(sunlight.intensity * 0.65);

    disk.visible = elevation > 0 && !thermalView;
    disk.position.copy(direction).multiplyScalar(485);
    disk.material.color.copy(sunlight.color);

    const haze = Math.min(1, power / 140);
    scene.background.copy(nightSky).lerp(daySky, daylight)
      .lerp(twilightSky, twilight * 0.38)
      .lerp(smokeSky, haze * daylight * 0.55)
      .lerp(fireSky, haze * (1 - daylight) * 0.30);
    scene.fog.color.copy(scene.background);
  };
}
