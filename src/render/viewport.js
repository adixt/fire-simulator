import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function createViewport(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8db6d8);
  scene.fog = new THREE.FogExp2(0x96b9d4, 0.0018);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.8, 1200);
  camera.position.set(-140, 128, 168);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 24;
  controls.maxDistance = 420;
  controls.mouseButtons = {
    LEFT: null,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.ROTATE
  };

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.58, 0.45, 0.82
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const hemiLight = new THREE.HemisphereLight(0xbbe0ff, 0x3b4d32, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
  sunLight.position.set(140, 190, 95);
  scene.add(sunLight);

  const forwards = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let thermalView = false;
  let useBloom = true;

  function updateCamera(rawDt, keysHeld) {
    const moveSpd = 95 * rawDt;
    camera.getWorldDirection(forwards); forwards.y = 0; forwards.normalize();
    right.crossVectors(forwards, up).normalize();
    if (keysHeld.KeyW) { camera.position.addScaledVector(forwards, moveSpd); controls.target.addScaledVector(forwards, moveSpd); }
    if (keysHeld.KeyS) { camera.position.addScaledVector(forwards, -moveSpd); controls.target.addScaledVector(forwards, -moveSpd); }
    if (keysHeld.KeyD) { camera.position.addScaledVector(right, moveSpd); controls.target.addScaledVector(right, moveSpd); }
    if (keysHeld.KeyA) { camera.position.addScaledVector(right, -moveSpd); controls.target.addScaledVector(right, -moveSpd); }
    controls.update();
  }

  function centerCamera() {
    controls.target.set(0, 12, 0);
    camera.position.set(-135, 125, 165);
  }

  function moveTarget(x, y, z) {
    camera.position.x += x - controls.target.x;
    camera.position.z += z - controls.target.z;
    controls.target.set(x, y, z);
  }

  function setHaze(power) {
    const smokeHaze = Math.min(1.0, power / 140);
    scene.background.setRGB(
      0.55 - smokeHaze * 0.24,
      0.71 - smokeHaze * 0.45,
      0.85 - smokeHaze * 0.65
    );
    scene.fog.color.copy(scene.background);
  }

  function setQuality(quality) {
    useBloom = quality === 'ultra' || quality === 'high';
    bloomPass.enabled = useBloom && !thermalView;
    renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(window.devicePixelRatio, quality === 'ultra' ? 2 : 1.5));
  }

  function setThermalView(enabled) {
    thermalView = enabled;
    bloomPass.enabled = useBloom && !thermalView;
    renderer.toneMapping = thermalView ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  return { scene, camera, updateCamera, centerCamera, moveTarget, setHaze, setQuality, setThermalView, render: () => composer.render() };
}
