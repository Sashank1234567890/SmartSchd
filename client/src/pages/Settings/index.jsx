import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  Calendar,
  Clock,
  Sliders,
  ShieldCheck,
  Save,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Coffee,
  Wand2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SettingsSkeleton } from '../../components/Skeletons';

const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const HARD_CONSTRAINTS = [
  { code: 'H1', name: 'Teacher Clash', desc: 'No teacher may be assigned to more than one session at any period.' },
  { code: 'H2', name: 'Section Clash', desc: 'No section may attend more than one session at any period.' },
  { code: 'H3', name: 'Room Clash', desc: 'No room may host more than one session at any period.' },
  { code: 'H4', name: 'Room Capacity', desc: 'Room capacity must be greater than or equal to section student count.' },
  { code: 'H5', name: 'Room Type Match', desc: 'Session room requirement (Classroom vs Laboratory) must strictly match room type.' },
  { code: 'H6', name: 'Availability', desc: 'Teacher and room must be marked available in their respective D×P matrices.' },
  { code: 'H7', name: 'Completeness', desc: 'Every required session must appear exactly once in assignments or unscheduled.' },
  { code: 'H8', name: 'Consecutive Multi-Period', desc: 'Multi-period sessions (e.g. 2-period labs) must occupy consecutive periods in the same room.' },
  { code: 'H9', name: 'No Break Overlap', desc: 'Sessions must never overlap or straddle configured short or lunch break periods.' },
  { code: 'H10', name: 'Teaching Periods Only', desc: 'Sessions may only be placed inside valid configured teaching period indices.' },
  { code: 'H11', name: 'Teacher Workload Cap', desc: 'Total assigned teaching periods for any teacher must not exceed maxWeeklyPeriods.' }
];

function toMins(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 9 * 60 + 30;
}

