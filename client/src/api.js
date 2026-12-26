const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_KEY = 'krikbuzz_offline_demo';

export function getSavedAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function saveOfflineState(scorecard, balls) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ scorecard, balls: balls.slice(-40), savedAt: Date.now() }));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineState() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
}

export async function apiFetch(path, options = {}) {
  const { token } = getSavedAuth();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function getWsUrl(matchId, sinceSeq) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const base = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}`;
  return sinceSeq !== null && sinceSeq !== undefined && sinceSeq >= 0 ? `${base}&since=${sinceSeq}` : base;
}
