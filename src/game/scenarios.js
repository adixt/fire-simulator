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
    canyon: false
  },
  village: {
    id: 'village',
    badge: 'MISJA 1',
    title: 'Obrona Osady „Bór”',
    desc: 'Ocal co najmniej 4 z 6 zabudowań za rzeką przez 3 minuty. Uwaga na przerzuty żagwi nad wodą!',
    seed: 4021,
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
    canyon: false
  },
  canyon: {
    id: 'canyon',
    badge: 'MISJA 2',
    title: 'Tartak w Wąwozie',
    desc: 'Pożar wspina się stromym zboczem (efekt kominowy). Zatrzymaj front przed tartakiem na grzbiecie!',
    seed: 7719,
    windSpeed: 24,
    windDir: 72,
    rh: 16,
    budget: 1100,
    regen: 15,
    duration: 180,
    minBuildings: 2,
    buildings: [
      { type: 'sawmill', x: 74, z: -10 }, { type: 'cabin', x: 84, z: 0 }, { type: 'tank', x: 74, z: 12 }
    ],
    initialFires: [{ x: -75, z: 20, r: 10 }],
    storm: false,
    canyon: true
  },
  storm: {
    id: 'storm',
    badge: 'MISJA 3',
    title: 'Sucha Burza nad Rezerwatem',
    desc: 'Cykliczne pioruny i zmienny wiatr. Zachowaj ponad 65% powierzchni lasu przez 3:30 min.',
    seed: 9104,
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
    canyon: false
  }
};
