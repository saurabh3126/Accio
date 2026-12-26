import React from 'react';

export default function WormChart({ overByOver = [] }) {
  if (!overByOver.length) {
    return (
      <div className="rounded-lg border border-white/[0.06] bg-[#12161f] px-4 py-6 text-center text-xs text-slate-500">
        Over-by-over run progression appears after the first delivery.
      </div>
    );
  }

  const maxRuns = Math.max(14, ...overByOver.map((o) => o.runs));
  const width = 340;
  const height = 104;
  const barWidth = Math.max(7, Math.min(18, Math.floor((width - 20) / Math.max(overByOver.length, 8)) - 4));

  return (
    <div className="rounded-lg border border-white/[0.07] bg-[#12161f] p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Scoring by Over
        </span>
        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> 6+
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Wicket
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="h-24 w-full overflow-visible" role="img" aria-label="Over by over scoring chart">
        {/* Subtle horizontal reference lines */}
        <line x1="0" y1={height - 18} x2={width} y2={height - 18} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        <line x1="0" y1={Math.round((height - 18) / 2)} x2={width} y2={Math.round((height - 18) / 2)} stroke="rgba(255,255,255,0.04)" strokeDasharray="3 3" strokeWidth="1" />

        {overByOver.map((ov, idx) => {
          const barHeight = Math.max(3, Math.round((ov.runs / maxRuns) * (height - 28)));
          const x = 6 + idx * (barWidth + 4);
          const y = height - 18 - barHeight;
          const fill = ov.runs >= 11 ? '#22c55e' : ov.runs >= 6 ? '#38bdf8' : '#475569';

          return (
            <g key={ov.over}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx={2} fill={fill} />
              <text x={x + barWidth / 2} y={height - 5} textAnchor="middle" fontSize="8" fill="#64748b" fontFamily="JetBrains Mono, monospace">
                {ov.over}
              </text>
              {ov.wickets > 0 && (
                <circle cx={x + barWidth / 2} cy={Math.max(6, y - 5)} r="3" fill="#f43f5e" />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
