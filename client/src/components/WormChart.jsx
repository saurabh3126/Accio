import React from 'react';

export default function WormChart({ overByOver = [] }) {
  if (!overByOver.length) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-center text-xs text-slate-400">
        Over-by-over chart will appear once deliveries are bowled.
      </div>
    );
  }

  const maxRuns = Math.max(12, ...overByOver.map((o) => o.runs));
  const width = 320;
  const height = 100;
  const barWidth = Math.max(8, Math.min(20, Math.floor((width - 16) / Math.max(overByOver.length, 6)) - 3));

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
        <span className="font-medium text-slate-200">Over-by-Over Runs</span>
        <span className="text-[11px]">Red dot = wicket</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-24 w-full overflow-visible" role="img" aria-label="Over by over runs chart">
        {overByOver.map((ov, idx) => {
          const barHeight = Math.max(4, Math.round((ov.runs / maxRuns) * (height - 24)));
          const x = 8 + idx * (barWidth + 4);
          const y = height - 16 - barHeight;
          const color = ov.runs >= 11 ? '#a855f7' : ov.runs >= 6 ? '#10b981' : '#38bdf8';

          return (
            <g key={ov.over}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx={3} fill={color} opacity="0.9" />
              <text x={x + barWidth / 2} y={height - 4} textAnchor="middle" fontSize="8" fill="#94a3b8">
                {ov.over}
              </text>
              {ov.wickets > 0 && (
                <circle cx={x + barWidth / 2} cy={Math.max(6, y - 5)} r="3.5" fill="#f43f5e" />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
