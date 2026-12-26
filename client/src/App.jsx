import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Globe,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Target,
  User,
  Zap,
} from 'lucide-react';
import { apiFetch, clearAuth, getSavedAuth, getWsUrl, loadOfflineState, saveOfflineState } from './api.js';
import AuthModal from './components/AuthModal.jsx';
import WormChart from './components/WormChart.jsx';

const MATCH_ID = 'demo';

const TEAM_COLORS = {
  IND: 'bg-sky-600 text-white',
  AUS: 'bg-amber-400 text-slate-950',
};

function BallBead({ ball, compact = false }) {
  const size = compact ? 'h-6 w-6 text-[10px]' : 'h-7 w-7 text-[11px]';
  if (ball.wicket) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-rose-600 font-mono font-bold text-white ${size}`}>
        W
      </span>
    );
  }
  if (ball.extraType === 'wide') {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/10 font-mono font-semibold text-amber-300 ${size}`}>
        WD
      </span>
    );
  }
  if (ball.extraType === 'noball') {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/10 font-mono font-semibold text-amber-300 ${size}`}>
        NB
      </span>
    );
  }
  if (ball.runs === 6) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-500 font-mono font-bold text-slate-950 ${size}`}>
        6
      </span>
    );
  }
  if (ball.runs === 4) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-emerald-500/50 bg-emerald-500/15 font-mono font-bold text-emerald-400 ${size}`}>
        4
      </span>
    );
  }
  if (ball.runs === 0) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] font-mono text-slate-400 ${size}`}>
        •
      </span>
    );
  }
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] font-mono font-semibold text-slate-200 ${size}`}>
      {ball.runs}
    </span>
  );
}

export default function App() {
  const [user, setUser] = useState(() => getSavedAuth().user);
  const [showAuth, setShowAuth] = useState(false);
  const [activeTab, setActiveTab] = useState('real');

  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState('');

  const [catchup, setCatchup] = useState(null);
  const [inningsSummary, setInningsSummary] = useState(null);
  const [reactions, setReactions] = useState([]);

  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [predStatus, setPredStatus] = useState('');
  const [leaderboard, setLeaderboard] = useState([]);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');

  const [askInput, setAskInput] = useState('');
  const [askHistory, setAskHistory] = useState([]);
  const [askLoading, setAskLoading] = useState(false);
  const [listening, setListening] = useState(false);

  const [wicketAlerts, setWicketAlerts] = useState(false);

  const [realMatches, setRealMatches] = useState([]);
  const [selectedRealMatch, setSelectedRealMatch] = useState(null);
  const [realConfigured, setRealConfigured] = useState(true);
  const [realLoading, setRealLoading] = useState(false);

  const activeMatchId = activeTab === 'feed' ? MATCH_ID : (selectedRealMatch?.id || MATCH_ID);

  const lastSeqRef = useRef(-1);
  const wsRef = useRef(null);
  const wicketAlertsRef = useRef(false);
  wicketAlertsRef.current = wicketAlerts;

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
        if (list.length > 0) lastSeqRef.current = list[list.length - 1].seq;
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
          setErrorBanner('Offline mode — displaying last cached scorecard.');
        } else if (active) {
          setErrorBanner('Connecting to match server...');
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
      const list = data.matches || [];
      setRealMatches(list);
      if (list.length > 0) {
        setSelectedRealMatch((prev) => (prev ? list.find((m) => m.id === prev.id) || list[0] : list[0]));
      }
    } catch {
    } finally {
      setRealLoading(false);
    }
  }

  useEffect(() => {
    fetchRealMatches();
    const id = setInterval(fetchRealMatches, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeMatchId) return;
    Promise.all([
      apiFetch(`/api/matches/${activeMatchId}/chat`),
      apiFetch(`/api/matches/${activeMatchId}/leaderboard`),
    ])
      .then(([c, l]) => {
        setChatMessages(c.messages || []);
        setLeaderboard(l.leaderboard || []);
      })
      .catch(() => {});
  }, [activeMatchId]);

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
            new Notification('WICKET • Krikbuzz Live', {
              body: `${msg.bowler} dismisses ${msg.batsman} (${msg.wicketType || 'OUT'})`,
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
          const left = 18 + Math.floor(Math.random() * 64);
          setReactions((prev) => [...prev.slice(-10), { id, emoji: msg.emoji, left }]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== id));
          }, 1400);
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setWsStatus('reconnecting');
        reconnectTimer = setTimeout(connect, 1500);
      };

      ws.onerror = () => ws.close();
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
      if (perm === 'granted') setWicketAlerts(true);
      else setErrorBanner('Notification permission denied.');
    } else {
      setWicketAlerts(false);
    }
  }

  async function handlePredict(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    const targetOver = activeTab === 'feed'
      ? (scorecard?.nextPredictableOver ?? 1)
      : (Math.floor(Number(selectedRealMatch?.score?.at(-1)?.o || 0)) + 1);
    const targetInnings = activeTab === 'feed'
      ? (scorecard?.innings ?? 1)
      : Math.max(1, selectedRealMatch?.score?.length || 1);
    setPredStatus('');
    try {
      await apiFetch(`/api/matches/${activeMatchId}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: targetInnings,
          over: targetOver,
          bucket: selectedBucket,
        }),
      });
      setPredStatus(`Prediction locked: ${selectedBucket} runs for Over ${targetOver}`);
      const lb = await apiFetch(`/api/matches/${activeMatchId}/leaderboard`);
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
      const res = await apiFetch(`/api/matches/${activeMatchId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      if (activeMatchId !== MATCH_ID && res.message) {
        setChatMessages((prev) => [...prev, res.message].slice(-60));
      }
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
      const data = await apiFetch(`/api/matches/${activeMatchId}/ask`, {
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

  const recentOvers = scorecard?.overByOver?.slice(-3) || [];
  const avgRecentOver = recentOvers.length
    ? (recentOvers.reduce((s, o) => s + o.runs, 0) / recentOvers.length).toFixed(1)
    : null;

  const recentBalls = [...balls].reverse();
  const last8Beads = balls.slice(-8);
  const momentumPct = scorecard ? Math.round(((scorecard.momentum + 100) / 200) * 100) : 50;

  const navItems = [
    { id: 'real', label: 'Live Scores', icon: Globe },
    { id: 'feed', label: 'Match Sim', icon: Activity },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Lounge', icon: MessageSquare },
    { id: 'ask', label: 'Stats Q&A', icon: Search },
  ];

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col pb-20 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0b0e13]/95 backdrop-blur-md">
        <div className="pointer-events-none fixed inset-x-0 top-20 z-40 mx-auto h-24 max-w-3xl overflow-hidden">
          {reactions.map((r) => (
            <span key={r.id} style={{ left: `${r.left}%` }} className="animate-float-up absolute bottom-0 text-xl">
              {r.emoji}
            </span>
          ))}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-3">
            <span className="text-sm font-extrabold tracking-tight text-white">
              KRIKBUZZ
            </span>
            <span className="h-3.5 w-px bg-white/10" />
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-300">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsStatus === 'live' ? 'bg-rose-500 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {wsStatus === 'live' ? 'LIVE' : 'RECONNECTING'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleWicketAlerts}
              title="Wicket Alerts"
              aria-label="Toggle wicket notifications"
              className={`rounded-md p-1.5 transition ${
                wicketAlerts ? 'bg-emerald-500/15 text-emerald-400' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              {wicketAlerts ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={handleAdminSimulate}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                <Zap className="h-3 w-3" /> Bowl
              </button>
            )}

            {user ? (
              <button
                onClick={() => {
                  clearAuth();
                  setUser(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/[0.07]"
              >
                <User className="h-3.5 w-3.5 text-slate-400" />
                <span className="max-w-[85px] truncate">{user.name}</span>
                <LogOut className="h-3 w-3 text-slate-500" />
              </button>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-[#0b0e13] transition hover:bg-slate-200"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        {activeTab !== 'real' && (
        <div className="border-t border-white/[0.05] px-4 py-3" aria-live="polite">
          {activeTab !== 'feed' && selectedRealMatch ? (
            <div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-[11px] font-extrabold tracking-tight text-white">
                    {(selectedRealMatch.teams?.[0] || 'LIVE').slice(0, 3).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-400">
                      {selectedRealMatch.name}
                    </div>
                    {selectedRealMatch.score?.at(-1) ? (
                      <div className="flex items-baseline gap-2">
                        <span className="tabular-nums text-2xl font-extrabold tracking-tight text-white md:text-3xl">
                          {selectedRealMatch.score.at(-1).r}/{selectedRealMatch.score.at(-1).w}
                        </span>
                        <span className="tabular-nums text-xs font-medium text-slate-400">
                          ({selectedRealMatch.score.at(-1).o} ov)
                        </span>
                      </div>
                    ) : (
                      <div className="text-sm font-semibold text-white">{selectedRealMatch.status}</div>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                    {selectedRealMatch.matchType || 'MATCH'}
                  </div>
                  <div className="text-xs font-medium text-slate-300">{selectedRealMatch.status}</div>
                </div>
              </div>
            </div>
          ) : loading ? (
            <div className="h-16 animate-pulse rounded-lg bg-[#12161f]" />
          ) : scorecard ? (
            <div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-extrabold tracking-tight ${
                      TEAM_COLORS[scorecard.battingTeam] || 'bg-slate-700 text-white'
                    }`}
                  >
                    {scorecard.battingTeam}
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-400">
                      {scorecard.battingTeam} vs {scorecard.bowlingTeam} • Innings {scorecard.innings}
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="tabular-nums text-2xl font-extrabold tracking-tight text-white md:text-3xl">
                        {scorecard.runs}/{scorecard.wickets}
                      </span>
                      <span className="tabular-nums text-xs font-medium text-slate-400">
                        ({scorecard.overs} ov)
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">CRR</div>
                  <div className="tabular-nums text-base font-bold text-slate-100 md:text-lg">
                    {scorecard.runRate.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Recent
                  </span>
                  {last8Beads.map((b) => (
                    <BallBead key={b.seq} ball={b} compact />
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  {['🔥', '🏏', '😱', '👏'].map((em) => (
                    <button
                      key={em}
                      onClick={() => sendReaction(em)}
                      className="rounded px-1.5 py-0.5 text-xs transition hover:bg-white/[0.08] active:scale-95"
                      aria-label={`React ${em}`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2.5">
                <div className="mb-1 flex justify-between text-[10px] font-medium text-slate-500">
                  <span>{scorecard.bowlingTeam} control</span>
                  <span>{scorecard.battingTeam} momentum</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${momentumPct}%` }}
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>
        )}

        <nav className="hidden border-t border-white/[0.06] px-4 md:flex md:gap-1" aria-label="Desktop navigation">
          {navItems.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
                activeTab === id
                  ? 'border-emerald-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <div className="space-y-2 px-4 pt-3">
        {errorBanner && (
          <div className="rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" role="alert">
            {errorBanner}
          </div>
        )}

        {catchup && (
          <div className="rounded-lg border border-sky-500/25 bg-sky-500/[0.07] p-3 text-xs text-slate-200">
            <div className="mb-1 flex items-center justify-between font-semibold text-sky-300">
              <span>Catch-up ({catchup.missedCount} missed deliveries replayed)</span>
              <button onClick={() => setCatchup(null)} className="text-[11px] text-slate-400 hover:text-white">
                Dismiss
              </button>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
              {catchup.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        )}

        {inningsSummary && (
          <div className="rounded-lg border border-white/10 bg-[#12161f] p-3 text-xs text-slate-200">
            <div className="mb-1 flex items-center justify-between font-semibold text-white">
              <span>Innings {inningsSummary.innings} Summary</span>
              <button onClick={() => setInningsSummary(null)} className="text-[11px] text-slate-400 hover:text-white">
                Dismiss
              </button>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
              {inningsSummary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <main className="flex-1 px-4 pt-4">
        {activeTab === 'feed' && (
          <div className="space-y-4">
            <WormChart overByOver={scorecard?.overByOver || []} />

            {scorecard && (scorecard.batsmen.length > 0 || scorecard.bowlers.length > 0) && (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Batter</th>
                        <th className="px-2 py-2 text-right">R</th>
                        <th className="px-2 py-2 text-right">B</th>
                        <th className="px-2 py-2 text-right">4s</th>
                        <th className="px-2 py-2 text-right">6s</th>
                        <th className="px-3 py-2 text-right">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {scorecard.batsmen.slice(0, 4).map((b) => (
                        <tr key={b.name}>
                          <td className="truncate px-3 py-2 font-medium text-slate-200">
                            {b.name}
                            {!b.out && <span className="ml-1 text-emerald-400">*</span>}
                          </td>
                          <td className="tabular-nums px-2 py-2 text-right font-bold text-white">{b.runs}</td>
                          <td className="tabular-nums px-2 py-2 text-right text-slate-400">{b.balls}</td>
                          <td className="tabular-nums px-2 py-2 text-right text-slate-400">{b.fours}</td>
                          <td className="tabular-nums px-2 py-2 text-right text-slate-400">{b.sixes}</td>
                          <td className="tabular-nums px-3 py-2 text-right text-slate-400">{b.strikeRate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Bowler</th>
                        <th className="px-2 py-2 text-right">O</th>
                        <th className="px-2 py-2 text-right">R</th>
                        <th className="px-2 py-2 text-right">W</th>
                        <th className="px-3 py-2 text-right">ECON</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {scorecard.bowlers.slice(0, 4).map((bw) => (
                        <tr key={bw.name}>
                          <td className="truncate px-3 py-2 font-medium text-slate-200">{bw.name}</td>
                          <td className="tabular-nums px-2 py-2 text-right text-slate-400">{bw.overs}</td>
                          <td className="tabular-nums px-2 py-2 text-right text-slate-400">{bw.runs}</td>
                          <td className="tabular-nums px-2 py-2 text-right font-bold text-white">{bw.wickets}</td>
                          <td className="tabular-nums px-3 py-2 text-right text-slate-400">{bw.economy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
              <div className="border-b border-white/[0.06] px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ball-by-Ball Commentary
              </div>
              {recentBalls.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Waiting for the first delivery...
                </div>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {recentBalls.map((b) => (
                    <div key={b.seq} className="flex items-start gap-3 px-3.5 py-3">
                      <BallBead ball={b} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-white">
                            <span className="tabular-nums mr-1.5 text-slate-400">{b.over - 1}.{b.ballInOver}</span>
                            {b.bowler} to {b.batsman}
                          </span>
                          <span className="tabular-nums text-[10px] text-slate-600">#{b.seq}</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-300">
                          {b.commentary || 'Updating commentary...'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'real' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Live International &amp; League Scores
              </h2>
              <button
                onClick={fetchRealMatches}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#12161f] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/[0.06]"
              >
                <RefreshCw className={`h-3 w-3 ${realLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>

            {!realConfigured ? (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-xs text-amber-100">
                <p className="font-semibold text-amber-300">CRICAPI_KEY not configured yet</p>
                <p className="mt-1 text-slate-300">
                  Add a free <code>CRICAPI_KEY</code> from{' '}
                  <a href="https://cricketdata.org" target="_blank" rel="noreferrer" className="text-white underline">
                    cricketdata.org
                  </a>{' '}
                  in your Render Environment Variables (or <code>server/.env</code>) to stream live scores here.
                </p>
              </div>
            ) : realLoading && realMatches.length === 0 ? (
              <div className="h-24 animate-pulse rounded-lg bg-[#12161f]" />
            ) : realMatches.length === 0 ? (
              <div className="rounded-lg border border-white/[0.07] bg-[#12161f] p-6 text-center text-xs text-slate-500">
                No live matches returned right now.
              </div>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {realMatches.map((m) => {
                  const isSelected = selectedRealMatch?.id === m.id;
                  return (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => {
                      setSelectedRealMatch(m);
                      setAskHistory([]);
                      setPredStatus('');
                    }}
                    className={`rounded-lg border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-emerald-500/60 bg-emerald-500/[0.06]'
                        : 'border-white/[0.07] bg-[#12161f] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
                      <span className="text-slate-500">{m.matchType || 'MATCH'}{isSelected ? ' • ACTIVE' : ''}</span>
                      <span className={m.matchStarted && !m.matchEnded ? 'text-rose-400' : 'text-slate-400'}>
                        {m.matchStarted && !m.matchEnded ? '● LIVE' : m.matchEnded ? 'FINAL' : 'UPCOMING'}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-bold text-white">{m.name}</div>
                    {m.score?.length > 0 && (
                      <div className="mt-2.5 space-y-1 border-t border-white/[0.05] pt-2">
                        {m.score.map((s, idx) => (
                          <div key={idx} className="flex justify-between text-xs">
                            <span className="truncate pr-2 text-slate-400">{s.inning}</span>
                            <span className="tabular-nums font-bold text-white">
                              {s.r}/{s.w} <span className="font-normal text-slate-400">({s.o})</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="mt-2 text-[11px] font-medium text-emerald-400">{m.status}</div>
                  </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'predict' && (() => {
          const displayNextOver = selectedRealMatch
            ? Math.floor(Number(selectedRealMatch.score?.at(-1)?.o || 0)) + 1
            : (scorecard?.nextPredictableOver ?? 1);
          return (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-white/[0.07] bg-[#12161f] p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">
                  Over {displayNextOver} Runs
                </h2>
                <span className="text-[11px] text-slate-400">10 pts exact • 3 pts near</span>
              </div>

              {!selectedRealMatch && avgRecentOver && (
                <p className="mt-2 text-xs text-slate-400">
                  Recent {recentOvers.length}-over avg: <span className="tabular-nums font-semibold text-slate-200">{avgRecentOver} runs/ov</span>
                </p>
              )}

              <form onSubmit={handlePredict} className="mt-4 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  {['0-5', '6-10', '11+'].map((b) => (
                    <button
                      type="button"
                      key={b}
                      onClick={() => setSelectedBucket(b)}
                      className={`rounded-md border py-2.5 font-mono text-xs font-bold transition ${
                        selectedBucket === b
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/10 bg-[#0b0e13] text-slate-300 hover:border-white/20'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-md bg-white py-2 text-xs font-semibold text-[#0b0e13] transition hover:bg-slate-200"
                >
                  {user ? `Lock Over ${displayNextOver} Pick` : 'Sign in to Predict'}
                </button>
              </form>

              {predStatus && <p className="mt-2.5 text-xs text-emerald-400">{predStatus}</p>}
            </div>

            <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
              <div className="border-b border-white/[0.06] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Standings
              </div>
              {leaderboard.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">No predictions settled yet.</p>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {leaderboard.map((row, idx) => (
                    <div key={row.userId} className="flex items-center justify-between px-4 py-2.5 text-xs">
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums w-4 font-bold text-slate-500">{idx + 1}</span>
                        <span className="font-medium text-slate-200">{row.name}</span>
                      </div>
                      <span className="tabular-nums font-bold text-white">{row.points} pts</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          );
        })()}

        {activeTab === 'chat' && (
          <div className="flex h-[58vh] flex-col overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Match Lounge
              </span>
              <span className="text-[11px] text-slate-500">Moderated • 5 msgs / 10s</span>
            </div>
            <div className="flex-1 divide-y divide-white/[0.04] overflow-y-auto px-4 py-2">
              {chatMessages.length === 0 ? (
                <p className="pt-10 text-center text-xs text-slate-500">No messages yet.</p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="py-2 text-xs">
                    <span className="font-semibold text-slate-200">{m.userName}</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span className="text-slate-300">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            {chatError && (
              <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> {chatError}
              </div>
            )}
            <form onSubmit={handleSendChat} className="flex gap-2 border-t border-white/[0.06] bg-[#0b0e13]/40 p-3">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={user ? 'Write a message...' : 'Sign in to join the lounge...'}
                className="flex-1 rounded-md border border-white/10 bg-[#0b0e13] px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="rounded-md bg-white px-3.5 py-2 text-[#0b0e13] transition hover:bg-slate-200"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}

        {activeTab === 'ask' && (
          <div className="flex h-[58vh] flex-col overflow-hidden rounded-lg border border-white/[0.07] bg-[#12161f]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Match Stats Q&amp;A
              </span>
              <span className="text-[11px] text-slate-500">Verified from ball log</span>
            </div>
            <div className="flex flex-wrap gap-1.5 border-b border-white/[0.05] px-3.5 py-2">
              {['Who is the top scorer?', 'Who has the most wickets?', 'What is the run rate?'].map((q) => (
                <button
                  key={q}
                  onClick={() => askMatch(q)}
                  className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                >
                  {q}
                </button>
              ))}
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
              {askHistory.length === 0 ? (
                <p className="pt-10 text-center text-xs text-slate-500">
                  Ask about any player, score, or run rate in the current match.
                </p>
              ) : (
                askHistory.map((item, idx) => (
                  <div
                    key={idx}
                    className={`rounded-md px-3 py-2 text-xs ${
                      item.role === 'user'
                        ? 'ml-10 bg-white/[0.08] text-white'
                        : 'mr-10 border border-white/[0.07] bg-[#0b0e13] text-slate-200'
                    }`}
                  >
                    {item.text}
                  </div>
                ))
              )}
              {askLoading && <div className="text-xs text-slate-500">Querying scorecard...</div>}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askMatch();
              }}
              className="flex gap-2 border-t border-white/[0.06] bg-[#0b0e13]/40 p-3"
            >
              <button
                type="button"
                onClick={startVoiceAsk}
                aria-label="Voice query"
                className={`rounded-md border px-3 py-2 transition ${
                  listening
                    ? 'border-rose-500 bg-rose-500/20 text-rose-300'
                    : 'border-white/10 bg-[#0b0e13] text-slate-300 hover:text-white'
                }`}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
              <input
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask a match question..."
                className="flex-1 rounded-md border border-white/10 bg-[#0b0e13] px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Submit question"
                className="rounded-md bg-white px-3.5 py-2 text-[#0b0e13] transition hover:bg-slate-200"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-3xl border-t border-white/[0.07] bg-[#0b0e13]/95 backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-semibold transition ${
              activeTab === id ? 'text-white' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Icon className={`h-4 w-4 ${activeTab === id ? 'text-emerald-400' : ''}`} />
            {label}
          </button>
        ))}
      </nav>

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onAuthSuccess={setUser} />}
    </div>
  );
}

