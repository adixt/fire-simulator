const STORAGE_KEY = 'pyrosim3d.progress.v1';
const GRADE_RANK = { S: 4, A: 3, B: 2, C: 1, F: 0 };

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadProgress(storage = getDefaultStorage()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function isBetterRecord(next, prev) {
  if (!prev) return true;
  const nextRank = GRADE_RANK[next.grade] ?? -1;
  const prevRank = GRADE_RANK[prev.grade] ?? -1;
  if (nextRank !== prevRank) return nextRank > prevRank;
  if (next.burned !== prev.burned) return next.burned < prev.burned;
  return next.elapsed < prev.elapsed;
}

export function recordMissionResult(missionId, result, elapsedSec = 0, storage = getDefaultStorage()) {
  const all = loadProgress(storage);
  if (!missionId || missionId === 'sandbox' || !result?.won) {
    return { record: all[missionId] ?? null, improved: false, all };
  }
  const candidate = {
    grade: result.grade,
    burned: Number((result.burned ?? 0).toFixed(1)),
    survived: result.survived ?? 0,
    total: result.total ?? 0,
    elapsed: Math.max(0, Math.round(elapsedSec))
  };
  if (!isBetterRecord(candidate, all[missionId])) {
    return { record: all[missionId], improved: false, all };
  }
  all[missionId] = candidate;
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Ignore quota or restricted storage errors.
    }
  }
  return { record: candidate, improved: true, all };
}

export function formatRecordBadge(record) {
  if (!record || !record.grade) return '';
  const burned = Number.isFinite(record.burned) ? record.burned.toFixed(1) : '0.0';
  return `🏆 ${record.grade} • ${burned}%`;
}
