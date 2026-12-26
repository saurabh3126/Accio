import React, { useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, saveAuth } from '../api.js';

export default function AuthModal({ onClose, onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body = mode === 'login' ? { email, password } : { email, password, name };
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      saveAuth(data.token, data.user);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(type) {
    setMode('login');
    setError('');
    if (type === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('admin123');
    } else {
      setEmail('fan@krikbuzz.live');
      setPassword('fan123');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Account sign in">
      <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#12161f] p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold tracking-tight text-white">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {mode === 'login' ? 'Access predictions & match lounge' : 'Join Krikbuzz Live'}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close modal" className="rounded-md p-1.5 text-slate-400 transition hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 text-xs">
          <button type="button" onClick={() => fillDemo('fan')} className="rounded-md border border-white/10 bg-white/[0.03] py-1.5 font-medium text-slate-200 transition hover:bg-white/[0.07]">
            Use Demo Fan
          </button>
          <button type="button" onClick={() => fillDemo('admin')} className="rounded-md border border-white/10 bg-white/[0.03] py-1.5 font-medium text-slate-200 transition hover:bg-white/[0.07]">
            Use Demo Admin
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full rounded-md border border-white/10 bg-[#0b0e13] px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@krikbuzz.live"
              className="w-full rounded-md border border-white/10 bg-[#0b0e13] px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Password</label>
            <input
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full rounded-md border border-white/10 bg-[#0b0e13] px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-md bg-white py-2 text-sm font-semibold text-[#0b0e13] transition hover:bg-slate-200 disabled:opacity-50"
          >
            {loading ? 'Signing in...' : mode === 'login' ? 'Continue' : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-400">
          {mode === 'login' ? 'No account? ' : 'Have an account? '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError('');
            }}
            className="font-semibold text-white underline-offset-2 hover:underline"
          >
            {mode === 'login' ? 'Sign up' : 'Sign in'}
          </button>
        </p>
      </div>
    </div>
  );
}
