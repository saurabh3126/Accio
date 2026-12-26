let cache = { ts: 0, cooldownUntil: 0, matches: [], lastError: null };
const CACHE_TTL_MS = 180_000;
const ERROR_BACKOFF_MS = 300_000;

export async function getRealLiveMatches() {
  const apiKey = process.env.CRICAPI_KEY;
  if (!apiKey) {
    return { configured: false, matches: [] };
  }

  const now = Date.now();
  if (now < cache.cooldownUntil) {
    return { configured: true, cached: true, error: cache.lastError, matches: cache.matches };
  }
  if (now - cache.ts < CACHE_TTL_MS && cache.matches.length > 0) {
    return { configured: true, cached: true, matches: cache.matches };
  }

  try {
    const res = await fetch(`https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`);
    const data = await res.json();
    if (!res.ok || data.status !== 'success') {
      const reason = data.reason || 'Failed to fetch live matches';
      cache = { ...cache, cooldownUntil: now + ERROR_BACKOFF_MS, lastError: reason };
      return { configured: true, error: reason, matches: cache.matches };
    }

    const mapped = (data.data || []).slice(0, 8).map((m) => ({
      id: m.id,
      name: m.name,
      matchType: m.matchType,
      status: m.status,
      venue: m.venue,
      teams: m.teams || [],
      score: (m.score || []).map((s) => ({
        inning: s.inning,
        r: s.r,
        w: s.w,
        o: s.o,
      })),
      matchStarted: Boolean(m.matchStarted),
      matchEnded: Boolean(m.matchEnded),
    }));

    cache = { ts: now, cooldownUntil: 0, matches: mapped, lastError: null };
    return { configured: true, cached: false, matches: mapped };
  } catch (err) {
    return { configured: true, error: err.message, matches: cache.matches };
  }
}

export async function getRealMatchById(matchId) {
  const data = await getRealLiveMatches();
  return (data.matches || []).find((m) => m.id === matchId) || null;
}
