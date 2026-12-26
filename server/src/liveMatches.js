let cache = { ts: 0, matches: [] };
const CACHE_TTL_MS = 30_000;

/**
 * Fetch real-world live cricket matches from CricketData (CricAPI) if CRICAPI_KEY is configured.
 * Cached for 30 seconds to stay within free-tier rate limits.
 */
export async function getRealLiveMatches() {
  const apiKey = process.env.CRICAPI_KEY;
  if (!apiKey) {
    return { configured: false, matches: [] };
  }

  const now = Date.now();
  if (now - cache.ts < CACHE_TTL_MS && cache.matches.length > 0) {
    return { configured: true, cached: true, matches: cache.matches };
  }

  try {
    const res = await fetch(`https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`);
    const data = await res.json();
    if (!res.ok || data.status !== 'success') {
      return { configured: true, error: data.reason || 'Failed to fetch live matches', matches: cache.matches };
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

    cache = { ts: now, matches: mapped };
    return { configured: true, cached: false, matches: mapped };
  } catch (err) {
    return { configured: true, error: err.message, matches: cache.matches };
  }
}

export async function getRealMatchById(matchId) {
  const data = await getRealLiveMatches();
  return (data.matches || []).find((m) => m.id === matchId) || null;
}
