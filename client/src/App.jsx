import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Bot,
  Flame,
  Globe,
  LogOut,
  MessageCircle,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trophy,
  User,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { apiFetch, clearAuth, getSavedAuth, getWsUrl, loadOfflineState, saveOfflineState } from './api.js';
import AuthModal from './components/AuthModal.jsx';
import WormChart from './components/WormChart.jsx';

const MATCH_ID = 'demo';

function BallBadge({ ball }) {
  if (ball.wicket) {
    return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-500 text-xs font-bold text-white shadow-sm shadow-rose-500/40">W</span>;
  }
  if (ball.extraType === 'wide') {
    return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/40">WD</span>;
  }
  if (ball.extraType === 'noball') {
    return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/40">NB</span>;
  }
  if (ball.runs === 6) {
    return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-purple-500 text-xs font-bold text-white shadow-sm shadow-purple-500/40">6</span>;
  }
  if (ball.runs === 4) {
    return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-slate-950 shadow-sm shadow-emerald-500/40">4</span>;
  }
  return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-200 ring-1 ring-slate-700">{ball.runs}</span>;
}

export default function App() {
  const [user, setUser] = useState(() => getSavedAuth().user);
  const [showAuth, setShowAuth] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');

  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState('');

  // Standout & G2 banners
  const [catchup, setCatchup] = useState(null);
  const [inningsSummary, setInningsSummary] = useState(null);
  const [reactions, setReactions] = useState([]);

  // Predictions & Leaderboard
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [predStatus, setPredStatus] = useState('');
  const [leaderboard, setLeaderboard] = useState([]);

  // Chat
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');

  // Ask AI + Voice
  const [askInput, setAskInput] = useState('');
  const [askHistory, setAskHistory] = useState([]);
  const [askLoading, setAskLoading] = useState(false);
  const [listening, setListening] = useState(false);

  // Bonus: Wicket Push Notifications
  const [wicketAlerts, setWicketAlerts] = useState(false);

  // Real-world live matches (CricAPI)
  const [realMatches, setRealMatches] = useState([]);
  const [realConfigured, setRealConfigured] = useState(true);
  const [realLoading, setRealLoading] = useState(false);

  const lastSeqRef = useRef(-1);
  const wsRef = useRef(null);
  const wicketAlertsRef = useRef(false);
  wicketAlertsRef.current = wicketAlerts;

  // Load initial REST state + offline fallback
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const [ballsData, chatData, lbData] = await Promise.all([
          apiFetch(`/api/matches/${MATCH_ID}/balls`),
          apiFetch(`/api/matches/${MATCH_ID}/chat`),
          apiFetch(`/api/matches/${MATCH_ID}/leaderboard`),
        ]);
        if (!active) return;
        const list = ballsData.balls || [];
        setBalls(list);
        if (list.length > 0) {
          lastSeqRef.current = list[list.length - 1].seq;
        }
        setScorecard(ballsData.scorecard);
        setChatMessages(chatData.messages || []);
        setLeaderboard(lbData.leaderboard || []);
        saveOfflineState(ballsData.scorecard, list);
        setErrorBanner('');
      } catch {
        const cached = loadOfflineState();
        if (cached && active) {
          setScorecard(cached.scorecard);
          setBalls(cached.balls || []);
          setErrorBanner('Offline mode — showing cached scorecard.');
        } else if (active) {
          setErrorBanner('Unable to reach server. Retrying...');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  async function fetchRealMatches() {
    setRealLoading(true);
    try {
      const data = await apiFetch('/api/live-matches');
      setRealConfigured(Boolean(data.configured));
      setRealMatches(data.matches || []);
    } catch {
      // Ignore transient errors
    } finally {
      setRealLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab !== 'real') return;
    fetchRealMatches();
    const id = setInterval(fetchRealMatches, 30_000);
    return () => clearInterval(id);
  }, [activeTab]);

  // WebSocket connection with automatic reconnect & since=<lastSeq> replay
  useEffect(() => {
    let reconnectTimer = null;
    let closedByUser = false;

    function connect() {
      setWsStatus('connecting');
      const ws = new WebSocket(getWsUrl(MATCH_ID, lastSeqRef.current));
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('live');
        setErrorBanner('');
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);

        if (msg.type === 'ball') {
          if (msg.seq <= lastSeqRef.current) return;
          lastSeqRef.current = msg.seq;

          setBalls((prev) => {
            const next = [...prev, msg].slice(-120);
            if (msg.scorecard) saveOfflineState(msg.scorecard, next);
            return next;
          });
          if (msg.scorecard) setScorecard(msg.scorecard);

          if (msg.wicket && wicketAlertsRef.current && 'Notification' in window && Notification.permission === 'granted') {
            new Notification('WICKET! Krikbuzz Live', {
              body: `${msg.bowler} gets ${msg.batsman} (${msg.wicketType || 'OUT'})!`,
            });
          }
        } else if (msg.type === 'commentary_update') {
          setBalls((prev) =>
            prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
          );
        } else if (msg.type === 'chat') {
          setChatMessages((prev) => [...prev, msg].slice(-60));
        } else if (msg.type === 'leaderboard_update') {
          apiFetch(`/api/matches/${MATCH_ID}/leaderboard`)
            .then((d) => setLeaderboard(d.leaderboard || []))
            .catch(() => {});
        } else if (msg.type === 'innings_summary') {
          setInningsSummary(msg);
        } else if (msg.type === 'catchup') {
          setCatchup(msg);
        } else if (msg.type === 'reaction') {
          const id = `${msg.ts}-${Math.random()}`;
          const left = 15 + Math.floor(Math.random() * 70);
          setReactions((prev) => [...prev.slice(-12), { id, emoji: msg.emoji, left }]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== id));
          }, 1600);
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setWsStatus('reconnecting');
        reconnectTimer = setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  function sendReaction(emoji) {
    if (wsRef.current?.readyState === 1) {
      wsRef.current.send(JSON.stringify({ type: 'reaction', emoji }));
    }
  }

  async function toggleWicketAlerts() {
    if (!('Notification' in window)) {
      setErrorBanner('Browser notifications are not supported on this device.');
      return;
    }
    if (!wicketAlerts) {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setWicketAlerts(true);
      } else {
        setErrorBanner('Notification permission denied.');
      }
    } else {
      setWicketAlerts(false);
    }
  }

  async function handlePredict(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    if (!scorecard) return;
    setPredStatus('');
    try {
      await apiFetch(`/api/matches/${MATCH_ID}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: scorecard.innings,
          over: scorecard.nextPredictableOver,
          bucket: selectedBucket,
        }),
      });
      setPredStatus(`Locked in "${selectedBucket}" for Over ${scorecard.nextPredictableOver}!`);
      const lb = await apiFetch(`/api/matches/${MATCH_ID}/leaderboard`);
      setLeaderboard(lb.leaderboard || []);
    } catch (err) {
      setPredStatus(err.message);
    }
  }

  async function handleSendChat(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    const text = chatInput.trim();
    if (!text) return;
    setChatError('');
    try {
      await apiFetch(`/api/matches/${MATCH_ID}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      setChatInput('');
    } catch (err) {
      setChatError(err.message);
    }
  }

  async function askMatch(questionText) {
    const q = (questionText ?? askInput).trim();
    if (!q) return;
    setAskLoading(true);
    setAskInput('');
    setAskHistory((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setAskHistory((prev) => [...prev, { role: 'ai', text: data.answer }]);
    } catch (err) {
      setAskHistory((prev) => [...prev, { role: 'ai', text: `Error: ${err.message}` }]);
    } finally {
      setAskLoading(false);
    }
  }

  function startVoiceAsk() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorBanner('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) askMatch(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  async function handleAdminSimulate() {
    try {
      await apiFetch(`/api/matches/${MATCH_ID}/simulate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
    } catch (err) {
      setErrorBanner(err.message);
    }
  }

  // AI Prediction Coach hint from last 3 overs
  const recentOvers = scorecard?.overByOver?.slice(-3) || [];
  const avgRecentOver = recentOvers.length
    ? (recentOvers.reduce((s, o) => s + o.runs, 0) / recentOvers.length).toFixed(1)
    : null;

  const recentBalls = [...balls].reverse();
  const momentumPct = scorecard ? Math.round(((scorecard.momentum + 100) / 200) * 100) : 50;

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col pb-20">
      {/* Sticky Live Scoreboard Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#090d16]/95 px-4 pt-3 pb-3 backdrop-blur-md">
        {/* Floating Stadium Roar Reactions */}
        <div className="pointer-events-none fixed inset-x-0 top-16 z-40 mx-auto h-28 max-w-2xl overflow-hidden">
          {reactions.map((r) => (
            <span key={r.id} style={{ left: `${r.left}%` }} className="animate-float-up absolute bottom-0 text-2xl">
              {r.emoji}
            </span>
          ))}
        </div>

        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg font-extrabold tracking-tight text-white">
              Krik<span className="text-emerald-400">buzz</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                wsStatus === 'live'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
              }`}
            >
              {wsStatus === 'live' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {wsStatus === 'live' ? 'LIVE' : 'RECONNECTING'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleWicketAlerts}
              title="Wicket Push Notifications"
              aria-label="Toggle wicket notifications"
              className={`rounded-lg p-1.5 text-xs transition ${
                wicketAlerts ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {wicketAlerts ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={handleAdminSimulate}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500/30"
              >
                <Zap className="h-3.5 w-3.5" /> Ball
              </button>
            )}

            {user ? (
              <button
                onClick={() => {
                  clearAuth();
                  setUser(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <User className="h-3.5 w-3.5 text-emerald-400" />
                <span className="max-w-[70px] truncate">{user.name}</span>
                <LogOut className="h-3 w-3 text-slate-400" />
              </button>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Scoreboard Card */}
        {loading ? (
          <div className="h-20 animate-pulse rounded-xl bg-slate-900" />
        ) : scorecard ? (
          <div className="rounded-xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-3 shadow-lg" aria-live="polite">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {scorecard.battingTeam} vs {scorecard.bowlingTeam} • Inn {scorecard.innings}
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="text-3xl font-black tracking-tight text-white">
                    {scorecard.runs}/{scorecard.wickets}
                  </span>
                  <span className="text-sm font-medium text-slate-300">({scorecard.overs} ov)</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">CRR</div>
                <div className="text-lg font-bold text-emerald-400">{scorecard.runRate.toFixed(2)}</div>
              </div>
            </div>

            {/* Standout: Deterministic Momentum Pulse Bar */}
            <div className="mt-2.5">
              <div className="mb-1 flex justify-between text-[10px] font-medium text-slate-400">
                <span>{scorecard.bowlingTeam} Bowling</span>
                <span className="text-slate-300">Momentum Pulse</span>
                <span>{scorecard.battingTeam} Batting</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-400 transition-all duration-500"
                  style={{ width: `${momentumPct}%` }}
                />
              </div>
            </div>

            {/* Stadium Roar Quick Reactions */}
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2">
              <span className="text-[11px] text-slate-400">Stadium Roar:</span>
              <div className="flex gap-1.5">
                {['🔥', '🏏', '😱', '👏', '💯'].map((em) => (
                  <button
                    key={em}
                    onClick={() => sendReaction(em)}
                    className="rounded-md bg-slate-800/80 px-2 py-0.5 text-sm transition hover:scale-110 hover:bg-slate-700 active:scale-95"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </header>

      {/* Banners */}
      <div className="space-y-2 px-4 pt-3">
        {errorBanner && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" role="alert">
            {errorBanner}
          </div>
        )}

        {catchup && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-100">
            <div className="mb-1 flex items-center justify-between font-semibold text-sky-300">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> While You Were Away ({catchup.missedCount} balls replayed)
              </span>
              <button onClick={() => setCatchup(null)} className="text-sky-400 hover:underline">
                Dismiss
              </button>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-sky-200">
              {catchup.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        )}

        {inningsSummary && (
          <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 text-xs text-purple-100">
            <div className="mb-1 flex items-center justify-between font-semibold text-purple-300">
              <span>Innings {inningsSummary.innings} Highlights</span>
              <button onClick={() => setInningsSummary(null)} className="text-purple-400 hover:underline">
                Dismiss
              </button>
            </div>
            <ul className="list-disc space-y-0.5 pl-4">
              {inningsSummary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Main Tab Content */}
      <main className="flex-1 px-4 pt-3">
        {activeTab === 'feed' && (
          <div className="space-y-4">
            <WormChart overByOver={scorecard?.overByOver || []} />

            {/* Top Batters & Bowlers */}
            {scorecard && (scorecard.batsmen.length > 0 || scorecard.bowlers.length > 0) && (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="mb-1.5 font-semibold text-slate-300">Top Batters</div>
                  {scorecard.batsmen.slice(0, 3).map((b) => (
                    <div key={b.name} className="flex justify-between py-0.5 text-slate-400">
                      <span className="truncate pr-2 text-slate-200">{b.name}</span>
                      <span className="font-mono font-semibold text-emerald-400">
                        {b.runs}({b.balls})
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="mb-1.5 font-semibold text-slate-300">Top Bowlers</div>
                  {scorecard.bowlers.slice(0, 3).map((bw) => (
                    <div key={bw.name} className="flex justify-between py-0.5 text-slate-400">
                      <span className="truncate pr-2 text-slate-200">{bw.name}</span>
                      <span className="font-mono font-semibold text-rose-400">
                        {bw.wickets}/{bw.runs}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Ball-by-Ball Feed */}
            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Live Commentary</h2>
              {recentBalls.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-sm text-slate-400">
                  Waiting for the first delivery...
                </div>
              ) : (
                recentBalls.map((b) => (
                  <div key={b.seq} className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
                    <BallBadge ball={b} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200">
                          Ov {b.over - 1}.{b.ballInOver} • {b.bowler} to {b.batsman}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">#{b.seq}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {b.commentary || 'Generating AI commentary...'}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'predict' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">Predict Over {scorecard?.nextPredictableOver ?? 1}</h2>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  10 pts exact • 3 pts adjacent
                </span>
              </div>

              {avgRecentOver && (
                <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs text-sky-300">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  AI Coach: Last {recentOvers.length} overs averaged <strong>{avgRecentOver}</strong> runs.
                </p>
              )}

              <form onSubmit={handlePredict} className="mt-3 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  {['0-5', '6-10', '11+'].map((b) => (
                    <button
                      type="button"
                      key={b}
                      onClick={() => setSelectedBucket(b)}
                      className={`rounded-xl border py-3 text-sm font-bold transition ${
                        selectedBucket === b
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {b} runs
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  {user ? `Lock Prediction for Over ${scorecard?.nextPredictableOver ?? 1}` : 'Sign in to Predict'}
                </button>
              </form>

              {predStatus && <p className="mt-2 text-center text-xs text-amber-300">{predStatus}</p>}
            </div>

            {/* Live Leaderboard */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                <Trophy className="h-4 w-4 text-amber-400" /> Live Leaderboard
              </h3>
              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400">No predictions yet. Be the first to lock one in!</p>
              ) : (
                <div className="space-y-2">
                  {leaderboard.map((row, idx) => (
                    <div key={row.userId} className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-amber-400">#{idx + 1}</span>
                        <span className="font-medium text-slate-200">{row.name}</span>
                      </div>
                      <span className="font-mono font-bold text-emerald-400">{row.points} pts</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="flex h-[60vh] flex-col rounded-2xl border border-slate-800 bg-slate-900/70">
            <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-300">
              Fan Chat • AI Moderated (5 msgs / 10s)
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {chatMessages.length === 0 ? (
                <p className="pt-8 text-center text-xs text-slate-400">No messages yet. Start the cheer!</p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
                    <span className="font-semibold text-emerald-400">{m.userName}: </span>
                    <span className="text-slate-200">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            {chatError && (
              <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> {chatError}
              </div>
            )}
            <form onSubmit={handleSendChat} className="flex gap-2 border-t border-slate-800 p-3">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={user ? 'Cheer for your team...' : 'Sign in to chat...'}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send chat message"
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-slate-950 hover:bg-emerald-400"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}

        {activeTab === 'ask' && (
          <div className="flex h-[60vh] flex-col rounded-2xl border border-slate-800 bg-slate-900/70">
            <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-300">
              Ask the Match • Strictly Grounded in Stored Data
            </div>
            <div className="flex flex-wrap gap-1.5 border-b border-slate-800/60 px-3 py-2">
              {['Who is the top scorer?', 'Who has the most wickets?', 'What is the run rate?'].map((q) => (
                <button
                  key={q}
                  onClick={() => askMatch(q)}
                  className="rounded-full bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {q}
                </button>
              ))}
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              {askHistory.length === 0 ? (
                <p className="pt-8 text-center text-xs text-slate-400">
                  Ask anything about the live match stats — or tap the mic to ask by voice!
                </p>
              ) : (
                askHistory.map((item, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      item.role === 'user'
                        ? 'ml-8 bg-emerald-500/20 text-emerald-100'
                        : 'mr-8 border border-slate-800 bg-slate-950 text-slate-200'
                    }`}
                  >
                    {item.text}
                  </div>
                ))
              )}
              {askLoading && <div className="text-xs text-slate-400">Checking match data...</div>}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askMatch();
              }}
              className="flex gap-2 border-t border-slate-800 p-3"
            >
              <button
                type="button"
                onClick={startVoiceAsk}
                aria-label="Voice Ask the Match"
                className={`rounded-xl px-3 py-2 transition ${
                  listening ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask a grounded match question..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Submit question"
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-slate-950 hover:bg-emerald-400"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}

        {activeTab === 'real' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Real-World Live Matches
              </h2>
              <button
                onClick={fetchRealMatches}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className={`h-3 w-3 ${realLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>

            {!realConfigured ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100">
                <p className="font-semibold text-amber-300">CRICAPI_KEY not configured yet</p>
                <p className="mt-1 text-slate-300">
                  Add a free <code>CRICAPI_KEY</code> from{' '}
                  <a href="https://cricketdata.org" target="_blank" rel="noreferrer" className="underline text-emerald-300">
                    cricketdata.org
                  </a>{' '}
                  in your Render Environment Variables (or <code>server/.env</code>) to stream live international &amp; league scores here.
                </p>
              </div>
            ) : realLoading && realMatches.length === 0 ? (
              <div className="h-24 animate-pulse rounded-xl bg-slate-900" />
            ) : realMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                No live matches returned right now.
              </div>
            ) : (
              realMatches.map((m) => (
                <div key={m.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="uppercase">{m.matchType || 'MATCH'}</span>
                    <span className={m.matchStarted && !m.matchEnded ? 'font-semibold text-emerald-400' : 'text-slate-400'}>
                      {m.matchStarted && !m.matchEnded ? 'LIVE' : m.matchEnded ? 'RESULT' : 'UPCOMING'}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-white">{m.name}</div>
                  {m.score?.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {m.score.map((s, idx) => (
                        <div key={idx} className="flex justify-between text-xs text-slate-200">
                          <span className="truncate pr-2 text-slate-400">{s.inning}</span>
                          <span className="font-mono font-bold text-emerald-400">
                            {s.r}/{s.w} ({s.o} ov)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 text-xs text-sky-300">{m.status}</div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* Mobile-First Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-2xl border-t border-slate-800 bg-[#090d16]/95 backdrop-blur-md" aria-label="Primary navigation">
        {[
          { id: 'feed', label: 'Feed', icon: Activity },
          { id: 'real', label: 'Real', icon: Globe },
          { id: 'predict', label: 'Predict', icon: Flame },
          { id: 'chat', label: 'Chat', icon: MessageCircle },
          { id: 'ask', label: 'Ask AI', icon: Bot },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition ${
              activeTab === id ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onAuthSuccess={setUser} />}
    </div>
  );
}
