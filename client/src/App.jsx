import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Check,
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
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { apiFetch, clearAuth, getSavedAuth, getWsUrl, loadOfflineState, saveOfflineState } from './api.js';
import AuthModal from './components/AuthModal.jsx';
import WormChart from './components/WormChart.jsx';

const MATCH_ID = 'demo';

const CREST_PALETTE = [
  'bg-sky-600 text-white',
  'bg-orange-600 text-white',
  'bg-amber-400 text-slate-950',
  'bg-rose-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-500 text-slate-950',
];

function getTeamCrestClass(name = '') {
  const upper = name.toUpperCase();
  if (upper.startsWith('IND')) return 'bg-sky-600 text-white';
  if (upper.startsWith('AUS')) return 'bg-amber-400 text-slate-950';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return CREST_PALETTE[Math.abs(hash) % CREST_PALETTE.length];
}

function getTeamCode(name = '') {
  const clean = name.replace(/[^a-zA-Z ]/g, '').trim();
  if (!clean) return 'TM';
  const words = clean.split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase().slice(0, 3);
  return clean.slice(0, 3).toUpperCase();
}

function BallBead({ ball, compact = false }) {
  const size = compact ? 'h-6 w-6 text-[10px]' : 'h-7 w-7 text-[11px]';
  if (ball.wicket) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-rose-600 font-mono font-bold text-white shadow-sm shadow-rose-950/50 ${size}`}>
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
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-orange-500 font-mono font-bold text-slate-950 shadow-sm shadow-orange-950/50 ${size}`}>
        6
      </span>
    );
  }
  if (ball.runs === 4) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center rounded-full border border-orange-500/50 bg-orange-500/15 font-mono font-bold text-orange-400 ${size}`}>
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
  const [realFilter, setRealFilter] = useState('all');
  const [feedFilter, setFeedFilter] = useState('all');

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
  const [realError, setRealError] = useState('');
  const [realLoading, setRealLoading] = useState(false);

  const activeMatchId = selectedRealMatch?.id || null;

  const lastSeqRef = useRef(-1);
  const wsRef = useRef(null);
  const wicketAlertsRef = useRef(false);
  wicketAlertsRef.current = wicketAlerts;

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const ballsData = await apiFetch(`/api/matches/${MATCH_ID}/balls`);
        if (!active) return;
        const list = ballsData.balls || [];
        setBalls(list);
        if (list.length > 0) lastSeqRef.current = list[list.length - 1].seq;
        setScorecard(ballsData.scorecard);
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
      setRealError(data.error || '');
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
    const id = setInterval(fetchRealMatches, 120_000);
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
          apiFetch(`/api/matches/${activeMatchId}/leaderboard`)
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
    if (!selectedRealMatch?.id) {
      setPredStatus('Select a match from Live Scores first.');
      return;
    }
    const targetOver = Math.floor(Number(selectedRealMatch.score?.at(-1)?.o || 0)) + 1;
    const targetInnings = Math.max(1, selectedRealMatch.score?.length || 1);
    setPredStatus('');
    try {
      await apiFetch(`/api/matches/${selectedRealMatch.id}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: targetInnings,
          over: targetOver,
          bucket: selectedBucket,
        }),
      });
      setPredStatus(`Locked ${selectedBucket} runs for Over ${targetOver}`);
      const lb = await apiFetch(`/api/matches/${selectedRealMatch.id}/leaderboard`);
      setLeaderboard(lb.leaderboard || []);
    } catch (err) {
      setPredStatus(err.message);
    }
  }

  async function handleSendChat(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    if (!selectedRealMatch?.id) {
      setChatError('Select a match from Live Scores first.');
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    setChatError('');
    try {
      const res = await apiFetch(`/api/matches/${selectedRealMatch.id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      if (res.message) {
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
    if (!selectedRealMatch?.id) {
      setAskHistory((prev) => [...prev, { role: 'ai', text: 'Select a match from Live Scores first.' }]);
      return;
    }
    setAskLoading(true);
    setAskInput('');
    setAskHistory((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const data = await apiFetch(`/api/matches/${selectedRealMatch.id}/ask`, {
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

  const filteredRealMatches = realMatches.filter((m) => {
    if (realFilter === 'live') return m.matchStarted && !m.matchEnded;
    if (realFilter === 'final') return m.matchEnded;
    return true;
  });

  const navItems = [
    { id: 'real', label: 'Live Scores', icon: Globe },
    { id: 'feed', label: 'Match Centre', icon: Activity },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Lounge', icon: MessageSquare },
    { id: 'ask', label: 'Stats Q&A', icon: Search },
  ];

  return (
    <div className="min-h-screen bg-[#0b0e13] bg-[radial-gradient(ellipse_80%_40%_at_50%_-10%,rgba(249,115,22,0.11),transparent)]">
      <div className="mx-auto flex min-h-screen max-w-4xl flex-col pb-20 md:pb-10">
        <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0b0e13]/90 backdrop-blur-xl">
          <div className="pointer-events-none fixed inset-x-0 top-20 z-40 mx-auto h-24 max-w-4xl overflow-hidden">
            {reactions.map((r) => (
              <span key={r.id} style={{ left: `${r.left}%` }} className="animate-float-up absolute bottom-0 text-xl">
                {r.emoji}
              </span>
            ))}
          </div>

          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-orange-400" />
                <span className="text-sm font-extrabold tracking-tight text-white">KRIKBUZZ</span>
              </div>
              <span className="h-3.5 w-px bg-white/10" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-slate-300">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsStatus === 'live' ? 'bg-rose-500 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                {wsStatus === 'live' ? 'LIVE FEED' : 'RECONNECTING'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={toggleWicketAlerts}
                title="Wicket Alerts"
                aria-label="Toggle wicket notifications"
                className={`rounded-lg border p-1.5 transition ${
                  wicketAlerts
                    ? 'border-orange-500/30 bg-orange-500/15 text-orange-400'
                    : 'border-white/[0.07] bg-white/[0.02] text-slate-400 hover:text-white'
                }`}
              >
                {wicketAlerts ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
              </button>

              {user?.role === 'admin' && (
                <button
                  onClick={handleAdminSimulate}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                >
                  <User className="h-3.5 w-3.5 text-orange-400" />
                  <span className="max-w-[90px] truncate">{user.name}</span>
                  <LogOut className="h-3 w-3 text-slate-500" />
                </button>
              ) : (
                <button
                  onClick={() => setShowAuth(true)}
                  className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0b0e13] transition hover:bg-slate-200"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>

          {activeTab !== 'real' && (
            <div className="border-t border-white/[0.05] px-4 py-3.5" aria-live="polite">
              {activeTab === 'feed' ? (
                loading ? (
                  <div className="h-16 animate-pulse rounded-lg bg-[#12161f]" />
                ) : scorecard ? (
                  <div>
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold tracking-tight ${getTeamCrestClass(
                            scorecard.battingTeam
                          )}`}
                        >
                          {scorecard.battingTeam}
                        </div>
                        <div>
                          <div className="text-[11px] font-medium text-slate-400">
                            {scorecard.battingTeam} vs {scorecard.bowlingTeam} • Innings {scorecard.innings}
                          </div>
                          <div className="mt-0.5 flex items-baseline gap-2">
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
                        <div className="tabular-nums text-lg font-bold text-white">
                          {scorecard.runRate.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5">
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          This Spell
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
                            className="rounded-md px-1.5 py-0.5 text-xs transition hover:bg-white/[0.08] active:scale-95"
                            aria-label={`React ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 flex justify-between text-[10px] font-medium text-slate-500">
                          <span>{scorecard.bowlingTeam} control</span>
                          <span>{scorecard.battingTeam} momentum</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-orange-500 transition-all duration-500"
                            style={{ width: `${momentumPct}%` }}
                          />
                        </div>
                      </div>

                      {scorecard.winProbability && (
                        <div>
                          <div className="mb-1 flex justify-between text-[10px] font-semibold">
                            <span className="text-orange-400">
                              {scorecard.battingTeam} {scorecard.winProbability.batting}%
                            </span>
                            <span className="text-slate-500">Win Prob</span>
                            <span className="text-sky-400">
                              {scorecard.bowlingTeam} {scorecard.winProbability.bowling}%
                            </span>
                          </div>
                          <div className="flex h-1 w-full overflow-hidden rounded-full bg-sky-500/40">
                            <div
                              className="h-full bg-orange-500 transition-all duration-500"
                              style={{ width: `${scorecard.winProbability.batting}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : null
              ) : selectedRealMatch ? (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold tracking-tight ${getTeamCrestClass(
                        selectedRealMatch.teams?.[0] || selectedRealMatch.name
                      )}`}
                    >
                      {getTeamCode(selectedRealMatch.teams?.[0] || selectedRealMatch.name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
                        <span>{selectedRealMatch.name}</span>
                        <button
                          onClick={() => setActiveTab('real')}
                          className="text-orange-400 underline-offset-2 hover:underline"
                        >
                          Switch
                        </button>
                      </div>
                      {selectedRealMatch.score?.at(-1) ? (
                        <div className="mt-0.5 flex items-baseline gap-2">
                          <span className="tabular-nums text-2xl font-extrabold tracking-tight text-white md:text-3xl">
                            {selectedRealMatch.score.at(-1).r}/{selectedRealMatch.score.at(-1).w}
                          </span>
                          <span className="tabular-nums text-xs font-medium text-slate-400">
                            ({selectedRealMatch.score.at(-1).o} ov)
                          </span>
                        </div>
                      ) : (
                        <div className="mt-0.5 text-sm font-semibold text-white">{selectedRealMatch.status}</div>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-orange-400">
                      {selectedRealMatch.matchType || 'MATCH'}
                    </div>
                    <div className="text-xs font-medium text-slate-300">{selectedRealMatch.status}</div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>No match selected yet.</span>
                  <button
                    onClick={() => setActiveTab('real')}
                    className="font-semibold text-orange-400 hover:underline"
                  >
                    Browse Live Scores
                  </button>
                </div>
              )}
            </div>
          )}

          <nav className="hidden border-t border-white/[0.06] px-4 md:flex md:gap-2" aria-label="Desktop navigation">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
                  activeTab === id
                    ? 'border-orange-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${activeTab === id ? 'text-orange-400' : 'text-slate-500'}`} />
                {label}
              </button>
            ))}
          </nav>
        </header>

        <div className="space-y-2 px-4 pt-3">
          {errorBanner && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200" role="alert">
              {errorBanner}
            </div>
          )}

          {catchup && (
            <div className="rounded-lg border border-sky-500/25 bg-sky-500/[0.07] p-3.5 text-xs text-slate-200">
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
            <div className="rounded-lg border border-white/10 bg-[#12161f] p-3.5 text-xs text-slate-200">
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
                  <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5">Batter</th>
                          <th className="px-2 py-2.5 text-right">R</th>
                          <th className="px-2 py-2.5 text-right">B</th>
                          <th className="px-2 py-2.5 text-right">4s</th>
                          <th className="px-2 py-2.5 text-right">6s</th>
                          <th className="px-3.5 py-2.5 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {scorecard.batsmen.slice(0, 4).map((b) => (
                          <tr key={b.name}>
                            <td className="truncate px-3.5 py-2.5 font-medium text-slate-200">
                              {b.name}
                              {!b.out && <span className="ml-1 text-orange-400">*</span>}
                            </td>
                            <td className="tabular-nums px-2 py-2.5 text-right font-bold text-white">{b.runs}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right text-slate-400">{b.balls}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right text-slate-400">{b.fours}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right text-slate-400">{b.sixes}</td>
                            <td className="tabular-nums px-3.5 py-2.5 text-right text-slate-400">{b.strikeRate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5">Bowler</th>
                          <th className="px-2 py-2.5 text-right">O</th>
                          <th className="px-2 py-2.5 text-right">R</th>
                          <th className="px-2 py-2.5 text-right">W</th>
                          <th className="px-3.5 py-2.5 text-right">ECON</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {scorecard.bowlers.slice(0, 4).map((bw) => (
                          <tr key={bw.name}>
                            <td className="truncate px-3.5 py-2.5 font-medium text-slate-200">{bw.name}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right text-slate-400">{bw.overs}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right text-slate-400">{bw.runs}</td>
                            <td className="tabular-nums px-2 py-2.5 text-right font-bold text-white">{bw.wickets}</td>
                            <td className="tabular-nums px-3.5 py-2.5 text-right text-slate-400">{bw.economy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Ball-by-Ball Commentary
                  </span>
                  <div className="flex rounded-md border border-white/[0.08] bg-[#0b0e13] p-0.5 text-[10px] font-semibold">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'highlights', label: '4s, 6s & W' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFeedFilter(f.id)}
                        className={`rounded px-2 py-0.5 transition ${
                          feedFilter === f.id ? 'bg-orange-500/20 text-orange-300' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {(() => {
                  const displayedBalls = feedFilter === 'highlights'
                    ? recentBalls.filter((b) => b.wicket || b.runs === 4 || b.runs === 6)
                    : recentBalls;
                  if (displayedBalls.length === 0) {
                    return (
                      <div className="p-6 text-center text-xs text-slate-500">
                        {feedFilter === 'highlights' ? 'No boundaries or wickets yet.' : 'Waiting for the first delivery...'}
                      </div>
                    );
                  }
                  return (
                  <div className="divide-y divide-white/[0.05]">
                    {displayedBalls.map((b) => (
                      <div key={b.seq} className="flex items-start gap-3 px-4 py-3">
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
                  );
                })()}
              </div>
            </div>
          )}

          {activeTab === 'real' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-base font-bold tracking-tight text-white">International &amp; League Scores</h1>
                  <p className="text-xs text-slate-400">Select any match to predict overs, chat, or query live stats</p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex rounded-lg border border-white/[0.08] bg-[#12161f] p-0.5 text-[11px] font-medium">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'live', label: 'Live' },
                      { id: 'final', label: 'Final' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setRealFilter(f.id)}
                        className={`rounded-md px-2.5 py-1 transition ${
                          realFilter === f.id ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={fetchRealMatches}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#12161f] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06]"
                  >
                    <RefreshCw className={`h-3 w-3 ${realLoading ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                </div>
              </div>

              {realError && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200" role="alert">
                  CricAPI notice: {realError}
                </div>
              )}

              {!realConfigured ? (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-xs text-amber-100">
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
                <div className="grid gap-3 md:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-36 animate-pulse rounded-xl border border-white/[0.05] bg-[#12161f]" />
                  ))}
                </div>
              ) : filteredRealMatches.length === 0 ? (
                <div className="rounded-xl border border-white/[0.07] bg-[#12161f] p-8 text-center text-xs text-slate-500">
                  No matches found for this filter.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredRealMatches.map((m) => {
                    const isSelected = selectedRealMatch?.id === m.id;
                    const teamA = m.teams?.[0] || 'Team A';
                    const teamB = m.teams?.[1] || 'Team B';
                    const scoreA = m.score?.[0];
                    const scoreB = m.score?.[1];
                    const isLive = m.matchStarted && !m.matchEnded;

                    return (
                      <button
                        type="button"
                        key={m.id}
                        onClick={() => {
                          setSelectedRealMatch(m);
                          setAskHistory([]);
                          setPredStatus('');
                        }}
                        className={`group rounded-xl border p-4 text-left transition ${
                          isSelected
                            ? 'border-orange-500/50 bg-[#141c24] shadow-lg shadow-orange-950/20'
                            : 'border-white/[0.07] bg-[#12161f] hover:border-white/20 hover:bg-[#151a25]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
                          <span className="text-slate-400">
                            {m.matchType || 'MATCH'}
                            {m.venue ? ` • ${m.venue.split(',')[0]}` : ''}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
                              isLive
                                ? 'bg-rose-500/15 text-rose-400'
                                : 'bg-white/[0.05] text-slate-400'
                            }`}
                          >
                            {isLive && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />}
                            {isLive ? 'LIVE' : m.matchEnded ? 'FINAL' : 'UPCOMING'}
                          </span>
                        </div>

                        <div className="mt-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <span className={`flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold ${getTeamCrestClass(teamA)}`}>
                                {getTeamCode(teamA)}
                              </span>
                              <span className="text-sm font-semibold text-white">{teamA}</span>
                            </div>
                            {scoreA && (
                              <span className="tabular-nums text-sm font-bold text-white">
                                {scoreA.r}/{scoreA.w} <span className="text-xs font-normal text-slate-400">({scoreA.o})</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <span className={`flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold ${getTeamCrestClass(teamB)}`}>
                                {getTeamCode(teamB)}
                              </span>
                              <span className="text-sm font-semibold text-slate-200">{teamB}</span>
                            </div>
                            {scoreB && (
                              <span className="tabular-nums text-sm font-bold text-slate-200">
                                {scoreB.r}/{scoreB.w} <span className="text-xs font-normal text-slate-400">({scoreB.o})</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[11px]">
                          <span className="truncate pr-2 font-medium text-orange-400">{m.status}</span>
                          {isSelected && (
                            <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-orange-300">
                              <Check className="h-3 w-3" /> Active
                            </span>
                          )}
                        </div>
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
                <div className="rounded-xl border border-white/[0.07] bg-[#12161f] p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-white">Predict Over {displayNextOver}</h2>
                      <p className="mt-0.5 text-xs text-slate-400">10 pts exact bucket • 3 pts adjacent</p>
                    </div>
                    <Target className="h-4 w-4 text-orange-400" />
                  </div>

                  {!selectedRealMatch && scorecard && (
                    <div className="mt-3 rounded-lg bg-[#0b0e13] px-3 py-2.5 text-xs">
                      <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                        <span>Current Over Progress</span>
                        <span className="tabular-nums font-semibold text-orange-300">
                          Ball {scorecard.ballsInCurrentOver ?? 0} of 6
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className="h-full rounded-full bg-orange-500 transition-all duration-300"
                          style={{ width: `${Math.round(((scorecard.ballsInCurrentOver ?? 0) / 6) * 100)}%` }}
                        />
                      </div>
                      {avgRecentOver && (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Recent {recentOvers.length}-over avg: <span className="tabular-nums font-semibold text-white">{avgRecentOver} runs/ov</span>
                        </p>
                      )}
                    </div>
                  )}

                  <form onSubmit={handlePredict} className="mt-4 space-y-3">
                    <div className="grid grid-cols-3 gap-2.5">
                      {[
                        { id: '0-5', sub: 'Tight' },
                        { id: '6-10', sub: 'Steady' },
                        { id: '11+', sub: 'Big Over' },
                      ].map((b) => (
                        <button
                          type="button"
                          key={b.id}
                          onClick={() => setSelectedBucket(b.id)}
                          className={`rounded-lg border py-3 text-center transition ${
                            selectedBucket === b.id
                              ? 'border-orange-500 bg-orange-500/15 text-orange-300'
                              : 'border-white/10 bg-[#0b0e13] text-slate-300 hover:border-white/20'
                          }`}
                        >
                          <div className="font-mono text-sm font-bold">{b.id}</div>
                          <div className="mt-0.5 text-[10px] text-slate-400">{b.sub}</div>
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-white py-2.5 text-xs font-semibold text-[#0b0e13] transition hover:bg-slate-200"
                    >
                      {user ? `Lock Over ${displayNextOver} Pick` : 'Sign in to Predict'}
                    </button>
                  </form>

                  {predStatus && <p className="mt-3 text-xs font-medium text-orange-400">{predStatus}</p>}
                </div>

                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
                  <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Match Standings
                    </span>
                    <Trophy className="h-3.5 w-3.5 text-amber-400" />
                  </div>
                  {leaderboard.length === 0 ? (
                    <p className="p-5 text-xs text-slate-500">No predictions settled yet for this match.</p>
                  ) : (
                    <div className="divide-y divide-white/[0.05]">
                      {leaderboard.map((row, idx) => (
                        <div key={row.userId} className="flex items-center justify-between px-4 py-3 text-xs">
                          <div className="flex items-center gap-3">
                            <span
                              className={`tabular-nums flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold ${
                                idx === 0
                                  ? 'bg-amber-400/20 text-amber-300'
                                  : idx === 1
                                  ? 'bg-slate-400/20 text-slate-300'
                                  : idx === 2
                                  ? 'bg-orange-500/20 text-orange-300'
                                  : 'text-slate-500'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="font-medium text-slate-200">{row.name}</span>
                            {row.streak >= 2 && (
                              <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold text-orange-300">
                                🔥 {row.streak}x
                              </span>
                            )}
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
            <div className="flex h-[58vh] flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Match Lounge
                </span>
                <span className="text-[11px] text-slate-500">AI Moderated • 5 msgs / 10s</span>
              </div>
              <div className="flex-1 divide-y divide-white/[0.04] overflow-y-auto px-4 py-2">
                {chatMessages.length === 0 ? (
                  <p className="pt-12 text-center text-xs text-slate-500">No messages yet. Start the discussion.</p>
                ) : (
                  chatMessages.map((m) => (
                    <div key={m.id} className="flex items-start gap-2.5 py-2.5 text-xs">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[10px] font-bold text-slate-300">
                        {(m.userName || 'F').slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-white">{m.userName}</span>
                        <p className="mt-0.5 text-slate-300">{m.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {chatError && (
                <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> {chatError}
                </div>
              )}
              <form onSubmit={handleSendChat} className="flex gap-2 border-t border-white/[0.06] bg-[#0b0e13]/50 p-3">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={user ? 'Write a message...' : 'Sign in to join the lounge...'}
                  className="flex-1 rounded-lg border border-white/10 bg-[#0b0e13] px-3.5 py-2 text-xs text-white placeholder:text-slate-600 focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="rounded-lg bg-white px-4 py-2 text-[#0b0e13] transition hover:bg-slate-200"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}

          {activeTab === 'ask' && (
            <div className="flex h-[58vh] flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-[#12161f]">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Match Stats Q&amp;A
                </span>
                <span className="text-[11px] text-slate-500">Strictly grounded in match data</span>
              </div>
              <div className="flex flex-wrap gap-1.5 border-b border-white/[0.05] px-4 py-2.5">
                {['What is the score?', 'Who is the top scorer?', 'Who has the most wickets?'].map((q) => (
                  <button
                    key={q}
                    onClick={() => askMatch(q)}
                    className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                {askHistory.length === 0 ? (
                  <p className="pt-12 text-center text-xs text-slate-500">
                    Ask any question about the active match — or tap the mic for voice input.
                  </p>
                ) : (
                  askHistory.map((item, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                        item.role === 'user'
                          ? 'ml-12 bg-white/[0.08] text-white'
                          : 'mr-12 border border-white/[0.07] bg-[#0b0e13] text-slate-200'
                      }`}
                    >
                      {item.text}
                    </div>
                  ))
                )}
                {askLoading && <div className="text-xs text-slate-500">Querying match data...</div>}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  askMatch();
                }}
                className="flex gap-2 border-t border-white/[0.06] bg-[#0b0e13]/50 p-3"
              >
                <button
                  type="button"
                  onClick={startVoiceAsk}
                  aria-label="Voice query"
                  className={`rounded-lg border px-3 py-2 transition ${
                    listening
                      ? 'border-rose-500 bg-rose-500/20 text-rose-300 ring-2 ring-rose-500/30'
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
                  className="flex-1 rounded-lg border border-white/10 bg-[#0b0e13] px-3.5 py-2 text-xs text-white placeholder:text-slate-600 focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Submit question"
                  className="rounded-lg bg-white px-4 py-2 text-[#0b0e13] transition hover:bg-slate-200"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </main>

        <nav
          className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-4xl border-t border-white/[0.07] bg-[#0b0e13]/95 backdrop-blur-xl md:hidden"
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
              <Icon className={`h-4 w-4 ${activeTab === id ? 'text-orange-400' : ''}`} />
              {label}
            </button>
          ))}
        </nav>

        {showAuth && <AuthModal onClose={() => setShowAuth(false)} onAuthSuccess={setUser} />}
      </div>
    </div>
  );
}
