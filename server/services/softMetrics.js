/**
 * Utility to calculate soft constraint penalties and balance metrics
 * from a generated schedule's assignments.
 */

function standardDeviation(array) {
  if (!array || array.length <= 1) return 0;
  const n = array.length;
  const mean = array.reduce((a, b) => a + b, 0) / n;
  const variance = array.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / n;
  return Math.sqrt(variance);
}

function computeSoftMetrics(assignments, { sections = [], teachers = [], subjects = [], periods = [], dayTimings = [], workingDays = [], maxConsecutivePeriods = 3, maxConsecutiveStudentPeriods = 4, preferredPeriodIndices = [], numDays = 5 } = {}) {
  if (!Array.isArray(assignments) || assignments.length === 0) {
    return {
      facultyLoadStdDev: 0,
      sameSubjectSameDayCount: 0,
      dailyDistributionStdDev: 0,
      studentIdleGapCount: 0,
      roomDisciplineMismatches: 0,
      maxSectionDailyLoad: 0,
      teacherBackToBackCount: 0,
      sectionConsecutiveOverloadCount: 0,
      preferredSlotMatches: 0,
      preferredSlotMisses: 0,
      peakConcurrentClasses: 0
    };
  }

  const daysList = (Array.isArray(workingDays) && workingDays.length > 0)
    ? workingDays
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].slice(0, numDays);
  const timingMap = new Map(Array.isArray(dayTimings) ? dayTimings.map(dt => [dt.day, dt]) : []);
  const dayBreakPeriods = Array.from({ length: numDays }, (_, dIdx) => {
    const dt = timingMap.get(daysList[dIdx]);
    const dayPs = (dt?.periods && dt.periods.length > 0) ? dt.periods : periods;
    const set = new Set();
    if (Array.isArray(dayPs)) {
      dayPs.forEach((p, idx) => {
        if (p?.isBreak) set.add(idx);
      });
    }
    return set;
  });

  // 1. Same-subject same-day count
  const sectionDaySubjectMap = new Map();
  let sameSubjectSameDayCount = 0;

  // 2. Faculty daily load & periods
  const teacherDayLoad = new Map();
  const teacherDayPeriods = new Map();
  for (const t of teachers) {
    teacherDayLoad.set(t._id.toString(), new Array(numDays).fill(0));
  }

  // 3. Section daily load & periods
  const sectionDayLoad = new Map();
  const sectionDayPeriods = new Map();
  const slotConcurrency = new Map();

  for (const s of sections) {
    const sId = s._id.toString();
    sectionDayLoad.set(sId, new Array(numDays).fill(0));
  }

  let roomDisciplineMismatches = 0;

  for (const a of assignments) {
    const secId = a.sectionId?.toString();
    const tchId = a.teacherId?.toString();
    const subId = a.subjectId?.toString();
    const day = a.day;
    const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
    const dur = a.durationPeriods || 1;

    if (day === undefined || day >= numDays) continue;

    // Faculty load
    if (tchId && teacherDayLoad.has(tchId)) {
      teacherDayLoad.get(tchId)[day] += dur;
    }

    // Section load
    if (secId && sectionDayLoad.has(secId)) {
      sectionDayLoad.get(secId)[day] += dur;
    }

    // Same subject same day
    if (secId && subId) {
      const key = `${secId}-${day}-${subId}`;
      const cnt = (sectionDaySubjectMap.get(key) || 0) + 1;
      sectionDaySubjectMap.set(key, cnt);
      if (cnt === 2) {
        sameSubjectSameDayCount += 1;
      }
    }

    if (startP !== undefined) {
      for (let off = 0; off < dur; off++) {
        const p = startP + off;
        if (secId) {
          const dpKey = `${secId}-${day}`;
          if (!sectionDayPeriods.has(dpKey)) sectionDayPeriods.set(dpKey, new Set());
          sectionDayPeriods.get(dpKey).add(p);
        }
        if (tchId) {
          const tdKey = `${tchId}-${day}`;
          if (!teacherDayPeriods.has(tdKey)) teacherDayPeriods.set(tdKey, new Set());
          teacherDayPeriods.get(tdKey).add(p);
        }
        const slotKey = `${day}-${p}`;
        slotConcurrency.set(slotKey, (slotConcurrency.get(slotKey) || 0) + 1);
      }
    }
  }

  // Compute Faculty Load Std Dev
  const teacherStdDevs = [];
  for (const [_, days] of teacherDayLoad.entries()) {
    const totalPeriods = days.reduce((a, b) => a + b, 0);
    if (totalPeriods > 0) {
      teacherStdDevs.push(standardDeviation(days));
    }
  }
  const avgFacultyStdDev = teacherStdDevs.length > 0
    ? teacherStdDevs.reduce((a, b) => a + b, 0) / teacherStdDevs.length
    : 0;

  // Compute Section Distribution Std Dev & Max Daily Load
  const sectionStdDevs = [];
  let maxSectionDailyLoad = 0;
  for (const [_, days] of sectionDayLoad.entries()) {
    const totalPeriods = days.reduce((a, b) => a + b, 0);
    for (const dLoad of days) {
      if (dLoad > maxSectionDailyLoad) maxSectionDailyLoad = dLoad;
    }
    if (totalPeriods > 0) {
      sectionStdDevs.push(standardDeviation(days));
    }
  }
  const avgSectionStdDev = sectionStdDevs.length > 0
    ? sectionStdDevs.reduce((a, b) => a + b, 0) / sectionStdDevs.length
    : 0;

  // Compute Student Idle Gaps (excluding per-day break periods)
  let studentIdleGapCount = 0;
  for (const [dpKey, periodsSet] of sectionDayPeriods.entries()) {
    if (periodsSet.size <= 1) continue;
    const dayIdx = parseInt(dpKey.split('-').pop(), 10);
    const dayBreaks = dayBreakPeriods[dayIdx] || new Set();
    const sorted = Array.from(periodsSet).sort((a, b) => a - b);
    const minP = sorted[0];
    const maxP = sorted[sorted.length - 1];
    for (let p = minP + 1; p < maxP; p++) {
      if (!periodsSet.has(p) && !dayBreaks.has(p)) {
        studentIdleGapCount += 1;
      }
    }
  }

  // Count consecutive teaching overload (>= maxConsecutivePeriods continuous classes without a gap/break)
  const consecLimit = Math.max(2, parseInt(maxConsecutivePeriods, 10) || 3);
  let teacherBackToBackCount = 0;
  for (const [_, periodsSet] of teacherDayPeriods.entries()) {
    const sorted = Array.from(periodsSet).sort((a, b) => a - b);
    let streak = 0;
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] === sorted[i - 1] + 1) {
        streak += 1;
      } else {
        streak = 1;
      }
      if (streak > consecLimit) teacherBackToBackCount += 1;
    }
  }

  // Count consecutive student/section overload (> maxConsecutiveStudentPeriods continuous classes without a gap/break)
  const studentConsecLimit = Math.max(2, parseInt(maxConsecutiveStudentPeriods, 10) || 4);
  let sectionConsecutiveOverloadCount = 0;
  for (const [_, periodsSet] of sectionDayPeriods.entries()) {
    const sorted = Array.from(periodsSet).sort((a, b) => a - b);
    let streak = 0;
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] === sorted[i - 1] + 1) {
        streak += 1;
      } else {
        streak = 1;
      }
      if (streak > studentConsecLimit) sectionConsecutiveOverloadCount += 1;
    }
  }

  // Track preferred slot hits/misses (teacher preferredSlots + global preferredPeriodIndices)
  const teacherPrefMap = new Map();
  for (const t of teachers) {
    const s = new Set();
    if (Array.isArray(t.preferredSlots)) {
      for (const slot of t.preferredSlots) {
        if (slot && typeof slot.day === 'number' && typeof slot.period === 'number') {
          s.add(`${slot.day}:${slot.period}`);
        }
      }
    }
    teacherPrefMap.set(t._id.toString(), s);
  }
  const globalPrefSet = new Set(Array.isArray(preferredPeriodIndices) ? preferredPeriodIndices : []);
  let preferredSlotMatches = 0;
  let preferredSlotMisses = 0;
  for (const a of assignments) {
    const tchId = a.teacherId?.toString();
    const day = a.day;
    const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
    const dur = a.durationPeriods || 1;
    const tPref = tchId ? teacherPrefMap.get(tchId) : null;
    const hasCriteria = (tPref && tPref.size > 0) || globalPrefSet.size > 0;
    if (!hasCriteria || day === undefined || startP === undefined) continue;

    let hit = false;
    for (let off = 0; off < dur; off++) {
      if ((tPref && tPref.has(`${day}:${startP + off}`)) || globalPrefSet.has(startP + off)) {
        hit = true;
        break;
      }
    }
    if (hit) preferredSlotMatches += 1;
    else preferredSlotMisses += 1;
  }

  let peakConcurrentClasses = 0;
  for (const count of slotConcurrency.values()) {
    if (count > peakConcurrentClasses) peakConcurrentClasses = count;
  }

  return {
    facultyLoadStdDev: Math.round(avgFacultyStdDev * 100) / 100,
    sameSubjectSameDayCount,
    dailyDistributionStdDev: Math.round(avgSectionStdDev * 100) / 100,
    studentIdleGapCount,
    roomDisciplineMismatches,
    maxSectionDailyLoad,
    teacherBackToBackCount,
    sectionConsecutiveOverloadCount,
    preferredSlotMatches,
    preferredSlotMisses,
    peakConcurrentClasses
  };
}

module.exports = {
  computeSoftMetrics
};