function fromMins(total) {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const m = String(wrapped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function getSlotDuration(slot) {
  if (typeof slot.durationMinutes === 'number' && slot.durationMinutes > 0) {
    return slot.durationMinutes;
  }
  const diff = toMins(slot.end) - toMins(slot.start);
  return diff > 0 ? diff : (slot.isBreak ? 45 : 55);
}

function recalculateSlots(startTime, rawSlots) {
  let cursor = toMins(startTime || '09:30');
  let teachNum = 1;
  return rawSlots.map((slot, idx) => {
    const dur = Math.max(5, parseInt(getSlotDuration(slot), 10) || (slot.isBreak ? 30 : 50));
    const start = fromMins(cursor);
    const end = fromMins(cursor + dur);
    cursor += dur;
    const isBreak = Boolean(slot.isBreak);
    let label = slot.label;
    if (!isBreak) {
      if (!label || /^P\d+$/i.test(label.trim())) {
        label = `P${teachNum}`;
      }
      teachNum++;
    } else if (!label) {
      label = slot.breakType === 'lunch' ? 'Lunch Break' : 'Short Break';
    }
    return {
      index: idx,
      label,
      start,
      end,
      durationMinutes: dur,
      isBreak,
      breakType: isBreak ? (slot.breakType || 'lunch') : null
    };
  });
}

function buildSlotsFromSpec({
  startTime = '09:30',
  periodCount = 8,
  periodMinutes = 55,
  breakCount = 1,
  breakMinutes = 45,
  breakAfterPeriod = 4
}) {
  const pCount = Math.max(1, Math.min(14, parseInt(periodCount, 10) || 8));
  const pMin = Math.max(10, Math.min(180, parseInt(periodMinutes, 10) || 50));
  const bCount = Math.max(0, Math.min(4, parseInt(breakCount, 10) || 0));
  const bMin = Math.max(5, Math.min(120, parseInt(breakMinutes, 10) || 30));
  const afterP = Math.max(1, Math.min(pCount, parseInt(breakAfterPeriod, 10) || Math.ceil(pCount / 2)));

  // Determine which teaching period indices get a break right after them (1-based)
  const breakPositions = [];
  if (bCount === 1) {
    breakPositions.push(afterP);
  } else if (bCount > 1) {
    // Primary break (lunch) at afterP; distribute extra breaks evenly
    breakPositions.push(afterP);
    const step = Math.max(1, Math.floor(pCount / (bCount + 1)));
    for (let k = 1; k <= pCount && breakPositions.length < bCount; k++) {
      const candidate = k * step;
      if (candidate >= 1 && candidate < pCount && !breakPositions.includes(candidate)) {
        breakPositions.push(candidate);
      }
    }
    for (let k = 1; k < pCount && breakPositions.length < bCount; k++) {
      if (!breakPositions.includes(k)) breakPositions.push(k);
    }
  }

  const raw = [];
  let breakNum = 1;
  for (let p = 1; p <= pCount; p++) {
    raw.push({
      label: `P${p}`,
      durationMinutes: pMin,
      isBreak: false,
      breakType: null
    });
    if (breakPositions.includes(p)) {
      const isLunch = p === afterP || breakNum === bCount;
      raw.push({
        label: isLunch ? 'Lunch Break' : `Short Break ${bCount > 2 ? breakNum : ''}`.trim(),
        durationMinutes: isLunch ? bMin : Math.min(bMin, 20),
        isBreak: true,
        breakType: isLunch ? 'lunch' : 'short'
      });
      breakNum++;
    }
  }

  return recalculateSlots(startTime, raw);
}

function hydrateTemplatesFromData(data) {
  const days = data?.workingDays?.length ? data.workingDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const basePeriods = data?.periods?.length
    ? data.periods.map((p, i) => ({
        ...p,
        index: i,
        durationMinutes: getSlotDuration(p)
      }))
    : buildSlotsFromSpec({ startTime: '09:30', periodCount: 8, periodMinutes: 55, breakCount: 1, breakMinutes: 45, breakAfterPeriod: 4 });

  if (Array.isArray(data?.dayTemplates) && data.dayTemplates.length > 0) {
    return data.dayTemplates.map((tpl, idx) => {
      const periodsWithDur = (tpl.periods && tpl.periods.length ? tpl.periods : basePeriods).map((p, i) => ({
        ...p,
        index: i,
        durationMinutes: getSlotDuration(p)
      }));
      const teachCount = periodsWithDur.filter(p => !p.isBreak).length;
      const breakCount = periodsWithDur.filter(p => p.isBreak).length;
      const firstTeach = periodsWithDur.find(p => !p.isBreak);
      const firstBreakIdx = periodsWithDur.findIndex(p => p.isBreak);
      const firstBreak = firstBreakIdx !== -1 ? periodsWithDur[firstBreakIdx] : null;
      const teachBeforeBreak = firstBreakIdx > 0
        ? periodsWithDur.slice(0, firstBreakIdx).filter(p => !p.isBreak).length
        : Math.ceil(teachCount / 2);

      return {
        id: tpl.id || `tpl_${idx + 1}`,
        name: tpl.name || `Schedule ${idx + 1}`,
        startTime: tpl.startTime || periodsWithDur[0]?.start || '09:30',
        days: (tpl.days || []).filter(d => days.includes(d)),
        periods: periodsWithDur,
        builder: {
          periodCount: teachCount || 8,
          periodMinutes: firstTeach?.durationMinutes || 50,
          breakCount,
          breakMinutes: firstBreak?.durationMinutes || 45,
          breakAfterPeriod: teachBeforeBreak || 4
        }
      };
    });
  }

  // Legacy migration: infer from dayTimings + basePeriods
  const fullDays = [];
  const earlyDays = [];
  const dtMap = new Map((data?.dayTimings || []).map(dt => [dt.day, dt]));
  for (const d of days) {
    const dt = dtMap.get(d);
    if (dt && Array.isArray(dt.periods) && dt.periods.length > 0) {
      earlyDays.push({ day: d, periods: dt.periods, start: dt.start });
    } else if (dt && typeof dt.maxPeriodIndex === 'number' && dt.maxPeriodIndex < basePeriods.length && dt.end && dt.end < (basePeriods[basePeriods.length - 1]?.end || '17:30')) {
      earlyDays.push({ day: d, periods: basePeriods.slice(0, dt.maxPeriodIndex), start: dt.start });
    } else {
      fullDays.push(d);
    }
  }

  const makeBuilderFromPeriods = (ps) => {
    const teachCount = ps.filter(p => !p.isBreak).length;
    const breakCount = ps.filter(p => p.isBreak).length;
    const firstTeach = ps.find(p => !p.isBreak);
    const firstBreakIdx = ps.findIndex(p => p.isBreak);
    const firstBreak = firstBreakIdx !== -1 ? ps[firstBreakIdx] : null;
    const teachBefore = firstBreakIdx > 0 ? ps.slice(0, firstBreakIdx).filter(p => !p.isBreak).length : Math.ceil(teachCount / 2);
    return {
      periodCount: teachCount || 6,
      periodMinutes: firstTeach ? getSlotDuration(firstTeach) : 50,
      breakCount,
      breakMinutes: firstBreak ? getSlotDuration(firstBreak) : 45,
      breakAfterPeriod: teachBefore || 4
    };
  };

  const result = [];
  if (fullDays.length > 0 || earlyDays.length === 0) {
    result.push({
      id: 'tpl_regular',
      name: 'Regular Full Day',
      startTime: basePeriods[0]?.start || '09:30',
      days: fullDays.length > 0 ? fullDays : [...days],
      periods: basePeriods,
      builder: makeBuilderFromPeriods(basePeriods)
    });
  }
  if (earlyDays.length > 0) {
    const ps = earlyDays[0].periods.map((p, i) => ({ ...p, index: i, durationMinutes: getSlotDuration(p) }));
    result.push({
      id: 'tpl_short',
      name: 'Short Day / Early Wrap-Up',
      startTime: ps[0]?.start || earlyDays[0].start || '09:30',
      days: earlyDays.map(e => e.day),
      periods: ps,
      builder: makeBuilderFromPeriods(ps)
    });
  }
  return result;
}

export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const [workingDays, setWorkingDays] = useState(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [templates, setTemplates] = useState(() => hydrateTemplatesFromData({}));

  const [weights, setWeights] = useState({
    gaps: 1,
    workloadBalance: 1,
    consecutiveTeaching: 1,
    preferredSlots: 1,
    distribution: 1,
    earlyLate: 1
  });
  const [maxConsecutivePeriods, setMaxConsecutivePeriods] = useState(3);
  const [engineDefaults, setEngineDefaults] = useState({
    backtrackingTimeLimitMs: 10000,
    backtrackingNodeLimit: 5000000
  });

  const fetchSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/settings');
      const data = res.data.data;
      if (data) {
        setWorkingDays(data.workingDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
        setTemplates(hydrateTemplatesFromData(data));
        if (data.constraintConfig?.weights) {
          setWeights(data.constraintConfig.weights);
        }
        if (data.constraintConfig?.maxConsecutivePeriods !== undefined) {
          setMaxConsecutivePeriods(data.constraintConfig.maxConsecutivePeriods);
        }
        if (data.engineDefaults) {
          setEngineDefaults(data.engineDefaults);
        }
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const toggleDay = (day) => {
    if (workingDays.includes(day)) {
      if (workingDays.length <= 1) return;
      setWorkingDays(workingDays.filter(d => d !== day));
      setTemplates(prev => prev.map(t => ({ ...t, days: t.days.filter(d => d !== day) })));
    } else {
      const nextDays = ALL_DAYS.filter(d => workingDays.includes(d) || d === day);
      setWorkingDays(nextDays);
      setTemplates(prev => prev.map((t, idx) => idx === 0 ? { ...t, days: [...t.days, day] } : t));
    }
  };

  const assignDayToTemplate = (day, targetTplId) => {
    setTemplates(prev => prev.map(t => {
      if (t.id === targetTplId) {
        return t.days.includes(day) ? t : { ...t, days: [...t.days, day] };
      }
      return { ...t, days: t.days.filter(d => d !== day) };
    }));
  };

  const updateTemplateField = (tplId, field, value) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      if (field === 'startTime') {
        return {
          ...t,
          startTime: value,
          periods: recalculateSlots(value, t.periods)
        };
      }
      return { ...t, [field]: value };
    }));
  };

  const updateTemplateBuilder = (tplId, field, value) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      return {
        ...t,
        builder: { ...t.builder, [field]: value }
      };
    }));
  };

  const applyTemplateBuilder = (tplId) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      const newPeriods = buildSlotsFromSpec({
        startTime: t.startTime,
        ...t.builder
      });
      return { ...t, periods: newPeriods };
    }));
  };

  const moveSlot = (tplId, slotIdx, direction) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      const targetIdx = slotIdx + direction;
      if (targetIdx < 0 || targetIdx >= t.periods.length) return t;
      const copy = [...t.periods];
      const [moved] = copy.splice(slotIdx, 1);
      copy.splice(targetIdx, 0, moved);
      return {
        ...t,
        periods: recalculateSlots(t.startTime, copy)
      };
    }));
  };

  const updateSlot = (tplId, slotIdx, field, value) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      const copy = [...t.periods];
      const cur = { ...copy[slotIdx], [field]: value };
      if (field === 'isBreak') {
        if (!value) {
          cur.breakType = null;
          if (/break/i.test(cur.label || '')) cur.label = 'P';
          if (cur.durationMinutes === 45 || cur.durationMinutes === 15) cur.durationMinutes = t.builder?.periodMinutes || 50;
        } else {
          cur.breakType = cur.breakType || 'lunch';
          if (/^P\d*$/i.test(cur.label || '')) cur.label = cur.breakType === 'lunch' ? 'Lunch Break' : 'Short Break';
        }
      }
      if (field === 'breakType') {
        cur.breakType = value;
        if (/break/i.test(cur.label || '')) {
          cur.label = value === 'lunch' ? 'Lunch Break' : 'Short Break';
        }
      }
      copy[slotIdx] = cur;
      const shouldCascade = field === 'durationMinutes' || field === 'isBreak';
      return {
        ...t,
        periods: shouldCascade ? recalculateSlots(t.startTime, copy) : copy.map((p, i) => ({ ...p, index: i }))
      };
    }));
  };

  const addSlotToTemplate = (tplId, asBreak) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId) return t;
      const dur = asBreak ? (t.builder?.breakMinutes || 30) : (t.builder?.periodMinutes || 50);
      const newSlot = {
        label: asBreak ? 'Short Break' : 'P',
        durationMinutes: dur,
        isBreak: asBreak,
        breakType: asBreak ? 'short' : null
      };
      return {
        ...t,
        periods: recalculateSlots(t.startTime, [...t.periods, newSlot])
      };
    }));
  };

  const removeSlotFromTemplate = (tplId, slotIdx) => {
    setTemplates(prev => prev.map(t => {
      if (t.id !== tplId || t.periods.length <= 1) return t;
      const filtered = t.periods.filter((_, i) => i !== slotIdx);
      return {
        ...t,
        periods: recalculateSlots(t.startTime, filtered)
      };
    }));
  };

  const addDayProfile = (presetType = 'custom') => {
    const newId = `tpl_${Date.now()}`;
    const isWedPreset = presetType === 'wed45' && workingDays.includes('Wed');
    const periods = presetType === 'wed45'
      ? buildSlotsFromSpec({ startTime: '09:30', periodCount: 6, periodMinutes: 45, breakCount: 1, breakMinutes: 45, breakAfterPeriod: 3 })
      : buildSlotsFromSpec({ startTime: '09:30', periodCount: 7, periodMinutes: 50, breakCount: 1, breakMinutes: 45, breakAfterPeriod: 4 });

    setTemplates(prev => {
      const cleaned = isWedPreset
        ? prev.map(t => ({ ...t, days: t.days.filter(d => d !== 'Wed') }))
        : prev;
      return [
        ...cleaned,
        {
          id: newId,
          name: presetType === 'wed45' ? 'Short Day (45-min Early Wrap-Up)' : `Custom Schedule ${cleaned.length + 1}`,
          startTime: '09:30',
          days: isWedPreset ? ['Wed'] : [],
          periods,
          builder: presetType === 'wed45'
            ? { periodCount: 6, periodMinutes: 45, breakCount: 1, breakMinutes: 45, breakAfterPeriod: 3 }
            : { periodCount: 7, periodMinutes: 50, breakCount: 1, breakMinutes: 45, breakAfterPeriod: 4 }
        }
      ];
    });
  };

  const removeDayProfile = (tplId) => {
    if (templates.length <= 1) return;
    setTemplates(prev => {
      const removed = prev.find(t => t.id === tplId);
      const remaining = prev.filter(t => t.id !== tplId);
      if (removed?.days?.length && remaining.length > 0) {
        remaining[0] = { ...remaining[0], days: [...remaining[0].days, ...removed.days] };
      }
      return remaining;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);

    // Ensure every active working day is assigned to a template (fallback to template[0])
    const assignedSet = new Set(templates.flatMap(t => t.days));
    const unassigned = workingDays.filter(d => !assignedSet.has(d));
    const normalizedTemplates = templates.map((t, idx) => ({
      id: t.id,
      name: t.name.trim() || `Schedule ${idx + 1}`,
      startTime: t.startTime || '09:30',
      days: idx === 0 ? [...t.days.filter(d => workingDays.includes(d)), ...unassigned] : t.days.filter(d => workingDays.includes(d)),
      periods: recalculateSlots(t.startTime, t.periods)
    }));

    // Choose primary template (most assigned working days, else first)
    const primaryTpl = [...normalizedTemplates].sort((a, b) => b.days.length - a.days.length)[0] || normalizedTemplates[0];
    const primaryPeriods = primaryTpl.periods;

    // Build per-day timings carrying each day's exact periods/order
    const dayTimings = workingDays.map((day) => {
      const tpl = normalizedTemplates.find(t => t.days.includes(day)) || primaryTpl;
      const ps = tpl.periods;
      const start = ps[0]?.start || tpl.startTime || '09:30';
      const end = ps[ps.length - 1]?.end || '17:30';
      return {
        day,
        start,
        end,
        maxPeriodIndex: ps.length,
        note: `${tpl.name} (${start} - ${end})`,
        templateId: tpl.id,
        periods: ps
      };
    });

    const payload = {
      workingDays,
      periods: primaryPeriods,
      dayTimings,
      dayTemplates: normalizedTemplates,
      constraintConfig: {
        weights,
        maxConsecutivePeriods: parseInt(maxConsecutivePeriods, 10) || 3
      },
      engineDefaults: {
        backtrackingTimeLimitMs: parseInt(engineDefaults.backtrackingTimeLimitMs, 10) || 10000,
        backtrackingNodeLimit: parseInt(engineDefaults.backtrackingNodeLimit, 10) || 5000000
      }
    };

    try {
      await axios.put('/api/settings', payload);
      setMessage('Schedule timings, period order, and day profiles saved!');
      setTimeout(() => setMessage(null), 4000);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    const defaultDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    setWorkingDays(defaultDays);
    setTemplates(hydrateTemplatesFromData({ workingDays: defaultDays }));
    setWeights({
      gaps: 1,
      workloadBalance: 1,
      consecutiveTeaching: 1,
      preferredSlots: 1,
      distribution: 1,
      earlyLate: 1
    });
    setMaxConsecutivePeriods(3);
    setEngineDefaults({
      backtrackingTimeLimitMs: 10000,
      backtrackingNodeLimit: 5000000
    });
  };

  if (loading) {
    return <SettingsSkeleton />;
  }

  return (
    <form onSubmit={handleSave} className="space-y-8 max-w-6xl mx-auto pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Schedule Timings & Period Builder</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Set how many teaching periods and breaks you want, their exact duration and order, and choose which days follow each schedule.
          </p>
        </div>
        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-2 text-xs font-semibold rounded-lg text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 transition cursor-pointer"
          >
            Reset Defaults
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center px-4 py-2 rounded-lg text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-xs transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <>
                <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-1.5" />
                <span>Save Settings</span>
              </>
            )}
          </button>
        </div>
      </div>

      {message && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-medium">{message}</span>
        </div>
      )}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span className="font-medium">{error}</span>
        </div>
      )}

      {/* Section 1: Working Days */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex items-center space-x-2">
          <Calendar className="w-5 h-5 text-sky-600" />
          <h3 className="text-base font-bold text-slate-900">1. Working Days</h3>
        </div>
        <p className="text-xs text-slate-500">
          Select active teaching days of the week.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {ALL_DAYS.map((day) => {
            const isSelected = workingDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => toggleDay(day)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  isSelected
                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Day Schedule Profiles & Custom Period/Break Builder */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center space-x-2">
              <Clock className="w-5 h-5 text-sky-600" />
              <span>2. Daily Period Count, Breaks & Day Order</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize periods, break placement (e.g. break after 3rd or 4th period), durations, and assign days (such as 45-min Wednesday early wrap-up).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {workingDays.includes('Wed') && !templates.some(t => t.name.includes('45-min')) && (
              <button
                type="button"
                onClick={() => addDayProfile('wed45')}
                className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition cursor-pointer"
              >
                <Coffee className="w-3.5 h-3.5 mr-1.5" />
                Add 45-min Wed Wrap-Up Profile
              </button>
            )}
            <button
              type="button"
              onClick={() => addDayProfile('custom')}
              className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Add Another Day Schedule
            </button>
          </div>
        </div>

        {templates.map((tpl, tplIdx) => {
          const teachingCount = tpl.periods.filter(p => !p.isBreak).length;
          const breakCount = tpl.periods.filter(p => p.isBreak).length;
          const endTimeStr = tpl.periods[tpl.periods.length - 1]?.end || tpl.startTime;

          return (
            <div key={tpl.id} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
              {/* Profile Header & Assigned Days */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3 flex-1">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold shrink-0">
                    Schedule {tplIdx + 1}
                  </span>
                  <input
                    type="text"
                    value={tpl.name}
                    onChange={(e) => updateTemplateField(tpl.id, 'name', e.target.value)}
                    placeholder="e.g. Regular Day or Wednesday 45-min"
                    className="px-3 py-1.5 text-sm font-bold text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 w-full max-w-xs"
                  />
                  <span className="text-xs font-mono text-slate-500 hidden sm:inline">
                    {tpl.startTime} – {endTimeStr} ({teachingCount} periods, {breakCount} break{breakCount !== 1 ? 's' : ''})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide mr-1">Days Following This Order:</span>
                  {workingDays.map((day) => {
                    const active = tpl.days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => assignDayToTemplate(day, tpl.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                  {templates.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeDayProfile(tpl.id)}
                      title="Delete this schedule profile"
                      className="ml-2 p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Generator Controls */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center space-x-1.5">
                    <Wand2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>Quick Slot Generator</span>
                  </span>
                  <span className="text-[11px] text-slate-500">Or reorder / customize individual rows below</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Time</label>
                    <input
                      type="time"
                      value={tpl.startTime}
                      onChange={(e) => updateTemplateField(tpl.id, 'startTime', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Periods Count</label>
                    <input
                      type="number"
                      min="1"
                      max="14"
                      value={tpl.builder.periodCount}
                      onChange={(e) => updateTemplateBuilder(tpl.id, 'periodCount', parseInt(e.target.value, 10) || 1)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Each Period (min)</label>
                    <input
                      type="number"
                      min="15"
                      max="180"
                      value={tpl.builder.periodMinutes}
                      onChange={(e) => updateTemplateBuilder(tpl.id, 'periodMinutes', parseInt(e.target.value, 10) || 45)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Break Count</label>
                    <input
                      type="number"
                      min="0"
                      max="4"
                      value={tpl.builder.breakCount}
                      onChange={(e) => updateTemplateBuilder(tpl.id, 'breakCount', parseInt(e.target.value, 10) || 0)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Break (min)</label>
                    <input
                      type="number"
                      min="5"
                      max="120"
                      value={tpl.builder.breakMinutes}
                      onChange={(e) => updateTemplateBuilder(tpl.id, 'breakMinutes', parseInt(e.target.value, 10) || 30)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Lunch After Period #</label>
                    <input
                      type="number"
                      min="1"
                      max={tpl.builder.periodCount || 12}
                      value={tpl.builder.breakAfterPeriod}
                      onChange={(e) => updateTemplateBuilder(tpl.id, 'breakAfterPeriod', parseInt(e.target.value, 10) || 1)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => applyTemplateBuilder(tpl.id)}
                      className="w-full px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Generate Order
                    </button>
                  </div>
                </div>
              </div>

              {/* Editable & Reorderable Slot Order Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-slate-700 font-semibold text-xs">
                    <tr>
                      <th className="px-3 py-2 text-center w-12">#</th>
                      <th className="px-3 py-2 text-center w-24">Order</th>
                      <th className="px-3 py-2 text-left w-36">Label</th>
                      <th className="px-3 py-2 text-left w-36">Slot Type</th>
                      <th className="px-3 py-2 text-left w-28">Minutes</th>
                      <th className="px-3 py-2 text-left w-28">Start</th>
                      <th className="px-3 py-2 text-left w-28">End</th>
                      <th className="px-3 py-2 text-right w-16">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {tpl.periods.map((p, idx) => (
                      <tr key={idx} className={p.isBreak ? 'bg-amber-50/50' : 'bg-white'}>
                        <td className="px-3 py-2 text-center text-xs font-mono text-slate-500">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-center space-x-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSlot(tpl.id, idx, -1)}
                              title="Move Up"
                              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3 text-slate-700" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === tpl.periods.length - 1}
                              onClick={() => moveSlot(tpl.id, idx, 1)}
                              title="Move Down"
                              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3 text-slate-700" />
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={p.label}
                            onChange={(e) => updateSlot(tpl.id, idx, 'label', e.target.value)}
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 font-medium"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={p.isBreak ? (p.breakType || 'lunch') : 'teaching'}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'teaching') {
                                updateSlot(tpl.id, idx, 'isBreak', false);
                              } else {
                                updateSlot(tpl.id, idx, 'isBreak', true);
                                updateSlot(tpl.id, idx, 'breakType', val);
                              }
                            }}
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 bg-white"
                          >
                            <option value="teaching">Teaching Period</option>
                            <option value="lunch">Lunch Break</option>
                            <option value="short">Short Break</option>
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="5"
                            max="180"
                            value={p.durationMinutes ?? getSlotDuration(p)}
                            onChange={(e) => updateSlot(tpl.id, idx, 'durationMinutes', parseInt(e.target.value, 10) || 15)}
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="time"
                            value={p.start}
                            onChange={(e) => updateSlot(tpl.id, idx, 'start', e.target.value)}
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="time"
                            value={p.end}
                            onChange={(e) => updateSlot(tpl.id, idx, 'end', e.target.value)}
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            disabled={tpl.periods.length <= 1}
                            onClick={() => removeSlotFromTemplate(tpl.id, idx)}
                            className="text-slate-400 hover:text-rose-600 disabled:opacity-30 transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => addSlotToTemplate(tpl.id, false)}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add Teaching Period
                </button>
                <button
                  type="button"
                  onClick={() => addSlotToTemplate(tpl.id, true)}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add Break Slot
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Section 3: Soft Constraint Weights (Parameter Tuning for All Users) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <Sliders className="w-5 h-5 text-sky-600" />
              <h3 className="text-base font-bold text-slate-900">3. Schedule Optimization Tuning</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Tune how strongly the scheduler minimizes idle gaps, teacher workload imbalance, congestion, and consecutive classes.
            </p>
          </div>
          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 shrink-0">
            <span className="text-xs font-semibold text-slate-700">Max Consecutive Teacher Slots:</span>
            <input
              type="number"
              min="2"
              max="6"
              value={maxConsecutivePeriods}
              onChange={(e) => setMaxConsecutivePeriods(parseInt(e.target.value, 10) || 3)}
              className="w-14 px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white text-center"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
          {Object.entries(weights).map(([key, val]) => (
            <div key={key} className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 capitalize">{key.replace(/([A-Z])/g, ' $1')}</span>
                <span className="text-xs font-mono font-semibold bg-white px-2 py-0.5 rounded border border-slate-200">{val}</span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                step="1"
                value={val}
                onChange={(e) => setWeights({ ...weights, [key]: parseInt(e.target.value, 10) })}
                className="w-full accent-sky-600"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Backtracking Time Limit (ms)</label>
            <input
              type="number"
              min="500"
              max="30000"
              step="500"
              value={engineDefaults.backtrackingTimeLimitMs}
              onChange={(e) => setEngineDefaults({ ...engineDefaults, backtrackingTimeLimitMs: parseInt(e.target.value, 10) || 10000 })}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Backtracking Search Node Limit</label>
            <input
              type="number"
              min="1000"
              max="5000000"
              step="10000"
              value={engineDefaults.backtrackingNodeLimit}
              onChange={(e) => setEngineDefaults({ ...engineDefaults, backtrackingNodeLimit: parseInt(e.target.value, 10) || 500000 })}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
            />
          </div>
        </div>
      </div>

      {/* Section 4: Hard Constraints Reference */}
      {isAdmin && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
            <div className="flex items-center space-x-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h3 className="text-base font-bold text-slate-900">Hard Constraints Catalog (H1 – H11)</h3>
            </div>
            <p className="text-xs text-slate-500">
              Non-negotiable constraints enforced across every generated schedule.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {HARD_CONSTRAINTS.map((hc) => (
                <div key={hc.code} className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 flex items-start space-x-2.5">
                  <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-slate-800 text-white shrink-0">
                    {hc.code}
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">{hc.name}</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{hc.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
      )}
    </form>
  );
}
