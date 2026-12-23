import React from 'react';
import { Sliders, Save, RotateCcw, Clock, Layers, Sparkles } from 'lucide-react';

export const DEFAULT_HYPERPARAMS = {
  maxConsecutivePeriods: 3,
  maxConsecutiveStudentPeriods: 4,
  preferredTimeWindow: 'any',
  preferredPeriodIndices: [],
  avoidSameSubjectSameDay: true,
  weights: {
    consecutiveTeaching: 1,
    preferredSlots: 1,
    gaps: 1,
    workloadBalance: 1,
    distribution: 1,
    earlyLate: 1
  },
  timeLimitMs: 10000,
  nodeLimit: 500000
};

const WEIGHT_META = {
  consecutiveTeaching: {
    label: 'Consecutive Class Avoidance',
    desc: 'Penalizes back-to-back streaks exceeding the consecutive limit'
  },
  preferredSlots: {
    label: 'Preferred Slots Priority',
    desc: 'Honors faculty preferred slots, time window & selected period pills'
  },
  gaps: {
    label: 'Minimize Student Idle Gaps',
    desc: 'Packs daily batch lectures tightly without free mid-day holes'
  },
  workloadBalance: {
    label: 'Teacher Workload Balance',
    desc: 'Evenly distributes each faculty member’s teaching hours across days'
  },
  distribution: {
    label: 'Weekly Subject Spread',
    desc: 'Balances total daily classes evenly across Monday–Friday'
  },
  earlyLate: {
    label: 'Avoid Extreme Edge Periods',
    desc: 'Softly avoids overpacking the very first and last period of the day'
  }
};

const TIME_WINDOWS = [
  { value: 'any', label: 'Balanced (Any Slot)' },
  { value: 'morning', label: 'Morning Priority' },
  { value: 'midday', label: 'Mid-Day Focus' },
  { value: 'afternoon', label: 'Afternoon Priority' }
];

