import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import Skeleton from 'react-loading-skeleton';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Table2, Download, FileText, Loader2, RefreshCw, Eye, Building, User, DoorOpen,
  ArrowLeftRight, CheckCircle2, AlertTriangle, Undo2, History, Clock, Files,
  Pin, PinOff, Sparkles, Database, Users, GraduationCap, BookOpen, ArrowRight,
  Sliders, ChevronDown, ChevronUp, Save
} from 'lucide-react';
import { API } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { simulateMoveConflicts, buildSwappedAssignments } from '../../utils/conflictChecker';
import ConflictInspectorBanner from '../../components/ConflictInspectorBanner';
import { TimetableDetailSkeleton, TimetableGeneratingSkeleton } from '../../components/Skeletons';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ALGS = [
  { value: 'combined', label: 'Combined (Graph + Backtracking)' },
  { value: 'greedy', label: 'Greedy' },
  { value: 'backtracking', label: 'Backtracking' },
  { value: 'graph-coloring', label: 'Graph Coloring' },
];

export default function TimetableViewer() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTimetableId = searchParams.get('id');

  // Working workspace entities
  const [sections, setSections] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [numDays, setNumDays] = useState(5);
  const [periodLabels, setPeriodLabels] = useState([]);
  const [dayTimings, setDayTimings] = useState([]);

  // Optional snapshot entities (used when viewing a pinned/saved user timetable)
  const [activeSnapshot, setActiveSnapshot] = useState(null);

  const [targetScope, setTargetScope] = useState('ALL');
  const [algorithm, setAlgorithm] = useState('combined'); // Admin-only
  const [userStrategy, setUserStrategy] = useState('auto'); // 'auto' or specific algorithm
  const [customTitle, setCustomTitle] = useState('');

  // Inline Parameter Tuning state (synced with Settings)
  const [showTuning, setShowTuning] = useState(false);
  const [savingTuning, setSavingTuning] = useState(false);
  const [tuningSavedMsg, setTuningSavedMsg] = useState(null);
  const [maxConsecPeriods, setMaxConsecPeriods] = useState(3);
  const [tuningWeights, setTuningWeights] = useState({
    gaps: 1,
    workloadBalance: 1,
    consecutiveTeaching: 1,
    preferredSlots: 1,
    distribution: 1,
    earlyLate: 1
  });
  const [engineParams, setEngineParams] = useState({
    timeLimitMs: 10000,
    nodeLimit: 500000
  });

  // Filter views for display
  const [viewMode, setViewMode] = useState('section'); // 'section' | 'teacher' | 'room'
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');

  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [exportingAll, setExportingAll] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [originalAssignments, setOriginalAssignments] = useState(null);
  const [error, setError] = useState(null);

  // Admin saved runs vs User saved timetables
  const [savedRuns, setSavedRuns] = useState([]);
  const [selectedRunId, setSelectedRunId] = useState('');

  const [userTimetables, setUserTimetables] = useState([]);
  const [activeUserTimetable, setActiveUserTimetable] = useState(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [showPinTitleModal, setShowPinTitleModal] = useState(false);
  const [pinTitleInput, setPinTitleInput] = useState('');

  // Interactive Swap & Live Validation states
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [swapAlert, setSwapAlert] = useState(null);
  const [validatingSwap, setValidatingSwap] = useState(false);

  const applySettingsObj = (s) => {
    if (!s) return;
    if (s.workingDays) setNumDays(s.workingDays.length);
    if (s.dayTimings) setDayTimings(s.dayTimings);
    if (s.periods) {
      setPeriodLabels(s.periods.map((p, i) => ({
        label: p.label || `Period ${i + 1}`,
        start: p.start || '',
        end: p.end || '',
        timeRange: p.start && p.end ? `${p.start} – ${p.end}` : '',
        isBreak: !!p.isBreak,
        breakType: p.breakType
      })));
    }
    if (s.constraintConfig?.weights) {
      setTuningWeights(prev => ({ ...prev, ...s.constraintConfig.weights }));
    }
    if (typeof s.constraintConfig?.maxConsecutivePeriods === 'number') {
      setMaxConsecPeriods(s.constraintConfig.maxConsecutivePeriods);
    }
    if (s.engineDefaults) {
      setEngineParams({
        timeLimitMs: s.engineDefaults.backtrackingTimeLimitMs || 10000,
        nodeLimit: s.engineDefaults.backtrackingNodeLimit || 500000
      });
    }
  };

  const applyEntitySelections = (secs, teas, rms) => {
    if (secs.length > 0) setSelectedBranchId(prev => (secs.some(s => s._id === prev) ? prev : secs[0]._id));
    if (teas.length > 0) setSelectedTeacherId(prev => (teas.some(t => t._id === prev) ? prev : teas[0]._id));
    if (rms.length > 0) setSelectedRoomId(prev => (rms.some(r => r._id === prev) ? prev : rms[0]._id));
  };

  // Effective entities: snapshot if viewing a saved user timetable with snapshot, else workspace entities
  const effectiveSections = activeSnapshot?.sections?.length ? activeSnapshot.sections : sections;
  const effectiveTeachers = activeSnapshot?.teachers?.length ? activeSnapshot.teachers : teachers;
  const effectiveRooms = activeSnapshot?.rooms?.length ? activeSnapshot.rooms : rooms;
  const effectiveSubjects = activeSnapshot?.subjects?.length ? activeSnapshot.subjects : subjects;

  const loadUserTimetableById = async (id, fallbackSettings = null) => {
    try {
      const res = await axios.get(`${API}/api/timetables/my/${id}`);
      const tt = res.data.data;
      if (!tt) return;
      setActiveUserTimetable(tt);
      setSchedule({
        schedule: { assignments: tt.assignments || [], unscheduled: tt.unscheduled || [] },
        validation: { validationStatus: tt.validationStatus || 'VALID_COMPLETE' },
        summary: tt.summary
      });
      setOriginalAssignments(JSON.parse(JSON.stringify(tt.assignments || [])));
      if (tt.snapshot && tt.snapshot.sections?.length) {
        setActiveSnapshot(tt.snapshot);
        applySettingsObj(tt.snapshot.settings || fallbackSettings);
        applyEntitySelections(tt.snapshot.sections || [], tt.snapshot.teachers || [], tt.snapshot.rooms || []);
      } else {
        setActiveSnapshot(null);
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message || 'Could not load timetable');
    }
  };

  useEffect(() => {
    let cancelled = false;
    let timerId = null;
    const loadStart = Date.now();
    setInitialLoading(true);

    const requests = [
      axios.get(`${API}/api/sections`),
      axios.get(`${API}/api/teachers`),
      axios.get(`${API}/api/subjects`),
      axios.get(`${API}/api/rooms`),
      axios.get(`${API}/api/settings`),
      isAdmin ? axios.get(`${API}/api/timetables/runs`) : axios.get(`${API}/api/timetables/my`)
    ];

    Promise.all(requests).then(async ([secR, teaR, subR, rmR, setR, listR]) => {
      if (cancelled) return;
      const secs = secR.data.data || [];
      const teas = teaR.data.data || [];
      const rms = rmR.data.data || [];
      const s = setR.data.data;

      setSections(secs);
      setTeachers(teas);
      setSubjects(subR.data.data || []);
      setRooms(rms);
      applySettingsObj(s);
      applyEntitySelections(secs, teas, rms);

      if (isAdmin) {
        const runs = listR.data.data || [];
        setSavedRuns(runs);
        const validRuns = runs.filter(r => r.assignments && r.assignments.length > 0);
        if (validRuns.length > 0) {
          const latest = validRuns[0];
          setSelectedRunId(latest._id);
          if (latest.algorithm) setAlgorithm(latest.algorithm);
          setSchedule({
            schedule: { assignments: latest.assignments, unscheduled: latest.unscheduled || [] },
            validation: { validationStatus: latest.validationStatus }
          });
          setOriginalAssignments(JSON.parse(JSON.stringify(latest.assignments)));
        }
      } else {
        const list = listR.data.data || [];
        setUserTimetables(list);
        if (requestedTimetableId) {
          navigate(`/timetables/${requestedTimetableId}`, { replace: true });
        }
      }
    }).catch(() => {}).finally(() => {
      if (cancelled) return;
      const elapsed = Date.now() - loadStart;
      const remaining = Math.max(0, 600 - elapsed);
      if (remaining > 0) {
        timerId = setTimeout(() => {
          if (!cancelled) setInitialLoading(false);
        }, remaining);
      } else {
        setInitialLoading(false);
      }
    });

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isAdmin, requestedTimetableId]);

  const handleLoadSavedRun = (runId) => {
    setSelectedRunId(runId);
    setSelectedSlot(null);
    setSwapAlert(null);
    const run = savedRuns.find(r => r._id === runId);
    if (run) {
      if (run.algorithm) setAlgorithm(run.algorithm);
      if (run.assignments) {
        setSchedule({
          schedule: { assignments: run.assignments, unscheduled: run.unscheduled || [] },
          validation: { validationStatus: run.validationStatus }
        });
        setOriginalAssignments(JSON.parse(JSON.stringify(run.assignments)));
      }
    }
  };

  // Admin Generate (specific algorithm)
  const handleAdminGenerate = async () => {
    setLoading(true);
    setError(null);
    setSelectedSlot(null);
    setSwapAlert(null);
    setActiveSnapshot(null);
    try {
      const sectionIds = targetScope === 'ALL' ? [] : [targetScope];
      const res = await axios.post(`${API}/api/generate/${algorithm}`, {
        sectionIds,
        params: { timeLimitMs: 25000 }
      });
      setSchedule(res.data.data);
      setOriginalAssignments(JSON.parse(JSON.stringify(res.data.data.schedule?.assignments || [])));

      const runR = await axios.get(`${API}/api/timetables/runs`);
      setSavedRuns(runR.data.data || []);
      if (res.data.data.algorithmRunId) {
        setSelectedRunId(res.data.data.algorithmRunId);
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  // User Generate (auto-picks best timetable, hides algorithm details)
  const handleUserGenerate = async () => {
    setLoading(true);
    setError(null);
    setSelectedSlot(null);
    setSwapAlert(null);
    try {
      const sectionIds = targetScope === 'ALL' ? [] : [targetScope];
      const res = await axios.post(`${API}/api/generate/auto`, {
        sectionIds,
        strategy: userStrategy,
        title: customTitle.trim() || undefined,
        constraintConfig: {
          weights: tuningWeights,
          maxConsecutivePeriods: maxConsecPeriods
        },
        params: engineParams
      });
      const tt = res.data.data;
      setActiveUserTimetable({
        _id: tt.timetableId,
        title: tt.title,
        isPinned: tt.isPinned,
        validationStatus: tt.validationStatus,
        summary: tt.summary,
        createdAt: tt.createdAt
      });
      setSchedule({
        schedule: { assignments: tt.assignments || [], unscheduled: tt.unscheduled || [] },
        validation: { validationStatus: tt.validationStatus },
        summary: tt.summary
      });
      setOriginalAssignments(JSON.parse(JSON.stringify(tt.assignments || [])));

      if (tt.snapshot && tt.snapshot.sections?.length) {
        setActiveSnapshot(tt.snapshot);
        applySettingsObj(tt.snapshot.settings);
        applyEntitySelections(tt.snapshot.sections || [], tt.snapshot.teachers || [], tt.snapshot.rooms || []);
      }

      const listR = await axios.get(`${API}/api/timetables/my`);
      setUserTimetables(listR.data.data || []);
      setCustomTitle('');
      navigate(`/timetables/${tt.timetableId}`);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePin = async (titleOverride = null) => {
    if (!activeUserTimetable?._id) return;
    setPinLoading(true);
    try {
      const nextPinned = !activeUserTimetable.isPinned;
      const payload = { isPinned: nextPinned };
      if (titleOverride && titleOverride.trim()) {
        payload.title = titleOverride.trim();
      }
      const res = await axios.patch(`${API}/api/timetables/my/${activeUserTimetable._id}/pin`, payload);
      const updated = res.data.data;
      setActiveUserTimetable(updated);
      setUserTimetables(prev => prev.map(t => t._id === updated._id ? updated : t));
      setShowPinTitleModal(false);
      setSwapAlert({
        type: 'success',
        message: updated.isPinned
          ? `Timetable "${updated.title}" pinned to your Profile!`
          : `Timetable unpinned from your Profile.`
      });
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setPinLoading(false);
    }
  };

  // Lookup maps using effective entities (snapshot or workspace)
  const subjectMap = useMemo(() => {
    const m = {};
    effectiveSubjects.forEach(s => { m[s._id] = s; });
    return m;
  }, [effectiveSubjects]);

  const teacherMap = useMemo(() => {
    const m = {};
    effectiveTeachers.forEach(t => { m[t._id] = t; });
    return m;
  }, [effectiveTeachers]);

  const roomMap = useMemo(() => {
    const m = {};
    effectiveRooms.forEach(r => { m[r._id] = r; });
    return m;
  }, [effectiveRooms]);

  const sectionMap = useMemo(() => {
    const m = {};
    effectiveSections.forEach(s => { m[s._id] = s; });
    return m;
  }, [effectiveSections]);

  const dayTimingMap = useMemo(() => {
    const m = {};
    dayTimings.forEach(d => { m[d.day] = d; });
    return m;
  }, [dayTimings]);

  const dayPeriodsMap = useMemo(() => {
    const map = {};
    DAYS.slice(0, numDays).forEach((d) => {
      const dt = dayTimingMap[d];
      if (dt && Array.isArray(dt.periods) && dt.periods.length > 0) {
        map[d] = dt.periods.map((p, i) => ({
          label: p.label || `Period ${i + 1}`,
          start: p.start || '',
          end: p.end || '',
          timeRange: p.start && p.end ? `${p.start} – ${p.end}` : '',
          isBreak: !!p.isBreak,
          breakType: p.breakType
        }));
      } else {
        map[d] = periodLabels;
      }
    });
    return map;
  }, [dayTimingMap, periodLabels, numDays]);

  const maxPeriods = useMemo(() => {
    const lengths = Object.values(dayPeriodsMap).map(arr => arr.length);
    return Math.max(periodLabels.length || 0, ...lengths, 1);
  }, [dayPeriodsMap, periodLabels]);

  const isDayCustomSchedule = (d) => {
    const dayPs = dayPeriodsMap[d] || periodLabels;
    if (dayPs.length !== periodLabels.length) return true;
    return dayPs.some((p, idx) => p.timeRange !== periodLabels[idx]?.timeRange || p.isBreak !== periodLabels[idx]?.isBreak);
  };

  const fullDayEnd = periodLabels[periodLabels.length - 1]?.end || '17:30';
  const isDayEarlyCutoff = (dt) => {
    if (!dt) return false;
    const dayPs = (Array.isArray(dt.periods) && dt.periods.length > 0) ? dt.periods : periodLabels;
    const dayMax = typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
    if (dayMax < maxPeriods) return true;
    return Boolean(typeof dt.maxPeriodIndex === 'number' && dt.maxPeriodIndex < maxPeriods && (!dt.end || dt.end < fullDayEnd));
  };
  const customDays = useMemo(
    () => DAYS.slice(0, numDays).filter(d => isDayCustomSchedule(d) || isDayEarlyCutoff(dayTimingMap[d])),
    [dayPeriodsMap, dayTimingMap, periodLabels, numDays, maxPeriods]
  );

  const groupedSections = useMemo(() => {
    const g = {};
    effectiveSections.forEach(s => {
      const dept = s.department || 'Other';
      if (!g[dept]) g[dept] = [];
      g[dept].push(s);
    });
    return g;
  }, [effectiveSections]);

  const groupedWorkspaceSections = useMemo(() => {
    const g = {};
    sections.forEach(s => {
      const dept = s.department || 'Other';
      if (!g[dept]) g[dept] = [];
      g[dept].push(s);
    });
    return g;
  }, [sections]);

  const currentViewTitle = useMemo(() => {
    if (viewMode === 'section') {
      const sec = sectionMap[selectedBranchId];
      return sec ? `${sec.name} (${sec.department})` : 'Branch Timetable';
    }
    if (viewMode === 'teacher') {
      const tea = teacherMap[selectedTeacherId];
      return tea ? `${tea.name} (${tea.teacherCode}) - Teaching Schedule` : 'Teacher Timetable';
    }
    if (viewMode === 'room') {
      const rm = roomMap[selectedRoomId];
      return rm ? `${rm.name} (${rm.roomNumber || rm.type}) - Room Schedule` : 'Room Timetable';
    }
    return 'Timetable';
  }, [viewMode, selectedBranchId, selectedTeacherId, selectedRoomId, sectionMap, teacherMap, roomMap]);

  const filteredAssignments = useMemo(() => {
    if (!schedule?.schedule?.assignments) return [];
    const assgn = schedule.schedule.assignments;
    if (viewMode === 'section') {
      return selectedBranchId ? assgn.filter(a => a.sectionId === selectedBranchId) : assgn;
    }
    if (viewMode === 'teacher') {
      return selectedTeacherId ? assgn.filter(a => a.teacherId === selectedTeacherId) : assgn;
    }
    if (viewMode === 'room') {
      return selectedRoomId ? assgn.filter(a => a.roomId === selectedRoomId) : assgn;
    }
    return assgn;
  }, [schedule, viewMode, selectedBranchId, selectedTeacherId, selectedRoomId]);

  const grid = useMemo(() => {
    const g = Array.from({ length: maxPeriods }, () => Array.from({ length: numDays }, () => null));

    filteredAssignments.forEach(a => {
      const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
      for (let off = 0; off < a.durationPeriods; off++) {
        const p = startP + off;
        const d = a.day;
        if (p < maxPeriods && d < numDays) {
          const sub = subjectMap[a.subjectId];
          const tea = teacherMap[a.teacherId];
          const rm = roomMap[a.roomId];
          const sec = sectionMap[a.sectionId];

          const isSports = sub?.code === 'SPORTS';
          const isLab = (sub?.type === 'Lab' || a.durationPeriods === 2) && !isSports;

          g[p][d] = {
            rawAssignment: a,
            code: sub?.code || a.subjectId?.slice(-6),
            name: sub?.name || 'Subject',
            type: isSports ? 'Sports' : isLab ? 'Lab' : 'Theory',
            teacher: tea?.name || a.teacherId?.slice(-6),
            room: rm?.name || a.roomId?.slice(-6),
            section: sec?.name || 'Section',
            isFirst: off === 0,
            duration: a.durationPeriods,
            periodOffset: off,
            startPeriod: startP,
            day: d
          };
        }
      }
    });

    return g;
  }, [filteredAssignments, maxPeriods, numDays, subjectMap, teacherMap, roomMap, sectionMap]);

  const slotCompatibility = useMemo(() => {
    if (!selectedSlot || !schedule?.schedule?.assignments) return null;
    const matrix = Array.from({ length: maxPeriods }, () => Array.from({ length: numDays }, () => null));
    for (let pi = 0; pi < maxPeriods; pi++) {
      for (let di = 0; di < numDays; di++) {
        const dName = DAYS[di];
        const dayPs = dayPeriodsMap[dName] || periodLabels;
        const dt = dayTimingMap[dName];
        const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
        if (pi >= dayMaxP || dayPs[pi]?.isBreak) continue;
        if (selectedSlot.period === pi && selectedSlot.day === di) continue;
        const cell = grid[pi]?.[di];
        if (cell && !cell.isFirst) continue;
        matrix[pi][di] = simulateMoveConflicts({
          allAssignments: schedule.schedule.assignments,
          sourceAssignment: selectedSlot.assignment,
          sourceDay: selectedSlot.day,
          sourcePeriod: selectedSlot.period,
          targetAssignment: cell?.rawAssignment || null,
          targetDay: di,
          targetPeriod: pi,
          sectionMap,
          teacherMap,
          roomMap,
          subjectMap,
          periodLabels,
          dayTimings,
          numDays
        });
      }
    }
    return matrix;
  }, [selectedSlot, schedule?.schedule?.assignments, grid, maxPeriods, numDays, periodLabels, sectionMap, teacherMap, roomMap, subjectMap, dayTimings]);

  const handleInspectEntity = (entityType, entityId) => {
    if (!entityId) return;
    setSelectedSlot(null);
    if (entityType === 'teacher') {
      setViewMode('teacher');
      setSelectedTeacherId(entityId);
    } else if (entityType === 'room') {
      setViewMode('room');
      setSelectedRoomId(entityId);
    } else if (entityType === 'section') {
      setViewMode('section');
      setSelectedBranchId(entityId);
    }
  };

  const handleCellClick = async (pi, di, cell, isAfterCutoff) => {
    if (isAfterCutoff) return;
    const dName = DAYS[di];
    const dayPs = dayPeriodsMap[dName] || periodLabels;
    if (dayPs[pi]?.isBreak) return;

    if (!selectedSlot) {
      if (cell) {
        setSelectedSlot({
          period: pi,
          day: di,
          assignment: cell.rawAssignment,
          cellInfo: cell
        });
        setSwapAlert({
          type: 'info',
          message: `Selected [${cell.code} - ${cell.name}]. Now click target slot to move or swap.`
        });
      }
      return;
    }

    if (selectedSlot.period === pi && selectedSlot.day === di) {
      setSelectedSlot(null);
      setSwapAlert(null);
      return;
    }

    setValidatingSwap(true);
    setSwapAlert({ type: 'info', message: 'Checking schedule for slot conflicts...' });

    try {
      const currentAssignments = [...(schedule?.schedule?.assignments || [])];
      const sourceAssignment = selectedSlot.assignment;
      const targetCell = cell;

      const localCheck = simulateMoveConflicts({
        allAssignments: currentAssignments,
        sourceAssignment,
        sourceDay: selectedSlot.day,
        sourcePeriod: selectedSlot.period,
        targetAssignment: targetCell?.rawAssignment || null,
        targetDay: di,
        targetPeriod: pi,
        sectionMap,
        teacherMap,
        roomMap,
        subjectMap,
        periodLabels,
        dayTimings,
        numDays
      });

      const newAssignments = buildSwappedAssignments(
        currentAssignments,
        sourceAssignment,
        selectedSlot.day,
        selectedSlot.period,
        targetCell?.rawAssignment || null,
        di,
        pi
      );

      const valRes = await axios.post(`${API}/api/validate/schedule`, {
        assignments: newAssignments,
        unscheduled: schedule?.schedule?.unscheduled || [],
        snapshot: activeSnapshot || undefined
      });

      const valData = valRes.data.data;
      const serverConflicts = valData.conflicts || [];
      const combinedConflicts = serverConflicts.length > 0 ? serverConflicts : localCheck.conflicts;

      if ((valData.validationStatus === 'VALID_COMPLETE' || valData.validationStatus === 'VALID_PARTIAL') && (valData.violations?.length || 0) === 0 && combinedConflicts.length === 0) {
        setSchedule(prev => ({
          ...prev,
          schedule: { ...prev.schedule, assignments: newAssignments },
          validation: valData
        }));
        if (!isAdmin && activeUserTimetable?._id) {
          await axios.patch(`${API}/api/timetables/my/${activeUserTimetable._id}`, {
            assignments: newAssignments,
            validationStatus: valData.validationStatus
          }).catch(() => {});
        }
        setSelectedSlot(null);
        setSwapAlert({
          type: 'success',
          message: 'Move successful! Schedule verified with zero conflicts.'
        });
      } else {
        const firstViol = valData.violations?.[0];
        const fallbackMsg = firstViol?.message || firstViol?.description || 'Hard constraint conflict detected.';
        setSwapAlert({
          type: 'error',
          message: combinedConflicts[0]?.message || fallbackMsg,
          conflicts: combinedConflicts.length > 0
            ? combinedConflicts
            : (valData.violations || []).map(v => ({
                rule: v.rule || v.constraintCode || 'CONFLICT',
                category: 'Constraint Violation',
                title: v.message || v.description || 'Schedule conflict',
                message: v.message || v.description || 'This move violates a scheduling constraint.',
                day: v.day,
                dayName: v.day >= 0 ? (DAYS[v.day] || '') : '',
                period: v.period,
                periodLabel: v.period >= 0 ? (periodLabels[v.period]?.label || `P${v.period + 1}`) : ''
              }))
        });
      }
    } catch (err) {
      setSwapAlert({
        type: 'error',
        message: `Validation failed: ${err.response?.data?.error?.message || err.message}`
      });
    } finally {
      setValidatingSwap(false);
    }
  };

  const handleRevert = async () => {
    if (originalAssignments) {
      const cloned = JSON.parse(JSON.stringify(originalAssignments));
      setSchedule(prev => ({
        ...prev,
        schedule: { ...prev.schedule, assignments: cloned }
      }));
      if (!isAdmin && activeUserTimetable?._id) {
        await axios.patch(`${API}/api/timetables/my/${activeUserTimetable._id}`, {
          assignments: cloned
        }).catch(() => {});
      }
      setSelectedSlot(null);
      setSwapAlert({ type: 'info', message: 'Reverted schedule back to original state.' });
    }
  };

  const exportCSV = () => {
    const dayHeaders = DAYS.slice(0, numDays).map(d => {
      const dt = dayTimingMap[d];
      return dt ? `${d} (${dt.start}-${dt.end})` : d;
    });
    const rows = [['Slot / Default Time', ...dayHeaders]];
    grid.forEach((row, pi) => {
      const label = periodLabels[pi]?.label || `Slot ${pi + 1}`;
      const timeStr = periodLabels[pi]?.timeRange ? ` [${periodLabels[pi].timeRange}]` : '';
      const rowLabel = `${label}${timeStr}`;

      rows.push([rowLabel, ...row.map((cell, di) => {
        const dName = DAYS[di];
        const dt = dayTimingMap[dName];
        const dayPs = dayPeriodsMap[dName] || periodLabels;
        const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
        if (pi >= dayMaxP) {
          return `(Wrap-up ${dt?.end || ''})`.trim();
        }
        const slot = dayPs[pi];
        if (slot?.isBreak) {
          return `(${slot.label || 'Break'}${slot.timeRange ? ` ${slot.timeRange}` : ''})`;
        }
        if (!cell) return '';
        if (!cell.isFirst) return `(Continued: ${cell.code})`;
        const customTag = isDayCustomSchedule(dName) && slot?.timeRange ? `[${slot.timeRange}] ` : '';
        const durBadge = cell.duration === 2 ? ' [2 slots]' : '';
        return `${customTag}${cell.code}${durBadge} - ${cell.name} [${cell.section}] (${cell.teacher}, ${cell.room})`;
      })]);
    });
    const csv = rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const suffix = isAdmin ? `_${algorithm}` : '';
    a.download = `Timetable_${currentViewTitle.replace(/[^a-zA-Z0-9]/g, '_')}${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' });

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 297, 20, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text(`SmartSched: ${currentViewTitle}`, 14, 9);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    const hoursSummary = customDays.length > 0
      ? `Custom day timings: ${customDays.join(', ')}`
      : 'Configured Daily Schedule';
    const metaText = isAdmin
      ? `Algorithm: ${algorithm.toUpperCase()} | Timings: ${hoursSummary} | Total: ${schedule?.schedule?.assignments?.length || 0} Sessions`
      : `Timings: ${hoursSummary} | Total: ${schedule?.schedule?.assignments?.length || 0} Sessions`;
    doc.text(metaText, 14, 16);

    const dayHeaders = DAYS.slice(0, numDays).map(d => {
      const dt = dayTimingMap[d];
      return dt ? `${d}\n(${dt.start} - ${dt.end})` : d;
    });
    const head = [['Slot / Times', ...dayHeaders]];
    const body = grid.map((row, pi) => {
      const label = periodLabels[pi]?.label || `Slot ${pi + 1}`;
      const timeStr = periodLabels[pi]?.timeRange ? `\n${periodLabels[pi].timeRange}` : '';
      const firstCol = `${label}${timeStr}`;

      return [firstCol, ...row.map((cell, di) => {
        const dName = DAYS[di];
        const dt = dayTimingMap[dName];
        const dayPs = dayPeriodsMap[dName] || periodLabels;
        const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
        if (pi >= dayMaxP) {
          return `Wrap-Up\n(${dt?.end || 'End'})`;
        }
        const slot = dayPs[pi];
        if (slot?.isBreak) {
          return `${slot.label || 'Break'}\n(${slot.timeRange || 'Break'})`;
        }
        if (!cell) return '—';
        if (!cell.isFirst) return `↳ ${cell.code} (cont.)`;
        const customTime = isDayCustomSchedule(dName) && slot?.timeRange ? `[${slot.timeRange}]\n` : '';
        const durLabel = cell.duration === 2 ? ' [2 slots]' : '';
        return `${customTime}${cell.code}${durLabel}\n${cell.name}\n${cell.teacher}\n${cell.room}`;
      })];
    });

    autoTable(doc, {
      head,
      body,
      startY: 24,
      styles: { fontSize: 7.5, cellPadding: 2.5, halign: 'center', valign: 'middle' },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', halign: 'left', fillColor: [248, 250, 252], cellWidth: 32 } },
      didParseCell: (data) => {
        if (data.row.index >= 0 && data.section === 'body') {
          const raw = data.cell.raw;
          if (raw && typeof raw === 'string') {
            if (raw.includes('Lab') || raw.includes('L-G') || raw.includes('(2h)')) {
              data.cell.styles.fillColor = [254, 243, 199];
              data.cell.styles.textColor = [146, 64, 14];
            } else if (raw.includes('SPORTS') || raw.includes('Sports')) {
              data.cell.styles.fillColor = [209, 250, 229];
              data.cell.styles.textColor = [6, 95, 70];
            } else if (raw.includes('Lunch')) {
              data.cell.styles.fillColor = [241, 245, 249];
            } else if (raw.includes('Early Wrap-Up')) {
              data.cell.styles.fillColor = [248, 250, 252];
              data.cell.styles.textColor = [148, 163, 184];
            } else if (raw !== '—') {
              data.cell.styles.fillColor = [240, 249, 255];
              data.cell.styles.textColor = [3, 105, 161];
            }
          }
        }
      }
    });

    const suffix = isAdmin ? `_${algorithm}` : '';
    doc.save(`Timetable_${currentViewTitle.replace(/[^a-zA-Z0-9]/g, '_')}${suffix}.pdf`);
  };

  const exportAllBatchesPDF = async () => {
    if (!schedule?.schedule?.assignments || effectiveSections.length === 0) return;
    setExportingAll(true);

    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      const allAssignments = schedule.schedule.assignments;

      effectiveSections.forEach((sec, sIdx) => {
        if (sIdx > 0) doc.addPage();

        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, 297, 22, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(13);
        doc.setFont('helvetica', 'bold');
        doc.text('SMARTSCHED MASTER TIMETABLE', 14, 9);

        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'normal');
        const subHeader = isAdmin
          ? `Department: ${sec.department}   |   Batch: ${sec.name} (${sec.studentCount} Students)   |   Algorithm: ${algorithm.toUpperCase()}`
          : `Department: ${sec.department}   |   Batch: ${sec.name} (${sec.studentCount} Students)`;
        doc.text(subHeader, 14, 16);
        if (customDays.length > 0) {
          doc.text(`Custom day timings: ${customDays.join(', ')}`, 175, 16);
        }

        const secAssignments = allAssignments.filter(a => a.sectionId === sec._id);
        const secGrid = Array.from({ length: maxPeriods }, () => Array.from({ length: numDays }, () => null));

        secAssignments.forEach(a => {
          const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
          for (let off = 0; off < a.durationPeriods; off++) {
            const p = startP + off;
            const d = a.day;
            if (p < maxPeriods && d < numDays) {
              const sub = subjectMap[a.subjectId];
              const tea = teacherMap[a.teacherId];
              const rm = roomMap[a.roomId];
              const isSports = sub?.code === 'SPORTS';
              const isLab = (sub?.type === 'Lab' || a.durationPeriods === 2) && !isSports;

              secGrid[p][d] = {
                code: sub?.code || a.subjectId?.slice(-6),
                name: sub?.name || 'Subject',
                type: isSports ? 'Sports' : isLab ? 'Lab' : 'Theory',
                teacher: tea?.name || a.teacherId?.slice(-6),
                room: rm?.name || a.roomId?.slice(-6),
                isFirst: off === 0,
                duration: a.durationPeriods
              };
            }
          }
        });

        const dayHeaders = DAYS.slice(0, numDays).map(d => {
          const dt = dayTimingMap[d];
          return dt ? `${d}\n(${dt.start} - ${dt.end})` : d;
        });
        const head = [['Slot / Times', ...dayHeaders]];

        const body = secGrid.map((row, pi) => {
          const pLabel = periodLabels[pi]?.label || `Slot ${pi + 1}`;
          const pTime = periodLabels[pi]?.timeRange ? `\n${periodLabels[pi].timeRange}` : '';
          const firstCol = `${pLabel}${pTime}`;

          return [
            firstCol,
            ...row.map((cell, di) => {
              const dName = DAYS[di];
              const dt = dayTimingMap[dName];
              const dayPs = dayPeriodsMap[dName] || periodLabels;
              const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
              if (pi >= dayMaxP) {
                return `Wrap-Up\n(${dt?.end || 'End'})`;
              }
              const slot = dayPs[pi];
              if (slot?.isBreak) {
                return `${slot.label || 'Break'}\n(${slot.timeRange || 'Break'})`;
              }
              if (!cell) return '—';
              if (!cell.isFirst) return `↳ ${cell.code} (cont.)`;
              const customTime = isDayCustomSchedule(dName) && slot?.timeRange ? `[${slot.timeRange}]\n` : '';
              const durBadge = cell.duration === 2 ? ' [2 slots]' : '';
              return `${customTime}${cell.code}${durBadge}: ${cell.name}\n${cell.teacher}\n${cell.room}`;
            })
          ];
        });

        autoTable(doc, {
          head,
          body,
          startY: 25,
          margin: { left: 10, right: 10 },
          styles: { fontSize: 7, cellPadding: 2.2, halign: 'center', valign: 'middle', overflow: 'linebreak' },
          headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
          columnStyles: { 0: { fontStyle: 'bold', halign: 'left', fillColor: [248, 250, 252], cellWidth: 32 } },
          didParseCell: (data) => {
            if (data.row.index >= 0 && data.section === 'body') {
              const raw = data.cell.raw;
              if (raw && typeof raw === 'string') {
                if (raw.includes('Lab') || raw.includes('L-G') || raw.includes('(2h)')) {
                  data.cell.styles.fillColor = [254, 243, 199];
                  data.cell.styles.textColor = [146, 64, 14];
                } else if (raw.includes('SPORTS') || raw.includes('Sports')) {
                  data.cell.styles.fillColor = [209, 250, 229];
                  data.cell.styles.textColor = [6, 95, 70];
                } else if (raw.includes('Lunch') || raw.includes('Break')) {
                  data.cell.styles.fillColor = [241, 245, 249];
                  data.cell.styles.textColor = [100, 116, 139];
                } else if (raw.includes('Early Wrap-Up')) {
                  data.cell.styles.fillColor = [248, 250, 252];
                  data.cell.styles.textColor = [148, 163, 184];
                } else if (raw !== '—') {
                  data.cell.styles.fillColor = [240, 249, 255];
                  data.cell.styles.textColor = [3, 105, 161];
                }
              }
            }
          }
        });

        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(`Page ${sIdx + 1} of ${effectiveSections.length}  •  SmartSched Master Timetable`, 14, 204);
      });

      doc.save('SmartSched_Master_All_Batches_Timetable.pdf');
    } catch (err) {
      console.error('Master PDF export error:', err);
      setError('Failed to export Master PDF: ' + err.message);
    } finally {
      setExportingAll(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="space-y-6 max-w-5xl mx-auto pb-8">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start space-x-3.5">
              <div className="p-3 bg-sky-600 text-white rounded-2xl shadow-xs">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Generate Timetable</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Enter your academic data in My Data, then generate a conflict-free weekly timetable. It will open in its own dedicated page.
                </p>
              </div>
            </div>
            <Link
              to="/data"
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition shrink-0 self-start sm:self-auto"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Edit My Data</span>
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center space-x-3">
              <Users className="w-5 h-5 text-sky-600 shrink-0" />
              <div className="flex-1">
                <div className="text-lg font-extrabold text-slate-900">
                  {initialLoading ? <Skeleton width={36} height={22} /> : sections.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium">Sections</div>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center space-x-3">
              <Building className="w-5 h-5 text-emerald-600 shrink-0" />
              <div className="flex-1">
                <div className="text-lg font-extrabold text-slate-900">
                  {initialLoading ? <Skeleton width={36} height={22} /> : rooms.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium">Rooms & Labs</div>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center space-x-3">
              <GraduationCap className="w-5 h-5 text-purple-600 shrink-0" />
              <div className="flex-1">
                <div className="text-lg font-extrabold text-slate-900">
                  {initialLoading ? <Skeleton width={36} height={22} /> : teachers.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium">Faculty</div>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center space-x-3">
              <BookOpen className="w-5 h-5 text-amber-600 shrink-0" />
              <div className="flex-1">
                <div className="text-lg font-extrabold text-slate-900">
                  {initialLoading ? <Skeleton width={36} height={22} /> : subjects.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium">Subjects</div>
              </div>
            </div>
          </div>

          {initialLoading ? (
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4"><Skeleton height={42} /></div>
              <div className="md:col-span-5"><Skeleton height={42} /></div>
              <div className="md:col-span-3"><Skeleton height={42} /></div>
            </div>
          ) : sections.length === 0 ? (
            <div className="p-5 bg-sky-50 border border-sky-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-sky-900">
                <p className="font-bold text-sm">Your workspace has no academic data yet.</p>
                <p className="text-sky-700 mt-0.5">
                  Add your sections, rooms, teachers, and subjects (or load a sample dataset) to generate your timetable.
                </p>
              </div>
              <Link
                to="/data"
                className="inline-flex items-center justify-center space-x-1.5 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl shrink-0"
              >
                <span>Go to My Data</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Target Sections</label>
                <select
                  value={targetScope}
                  onChange={e => setTargetScope(e.target.value)}
                  disabled={loading}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                >
                  <option value="ALL">All Sections ({sections.length})</option>
                  {Object.entries(groupedWorkspaceSections).map(([dept, secs]) => (
                    <optgroup key={dept} label={`── ${dept} ──`}>
                      {secs.map(s => <option key={s._id} value={s._id}>{s.name} ({s.department})</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Algorithm Choice</label>
                <select
                  value={userStrategy}
                  onChange={e => setUserStrategy(e.target.value)}
                  disabled={loading}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                >
                  <option value="auto">Auto / Random (Smart Priority)</option>
                  <option value="graph-coloring">Graph Coloring (DSATUR)</option>
                  <option value="combined">Combined (Graph + Backtracking)</option>
                  <option value="backtracking">Constraint Backtracking</option>
                  <option value="greedy">Greedy (Sequential)</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Timetable Title (Optional)</label>
                <input
                  type="text"
                  value={customTitle}
                  onChange={e => setCustomTitle(e.target.value)}
                  disabled={loading}
                  placeholder="e.g. Semester 3 Schedule"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="md:col-span-3">
                <button
                  onClick={handleUserGenerate}
                  disabled={loading || sections.length === 0}
                  className="w-full flex items-center justify-center space-x-2 bg-sky-600 hover:bg-sky-700 disabled:bg-slate-400 text-white text-xs font-bold py-2.5 px-4 rounded-xl transition shadow-sm cursor-pointer"
                >
                  <Sparkles className={`w-4 h-4 ${loading ? 'animate-pulse' : ''}`} />
                  <span>{loading ? 'Generating...' : 'Generate Timetable'}</span>
                </button>
              </div>

              {/* Inline Parameter Tuning Bar */}
              <div className="md:col-span-12 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTuning(v => !v)}
                    className="inline-flex items-center space-x-1.5 text-xs font-bold text-slate-700 hover:text-sky-700 bg-slate-100 hover:bg-slate-200/70 px-3 py-1.5 rounded-lg border border-slate-200 transition cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5 text-sky-600" />
                    <span>Parameter Tuning (Consecutive: {maxConsecPeriods}, Weights & Limits)</span>
                    {showTuning ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-[11px] text-slate-400">
                    {userStrategy === 'auto'
                      ? 'Auto tries Graph Coloring → Combined → Backtracking (Greedy last resort)'
                      : `Selected algorithm: ${userStrategy}`}
                  </span>
                </div>

                {showTuning && (
                  <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                      <div className="flex items-center space-x-2.5">
                        <span className="text-xs font-bold text-slate-800">Max Consecutive Teacher Classes:</span>
                        <input
                          type="number"
                          min="2"
                          max="6"
                          value={maxConsecPeriods}
                          onChange={(e) => setMaxConsecPeriods(parseInt(e.target.value, 10) || 3)}
                          className="w-16 px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-white text-center"
                        />
                        <span className="text-[11px] text-slate-500">(Avoids back-to-back fatigue above this limit)</span>
                      </div>

                      <div className="flex items-center space-x-2">
                        {tuningSavedMsg && (
                          <span className="text-[11px] font-semibold text-emerald-700">{tuningSavedMsg}</span>
                        )}
                        <button
                          type="button"
                          disabled={savingTuning}
                          onClick={async () => {
                            setSavingTuning(true);
                            try {
                              await axios.put(`${API}/api/settings`, {
                                constraintConfig: {
                                  weights: tuningWeights,
                                  maxConsecutivePeriods: maxConsecPeriods
                                },
                                engineDefaults: {
                                  backtrackingTimeLimitMs: engineParams.timeLimitMs,
                                  backtrackingNodeLimit: engineParams.nodeLimit
                                }
                              });
                              setTuningSavedMsg('Saved!');
                              setTimeout(() => setTuningSavedMsg(null), 2500);
                            } catch {} finally {
                              setSavingTuning(false);
                            }
                          }}
                          className="inline-flex items-center space-x-1 px-2.5 py-1.5 text-[11px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          <span>{savingTuning ? 'Saving...' : 'Save Defaults'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {Object.entries(tuningWeights).map(([key, val]) => (
                        <div key={key} className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-700 capitalize">{key.replace(/([A-Z])/g, ' $1')}</span>
                            <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100">{val}</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="10"
                            step="1"
                            value={val}
                            onChange={(e) => setTuningWeights(prev => ({ ...prev, [key]: parseInt(e.target.value, 10) }))}
                            className="w-full accent-sky-600"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Backtracking Time Limit (ms)</label>
                        <input
                          type="number"
                          min="500"
                          max="30000"
                          step="500"
                          value={engineParams.timeLimitMs}
                          onChange={(e) => setEngineParams(p => ({ ...p, timeLimitMs: parseInt(e.target.value, 10) || 2000 }))}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Backtracking Node Limit</label>
                        <input
                          type="number"
                          min="1000"
                          max="5000000"
                          step="10000"
                          value={engineParams.nodeLimit}
                          onChange={(e) => setEngineParams(p => ({ ...p, nodeLimit: parseInt(e.target.value, 10) || 100000 }))}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {loading && (
          <TimetableGeneratingSkeleton
            message={`Generating optimal schedule across ${sections.length} sections, ${rooms.length} rooms, and ${teachers.length} faculty members...`}
          />
        )}

        {initialLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton width={220} height={18} />
              <Skeleton width={120} height={16} />
            </div>
            <Skeleton height={54} />
            <Skeleton height={54} />
          </div>
        ) : userTimetables.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center space-x-2">
                <History className="w-4 h-4 text-sky-600" />
                <h3 className="text-sm font-bold text-slate-900">Your Generated & Pinned Timetables</h3>
              </div>
              <Link to="/profile" className="text-xs font-semibold text-sky-600 hover:underline">
                Manage in Profile →
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {userTimetables.map((item) => (
                <div key={item._id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="text-sm font-bold text-slate-900">{item.title}</span>
                      {item.isPinned && (
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          <Pin className="w-2.5 h-2.5" />
                          <span>Pinned</span>
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        item.validationStatus === 'VALID_COMPLETE' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                      }`}>
                        {item.validationStatus === 'VALID_COMPLETE' ? '0 Conflicts' : item.validationStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {item.summary?.totalSections || 0} sections &bull; {item.summary?.scheduledCount || 0} / {item.summary?.totalSessions || 0} sessions &bull; {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <button
                    onClick={() => navigate(`/timetables/${item._id}`)}
                    className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Timetable</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (initialLoading) {
    return <TimetableDetailSkeleton />;
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Header & Generation Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <span className="p-1.5 bg-sky-100 text-sky-700 rounded-lg">
                <Table2 className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {isAdmin ? 'University Timetable Studio (Admin)' : 'Timetable Studio'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {isAdmin
                ? 'Active operating hours configured per Schedule Timings.'
                : 'Enter your academic data in My Data, then generate your conflict-free timetable and pin it to your profile.'}
            </p>
          </div>

          {/* Saved Schedules Quick Loader */}
          {isAdmin && savedRuns.length > 0 && (
            <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-xs font-semibold text-slate-700">Saved Run:</span>
              <select
                value={selectedRunId}
                onChange={e => handleLoadSavedRun(e.target.value)}
                className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded px-2 py-1 focus:outline-hidden"
              >
                {savedRuns.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.algorithm?.toUpperCase()} &bull; {r.assignments?.length || 0} sessions &bull; {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isAdmin && userTimetables.length > 0 && (
            <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-xs font-semibold text-slate-700">Saved Timetables:</span>
              <select
                value={activeUserTimetable?._id || ''}
                onChange={e => {
                  const id = e.target.value;
                  if (id) {
                    setSearchParams({ id }, { replace: true });
                    loadUserTimetableById(id);
                  }
                }}
                className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded px-2 py-1 focus:outline-hidden max-w-xs"
              >
                {userTimetables.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.isPinned ? '📌 ' : ''}{t.title} ({t.summary?.scheduledCount || 0} sessions)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Workspace Empty Alert for New User */}
        {!isAdmin && sections.length === 0 && (
          <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-2.5">
              <Database className="w-4 h-4 text-sky-600 mt-0.5 shrink-0" />
              <div className="text-xs text-sky-900">
                <p className="font-bold">Your academic workspace is currently empty.</p>
                <p className="text-sky-700 mt-0.5">Add your sections, rooms, faculty, and subjects (or load a sample dataset) before generating a timetable.</p>
              </div>
            </div>
            <Link
              to="/data"
              className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-lg shrink-0 text-center"
            >
              Add My Data →
            </Link>
          </div>
        )}

        {/* Generator Controls */}
        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-slate-700">Target:</span>
            <select
              value={targetScope}
              onChange={e => setTargetScope(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-800 bg-white"
            >
              <option value="ALL">All Sections ({sections.length})</option>
              {Object.entries(groupedWorkspaceSections).map(([dept, secs]) => (
                <optgroup key={dept} label={`── ${dept} ──`}>
                  {secs.map(s => <option key={s._id} value={s._id}>{s.name} ({s.department})</option>)}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Admin-only Algorithm Dropdown */}
          {isAdmin ? (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-semibold text-slate-700">Algorithm:</span>
              <select
                value={algorithm}
                onChange={e => {
                  const nextAlg = e.target.value;
                  setAlgorithm(nextAlg);
                  const matching = savedRuns.find(r => r.algorithm === nextAlg && (r.assignments?.length || 0) > 0);
                  if (matching) handleLoadSavedRun(matching._id);
                }}
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-800 bg-white"
              >
                {ALGS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </div>
          ) : (
            <input
              type="text"
              value={customTitle}
              onChange={e => setCustomTitle(e.target.value)}
              placeholder="Optional timetable name (e.g. Sem 3 Final)"
              className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-800 bg-white w-56"
            />
          )}

          <button
            onClick={isAdmin ? handleAdminGenerate : handleUserGenerate}
            disabled={loading || (!isAdmin && sections.length === 0)}
            className="flex items-center space-x-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold py-1.5 px-4 rounded-lg transition shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className={`w-3.5 h-3.5 ${loading ? 'animate-pulse' : ''}`} />
            <span>
              {loading
                ? 'Generating Timetable...'
                : isAdmin
                ? 'Generate New Schedule'
                : 'Generate Timetable'}
            </span>
          </button>

          {schedule && (
            <div className="ml-auto flex items-center flex-wrap gap-2">
              {/* Open Dedicated Timetable Page button for User */}
              {!isAdmin && activeUserTimetable && (
                <>
                  <Link
                    to={`/timetables/${activeUserTimetable._id}`}
                    className="flex items-center space-x-1.5 text-xs font-bold py-1.5 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition shadow-xs"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Timetable Page</span>
                  </Link>
                  <button
                    onClick={() => {
                      if (activeUserTimetable.isPinned) {
                        handleTogglePin();
                      } else {
                        setPinTitleInput(activeUserTimetable.title || '');
                        setShowPinTitleModal(true);
                      }
                    }}
                    disabled={pinLoading}
                    className={`flex items-center space-x-1.5 text-xs font-bold py-1.5 px-3.5 rounded-lg transition shadow-xs cursor-pointer ${
                      activeUserTimetable.isPinned
                        ? 'bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200'
                        : 'bg-amber-500 hover:bg-amber-600 text-white'
                    }`}
                  >
                    {activeUserTimetable.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    <span>{activeUserTimetable.isPinned ? 'Pinned to Profile' : 'Pin to Profile'}</span>
                  </button>
                </>
              )}

              <button
                onClick={handleRevert}
                title="Reset any manual slot adjustments"
                className="flex items-center space-x-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold py-1.5 px-3 rounded-lg transition border border-slate-200 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
              <button
                onClick={exportCSV}
                className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold py-1.5 px-3 rounded-lg transition shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                onClick={exportPDF}
                className="flex items-center space-x-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold py-1.5 px-3 rounded-lg transition shadow-xs cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Export PDF</span>
              </button>
              <button
                onClick={exportAllBatchesPDF}
                disabled={exportingAll}
                className="flex items-center space-x-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold py-1.5 px-3.5 rounded-lg transition shadow-xs cursor-pointer"
              >
                {exportingAll ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Compiling {effectiveSections.length} Batches...</span>
                  </>
                ) : (
                  <>
                    <Files className="w-3.5 h-3.5" />
                    <span>Master PDF</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* View Switcher Bar */}
        {schedule && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4">
            <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                onClick={() => setViewMode('section')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${viewMode === 'section' ? 'bg-white text-sky-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Building className="w-3.5 h-3.5" />
                <span>Branch / Section</span>
              </button>
              <button
                onClick={() => setViewMode('teacher')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${viewMode === 'teacher' ? 'bg-white text-sky-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <User className="w-3.5 h-3.5" />
                <span>Teacher View</span>
              </button>
              <button
                onClick={() => setViewMode('room')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${viewMode === 'room' ? 'bg-white text-sky-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>Room View</span>
              </button>
            </div>

            {viewMode === 'section' && (
              <div className="flex items-center space-x-2">
                <span className="text-xs font-medium text-slate-500">Filter Branch / Batch:</span>
                <select
                  value={selectedBranchId}
                  onChange={e => setSelectedBranchId(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white"
                >
                  {Object.entries(groupedSections).map(([dept, secs]) => (
                    <optgroup key={dept} label={`── ${dept} ──`}>
                      {secs.map(s => <option key={s._id} value={s._id}>{s.name} ({s.studentCount} students)</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}

            {viewMode === 'teacher' && (
              <div className="flex items-center space-x-2">
                <span className="text-xs font-medium text-slate-500">Filter Teacher:</span>
                <select
                  value={selectedTeacherId}
                  onChange={e => setSelectedTeacherId(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white"
                >
                  {effectiveTeachers.map(t => <option key={t._id} value={t._id}>{t.name} ({t.teacherCode})</option>)}
                </select>
              </div>
            )}

            {viewMode === 'room' && (
              <div className="flex items-center space-x-2">
                <span className="text-xs font-medium text-slate-500">Filter Room:</span>
                <select
                  value={selectedRoomId}
                  onChange={e => setSelectedRoomId(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white"
                >
                  {effectiveRooms.map(r => <option key={r._id} value={r._id}>{r.name} ({r.roomNumber || r.type})</option>)}
                </select>
              </div>
            )}

            <div className="ml-auto flex items-center space-x-3 text-[11px] text-slate-600">
              <span className="flex items-center space-x-1"><span className="w-2.5 h-2.5 rounded bg-sky-200 border border-sky-400"></span><span>Theory (1h)</span></span>
              <span className="flex items-center space-x-1"><span className="w-2.5 h-2.5 rounded bg-amber-200 border border-amber-400"></span><span>Lab (2h)</span></span>
              <span className="flex items-center space-x-1"><span className="w-2.5 h-2.5 rounded bg-emerald-200 border border-emerald-400"></span><span>Sports (2h)</span></span>
              {customDays.length > 0 && (
                <span className="flex items-center space-x-1"><span className="w-2.5 h-2.5 rounded bg-slate-200 border border-slate-300"></span><span>Custom Day Schedule ({customDays.join(', ')})</span></span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Pin Title Modal */}
      {showPinTitleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center space-x-2">
              <Pin className="w-5 h-5 text-amber-500" />
              <h3 className="text-base font-bold text-slate-900">Pin Timetable to Your Profile</h3>
            </div>
            <p className="text-xs text-slate-500">
              Give this timetable a name so you can easily find and reopen it later from your Profile.
            </p>
            <input
              type="text"
              value={pinTitleInput}
              onChange={(e) => setPinTitleInput(e.target.value)}
              placeholder="e.g. CSE Semester 3 Final Timetable"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
              autoFocus
            />
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPinTitleModal(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleTogglePin(pinTitleInput)}
                disabled={pinLoading}
                className="px-4 py-1.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg flex items-center space-x-1.5 cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
                <span>{pinLoading ? 'Pinning...' : 'Pin Timetable'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Swap & Conflict Inspector Banner */}
      <ConflictInspectorBanner
        swapAlert={swapAlert}
        selectedSlot={selectedSlot}
        onCancelSelection={() => { setSelectedSlot(null); setSwapAlert(null); }}
        onClearAlert={() => setSwapAlert(null)}
        onInspectEntity={handleInspectEntity}
      />

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">{error}</div>
      )}

      {/* Active View Header */}
      {schedule && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 px-5 py-3 rounded-xl shadow-xs">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {currentViewTitle}
              {!isAdmin && activeUserTimetable?.title ? ` — ${activeUserTimetable.title}` : ''}
            </h3>
            <p className="text-[11px] text-slate-500">
              Showing {filteredAssignments.length} scheduled periods &bull; Click any cell to move/swap
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
              {isAdmin
                ? (schedule.validation?.validationStatus || 'VALID_COMPLETE')
                : (schedule.validation?.validationStatus === 'VALID_COMPLETE' ? 'Timetable Generated • 0 Conflicts' : 'Timetable Generated')}
            </span>
            <span className="text-xs text-slate-500 font-mono">
              Total: {schedule.schedule?.assignments?.length || 0} sessions
            </span>
          </div>
        </div>
      )}

      {/* Grid with Exact Time Display */}
      {schedule && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="bg-slate-800 text-white text-xs font-semibold px-3 py-2.5 text-left w-44 border-r border-slate-700">
                    <div>Period Schedule</div>
                    {customDays.length > 0 && (
                      <div className="text-[10px] text-amber-300 font-normal mt-0.5">Per-day timings active</div>
                    )}
                  </th>
                  {DAYS.slice(0, numDays).map((d) => {
                    const dt = dayTimingMap[d];
                    const isCustom = isDayCustomSchedule(d) || isDayEarlyCutoff(dt);
                    return (
                      <th key={d} className={`text-white text-xs font-semibold px-3 py-2 text-center border-r border-slate-700 ${isCustom ? 'bg-amber-950/90 border-amber-400' : 'bg-slate-800'}`}>
                        <div className={`font-bold ${isCustom ? 'text-amber-300 text-sm' : ''}`}>{d}</div>
                        {dt && (
                          <div className={`text-[10px] font-mono mt-0.5 ${isCustom ? 'text-amber-200 font-semibold' : 'text-slate-300 font-normal'}`}>
                            {dt.start} – {dt.end}
                          </div>
                        )}
                        {isCustom && (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded text-[9px] bg-amber-400 text-slate-950 font-extrabold shadow-xs">
                            Custom Day Schedule
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {grid.map((row, pi) => {
                  const pLabel = periodLabels[pi]?.label || `Slot ${pi + 1}`;
                  const pTime = periodLabels[pi]?.timeRange;
                  const isRowBreak = periodLabels[pi]?.isBreak;

                  return (
                    <tr key={pi} className={isRowBreak ? 'bg-slate-100' : 'bg-white'}>
                      <td className={`text-xs px-3 py-2.5 border-r border-slate-200 ${isRowBreak ? 'text-slate-500 bg-slate-100' : 'text-slate-700 bg-slate-50'}`}>
                        <div className="font-bold text-slate-900">{pLabel}</div>
                        {pTime && (
                          <div className="text-[10px] text-slate-600 font-mono mt-0.5">
                            {pTime}
                          </div>
                        )}
                      </td>
                      {row.map((cell, di) => {
                        const dName = DAYS[di];
                        const dt = dayTimingMap[dName];
                        const dayPs = dayPeriodsMap[dName] || periodLabels;
                        const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
                        const isAfterCutoff = pi >= dayMaxP;
                        const daySlot = dayPs[pi];
                        const cellIsBreak = Boolean(daySlot?.isBreak);
                        const isSelected = selectedSlot && selectedSlot.period === pi && selectedSlot.day === di;
                        const isLunchBreak = cellIsBreak && (daySlot?.breakType === 'lunch' || /lunch/i.test(daySlot?.label || ''));
                        const compat = slotCompatibility?.[pi]?.[di] || null;
                        const isConflictHighlight = Boolean(
                          swapAlert?.type === 'error' &&
                          swapAlert?.conflicts?.some(c => c.day === di && c.period === pi)
                        );

                        if (isAfterCutoff) {
                          return (
                            <td key={di} className="border-r border-slate-200 px-2 py-3 text-center align-middle bg-slate-100/80 text-slate-400 select-none">
                              <div className="flex flex-col items-center justify-center space-y-1">
                                <Clock className="w-4 h-4 text-amber-500" />
                                <span className="text-[10.5px] font-bold text-slate-700">
                                  {dt?.end ? `Ended (${dt.end})` : 'Day Ended'}
                                </span>
                              </div>
                            </td>
                          );
                        }

                        if (cellIsBreak && !cell) {
                          return (
                            <td key={di} className={`border-r border-slate-200 px-2 py-2 text-center align-middle border-l-2 select-none ${isLunchBreak ? 'bg-amber-50/70 border-l-amber-400' : 'bg-slate-100/80 border-l-slate-300'}`}>
                              <div className="py-2.5 px-1 rounded text-center">
                                <div className={`text-[11px] font-bold ${isLunchBreak ? 'text-amber-900' : 'text-slate-700'}`}>
                                  {daySlot?.label || 'Break'}
                                </div>
                                {daySlot?.timeRange && (
                                  <div className={`text-[10px] font-mono mt-0.5 font-semibold ${isLunchBreak ? 'text-amber-700' : 'text-slate-500'}`}>
                                    {daySlot.timeRange}
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        }

                        const showDayTimePill = Boolean(daySlot?.timeRange && daySlot.timeRange !== pTime);

                        return (
                          <td
                            key={di}
                            title={compat && !compat.valid ? compat.conflicts[0]?.message : undefined}
                            onClick={() => handleCellClick(pi, di, cell, isAfterCutoff)}
                            className={`border-r border-slate-200 px-2 py-2 text-center align-top min-w-[135px] transition cursor-pointer select-none ${
                              cellIsBreak ? 'bg-slate-100 cursor-not-allowed' :
                              isSelected ? 'bg-sky-200/90 ring-2 ring-sky-600 ring-inset shadow-inner' :
                              isConflictHighlight ? 'bg-rose-50 ring-2 ring-rose-500 ring-inset' :
                              compat && compat.valid ? 'bg-emerald-50/50 ring-1 ring-emerald-300/70 ring-inset hover:bg-emerald-50' :
                              compat && !compat.valid ? 'bg-rose-50/30 hover:bg-rose-50/60' :
                              cell?.type === 'Sports' ? 'bg-emerald-50/70 border-l-2 border-l-emerald-400 hover:bg-emerald-100/70' :
                              cell?.type === 'Lab' ? 'bg-amber-50/70 border-l-2 border-l-amber-400 hover:bg-amber-100/70' :
                              cell ? 'bg-sky-50/70 border-l-2 border-l-sky-400 hover:bg-sky-100/70' :
                              'hover:bg-slate-50'
                            }`}
                          >
                            {cellIsBreak ? (
                              <div className="py-2 text-[10px] text-slate-400 italic font-semibold">
                                {daySlot?.label || pLabel}
                              </div>
                            ) : cell ? (
                              cell.isFirst ? (
                                <div className="space-y-0.5">
                                  {showDayTimePill && (
                                    <div className="text-[8.5px] font-mono font-bold text-amber-900 bg-amber-100/90 border border-amber-300/80 rounded px-1.5 py-0.2 inline-block mb-0.5">
                                      {daySlot.label}: {daySlot.timeRange}
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-slate-900">{cell.code}</span>
                                    {compat ? (
                                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                        compat.valid
                                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                          : 'bg-rose-100 text-rose-800 border border-rose-300'
                                      }`}>
                                        {compat.valid ? '⇄ OK' : `⚠ ${compat.shortTag}`}
                                      </span>
                                    ) : cell.duration === 2 ? (
                                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded shadow-xs ${cell.type === 'Sports' ? 'bg-emerald-200 text-emerald-800' : 'bg-amber-200 text-amber-800'}`}>
                                        2 slots
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="text-[11px] font-medium text-slate-700 leading-tight">{cell.name}</div>
                                  {viewMode !== 'section' && (
                                    <div className="text-[10px] font-bold text-sky-800">{cell.section}</div>
                                  )}
                                  <div className="text-[10px] text-slate-500">{cell.teacher}</div>
                                  <div className="text-[10px] text-sky-600 font-mono font-medium">{cell.room}</div>
                                </div>
                              ) : (
                                <div className="py-2 text-[10px] font-semibold text-slate-400 italic flex items-center justify-center space-x-1">
                                  <span>↳ {cell.code} (Continued)</span>
                                </div>
                              )
                            ) : (
                              <div className="py-3 text-[10px] font-medium">
                                {compat ? (
                                  compat.valid ? (
                                    <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">
                                      ✓ Free
                                    </span>
                                  ) : (
                                    <span className="inline-block px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9.5px] font-bold">
                                      ⚠ {compat.shortTag}
                                    </span>
                                  )
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!schedule && !loading && !error && (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center shadow-xs">
          <Eye className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-700">Ready to View Timetable</h3>
          <p className="text-xs text-slate-400 mt-1">
            {isAdmin
              ? 'Select a saved run or click "Generate New Schedule" to create a timetable.'
              : 'Add your data in My Data and click "Generate Timetable" to generate the optimal schedule.'}
          </p>
        </div>
      )}

      {loading && (
        <TimetableGeneratingSkeleton
          message={`Harmonizing schedules across ${sections.length} sections, ${rooms.length} rooms, and ${teachers.length} faculty members...`}
        />
      )}
    </div>
  );
}
