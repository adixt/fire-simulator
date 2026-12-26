import { Vector3 } from 'three';
import { HALF_WORLD } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { buildAircraftModel } from './aircraft-model.js';
import { holdingFlight, scoopFlightPoints, straightFlight, turningFlight } from './flight-path.js';

const FLIGHT_SPEED = 78;
const SCOOP_SPEED = 37;

export function createAircraft(scene, {
  queueAction, sampleHeightWorld, playTone, findLane = () => undefined,
  cruiseHeight = () => 85, onScooping = () => {}
}) {
  const planes = [];
  let canadair;

  function canDispatch(type, route) {
    return type !== 'water' || ((!canadair || canadair.stage.name === 'ready') && Boolean(findLane(route.end)));
  }

  function spawnAircraftDrop(route, type) {
    if (!canDispatch(type, route)) return;
    const water = type === 'water';
    const reusing = water && canadair;
    const plane = reusing || { mesh: buildAircraftModel(type), direction: new Vector3(), type };
    const approach = reusing ? 68 : 140;
    const direction = new Vector3(route.dirX, 0, route.dirZ);
    const altitude = dropHeight(route);
    const from = new Vector3(route.start.x, altitude, route.start.z).addScaledVector(direction, -approach);
    const to = new Vector3(route.end.x, altitude, route.end.z).addScaledVector(direction, water ? 32 : 148);
    const drop = straightFlight('drop', from, to, FLIGHT_SPEED);
    Object.assign(plane, { route, drop, approach, nextDrop: 0, stages: [] });
    if (reusing) {
      plane.stage = turningFlight('approach', plane.mesh.position.clone(), plane.direction, from, direction, FLIGHT_SPEED);
    } else {
      scene.add(plane.mesh);
      planes.push(plane);
      plane.stage = drop;
    }
    if (water) {
      plane.lane = findLane(route.end);
      canadair = plane;
    }
    pose(plane);
    playTone(170, 95, 1.4, 'sawtooth', 0.09);
  }

  function dropHeight(route) {
    let highest = sampleHeightWorld(route.start.x, route.start.z);
    for (let i = 1; i <= route.intervals; i++) {
      const distance = route.length * i / route.intervals;
      const x = route.start.x + route.dirX * distance;
      const z = route.start.z + route.dirZ * distance;
      highest = Math.max(highest, sampleHeightWorld(x, z));
    }
    return highest + 26;
  }

  function pose(plane) {
    const { stage, mesh, direction } = plane;
    const fraction = Math.min(1, stage.travelled / stage.length);
    stage.curve.getPointAt(fraction, mesh.position);
    stage.curve.getTangentAt(fraction, direction);
    const { x, z } = mesh.position;
    if (['drop', 'turn', 'approach', 'ready'].includes(stage.name) && Math.abs(x) < HALF_WORLD && Math.abs(z) < HALF_WORLD) {
      mesh.position.y = Math.max(mesh.position.y, sampleHeightWorld(x, z) + 10);
    }
    mesh.lookAt(x + direction.x, mesh.position.y + direction.y, z + direction.z);
    if (stage.name === 'turn' || stage.name === 'approach' || stage.name === 'ready') mesh.rotateZ(-0.3);
  }

  function releaseDrops(plane) {
    const { route, stage, approach, type } = plane;
    while (plane.nextDrop <= route.intervals) {
      const distance = route.length * plane.nextDrop / route.intervals;
      if (stage.travelled < approach + distance) return;
      const end = plane.nextDrop === route.intervals;
      const x = end ? route.end.x : route.start.x + route.dirX * distance;
      const z = end ? route.end.z : route.start.z + route.dirZ * distance;
      const { gx, gz } = worldToGrid(x, z);
      queueAction({ action: type, source: 'aircraft', gx, gz, radius: 9, strength: 1 });
      if (!plane.nextDrop) playTone(900, 220, 0.4, 'sine', 0.08);
      plane.nextDrop += route.length > 0 ? 1 : route.intervals + 1;
    }
  }

  function enterRiver(plane) {
    const { entry, exit, waterStart, waterEnd, direction } = scoopFlightPoints(
      plane.lane, cruiseHeight(), sampleHeightWorld
    );
    plane.stage = turningFlight('turn', plane.mesh.position.clone(), plane.direction, entry, direction, FLIGHT_SPEED);
    plane.stages = [
      straightFlight('descend', entry, waterStart, 51),
      straightFlight('scoop', waterStart, waterEnd, SCOOP_SPEED),
      straightFlight('climb', waterEnd, exit, 55),
      holdingFlight(exit, direction, 56)
    ];
    plane.nextSpray = 0;
  }

  function sprayWater(plane) {
    const { stage } = plane;
    while (plane.nextSpray <= stage.travelled) {
      const point = stage.curve.getPointAt(plane.nextSpray / stage.length);
      onScooping(point);
      plane.nextSpray += 4;
    }
  }

  function finishStage(plane) {
    if (plane.stage.name === 'approach') {
      plane.stage = plane.drop;
    } else if (plane.stage.name === 'drop') {
      if (plane.type !== 'water') return false;
      enterRiver(plane);
    } else {
      plane.stage = plane.stages.shift();
    }
    return true;
  }

  function movePlane(plane, dt) {
    while (dt > 0) {
      const { stage } = plane;
      if (stage.name === 'ready') {
        stage.travelled = (stage.travelled + dt * stage.speed) % stage.length;
        pose(plane);
        return true;
      }

      const available = dt * stage.speed;
      const remaining = stage.length - stage.travelled;
      stage.travelled = available < remaining ? stage.travelled + available : stage.length;
      pose(plane);
      if (stage.name === 'drop') releaseDrops(plane);
      if (stage.name === 'scoop') sprayWater(plane);
      if (available < remaining) return true;

      dt -= remaining / stage.speed;
      if (!finishStage(plane)) return false;
    }
    return true;
  }

  function remove(plane) {
    scene.remove(plane.mesh);
    for (const part of plane.mesh.children) part.geometry.dispose();
    for (const material of new Set(plane.mesh.children.map(part => part.material))) material.dispose();
  }

  return {
    canDispatch, spawnAircraftDrop,
    update(dt) {
      for (let i = planes.length - 1; i >= 0; i--) {
        if (movePlane(planes[i], dt)) continue;
        remove(planes[i]);
        planes.splice(i, 1);
      }
    },
    clear() {
      for (const plane of planes) remove(plane);
      planes.length = 0;
      canadair = undefined;
    },
    get waterStatus() { return canadair?.stage.name ?? 'ready'; }
  };
}
