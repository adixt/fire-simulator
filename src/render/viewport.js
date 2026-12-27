import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createDaylight } from './daylight.js';

export function createViewport(canvas, uniforms) {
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

  let controls;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && controls) {
      controls.mouseButtons.LEFT = e.shiftKey ? THREE.MOUSE.ROTATE : null;
    }
  }, true);

  controls = new OrbitControls(camera, renderer.domElement);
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

  const resetLeftMouse = () => { controls.mouseButtons.LEFT = null; };
  window.addEventListener('pointerup', resetLeftMouse);
  window.addEventListener('blur', resetLeftMouse);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.58, 0.45, 0.82
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const setDaylight = createDaylight(scene, uniforms);

  const forwards = new THREE.Vector3();
  const right = new THREE.Vector3();
  const offset = new THREE.Vector3();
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
    const rotSpd = 1.65 * rawDt;
    if (keysHeld.KeyQ || keysHeld.KeyE) {
      const angle = (keysHeld.KeyQ ? 1 : -1) * rotSpd;
      offset.subVectors(camera.position, controls.target);
      offset.applyAxisAngle(up, angle);
      camera.position.copy(controls.target).add(offset);
    }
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

  function getCameraMarker() {
    camera.getWorldDirection(forwards);
    forwards.y = 0;
    const yaw = forwards.lengthSq() > 1e-6 ? Math.atan2(forwards.x, forwards.z) : 0;
    return {
      x: controls.target.x,
      z: controls.target.z,
      yaw,
      dist: camera.position.distanceTo(controls.target)
    };
  }

  return {
    scene, camera, updateCamera, centerCamera, moveTarget, getCameraMarker, setQuality, setThermalView,
    setDaylight: (cycle, power) => setDaylight(cycle, power, thermalView),
    render: () => (bloomPass.enabled ? composer.render() : renderer.render(scene, camera))
  };
}