export default function HyperparameterPanel({
  config,
  onChange,
  periods = [],
  onSaveDefaults,
  saving = false,
  savedMsg = null,
  onResetDefaults,
  showEngineLimits = true,
  compact = false
}) {
  const safeConfig = {
    ...DEFAULT_HYPERPARAMS,
    ...config,
    weights: {
      ...DEFAULT_HYPERPARAMS.weights,
      ...(config?.weights || {})
    }
  };

  const teachingPeriods = (Array.isArray(periods) ? periods : [])
    .map((p, idx) => ({
      idx,
      label: p.label || `P${idx + 1}`,
      timeRange: p.timeRange || (p.start && p.end ? `${p.start}–${p.end}` : ''),
      isBreak: !!p.isBreak
    }))
    .filter(p => !p.isBreak);

  const togglePreferredPeriod = (idx) => {
    const current = Array.isArray(safeConfig.preferredPeriodIndices) ? safeConfig.preferredPeriodIndices : [];
    const next = current.includes(idx)
      ? current.filter(i => i !== idx)
      : [...current, idx].sort((a, b) => a - b);
    onChange({ ...safeConfig, preferredPeriodIndices: next });
  };

  return (
    <div className={`${compact ? 'p-4 bg-slate-50 border border-slate-200 rounded-xl' : ''} space-y-4`}>
      {/* Consecutive Class & Day Rules */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pb-3 border-b border-slate-200">
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              <span>Max Consecutive Teacher Classes</span>
            </label>
            <input
              type="number"
              min="2"
              max="6"
              value={safeConfig.maxConsecutivePeriods}
              onChange={(e) => onChange({
                ...safeConfig,
                maxConsecutivePeriods: Math.min(6, Math.max(2, parseInt(e.target.value, 10) || 3))
              })}
              className="w-14 px-2 py-1 text-xs font-bold border border-slate-300 rounded-md bg-white text-center"
            />
          </div>
          <p className="text-[11px] text-slate-500">Prevents teacher fatigue beyond this many back-to-back classes.</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Max Consecutive Student Classes</span>
            </label>
            <input
              type="number"
              min="2"
              max="6"
              value={safeConfig.maxConsecutiveStudentPeriods}
              onChange={(e) => onChange({
                ...safeConfig,
                maxConsecutiveStudentPeriods: Math.min(6, Math.max(2, parseInt(e.target.value, 10) || 4))
              })}
              className="w-14 px-2 py-1 text-xs font-bold border border-slate-300 rounded-md bg-white text-center"
            />
          </div>
          <p className="text-[11px] text-slate-500">Limits continuous lectures for any student batch before a gap/break.</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-800">Avoid Same Subject Twice/Day</div>
            <p className="text-[11px] text-slate-500">Spreads lectures of the same subject across different weekdays.</p>
          </div>
          <button
            type="button"
            onClick={() => onChange({ ...safeConfig, avoidSameSubjectSameDay: !safeConfig.avoidSameSubjectSameDay })}
            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
              safeConfig.avoidSameSubjectSameDay ? 'bg-sky-600' : 'bg-slate-300'
            }`}
            aria-pressed={safeConfig.avoidSameSubjectSameDay}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                safeConfig.avoidSameSubjectSameDay ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Preferred Slots Settings */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Preferred Time Slot Parameters</span>
            </h4>
            <p className="text-[11px] text-slate-500">
              Combines global time window, selected period pills, and individual faculty preferred slots.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TIME_WINDOWS.map((win) => (
              <button
                key={win.value}
                type="button"
                onClick={() => onChange({ ...safeConfig, preferredTimeWindow: win.value })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                  safeConfig.preferredTimeWindow === win.value
                    ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {win.label}
              </button>
            ))}
          </div>
        </div>

        {teachingPeriods.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-600">
                Preferred Period Slots (click to prioritize specific periods):
              </span>
              {safeConfig.preferredPeriodIndices.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange({ ...safeConfig, preferredPeriodIndices: [] })}
                  className="text-[10px] font-semibold text-sky-600 hover:underline cursor-pointer"
                >
                  Clear selected ({safeConfig.preferredPeriodIndices.length})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {teachingPeriods.map((p) => {
                const active = safeConfig.preferredPeriodIndices.includes(p.idx);
                return (
                  <button
                    key={p.idx}
                    type="button"
                    onClick={() => togglePreferredPeriod(p.idx)}
                    title={p.timeRange || p.label}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-sky-600 text-white border-sky-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}{p.timeRange ? ` (${p.timeRange})` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Soft Constraint Weights (0-10) */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
            <Sliders className="w-3.5 h-3.5 text-sky-600" />
            <span>Optimization Objective Weights (0 = Off, 10 = Maximum Priority)</span>
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(WEIGHT_META).map(([key, meta]) => {
            const val = safeConfig.weights[key] ?? 1;
            return (
              <div key={key} className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-800">{meta.label}</span>
                  <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800">
                    {val}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="10"
                  step="1"
                  value={val}
                  onChange={(e) => onChange({
                    ...safeConfig,
                    weights: {
                      ...safeConfig.weights,
                      [key]: parseInt(e.target.value, 10)
                    }
                  })}
                  className="w-full accent-sky-600 cursor-pointer"
                />
                <p className="text-[10px] text-slate-500 leading-tight">{meta.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Solver Engine Search Bounds + Actions */}
      {(showEngineLimits || onSaveDefaults || onResetDefaults) && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-slate-200">
          {showEngineLimits && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Solver Time Limit (ms)
                </label>
                <input
                  type="number"
                  min="500"
                  max="30000"
                  step="500"
                  value={safeConfig.timeLimitMs}
                  onChange={(e) => onChange({
                    ...safeConfig,
                    timeLimitMs: parseInt(e.target.value, 10) || 10000
                  })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Backtracking Node Limit
                </label>
                <input
                  type="number"
                  min="1000"
                  max="5000000"
                  step="10000"
                  value={safeConfig.nodeLimit}
                  onChange={(e) => onChange({
                    ...safeConfig,
                    nodeLimit: parseInt(e.target.value, 10) || 500000
                  })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>
            </div>
          )}

          {(onSaveDefaults || onResetDefaults) && (
            <div className="flex items-center space-x-2 shrink-0">
              {savedMsg && (
                <span className="text-[11px] font-semibold text-emerald-700 flex items-center space-x-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{savedMsg}</span>
                </span>
              )}
              {onResetDefaults && (
                <button
                  type="button"
                  onClick={onResetDefaults}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
              {onSaveDefaults && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onSaveDefaults}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 text-[11px] font-bold bg-sky-600 hover:bg-sky-700 text-white rounded-lg shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  <span>{saving ? 'Saving...' : 'Save as Defaults'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
