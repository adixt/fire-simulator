const COMPASS_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function formatTime(seconds) {
  const safe = Math.max(0, seconds || 0);
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const remainder = String(Math.floor(safe % 60)).padStart(2, '0');
  return `${minutes}:${remainder}`;
}

export function compassDirection(degrees) {
  return COMPASS_DIRECTIONS[Math.round(degrees / 45) % 8];
}
