import { mulberry32 } from '../world/random.js';

export const MISSIONS = {
  sandbox: {
    id: 'sandbox',
    badge: 'SANDBOX',
    title: 'Laboratorium Fizyczne',
    desc: 'Brak limitów. Testuj 3-warstwową termodynamikę, ogień zaporowy, FLIR i Active Tile Chunking.',
    seed: 1337,
    windSpeed: 18,
    windDir: 90,
    rh: 28,
    budget: Infinity,
    regen: 0,
    duration: 0,
    buildings: [],
    initialFires: [],
    storm: false,
    canyon: false,
    bridges: [-56, 56],
    fleet: { firebreak: 3, truck: 4, water: 2, retardant: 2, heli: 2 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true
  },
  village: {
    id: 'village',
    badge: 'MISJA 1',
    title: 'Obrona Osady „Bór”',
    desc: 'Ocal co najmniej 4 z 6 zabudowań za rzeką przez 3 minuty. Uwaga na przerzuty żagwi nad wodą!',
    seed: 4021,
    startHour: 10,
    windSpeed: 28,
    windDir: 85,
    rh: 20,
    budget: 1200,
    regen: 14,
    duration: 180,
    minBuildings: 4,
    buildings: [
      { type: 'cabin', x: 64, z: -26 }, { type: 'cabin', x: 76, z: -12 }, { type: 'cabin', x: 68, z: 4 },
      { type: 'tower', x: 84, z: 14 }, { type: 'cabin', x: 67, z: 24 }, { type: 'tank', x: 78, z: 32 }
    ],
    initialFires: [{ x: -88, z: -14, r: 9 }, { x: -82, z: 16, r: 8 }],
    storm: false,
    canyon: false,
    bridges: [56],
    fleet: { firebreak: 2, truck: 3, water: 1, retardant: 1, heli: 1 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 18, A: 30, B: 44 }
  },
  canyon: {
    id: 'canyon',
    badge: 'MISJA 2',
    title: 'Tartak w Wąwozie',
    desc: 'Pożar wspina się stromym zboczem (efekt kominowy). Zatrzymaj front przed tartakiem na grzbiecie!',
    seed: 7719,
    startHour: 13,
    windSpeed: 26,
    windDir: 84,
    rh: 16,
    budget: 1100,
    regen: 15,
    duration: 180,
    minBuildings: 2,
    buildings: [
      { type: 'sawmill', x: 74, z: -10 }, { type: 'cabin', x: 84, z: 0 }, { type: 'tank', x: 74, z: 12 }
    ],
    initialFires: [{ x: -75, z: 14, r: 10 }],
    storm: false,
    canyon: true,
    bridges: [],
    fleet: { firebreak: 2, truck: 2, water: 1, retardant: 2, heli: 1 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 22, A: 35, B: 50 }
  },
  storm: {
    id: 'storm',
    badge: 'MISJA 3',
    title: 'Sucha Burza nad Rezerwatem',
    desc: 'Cykliczne pioruny i zmienny wiatr. Zachowaj ponad 65% powierzchni lasu przez 3:30 min.',
    seed: 9104,
    startHour: 20,
    windSpeed: 26,
    windDir: 125,
    rh: 18,
    budget: 1400,
    regen: 18,
    duration: 210,
    minForestPct: 65,
    buildings: [{ type: 'tower', x: 10, z: -12 }, { type: 'tank', x: 15, z: -4 }],
    initialFires: [{ x: -62, z: -54, r: 7 }],
    storm: true,
    canyon: false,
    bridges: [-56, 56],
    fleet: { firebreak: 2, truck: 3, water: 2, retardant: 1, heli: 1 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 14, A: 24, B: 32 }
  },
  pass: {
    id: 'pass',
    badge: 'MISJA 4',
    title: 'Przełęcz Wiatrów',
    desc: 'Zmienny wiatr fenowy zagraża dwóm osadom po obu stronach rzeki. Przerzucaj flotę mostami i chroń min. 4 z 6 obiektów.',
    seed: 5527,
    startHour: 11,
    windSpeed: 26,
    windDir: 45,
    rh: 18,
    budget: 1350,
    regen: 16,
    duration: 200,
    minBuildings: 4,
    buildings: [
      { type: 'cabin', x: -78, z: -56 }, { type: 'cabin', x: -68, z: -44 }, { type: 'tank', x: -74, z: -34 },
      { type: 'cabin', x: 78, z: 28 }, { type: 'tower', x: 88, z: 38 }, { type: 'tank', x: 78, z: 48 }
    ],
    initialFires: [{ x: -72, z: 42, r: 9 }, { x: 80, z: -46, r: 8 }],
    storm: false,
    windShifts: true,
    canyon: false,
    bridges: [-56, 56],
    fleet: { firebreak: 2, truck: 3, water: 2, retardant: 1, heli: 1 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 16, A: 28, B: 42 }
  },
  nightwatch: {
    id: 'nightwatch',
    badge: 'MISJA 5',
    title: 'Nocne Dogaszanie',
    desc: 'Nocna akcja z ukrytymi zarzewiami w zgliszczach. Użyj kamery FLIR, wozów i śmigłowców Bambi zanim wiatr wznieci ogień przy osadzie!',
    seed: 6841,
    startHour: 20,
    defaultDayCycle: true,
    windSpeed: 26,
    windDir: 95,
    rh: 22,
    budget: 1150,
    regen: 14,
    duration: 180,
    minBuildings: 3,
    buildings: [
      { type: 'tower', x: 76, z: -22 }, { type: 'cabin', x: 84, z: -6 },
      { type: 'cabin', x: 78, z: 10 }, { type: 'tank', x: 86, z: 22 }
    ],
    initialFires: [{ x: -64, z: -18, r: 6 }, { x: 54, z: 32, r: 5 }],
    initialHotspots: [
      { x: 64, z: -16, r: 4, heat: 380 }, { x: 66, z: 4, r: 4, heat: 360 },
      { x: 62, z: 20, r: 4, heat: 350 }, { x: -58, z: 12, r: 5, heat: 390 }
    ],
    storm: false,
    canyon: false,
    bridges: [56],
    fleet: { firebreak: 2, truck: 3, water: 1, retardant: 1, heli: 2 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 14, A: 26, B: 40 }
  }
};

export function createRandomMission(seed = 1000 + Math.floor(Math.random() * 999000)) {
  const rand = mulberry32(seed);
  const canyon = rand() < 0.35;
  const windSpeed = 22 + Math.floor(rand() * 9);
  const windDir = 68 + Math.floor(rand() * 44);
  const rh = 15 + Math.floor(rand() * 10);
  const windShifts = rand() < 0.4;
  const offsetZ = Math.floor((rand() - 0.5) * 16);
  const buildings = [
    { type: 'cabin', x: 72 + Math.floor(rand() * 5), z: -22 + offsetZ },
    { type: 'cabin', x: 80 + Math.floor(rand() * 5), z: -8 + offsetZ },
    { type: 'tower', x: 74 + Math.floor(rand() * 6), z: 6 + offsetZ },
    { type: 'tank', x: 82 + Math.floor(rand() * 4), z: 20 + offsetZ }
  ];
  const fireCount = rand() < 0.55 ? 2 : 1;
  const initialFires = [{ x: -84 + Math.floor(rand() * 18), z: -16 + Math.floor(rand() * 16), r: 8 + Math.floor(rand() * 2) }];
  if (fireCount === 2) {
    initialFires.push({ x: -78 + Math.floor(rand() * 20), z: 12 + Math.floor(rand() * 16), r: 7 + Math.floor(rand() * 2) });
  }
  return {
    id: 'random',
    badge: 'WYZWANIE',
    title: `Losowa Misja #${Math.abs(seed) % 10000}`,
    desc: 'Losowy teren, wiatr i zabudowa. Ocal min. 3/4 obiekty przez 3 minuty lub całkowicie ugaś pożar!',
    seed,
    startHour: 10 + Math.floor(rand() * 5),
    windSpeed,
    windDir,
    rh,
    budget: 1250,
    regen: 15,
    duration: 180,
    minBuildings: 3,
    buildings,
    initialFires,
    storm: false,
    windShifts,
    canyon,
    bridges: canyon ? [] : [-56, 56],
    fleet: { firebreak: 2, truck: 3, water: 1, retardant: 1, heli: 1 },
    maxDropLength: 85,
    truckCannon: true,
    truckWaterTank: true,
    grades: { S: 16, A: 28, B: 42 }
  };
}
