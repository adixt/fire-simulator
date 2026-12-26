import * as THREE from 'three';

function flightStage(name, curve, speed) {
  return { name, curve, speed, length: curve.getLength(), travelled: 0 };
}

export function straightFlight(name, from, to, speed) {
  return flightStage(name, new THREE.LineCurve3(from, to), speed);
}

export function turningFlight(name, from, direction, to, arrivalDirection, speed) {
  const reach = Math.min(115, Math.max(45, from.distanceTo(to) * 0.55));
  const takeoff = from.clone().addScaledVector(direction, reach);
  takeoff.y = Math.max(from.y, to.y);
  const arrival = to.clone().addScaledVector(arrivalDirection, -reach);
  arrival.y = to.y;
  return flightStage(name, new THREE.CubicBezierCurve3(from, takeoff, arrival, to), speed);
}

class HoldingCircle extends THREE.Curve {
  constructor(start, tangential, radius) {
    super();
    this.radius = radius;
    this.tangential = tangential;
    this.radial = new THREE.Vector3(-tangential.z, 0, tangential.x);
    this.center = start.clone().addScaledVector(this.radial, -radius);
  }

  getPoint(t, point = new THREE.Vector3()) {
    const angle = t * Math.PI * 2;
    return point.copy(this.center)
      .addScaledVector(this.radial, Math.cos(angle) * this.radius)
      .addScaledVector(this.tangential, Math.sin(angle) * this.radius);
  }
}

export function holdingFlight(start, direction, speed) {
  const radius = 52;
  return flightStage('ready', new HoldingCircle(start, direction, radius), speed);
}

export function scoopFlightPoints(lane, cruiseHeight, sampleHeight) {
  const entry = new THREE.Vector3(lane.entry.x, cruiseHeight, lane.entry.z);
  const exit = new THREE.Vector3(lane.exit.x, cruiseHeight, lane.exit.z);
  const waterStart = entry.clone().lerp(exit, 0.23);
  const waterEnd = entry.clone().lerp(exit, 0.77);
  waterStart.y = sampleHeight(waterStart.x, waterStart.z) + 2.2;
  waterEnd.y = sampleHeight(waterEnd.x, waterEnd.z) + 2.2;
  const direction = exit.clone().sub(entry).normalize();
  return { entry, exit, waterStart, waterEnd, direction };
}
