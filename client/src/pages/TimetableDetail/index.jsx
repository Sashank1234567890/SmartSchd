import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { useParams, useNavigate, Link } from 'react-router-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowLeft,
  Pin,
  PinOff,
  Download,
  FileText,
  Files,
  Printer,
  Building,
  User,
  DoorOpen,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Check,
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  BookOpen,
  Calendar,
  Undo2,
  Loader2,
  RefreshCw,
  Layers,
  Utensils
} from 'lucide-react';
import { API } from '../../config/api';
import { simulateMoveConflicts, buildSwappedAssignments } from '../../utils/conflictChecker';
import ConflictInspectorBanner from '../../components/ConflictInspectorBanner';
import { TimetableDetailSkeleton } from '../../components/Skeletons';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function TimetableDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [timetable, setTimetable] = useState(null);
  const [originalAssignments, setOriginalAssignments] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // View controls
  const [viewMode, setViewMode] = useState('section'); // 'section' | 'teacher' | 'room'
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'Theory' | 'Lab' | 'Sports'

  // Header actions
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);

  // Interactive swap state
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [swapAlert, setSwapAlert] = useState(null);
  const [validatingSwap, setValidatingSwap] = useState(false);

  // Fallback workspace entities if snapshot is missing
  const [fallbackData, setFallbackData] = useState({
    sections: [],
    teachers: [],
    rooms: [],
    subjects: [],
    settings: null
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    axios.get(`${API}/api/timetables/my/${id}`)
      .then(async (res) => {
        if (!active) return;
        const tt = res.data.data;
        setTimetable(tt);
        setOriginalAssignments(JSON.parse(JSON.stringify(tt.assignments || [])));
        setRenameValue(tt.title || '');

        let secs = tt.snapshot?.sections || [];
        let teas = tt.snapshot?.teachers || [];
        let rms = tt.snapshot?.rooms || [];
        let subs = tt.snapshot?.subjects || [];
        let sett = tt.snapshot?.settings || null;

        if (!secs.length || !sett) {
          const [secR, teaR, rmR, subR, setR] = await Promise.all([
            axios.get(`${API}/api/sections`).catch(() => ({ data: { data: [] } })),
            axios.get(`${API}/api/teachers`).catch(() => ({ data: { data: [] } })),
            axios.get(`${API}/api/rooms`).catch(() => ({ data: { data: [] } })),
            axios.get(`${API}/api/subjects`).catch(() => ({ data: { data: [] } })),
            axios.get(`${API}/api/settings`).catch(() => ({ data: { data: null } }))
          ]);
          if (!active) return;
          if (!secs.length) secs = secR.data.data || [];
          if (!teas.length) teas = teaR.data.data || [];
          if (!rms.length) rms = rmR.data.data || [];
          if (!subs.length) subs = subR.data.data || [];
          if (!sett) sett = setR.data.data || null;
          setFallbackData({ sections: secs, teachers: teas, rooms: rms, subjects: subs, settings: sett });
        }

        if (secs.length > 0) setSelectedSectionId(secs[0]._id);
        if (teas.length > 0) setSelectedTeacherId(teas[0]._id);
        if (rms.length > 0) setSelectedRoomId(rms[0]._id);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.error?.message || err.message || 'Failed to load timetable.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [id]);

  const sections = timetable?.snapshot?.sections?.length ? timetable.snapshot.sections : fallbackData.sections;
  const teachers = timetable?.snapshot?.teachers?.length ? timetable.snapshot.teachers : fallbackData.teachers;
  const rooms = timetable?.snapshot?.rooms?.length ? timetable.snapshot.rooms : fallbackData.rooms;
  const subjects = timetable?.snapshot?.subjects?.length ? timetable.snapshot.subjects : fallbackData.subjects;
  const settings = timetable?.snapshot?.settings || fallbackData.settings;

  const numDays = settings?.workingDays?.length || 5;
  const dayTimings = settings?.dayTimings || [];
  const periodLabels = useMemo(() => {
    if (settings?.periods?.length) {
      return settings.periods.map((p, i) => ({
        label: p.label || `Period ${i + 1}`,
        start: p.start || '',
        end: p.end || '',
        timeRange: p.start && p.end ? `${p.start} – ${p.end}` : '',
        isBreak: !!p.isBreak,
        breakType: p.breakType
      }));
    }
    return [
      { label: 'P1', timeRange: '09:30 – 10:25', isBreak: false },
      { label: 'P2', timeRange: '10:25 – 11:20', isBreak: false },
      { label: 'P3', timeRange: '11:25 – 12:20', isBreak: false },
      { label: 'P4', timeRange: '12:20 – 13:15', isBreak: false },
      { label: 'Lunch Break', timeRange: '13:15 – 14:00', isBreak: true, breakType: 'lunch' },
      { label: 'P5', timeRange: '14:00 – 14:50', isBreak: false },
      { label: 'P6', timeRange: '14:50 – 15:40', isBreak: false },
      { label: 'P7', timeRange: '15:45 – 16:35', isBreak: false },
      { label: 'P8', timeRange: '16:35 – 17:30', isBreak: false }
    ];
  }, [settings]);

  const sectionMap = useMemo(() => Object.fromEntries(sections.map(s => [s._id, s])), [sections]);
  const teacherMap = useMemo(() => Object.fromEntries(teachers.map(t => [t._id, t])), [teachers]);
  const roomMap = useMemo(() => Object.fromEntries(rooms.map(r => [r._id, r])), [rooms]);
  const subjectMap = useMemo(() => Object.fromEntries(subjects.map(s => [s._id, s])), [subjects]);
  const dayTimingMap = useMemo(() => Object.fromEntries(dayTimings.map(d => [d.day, d])), [dayTimings]);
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
    sections.forEach(s => {
      const dept = s.department || 'General';
      if (!g[dept]) g[dept] = [];
      g[dept].push(s);
    });
    return g;
  }, [sections]);

  // Current day name for subtle "Today" highlight
  const todayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];

  // Prev / Next cycle for active list
  const activeEntityList = viewMode === 'section' ? sections : viewMode === 'teacher' ? teachers : rooms;
  const activeEntityId = viewMode === 'section' ? selectedSectionId : viewMode === 'teacher' ? selectedTeacherId : selectedRoomId;
  const setActiveEntityId = viewMode === 'section' ? setSelectedSectionId : viewMode === 'teacher' ? setSelectedTeacherId : setSelectedRoomId;
  const activeIdx = activeEntityList.findIndex(x => x._id === activeEntityId);

  const cycleEntity = (delta) => {
    if (activeEntityList.length <= 1 || activeIdx === -1) return;
    const nextIdx = (activeIdx + delta + activeEntityList.length) % activeEntityList.length;
    setActiveEntityId(activeEntityList[nextIdx]._id);
    setSelectedSlot(null);
  };

  const currentViewTitle = useMemo(() => {
    if (viewMode === 'section') {
      const sec = sectionMap[selectedSectionId];
      return sec ? `${sec.name} (${sec.department})` : 'Section Schedule';
    }
    if (viewMode === 'teacher') {
      const tea = teacherMap[selectedTeacherId];
      return tea ? `${tea.name} (${tea.teacherCode})` : 'Faculty Schedule';
    }
    const rm = roomMap[selectedRoomId];
    return rm ? `${rm.name} (${rm.roomNumber || rm.type})` : 'Room Schedule';
  }, [viewMode, selectedSectionId, selectedTeacherId, selectedRoomId, sectionMap, teacherMap, roomMap]);

  const filteredAssignments = useMemo(() => {
    const assgn = timetable?.assignments || [];
    if (viewMode === 'section') return selectedSectionId ? assgn.filter(a => a.sectionId === selectedSectionId) : assgn;
    if (viewMode === 'teacher') return selectedTeacherId ? assgn.filter(a => a.teacherId === selectedTeacherId) : assgn;
    return selectedRoomId ? assgn.filter(a => a.roomId === selectedRoomId) : assgn;
  }, [timetable, viewMode, selectedSectionId, selectedTeacherId, selectedRoomId]);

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
            room: rm?.name || rm?.roomNumber || a.roomId?.slice(-6),
            section: sec?.name || 'Section',
            isFirst: off === 0,
            duration: a.durationPeriods,
            startPeriod: startP,
            day: d
          };
        }
      }
    });
    return g;
  }, [filteredAssignments, maxPeriods, numDays, subjectMap, teacherMap, roomMap, sectionMap]);

  // Quick stats & course breakdown for current view
  const viewStats = useMemo(() => {
    let totalPeriods = 0;
    let theoryCount = 0;
    let labCount = 0;
    let sportsCount = 0;
    const courseMap = new Map();

    filteredAssignments.forEach(a => {
      const sub = subjectMap[a.subjectId];
      const tea = teacherMap[a.teacherId];
      const rm = roomMap[a.roomId];
      const sec = sectionMap[a.sectionId];
      const dur = a.durationPeriods || 1;
      totalPeriods += dur;

      const isSports = sub?.code === 'SPORTS';
      const isLab = (sub?.type === 'Lab' || dur === 2) && !isSports;
      if (isSports) sportsCount += 1;
      else if (isLab) labCount += 1;
      else theoryCount += 1;

      const key = `${a.subjectId}-${a.sectionId}`;
      if (!courseMap.has(key)) {
        courseMap.set(key, {
          code: sub?.code || 'SUB',
          name: sub?.name || 'Course',
          type: isSports ? 'Sports' : isLab ? 'Lab' : 'Theory',
          teacher: tea?.name || 'Faculty',
          section: sec?.name || '',
          rooms: new Set(),
          sessions: 0,
          hours: 0
        });
      }
      const entry = courseMap.get(key);
      entry.sessions += 1;
      entry.hours += dur;
      if (rm?.name || rm?.roomNumber) entry.rooms.add(rm.name || rm.roomNumber);
    });

    return {
      totalPeriods,
      theoryCount,
      labCount,
      sportsCount,
      courses: Array.from(courseMap.values()).sort((a, b) => a.code.localeCompare(b.code))
    };
  }, [filteredAssignments, subjectMap, teacherMap, roomMap, sectionMap]);

  // Proactive slot compatibility matrix when a class cell is selected
  const slotCompatibility = useMemo(() => {
    if (!selectedSlot || !timetable?.assignments) return null;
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
          allAssignments: timetable.assignments,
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
  }, [selectedSlot, timetable?.assignments, grid, maxPeriods, numDays, periodLabels, sectionMap, teacherMap, roomMap, subjectMap, dayTimings]);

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
      setSelectedSectionId(entityId);
    }
  };

  // Toggle Pin
  const handleTogglePin = async () => {
    if (!timetable) return;
    setPinLoading(true);
    try {
      const res = await axios.patch(`${API}/api/timetables/my/${timetable._id}/pin`, {
        isPinned: !timetable.isPinned
      });
      setTimetable(prev => ({ ...prev, isPinned: res.data.data.isPinned, pinnedAt: res.data.data.pinnedAt }));
      setSwapAlert({
        type: 'success',
        message: res.data.data.isPinned ? 'Pinned to your Profile.' : 'Unpinned from your Profile.'
      });
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setPinLoading(false);
    }
  };

  // Rename
  const handleSaveRename = async () => {
    if (!renameValue.trim() || !timetable) return;
    try {
      const res = await axios.patch(`${API}/api/timetables/my/${timetable._id}`, {
        title: renameValue.trim()
      });
      setTimetable(prev => ({ ...prev, title: res.data.data.title }));
      setRenaming(false);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  // Interactive Swap
  const handleCellClick = async (pi, di, cell, isAfterCutoff) => {
    const dName = DAYS[di];
    const dayPs = dayPeriodsMap[dName] || periodLabels;
    if (isAfterCutoff || dayPs[pi]?.isBreak || validatingSwap) return;

    if (!selectedSlot) {
      if (cell) {
        setSelectedSlot({ period: pi, day: di, assignment: cell.rawAssignment, cellInfo: cell });
        setSwapAlert({
          type: 'info',
          message: `Selected ${cell.code} (${cell.name}). Click another slot to move or swap.`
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
      const currentAssignments = [...(timetable?.assignments || [])];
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
        unscheduled: timetable?.unscheduled || [],
        snapshot: timetable?.snapshot || undefined
      });

      const valData = valRes.data.data;
      const serverConflicts = valData.conflicts || [];
      const combinedConflicts = serverConflicts.length > 0 ? serverConflicts : localCheck.conflicts;

      if ((valData.validationStatus === 'VALID_COMPLETE' || valData.validationStatus === 'VALID_PARTIAL') && (valData.violations?.length || 0) === 0 && combinedConflicts.length === 0) {
        await axios.patch(`${API}/api/timetables/my/${timetable._id}`, {
          assignments: newAssignments,
          validationStatus: valData.validationStatus
        });
        setTimetable(prev => ({
          ...prev,
          assignments: newAssignments,
          validationStatus: valData.validationStatus
        }));
        setSelectedSlot(null);
        setSwapAlert({
          type: 'success',
          message: 'Schedule updated and saved with zero conflicts.'
        });
      } else {
        const fallbackMsg = valData.violations?.[0]?.message || valData.violations?.[0]?.description || 'Hard constraint conflict detected.';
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
        message: err.response?.data?.error?.message || err.message
      });
    } finally {
      setValidatingSwap(false);
    }
  };

  const handleRevert = async () => {
    if (!originalAssignments || !timetable) return;
    const cloned = JSON.parse(JSON.stringify(originalAssignments));
    try {
      await axios.patch(`${API}/api/timetables/my/${timetable._id}`, { assignments: cloned });
      setTimetable(prev => ({ ...prev, assignments: cloned }));
      setSelectedSlot(null);
      setSwapAlert({ type: 'info', message: 'Reverted changes back to original timetable.' });
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  // Exports (Zero algo details)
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
        if (pi >= dayMaxP) return `(Wrap-up ${dt?.end || ''})`.trim();
        const slot = dayPs[pi];
        if (slot?.isBreak) return slot.breakType === 'lunch' ? `(${slot.label} ${slot.timeRange || ''})`.trim() : `(${slot.label || 'Break'})`;
        if (!cell) return '';
        const customTimeTag = isDayCustomSchedule(dName) && slot?.timeRange ? `[${slot.timeRange}] ` : '';
        if (!cell.isFirst) return `(Continued: ${cell.code})`;
        return `${customTimeTag}${cell.code} - ${cell.name} [${cell.section}] (${cell.teacher}, ${cell.room})`;
      })]);
    });
    const csv = rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(timetable?.title || 'Timetable').replace(/[^a-zA-Z0-9]/g, '_')}_${currentViewTitle.replace(/[^a-zA-Z0-9]/g, '_')}.csv`;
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
    doc.text(`${timetable?.title || 'SmartSched Timetable'} — ${currentViewTitle}`, 14, 9);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    const hoursNote = customDays.length > 0
      ? `Custom day timings: ${customDays.join(', ')}`
      : 'Configured Daily Schedule';
    doc.text(`Hours: ${hoursNote} | Total: ${timetable?.assignments?.length || 0} Sessions`, 14, 16);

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
        if (pi >= dayMaxP) return `Wrap-Up\n(${dt?.end || 'End'})`;
        const slot = dayPs[pi];
        if (slot?.isBreak) return `${slot.label || 'Break'}\n(${slot.timeRange || 'Break'})`;
        if (!cell) return '—';
        const customTime = isDayCustomSchedule(dName) && slot?.timeRange ? `[${slot.timeRange}]\n` : '';
        if (!cell.isFirst) return `↳ ${cell.code} (cont.)`;
        return `${customTime}${cell.code}\n${cell.name}\n${cell.teacher}\n${cell.room}`;
      })];
    });

    autoTable(doc, {
      head,
      body,
      startY: 24,
      styles: { fontSize: 7.5, cellPadding: 2.5, halign: 'center', valign: 'middle' },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', halign: 'left', fillColor: [248, 250, 252], cellWidth: 32 } }
    });

    doc.save(`${(timetable?.title || 'Timetable').replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
  };

  const exportAllBatchesPDF = () => {
    if (!timetable?.assignments || sections.length === 0) return;
    setExportingAll(true);
    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      const allAssignments = timetable.assignments;
      sections.forEach((sec, sIdx) => {
        if (sIdx > 0) doc.addPage();
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, 297, 22, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(13);
        doc.setFont('helvetica', 'bold');
        doc.text(`${timetable.title || 'SMARTSCHED MASTER TIMETABLE'}`, 14, 9);
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'normal');
        doc.text(`Department: ${sec.department}   |   Batch: ${sec.name} (${sec.studentCount} Students)`, 14, 16);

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
              secGrid[p][d] = {
                code: sub?.code || a.subjectId?.slice(-6),
                name: sub?.name || 'Subject',
                teacher: tea?.name || '',
                room: rm?.name || rm?.roomNumber || '',
                isFirst: off === 0
              };
            }
          }
        });

        const dayHeaders = DAYS.slice(0, numDays).map(d => {
          const dt = dayTimingMap[d];
          return dt ? `${d}\n(${dt.start} - ${dt.end})` : d;
        });
        const body = secGrid.map((row, pi) => {
          const pLabel = periodLabels[pi]?.label || `Slot ${pi + 1}`;
          return [pLabel, ...row.map((cell, di) => {
            const dName = DAYS[di];
            const dt = dayTimingMap[dName];
            const dayPs = dayPeriodsMap[dName] || periodLabels;
            const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
            if (pi >= dayMaxP) return `Wrap-Up (${dt?.end || ''})`.trim();
            const slot = dayPs[pi];
            if (slot?.isBreak) return slot.label || 'Break';
            if (!cell) return '—';
            if (!cell.isFirst) return `↳ ${cell.code} (cont.)`;
            return `${cell.code}: ${cell.name}\n${cell.teacher}\n${cell.room}`;
          })];
        });

        autoTable(doc, {
          head: [['Period', ...dayHeaders]],
          body,
          startY: 25,
          styles: { fontSize: 7, cellPadding: 2.2, halign: 'center', valign: 'middle' },
          headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' }
        });
      });
      doc.save(`${(timetable.title || 'Master_Timetable').replace(/[^a-zA-Z0-9]/g, '_')}_Master.pdf`);
    } finally {
      setExportingAll(false);
    }
  };

  if (loading) {
    return <TimetableDetailSkeleton />;
  }

  if (error || !timetable) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 shadow-xs">
        <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Timetable Not Found</h2>
        <p className="text-xs text-slate-500">{error || 'This timetable may have been deleted or does not exist.'}</p>
        <div className="flex justify-center space-x-3 pt-2">
          <Link to="/profile" className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl">
            Back to Profile
          </Link>
          <Link to="/timetables" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl">
            Timetable Studio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-8">
      {/* Top Breadcrumb & Back */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('/timetables')}
          className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-600 hover:text-sky-700 transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Timetable Page</span>
        </button>

        <Link
          to="/profile"
          className="inline-flex items-center space-x-1 text-xs font-semibold text-sky-600 hover:text-sky-800 hover:underline"
        >
          <Pin className="w-3.5 h-3.5" />
          <span>View Pinned in Profile</span>
        </Link>
      </div>

      {/* Hero Header Card */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-sky-900 rounded-2xl p-6 text-white shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                timetable.validationStatus === 'VALID_COMPLETE'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
              }`}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {timetable.validationStatus === 'VALID_COMPLETE' ? 'Verified • Zero Conflicts' : 'Partial Schedule'}
                </span>
              </span>

              {timetable.isPinned && (
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/20 text-amber-200 border border-amber-300/30">
                  <Pin className="w-3 h-3" />
                  <span>Pinned to Profile</span>
                </span>
              )}

              <span className="text-[11px] text-slate-300 flex items-center space-x-1">
                <Calendar className="w-3 h-3" />
                <span>Saved {new Date(timetable.createdAt).toLocaleDateString()}</span>
              </span>
            </div>

            {renaming ? (
              <div className="flex items-center space-x-2 max-w-md pt-1">
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-sm font-bold text-slate-900 bg-white rounded-lg focus:outline-hidden"
                  autoFocus
                />
                <button onClick={handleSaveRename} className="p-2 bg-emerald-500 hover:bg-emerald-600 rounded-lg text-white cursor-pointer">
                  <Check className="w-4 h-4" />
                </button>
                <button onClick={() => setRenaming(false)} className="p-2 bg-white/10 hover:bg-white/20 rounded-lg text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-2.5">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{timetable.title}</h1>
                <button
                  onClick={() => { setRenameValue(timetable.title); setRenaming(true); }}
                  title="Rename timetable"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 transition cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              </div>
            )}

            <p className="text-xs text-slate-300">
              Viewing <strong className="text-white">{currentViewTitle}</strong> &bull; {sections.length} Sections &bull; {teachers.length} Faculty &bull; {rooms.length} Rooms &bull; {timetable.assignments?.length || 0} Total Sessions
            </p>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleTogglePin}
              disabled={pinLoading}
              className={`inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer ${
                timetable.isPinned
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              }`}
            >
              {timetable.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              <span>{timetable.isPinned ? 'Pinned' : 'Pin to Profile'}</span>
            </button>

            <button
              onClick={exportCSV}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={exportPDF}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-600 text-white transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={exportAllBatchesPDF}
              disabled={exportingAll}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-white transition cursor-pointer disabled:opacity-50"
            >
              {exportingAll ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Files className="w-3.5 h-3.5" />}
              <span>Master PDF</span>
            </button>

            <button
              onClick={() => window.print()}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Filter & Navigation Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Perspective Switcher */}
          <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => { setViewMode('section'); setSelectedSlot(null); }}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'section' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building className="w-3.5 h-3.5" />
              <span>Section</span>
            </button>
            <button
              onClick={() => { setViewMode('teacher'); setSelectedSlot(null); }}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'teacher' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Teacher</span>
            </button>
            <button
              onClick={() => { setViewMode('room'); setSelectedSlot(null); }}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'room' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <DoorOpen className="w-3.5 h-3.5" />
              <span>Room</span>
            </button>
          </div>

          {/* Entity Selector with Prev/Next Cycling */}
          <div className="flex items-center space-x-2">
            <button
              onClick={() => cycleEntity(-1)}
              disabled={activeEntityList.length <= 1}
              className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
              title="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {viewMode === 'section' && (
              <select
                value={selectedSectionId}
                onChange={(e) => { setSelectedSectionId(e.target.value); setSelectedSlot(null); }}
                className="border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 bg-white min-w-[200px]"
              >
                {Object.entries(groupedSections).map(([dept, secs]) => (
                  <optgroup key={dept} label={`── ${dept} ──`}>
                    {secs.map(s => <option key={s._id} value={s._id}>{s.name} ({s.studentCount} students)</option>)}
                  </optgroup>
                ))}
              </select>
            )}

            {viewMode === 'teacher' && (
              <select
                value={selectedTeacherId}
                onChange={(e) => { setSelectedTeacherId(e.target.value); setSelectedSlot(null); }}
                className="border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 bg-white min-w-[220px]"
              >
                {teachers.map(t => <option key={t._id} value={t._id}>{t.name} ({t.teacherCode})</option>)}
              </select>
            )}

            {viewMode === 'room' && (
              <select
                value={selectedRoomId}
                onChange={(e) => { setSelectedRoomId(e.target.value); setSelectedSlot(null); }}
                className="border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 bg-white min-w-[220px]"
              >
                {rooms.map(r => <option key={r._id} value={r._id}>{r.name} ({r.roomNumber || r.type})</option>)}
              </select>
            )}

            <button
              onClick={() => cycleEntity(1)}
              disabled={activeEntityList.length <= 1}
              className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
              title="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Type Filter Pills */}
          <div className="flex items-center space-x-1.5">
            {['ALL', 'Theory', 'Lab', 'Sports'].map(tf => (
              <button
                key={tf}
                onClick={() => setTypeFilter(tf)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  typeFilter === tf
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tf === 'ALL' ? 'All Classes' : tf}
              </button>
            ))}
            <button
              onClick={handleRevert}
              title="Reset manual slot edits"
              className="ml-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 inline-flex items-center space-x-1 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Weekly Summary KPI Strip for Current Selection */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 font-semibold border border-sky-200">
              <Clock className="w-3.5 h-3.5" />
              <span>{viewStats.totalPeriods} Weekly Periods</span>
            </span>
            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
              <BookOpen className="w-3.5 h-3.5 text-sky-600" />
              <span>{viewStats.theoryCount} Theory</span>
            </span>
            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-medium border border-amber-200">
              <Layers className="w-3.5 h-3.5 text-amber-600" />
              <span>{viewStats.labCount} Labs</span>
            </span>
            {viewStats.sportsCount > 0 && (
              <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-medium border border-emerald-200">
                <span>{viewStats.sportsCount} Sports</span>
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-400">
            Tip: Click any class cell and click a target slot to swap or move it safely.
          </span>
        </div>
      </div>

      {/* Swap Feedback & Conflict Inspector Banner */}
      <ConflictInspectorBanner
        swapAlert={swapAlert}
        selectedSlot={selectedSlot}
        onCancelSelection={() => { setSelectedSlot(null); setSwapAlert(null); }}
        onClearAlert={() => setSwapAlert(null)}
        onInspectEntity={handleInspectEntity}
      />

      {/* Main Weekly Timetable Grid */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="bg-slate-900 text-white text-xs font-bold px-4 py-3 text-left w-44 border-r border-slate-800">
                  <div>Time Slot</div>
                  {customDays.length > 0 && (
                    <div className="text-[10px] text-slate-400 font-normal mt-0.5">Per-day timings active</div>
                  )}
                </th>
                {DAYS.slice(0, numDays).map((d) => {
                  const dt = dayTimingMap[d];
                  const isCustom = isDayCustomSchedule(d) || isDayEarlyCutoff(dt);
                  const isToday = d === todayShort;
                  return (
                    <th
                      key={d}
                      className={`text-white text-xs font-semibold px-3 py-3 text-center border-r border-slate-800 ${
                        isCustom ? 'bg-amber-950' : isToday ? 'bg-sky-900' : 'bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-center space-x-1.5">
                        <span className={`font-bold text-sm ${isCustom ? 'text-amber-300' : 'text-white'}`}>{d}</span>
                        {isToday && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-sky-400 text-slate-950 uppercase">
                            Today
                          </span>
                        )}
                      </div>
                      {dt && (
                        <div className={`text-[10px] font-mono mt-0.5 ${isCustom ? 'text-amber-200' : 'text-slate-300'}`}>
                          {dt.start} – {dt.end}
                        </div>
                      )}
                      {isCustom && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] bg-amber-400 text-slate-950 font-extrabold">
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
                  <tr key={pi} className={isRowBreak ? 'bg-slate-100/80' : 'bg-white'}>
                    <td className={`text-xs px-4 py-3 border-r border-slate-200 ${isRowBreak ? 'text-slate-500 bg-slate-100' : 'text-slate-700 bg-slate-50/80'}`}>
                      <div className="font-bold text-slate-900">{pLabel}</div>
                      {pTime && <div className="text-[10.5px] text-slate-500 font-mono mt-0.5">{pTime}</div>}
                    </td>

                    {row.map((cell, di) => {
                      const dName = DAYS[di];
                      const dt = dayTimingMap[dName];
                      const dayPs = dayPeriodsMap[dName] || periodLabels;
                      const dayMaxP = dt && typeof dt.maxPeriodIndex === 'number' ? Math.min(dayPs.length, dt.maxPeriodIndex) : dayPs.length;
                      const isAfterCutoff = pi >= dayMaxP;
                      const daySlot = dayPs[pi];
                      const cellIsBreak = Boolean(daySlot?.isBreak);
                      const isLunchBreak = cellIsBreak && (daySlot?.breakType === 'lunch' || /lunch/i.test(daySlot?.label || ''));
                      const isSelected = selectedSlot && selectedSlot.period === pi && selectedSlot.day === di;
                      const dimmed = cell && typeFilter !== 'ALL' && cell.type !== typeFilter;
                      const compat = slotCompatibility?.[pi]?.[di] || null;
                      const isConflictHighlight = Boolean(
                        swapAlert?.type === 'error' &&
                        swapAlert?.conflicts?.some(c => c.day === di && c.period === pi)
                      );

                      if (isAfterCutoff) {
                        return (
                          <td key={di} className="border-r border-slate-200 px-2 py-3 text-center align-middle bg-slate-50 text-slate-400 select-none">
                            <div className="flex flex-col items-center justify-center space-y-1 opacity-75">
                              <Clock className="w-3.5 h-3.5 text-amber-500" />
                              <span className="text-[10px] font-semibold text-slate-500">
                                {dt?.end ? `Ended (${dt.end})` : 'Day Ended'}
                              </span>
                            </div>
                          </td>
                        );
                      }

                      if (cellIsBreak && !cell) {
                        return (
                          <td key={di} className={`border-r border-slate-200 px-2 py-2.5 text-center align-middle select-none ${isLunchBreak ? 'bg-amber-50/60' : 'bg-slate-100/80'}`}>
                            <div className={`inline-flex flex-col items-center justify-center px-3 py-1.5 rounded-xl border ${isLunchBreak ? 'bg-amber-100/70 border-amber-200' : 'bg-white border-slate-200'}`}>
                              <div className={`flex items-center space-x-1 text-[11px] font-bold ${isLunchBreak ? 'text-amber-900' : 'text-slate-700'}`}>
                                <Utensils className="w-3 h-3" />
                                <span>{daySlot?.label || 'Break'}</span>
                              </div>
                              {daySlot?.timeRange && (
                                <div className={`text-[10px] font-mono font-semibold mt-0.5 ${isLunchBreak ? 'text-amber-700' : 'text-slate-500'}`}>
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
                          className={`border-r border-slate-200 p-1.5 align-top min-w-[145px] transition cursor-pointer select-none ${
                            cellIsBreak ? 'bg-slate-100 cursor-not-allowed' :
                            isSelected ? 'bg-sky-100 ring-2 ring-sky-600 ring-inset' :
                            isConflictHighlight ? 'bg-rose-50 ring-2 ring-rose-500 ring-inset' :
                            compat && compat.valid ? 'bg-emerald-50/40 hover:bg-emerald-50 ring-1 ring-emerald-300/60 ring-inset' :
                            compat && !compat.valid ? 'bg-rose-50/30 hover:bg-rose-50/60' :
                            'hover:bg-slate-50'
                          }`}
                        >
                          {cellIsBreak ? (
                            <div className="py-2 text-center text-[10px] text-slate-400 italic font-semibold">{daySlot?.label || pLabel}</div>
                          ) : cell ? (
                            cell.isFirst ? (
                              <div className={`rounded-xl p-2.5 border text-left transition h-full ${
                                dimmed ? 'opacity-25' : ''
                              } ${
                                cell.type === 'Sports'
                                  ? 'bg-emerald-50/90 border-emerald-200 border-l-4 border-l-emerald-500'
                                  : cell.type === 'Lab'
                                  ? 'bg-amber-50/90 border-amber-200 border-l-4 border-l-amber-500'
                                  : 'bg-sky-50/90 border-sky-200 border-l-4 border-l-sky-500'
                              }`}>
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tracking-wide ${
                                    cell.type === 'Sports' ? 'bg-emerald-200/80 text-emerald-900' :
                                    cell.type === 'Lab' ? 'bg-amber-200/80 text-amber-900' :
                                    'bg-sky-200/80 text-sky-900'
                                  }`}>
                                    {cell.code}
                                  </span>
                                  {compat ? (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                      compat.valid
                                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                        : 'bg-rose-100 text-rose-800 border border-rose-300'
                                    }`}>
                                      {compat.valid ? '⇄ Swap OK' : `⚠ ${compat.shortTag}`}
                                    </span>
                                  ) : cell.duration === 2 ? (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/80 text-slate-700 border border-slate-200">
                                      2 slots
                                    </span>
                                  ) : null}
                                </div>
                                {showDayTimePill && (
                                  <div className="text-[9px] font-mono font-semibold text-amber-900 bg-amber-100/80 border border-amber-200 rounded px-1.5 py-0.2 inline-block mb-0.5">
                                    {daySlot.label}: {daySlot.timeRange}
                                  </div>
                                )}
                                <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">{cell.name}</div>
                                <div className="mt-1.5 space-y-0.5 text-[10.5px] text-slate-600">
                                  {viewMode !== 'section' && (
                                    <div className="font-bold text-sky-800">{cell.section}</div>
                                  )}
                                  {viewMode !== 'teacher' && (
                                    <div className="truncate">{cell.teacher}</div>
                                  )}
                                  {viewMode !== 'room' && (
                                    <div className="font-mono font-semibold text-sky-700 truncate">{cell.room}</div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className={`rounded-xl py-3 px-2 border border-dashed text-center text-[10px] font-semibold italic ${
                                dimmed ? 'opacity-25' : ''
                              } ${
                                cell.type === 'Sports' ? 'bg-emerald-50/40 border-emerald-200 text-emerald-700' :
                                cell.type === 'Lab' ? 'bg-amber-50/40 border-amber-200 text-amber-700' :
                                'bg-sky-50/40 border-sky-200 text-sky-700'
                              }`}>
                                ↳ {cell.code} (Continued)
                              </div>
                            )
                          ) : (
                            <div className="py-4 text-center text-[10.5px] font-medium">
                              {compat ? (
                                compat.valid ? (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                    ✓ Free
                                  </span>
                                ) : (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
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

      {/* Course & Faculty Summary Table underneath */}
      {viewStats.courses.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-sky-600" />
              <h3 className="text-sm font-bold text-slate-900">Course & Faculty Breakdown — {currentViewTitle}</h3>
            </div>
            <span className="text-xs text-slate-500 font-medium">{viewStats.courses.length} Courses</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Course Title</th>
                  <th className="px-4 py-2.5">Type</th>
                  {viewMode !== 'section' && <th className="px-4 py-2.5">Section</th>}
                  <th className="px-4 py-2.5">Faculty</th>
                  <th className="px-4 py-2.5">Room(s)</th>
                  <th className="px-4 py-2.5 text-right">Weekly Periods</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewStats.courses.map((c, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{c.code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{c.name}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        c.type === 'Sports' ? 'bg-emerald-100 text-emerald-800' :
                        c.type === 'Lab' ? 'bg-amber-100 text-amber-800' :
                        'bg-sky-100 text-sky-800'
                      }`}>
                        {c.type}
                      </span>
                    </td>
                    {viewMode !== 'section' && <td className="px-4 py-2.5 font-semibold text-sky-800">{c.section}</td>}
                    <td className="px-4 py-2.5 text-slate-600">{c.teacher}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{Array.from(c.rooms).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-800">{c.hours} hrs ({c.sessions}x)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
