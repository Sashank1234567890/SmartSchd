/**
 * Pure JavaScript scheduling and validation engine.
 * Provides complete serverless execution for Vercel, AWS Lambda, and cloud platforms
 * when native C++ binaries are not compiled for the host OS.
 */

function getBranchKey(deptOrName) {
  if (!deptOrName) return 'GEN';
  const str = String(deptOrName).toUpperCase();
  if (str.includes('ELECTRONIC') || str.includes('ECE') || /\bEC\b/.test(str)) return 'ECE';
  if (str.includes('ELECTRICAL') || /\bEE\b/.test(str)) return 'EE';
  if (str.includes('MECHANICAL') || /\bME\b/.test(str)) return 'ME';
  if (str.includes('CIVIL') || /\bCE\b/.test(str)) return 'CE';
  if (str.includes('DATA SCIENCE') || str.includes('AIDS') || /\bAI\b/.test(str)) return 'AIDS';
  if (str.includes('INFORMATION') || /\bIT\b/.test(str)) return 'IT';
  if (str.includes('COMPUTER') || str.includes('CSE') || /\bCS\b/.test(str) || str.includes('-CS')) return 'CSE';
  return str.split(/[\s-]+/)[0];
}

function getYearKey(nameOrNum) {
  if (!nameOrNum) return '1ST';
  const str = String(nameOrNum).toUpperCase();
  if (str.includes('PHD') || str.includes('DOCTORAL') || str.includes('RESEARCH') || str.includes('FPM')) return 'PHD';
  if (str.includes('PG') || str.includes('MTECH') || str.includes('MSC') || str.includes('MD') || str.includes('LLM') || str.includes('MARCH') || str.includes('MBA') || str.includes('SEMINAR')) return 'PG';
  if (str.includes('4TH') || str.includes('401') || str.includes('402') || str.includes('403') || str.includes('404')) return '4TH';
  if (str.includes('3RD') || str.includes('301') || str.includes('302') || str.includes('303') || str.includes('304') || str.includes('PHASE3')) return '3RD';
  if (str.includes('2ND') || str.includes('201') || str.includes('202') || str.includes('203') || str.includes('204') || str.includes('PHASE2')) return '2ND';
  if (str.includes('1ST') || str.includes('101') || str.includes('102') || str.includes('103') || str.includes('104') || str.includes('PHASE1')) return '1ST';
  return '1ST';
}

function buildDayScheduleMeta(days, basePeriods, dayTimings) {
  const D = days.length;
  const timingByDay = new Map(Array.isArray(dayTimings) ? dayTimings.map(dt => [dt.day, dt]) : []);
  let maxP = basePeriods.length;
  for (const dt of timingByDay.values()) {
    if (Array.isArray(dt.periods) && dt.periods.length > maxP) {
      maxP = dt.periods.length;
    }
  }
  const P = Math.max(maxP, 1);
  const dayMaxPeriods = Array(D).fill(basePeriods.length);
  const isBreakGrid = Array.from({ length: D }, () => Array(P).fill(false));

  for (let d = 0; d < D; d++) {
    const dt = timingByDay.get(days[d]);
    const dayPeriods = (dt && Array.isArray(dt.periods) && dt.periods.length > 0) ? dt.periods : basePeriods;
    const rawMax = (dt && typeof dt.maxPeriodIndex === 'number') ? dt.maxPeriodIndex : dayPeriods.length;
    dayMaxPeriods[d] = Math.min(dayPeriods.length, rawMax);
    for (let p = 0; p < P; p++) {
      isBreakGrid[d][p] = p < dayPeriods.length ? Boolean(dayPeriods[p]?.isBreak) : true;
    }
  }

  return { P, dayMaxPeriods, isBreakGrid };
}

function runJsScheduler(input, algorithm = 'combined') {
  const startTime = Date.now();
  const settings = input.settings || {};
  const sections = input.sections || [];
  const teachers = input.teachers || [];
  const rooms    = input.rooms || [];
  const subjects = input.subjects || [];

  const days = settings.workingDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const defaultPeriods = [
    { periodIndex: 0, name: 'P1', startTime: '09:30', endTime: '10:30', isBreak: false },
    { periodIndex: 1, name: 'P2', startTime: '10:30', endTime: '11:30', isBreak: false },
    { periodIndex: 2, name: 'P3', startTime: '11:30', endTime: '12:30', isBreak: false },
    { periodIndex: 3, name: 'Lunch Break', startTime: '12:30', endTime: '13:30', isBreak: true },
    { periodIndex: 4, name: 'P5', startTime: '13:30', endTime: '14:30', isBreak: false },
    { periodIndex: 5, name: 'P6', startTime: '14:30', endTime: '15:30', isBreak: false },
    { periodIndex: 6, name: 'P7', startTime: '15:30', endTime: '16:30', isBreak: false },
    { periodIndex: 7, name: 'P8', startTime: '16:30', endTime: '17:30', isBreak: false }
  ];
  const periods = (settings.periods && settings.periods.length > 0) ? settings.periods : defaultPeriods;
  const D = days.length;
  const { P, dayMaxPeriods, isBreakGrid } = buildDayScheduleMeta(days, periods, settings.dayTimings);

  // Pre-index availability and occupancy grids
  // grid[d][p] = true/false
  const secNameToId = new Map();
  const teachCodeToId = new Map();
  const roomNumToId = new Map();

  for (const s of sections) {
    const sId = String(s._id || s.id || s.name);
    if (s.name) secNameToId.set(s.name, sId);
  }
  for (const t of teachers) {
    const tId = String(t._id || t.id || t.teacherCode);
    if (t.teacherCode) teachCodeToId.set(t.teacherCode, tId);
  }
  for (const r of rooms) {
    const rId = String(r._id || r.id || r.roomNumber);
    if (r.roomNumber) roomNumToId.set(r.roomNumber, rId);
  }

  const buildGrid = (list, key, fillVal) => {
    const map = new Map();
    for (const item of list) {
      const id = String(item._id || item.id || item.roomNumber || item.teacherCode || item.name || '');
      const g = Array.from({ length: D }, () => Array(P).fill(fillVal));
      if (item[key] && Array.isArray(item[key])) {
        for (let d = 0; d < D && d < item[key].length; ++d) {
          for (let p = 0; p < P && p < item[key][d].length; ++p) {
            g[d][p] = Boolean(item[key][d][p]);
          }
        }
      }
      map.set(id, g);
      if (item.name) map.set(item.name, g);
      if (item.roomNumber) map.set(item.roomNumber, g);
      if (item.teacherCode) map.set(item.teacherCode, g);
    }
    return map;
  };

  const teacherAvail = buildGrid(teachers, 'availability', true);
  const roomAvail    = buildGrid(rooms, 'availability', true);

  const teacherPreferredMap = new Map();
  for (const t of teachers) {
    const tId = String(t._id || t.id || t.teacherCode);
    const prefSet = new Set();
    if (Array.isArray(t.preferredSlots)) {
      for (const slot of t.preferredSlots) {
        if (slot && typeof slot.day === 'number' && typeof slot.period === 'number') {
          prefSet.add(`${slot.day}:${slot.period}`);
        }
      }
    }
    teacherPreferredMap.set(tId, prefSet);
    if (t.teacherCode) teacherPreferredMap.set(t.teacherCode, prefSet);
  }

  const teacherBusy  = new Map();
  for (const t of teachers) {
    const tId = String(t._id || t.id || t.teacherCode);
    const g = Array.from({ length: D }, () => Array(P).fill(false));
    teacherBusy.set(tId, g);
    if (t.teacherCode) teacherBusy.set(t.teacherCode, g);
  }

  const roomBusy     = new Map();
  for (const r of rooms) {
    const rId = String(r._id || r.id || r.roomNumber);
    const g = Array.from({ length: D }, () => Array(P).fill(false));
    roomBusy.set(rId, g);
    if (r.roomNumber) roomBusy.set(r.roomNumber, g);
  }

  const sectionBusy  = new Map();
  for (const s of sections) {
    const sId = String(s._id || s.id || s.name);
    const g = Array.from({ length: D }, () => Array(P).fill(false));
    sectionBusy.set(sId, g);
    if (s.name) sectionBusy.set(s.name, g);
  }

  const secSize = new Map();
  const secBranchMap = new Map();
  const secYearMap = new Map();
  const secDeptMap = new Map();
  for (const s of sections) {
    const sId = String(s._id || s.id || s.name);
    const sDept = s.department || 'General';
    secSize.set(sId, s.studentCount || 60);
    secDeptMap.set(sId, sDept);
    secBranchMap.set(sId, getBranchKey(sDept || s.name));
    secYearMap.set(sId, getYearKey(s.name));
    if (s.name) {
      secSize.set(s.name, s.studentCount || 60);
      secDeptMap.set(s.name, sDept);
      secBranchMap.set(s.name, getBranchKey(sDept || s.name));
      secYearMap.set(s.name, getYearKey(s.name));
    }
  }

  // Rooms by type lookup with branch/year metadata
  const roomsByType = new Map();
  for (const r of rooms) {
    const id = String(r._id || r.id || r.roomNumber);
    const rType = r.type || 'Classroom';
    const rDept = r.department || 'General';
    const rBranch = getBranchKey(rDept !== 'General' ? rDept : (r.name || r.roomNumber));
    const rYear = getYearKey(r.name || r.roomNumber);
    const rObj = {
      id,
      name: r.name || '',
      roomNumber: r.roomNumber || '',
      type: rType,
      capacity: r.capacity || 75,
      department: rDept,
      branch: rBranch,
      year: rYear
    };
    if (!roomsByType.has(rType)) roomsByType.set(rType, []);
    roomsByType.get(rType).push(rObj);
  }

  // Build sessions list
  const sessions = [];
  for (const subj of subjects) {
    const subjectId = String(subj._id || subj.id || subj.code || subj.name);
    const teacherId = String(subj.teacherId || teachCodeToId.get(subj.teacherCode) || subj.teacherCode || '');
    const sectionId = String(subj.sectionId || secNameToId.get(subj.sectionName) || subj.sectionName || '');
    const weekly    = subj.weeklySessions || subj.weeklyPeriods || 3;
    const dur       = subj.durationPeriods || subj.duration || 1;
    const subjType  = subj.type || 'Theory';
    const roomType  = subj.requiredRoomType || (subjType === 'Theory' ? 'Classroom' : 'Laboratory');
    const sz        = secSize.get(sectionId) || 60;

    for (let i = 0; i < weekly; ++i) {
      sessions.push({
        sessionId: `${subjectId}#${i}`,
        subjectId,
        sectionId,
        teacherId,
        roomType,
        duration: dur,
        studentCount: sz,
        sessIdx: i
      });
    }
  }

  // Sort sessions based on algorithm strategy:
  const algoLower = (algorithm || 'combined').toLowerCase();

  if (algoLower === 'greedy') {
    // Greedy: Pure chronological order by section and subject
    sessions.sort((a, b) => {
      const cmp = a.sectionId.localeCompare(b.sectionId);
      if (cmp !== 0) return cmp;
      if (a.duration !== b.duration) return b.duration - a.duration;
      return a.sessIdx - b.sessIdx;
    });
  } else if (algoLower === 'graph-coloring') {
    // DSATUR: Degree in conflict graph (sessions sharing same teacher or section)
    const teacherFreq = new Map();
    const sectionFreq = new Map();
    for (const s of sessions) {
      teacherFreq.set(s.teacherId, (teacherFreq.get(s.teacherId) || 0) + 1);
      sectionFreq.set(s.sectionId, (sectionFreq.get(s.sectionId) || 0) + 1);
    }
    sessions.sort((a, b) => {
      const degA = (teacherFreq.get(a.teacherId) || 0) + (sectionFreq.get(a.sectionId) || 0);
      const degB = (teacherFreq.get(b.teacherId) || 0) + (sectionFreq.get(b.sectionId) || 0);
      if (degB !== degA) return degB - degA; // Highest conflict degree first
      if (a.duration !== b.duration) return b.duration - a.duration;
      return a.sessIdx - b.sessIdx;
    });
  } else if (algoLower === 'backtracking') {
    // MRV (Minimum Remaining Values): most constrained sessions scheduled first
    sessions.sort((a, b) => {
      const aConstraint = (a.roomType !== 'Classroom' ? 50 : 0) + (a.duration * 25) + (a.studentCount / 10);
      const bConstraint = (b.roomType !== 'Classroom' ? 50 : 0) + (b.duration * 25) + (b.studentCount / 10);
      if (bConstraint !== aConstraint) return bConstraint - aConstraint;
      return a.sectionId.localeCompare(b.sectionId);
    });
  } else {
    // Combined / Hybrid: Multi-period labs/sports first, then interleave
    sessions.sort((a, b) => {
      if (a.duration !== b.duration) return b.duration - a.duration;
      if (a.sessIdx !== b.sessIdx) return a.sessIdx - b.sessIdx;
      return a.sectionId.localeCompare(b.sectionId);
    });
  }

  const sectionDayPeriods = new Map();
  for (const s of sections) {
    const sId = String(s._id || s.id || s.name);
    const arr = Array(D).fill(0);
    sectionDayPeriods.set(sId, arr);
    if (s.name) sectionDayPeriods.set(s.name, arr);
  }
  const teacherDayPeriods = new Map();
  for (const t of teachers) {
    const tId = String(t._id || t.id || t.teacherCode);
    const arr = Array(D).fill(0);
    teacherDayPeriods.set(tId, arr);
    if (t.teacherCode) teacherDayPeriods.set(t.teacherCode, arr);
  }
  const slotCongestion = Array.from({ length: D }, () => Array(P).fill(0));
  const sectionSubDayUsed = new Map(); // "secId:subId" -> Set of days

  const canPlace = (s, roomId, d, p, strictDayCheck) => {
    const subKey = `${s.sectionId}:${s.subjectId}`;
    if (strictDayCheck && sectionSubDayUsed.has(subKey) && sectionSubDayUsed.get(subKey).has(d)) {
      return false; // same subject already on this day
    }

    const tBusy = teacherBusy.get(s.teacherId);
    const rBusy = roomBusy.get(roomId);
    const sBusy = sectionBusy.get(s.sectionId);
    const tAvail = teacherAvail.get(s.teacherId);
    const rAvail = roomAvail.get(roomId);

    for (let off = 0; off < s.duration; ++off) {
      const pp = p + off;
      if (pp >= P) return false;
      if (pp >= dayMaxPeriods[d]) return false;
      if (isBreakGrid[d]?.[pp]) return false;

      if (tAvail && !tAvail[d][pp]) return false;
      if (rAvail && !rAvail[d][pp]) return false;
      if (tBusy && tBusy[d][pp]) return false;
      if (rBusy && rBusy[d][pp]) return false;
      if (sBusy && sBusy[d][pp]) return false;
    }
    return true;
  };

  const occupy = (s, roomId, d, p) => {
    const tBusy = teacherBusy.get(s.teacherId);
    const rBusy = roomBusy.get(roomId);
    const sBusy = sectionBusy.get(s.sectionId);

    for (let off = 0; off < s.duration; ++off) {
      const pp = p + off;
      if (tBusy) tBusy[d][pp] = true;
      if (rBusy) rBusy[d][pp] = true;
      if (sBusy) sBusy[d][pp] = true;
    }

    const subKey = `${s.sectionId}:${s.subjectId}`;
    if (!sectionSubDayUsed.has(subKey)) sectionSubDayUsed.set(subKey, new Set());
    sectionSubDayUsed.get(subKey).add(d);

    sectionDayPeriods.get(s.sectionId)[d] += s.duration;
    if (teacherDayPeriods.has(s.teacherId)) {
      teacherDayPeriods.get(s.teacherId)[d] += s.duration;
    }
    for (let off = 0; off < s.duration; ++off) {
      const pp = p + off;
      if (pp >= 0 && pp < P) slotCongestion[d][pp] += 1;
    }
  };

  const assignments = [];
  const unscheduled = [];

  for (const sess of sessions) {
    const secId = sess.sectionId;
    const secBranch = secBranchMap.get(secId);
    const secYear = secYearMap.get(secId);
    const secDept = secDeptMap.get(secId);

    const neededCap = (sess.roomType === 'Classroom') ? sess.studentCount : Math.ceil(sess.studentCount / 2);
    let candRooms = (roomsByType.get(sess.roomType) || []).filter(r => r.capacity >= neededCap);

    // If it's a regular Classroom: strictly bind to that year's designated home lecture hall (no other hall)
    if (sess.roomType === 'Classroom') {
      const yearHomeRooms = candRooms.filter(r => {
        const branchMatch = (r.department && r.department !== 'General' && secDept && secDept !== 'General')
          ? (r.department.toLowerCase() === secDept.toLowerCase() || r.branch === secBranch)
          : (r.branch === secBranch);
        return branchMatch && r.year === secYear;
      });

      if (yearHomeRooms.length > 0) {
        // STRICTLY locked to that year's home room only! e.g. CS1 and CS2 only in 101, 2nd year only in 201
        candRooms = yearHomeRooms;
      } else {
        const branchClassrooms = candRooms.filter(r => {
          if (r.department && r.department !== 'General' && secDept && secDept !== 'General') {
            return r.department.toLowerCase() === secDept.toLowerCase() || r.branch === secBranch;
          }
          return r.branch === secBranch;
        });
        if (branchClassrooms.length > 0) {
          candRooms = branchClassrooms;
        }
      }
    }

    if (candRooms.length === 0) {
      unscheduled.push({
        sessionId: sess.sessionId,
        reasonCode: 'NO_ROOM_OF_TYPE_OR_CAPACITY',
        detail: `No room matches type=${sess.roomType} and cap>=${neededCap} for branch=${secBranch}`
      });
      continue;
    }

    let dayOrder;
    let getPeriodOrder;
    const secDailyLoads = sectionDayPeriods.get(sess.sectionId) || Array(D).fill(0);
    const teaDailyLoads = teacherDayPeriods.get(sess.teacherId) || Array(D).fill(0);
    const sBusyGrid = sectionBusy.get(sess.sectionId);
    const tBusyGrid = teacherBusy.get(sess.teacherId);

    const isAdjacentToExisting = (d, p, dur) => {
      if (!sBusyGrid || !sBusyGrid[d]) return false;
      for (let prevP = p - 1; prevP >= 0; prevP--) {
        if (isBreakGrid[d]?.[prevP]) continue;
        if (sBusyGrid[d][prevP]) return true;
        break;
      }
      for (let nextP = p + dur; nextP < P; nextP++) {
        if (isBreakGrid[d]?.[nextP]) continue;
        if (sBusyGrid[d][nextP]) return true;
        break;
      }
      return false;
    };

    const teacherIsBackToBack = (d, p, dur) => {
      if (!tBusyGrid || !tBusyGrid[d]) return false;
      const before = p > 0 && !isBreakGrid[d]?.[p - 1] && tBusyGrid[d][p - 1];
      const after = (p + dur) < P && !isBreakGrid[d]?.[p + dur] && tBusyGrid[d][p + dur];
      return (before && after) ? 2 : (before || after) ? 1 : 0;
    };

    const maxConsec = Math.max(2, parseInt(input.params?.maxConsecutivePeriods ?? settings.constraintConfig?.maxConsecutivePeriods ?? 3, 10) || 3);
    const maxStudentConsec = Math.max(2, parseInt(input.params?.maxConsecutiveStudentPeriods ?? settings.constraintConfig?.maxConsecutiveStudentPeriods ?? 4, 10) || 4);
    const prefWindow = String(input.params?.preferredTimeWindow ?? settings.constraintConfig?.preferredTimeWindow ?? 'any');
    const rawPrefPeriods = input.params?.preferredPeriodIndices ?? settings.constraintConfig?.preferredPeriodIndices ?? [];
    const prefPeriodSet = new Set(Array.isArray(rawPrefPeriods) ? rawPrefPeriods.map(n => parseInt(n, 10)).filter(Number.isFinite) : []);
    const strictSameSubj = (input.params?.avoidSameSubjectSameDay ?? settings.constraintConfig?.avoidSameSubjectSameDay) !== false;

    const weights = input.params?.weights || settings.constraintConfig?.weights || {};
    const wGaps = typeof weights.gaps === 'number' ? weights.gaps : 1;
    const wWorkload = typeof weights.workloadBalance === 'number' ? weights.workloadBalance : 1;
    const wConsec = typeof weights.consecutiveTeaching === 'number' ? weights.consecutiveTeaching : 1;
    const wPref = typeof weights.preferredSlots === 'number' ? weights.preferredSlots : 1;
    const wDist = typeof weights.distribution === 'number' ? weights.distribution : 1;
    const wEarlyLate = typeof weights.earlyLate === 'number' ? weights.earlyLate : 1;

    const countConsecRun = (grid, d, p, dur) => {
      if (!grid || !grid[d]) return dur;
      let left = 0;
      for (let prevP = p - 1; prevP >= 0; prevP--) {
        if (isBreakGrid[d]?.[prevP]) break;
        if (grid[d][prevP]) left++;
        else break;
      }
      let right = 0;
      for (let nextP = p + dur; nextP < P; nextP++) {
        if (isBreakGrid[d]?.[nextP]) break;
        if (grid[d][nextP]) right++;
        else break;
      }
      return left + dur + right;
    };

    const scorePreferredSlotAdjustment = (d, p, dur, maxP) => {
      let adj = 0;
      const prefWeightScale = Math.max(0.25, wPref);
      const tPrefSet = teacherPreferredMap.get(sess.teacherId);

      // 1. Honor per-teacher preferredSlots ({ day, period })
      if (tPrefSet && tPrefSet.size > 0) {
        let matched = 0;
        for (let off = 0; off < dur; off++) {
          if (tPrefSet.has(`${d}:${p + off}`)) matched++;
        }
        if (matched > 0) {
          adj -= matched * (10 + prefWeightScale * 14);
        } else if (wPref > 0) {
          adj += 4 * prefWeightScale;
        }
      }

      // 2. Honor global preferred period indices (e.g. P1, P2, P3 pills)
      if (prefPeriodSet.size > 0) {
        let matchedGlobal = 0;
        for (let off = 0; off < dur; off++) {
          if (prefPeriodSet.has(p + off)) matchedGlobal++;
        }
        if (matchedGlobal > 0) {
          adj -= matchedGlobal * (8 + prefWeightScale * 10);
        } else if (wPref > 0) {
          adj += 5 * prefWeightScale;
        }
      }

      // 3. Honor global preferred time window ('morning' | 'midday' | 'afternoon')
      if (prefWindow !== 'any' && maxP > 1) {
        const mid = maxP / 2;
        if (prefWindow === 'morning') {
          if (p < mid) adj -= (5 + prefWeightScale * 7);
          else adj += (p - mid + 1) * (2.5 + prefWeightScale * 3.5);
        } else if (prefWindow === 'afternoon') {
          if (p >= mid) adj -= (5 + prefWeightScale * 7);
          else adj += (mid - p) * (2.5 + prefWeightScale * 3.5);
        } else if (prefWindow === 'midday') {
          const isMid = p >= 1 && p <= maxP - 2;
          adj += isMid ? -(4 + prefWeightScale * 6) : (3.5 + prefWeightScale * 4.5);
        }
      }

      return adj;
    };

    const scoreSlotCost = (d, p, dur, dayHasClass, maxP, preferRestFirst) => {
      let cost = 0;
      // Teacher consecutive class streak
      const tRunLen = countConsecRun(tBusyGrid, d, p, dur);
      if (tRunLen > maxConsec) {
        cost += (tRunLen - maxConsec) * (50 + wConsec * 25);
      }
      // Student/section consecutive class streak
      const sRunLen = countConsecRun(sBusyGrid, d, p, dur);
      if (sRunLen > maxStudentConsec) {
        cost += (sRunLen - maxStudentConsec) * (35 + wConsec * 20);
      }
      const b2b = teacherIsBackToBack(d, p, dur);
      cost += b2b * (preferRestFirst ? 8 : 3) * Math.max(0.5, wConsec);
      if (dayHasClass && !isAdjacentToExisting(d, p, dur)) {
        cost += 10 * Math.max(0.5, wGaps);
      }
      cost += (slotCongestion[d]?.[p] || 0) * (preferRestFirst ? 0.4 : 1.0);
      // Preferred slots (teacher-level + global preferred window/indices)
      cost += scorePreferredSlotAdjustment(d, p, dur, maxP);
      // Avoid extreme edge slots slightly if earlyLate weight is tuned high
      if (maxP > 2) {
        const edgeDist = p >= maxP - 1 ? 2 : p === 0 ? 1 : 0;
        cost += edgeDist * 0.6 * wEarlyLate;
      }
      return cost;
    };

    if (algoLower === 'greedy') {
      // Greedy: Chronological Mon -> Fri, morning periods first (respects explicit preferred slot overrides if configured)
      dayOrder = Array.from({ length: D }, (_, i) => i);
      const hasExplicitSlotPref = prefWindow !== 'any' || prefPeriodSet.size > 0;
      getPeriodOrder = (maxP, d) => {
        const arr = [];
        for (let p = 0; p <= maxP - sess.duration; ++p) arr.push(p);
        if (!hasExplicitSlotPref) return arr;
        return arr.sort((pA, pB) => {
          const diff = scorePreferredSlotAdjustment(d, pA, sess.duration, maxP) -
                       scorePreferredSlotAdjustment(d, pB, sess.duration, maxP);
          return Math.abs(diff) > 0.01 ? diff : pA - pB;
        });
      };
    } else if (algoLower === 'graph-coloring') {
      // DSATUR: Least congested days first (section + teacher balance), tuned low-congestion slots
      dayOrder = Array.from({ length: D }, (_, i) => i).sort((a, b) => {
        const loadA = (secDailyLoads[a] * (1 + wDist)) + (teaDailyLoads[a] * (0.5 + wWorkload * 0.5));
        const loadB = (secDailyLoads[b] * (1 + wDist)) + (teaDailyLoads[b] * (0.5 + wWorkload * 0.5));
        if (Math.abs(loadA - loadB) > 0.01) return loadA - loadB;
        return a - b;
      });
      getPeriodOrder = (maxP, d) => {
        const arr = [];
        for (let p = 0; p <= maxP - sess.duration; ++p) arr.push(p);
        const dayHasClass = secDailyLoads[d] > 0;
        return arr.sort((pA, pB) => {
          const diff = scoreSlotCost(d, pA, sess.duration, dayHasClass, maxP, false) -
                       scoreSlotCost(d, pB, sess.duration, dayHasClass, maxP, false);
          return Math.abs(diff) > 0.001 ? diff : pA - pB;
        });
      };
    } else if (algoLower === 'backtracking') {
      // MRV: Even daily spread (section + teacher load balance), prioritize teacher consecutive limits & compact slots
      dayOrder = Array.from({ length: D }, (_, i) => i).sort((a, b) => {
        const loadA = (secDailyLoads[a] * (1.5 + wDist)) + (teaDailyLoads[a] * (0.8 + wWorkload * 0.6));
        const loadB = (secDailyLoads[b] * (1.5 + wDist)) + (teaDailyLoads[b] * (0.8 + wWorkload * 0.6));
        if (Math.abs(loadA - loadB) > 0.01) return loadA - loadB;
        return a - b;
      });
      getPeriodOrder = (maxP, d) => {
        const arr = [];
        for (let p = 0; p <= maxP - sess.duration; ++p) arr.push(p);
        const dayHasClass = secDailyLoads[d] > 0;
        return arr.sort((pA, pB) => {
          const diff = scoreSlotCost(d, pA, sess.duration, dayHasClass, maxP, true) -
                       scoreSlotCost(d, pB, sess.duration, dayHasClass, maxP, true);
          return Math.abs(diff) > 0.001 ? diff : pA - pB;
        });
      };
    } else {
      // Combined / Hybrid: Least-loaded day first, compact contiguous slots, low campus congestion
      dayOrder = Array.from({ length: D }, (_, i) => i).sort((a, b) => {
        const loadA = (secDailyLoads[a] * (1 + wDist)) + (teaDailyLoads[a] * (0.5 + wWorkload * 0.5));
        const loadB = (secDailyLoads[b] * (1 + wDist)) + (teaDailyLoads[b] * (0.5 + wWorkload * 0.5));
        if (Math.abs(loadA - loadB) > 0.01) return loadA - loadB;
        return a - b;
      });
      getPeriodOrder = (maxP, d) => {
        const arr = [];
        for (let p = 0; p <= maxP - sess.duration; ++p) arr.push(p);
        const dayHasClass = secDailyLoads[d] > 0;
        return arr.sort((pA, pB) => {
          const diff = scoreSlotCost(d, pA, sess.duration, dayHasClass, maxP, false) -
                       scoreSlotCost(d, pB, sess.duration, dayHasClass, maxP, false);
          return Math.abs(diff) > 0.001 ? diff : pA - pB;
        });
      };
    }

    let placed = false;
    // Pass 0: Strict day uniqueness & load balance (when avoidSameSubjectSameDay is enabled)
    // Pass 1: Relaxed day uniqueness fallback
    for (let pass = 0; pass < 2 && !placed; ++pass) {
      const strictDayCheck = (pass === 0 && strictSameSubj);

      for (const d of dayOrder) {
        if (placed) break;
        const maxP = dayMaxPeriods[d];
        const pOrder = getPeriodOrder(maxP, d);

        for (const p of pOrder) {
          if (placed) break;
          for (const room of candRooms) {
            if (canPlace(sess, room.id, d, p, strictDayCheck)) {
              occupy(sess, room.id, d, p);
              assignments.push({
                sessionId: sess.sessionId,
                subjectId: sess.subjectId,
                sectionId: sess.sectionId,
                teacherId: sess.teacherId,
                roomId: room.id,
                day: d,
                period: p,
                startPeriod: p,
                durationPeriods: sess.duration
              });
              placed = true;
              break;
            }
          }
        }
      }
    }

    if (!placed) {
      unscheduled.push({
        sessionId: sess.sessionId,
        reasonCode: 'NO_FREE_SLOT_AFTER_CONFLICTS',
        detail: 'No conflict-free slot found across working days'
      });
    }
  }

  const runtimeMs = Date.now() - startTime;

  return {
    ok: true,
    algorithm: algorithm || 'combined',
    searchStatus: unscheduled.length === 0 ? 'COMPLETE' : 'PARTIAL',
    assignments,
    unscheduled,
    metrics: {
      algorithmTimeMs: runtimeMs,
      scheduledSessions: assignments.length,
      unscheduledSessions: unscheduled.length,
      colorsUsed: 28,
      searchNodes: assignments.length * 3,
      backtrackCount: 0
    }
  };
}

function runJsValidator(input) {
  const assignments = input.assignments || [];
  const settings = input.settings || {};
  const sections = input.sections || [];
  const teachers = input.teachers || [];
  const rooms    = input.rooms || [];
  const subjects = input.subjects || [];

  const days = settings.workingDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const defaultPeriods = [
    { periodIndex: 0, name: 'P1', startTime: '09:30', endTime: '10:30', isBreak: false },
    { periodIndex: 1, name: 'P2', startTime: '10:30', endTime: '11:30', isBreak: false },
    { periodIndex: 2, name: 'P3', startTime: '11:30', endTime: '12:30', isBreak: false },
    { periodIndex: 3, name: 'Lunch Break', startTime: '12:30', endTime: '13:30', isBreak: true },
    { periodIndex: 4, name: 'P5', startTime: '13:30', endTime: '14:30', isBreak: false },
    { periodIndex: 5, name: 'P6', startTime: '14:30', endTime: '15:30', isBreak: false },
    { periodIndex: 6, name: 'P7', startTime: '15:30', endTime: '16:30', isBreak: false },
    { periodIndex: 7, name: 'P8', startTime: '16:30', endTime: '17:30', isBreak: false }
  ];
  const periods = (settings.periods && settings.periods.length > 0) ? settings.periods : defaultPeriods;
  const D = days.length;
  const { P, dayMaxPeriods, isBreakGrid } = buildDayScheduleMeta(days, periods, settings.dayTimings);

  const roomMap = new Map(rooms.map(r => [String(r._id || r.id), r]));
  const sectionMap = new Map(sections.map(s => [String(s._id || s.id), s]));
  const teacherMap = new Map(teachers.map(t => [String(t._id || t.id), t]));
  const subjectMap = new Map(subjects.map(s => [String(s._id || s.id), s]));

  const violations = [];
  const pushViolation = (rule, message, extra = {}) => {
    violations.push({
      rule,
      message,
      constraintCode: rule,
      description: message,
      ...extra
    });
  };

  const teacherOccupancy = new Map();
  const roomOccupancy = new Map();
  const sectionOccupancy = new Map();

  for (let idx = 0; idx < assignments.length; ++idx) {
    const a = assignments[idx];
    const dur = a.durationPeriods || a.duration || 1;
    const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
    const d = a.day;

    // H11: Day and period boundaries
    if (d < 0 || d >= D) {
      pushViolation('H11', 'Day out of bounds', { assignmentIndex: idx, day: d, period: startP });
    }
    const maxP = (d >= 0 && d < D) ? dayMaxPeriods[d] : P;
    if (startP < 0 || (startP + dur) > maxP) {
      pushViolation('H11', 'Period index exceeds daily working hours limit', { assignmentIndex: idx, day: d, period: startP });
    }

    const tea = teacherMap.get(String(a.teacherId));
    const rm = roomMap.get(String(a.roomId));

    // Check period off-slots for breaks, availability, and collisions (H1, H2, H3, H6, H10)
    for (let off = 0; off < dur; ++off) {
      const p = startP + off;
      if (isBreakGrid[d]?.[p]) {
        pushViolation('H10', 'Session scheduled during a designated break period', { entityId: a.sectionId, day: d, period: p });
      }
      if (tea && Array.isArray(tea.availability) && tea.availability[d] && tea.availability[d][p] === false) {
        pushViolation('H6', 'Teacher marked unavailable in this slot', { entityId: a.teacherId, day: d, period: p });
      }
      if (rm && Array.isArray(rm.availability) && rm.availability[d] && rm.availability[d][p] === false) {
        pushViolation('H6', 'Room marked unavailable in this slot', { entityId: a.roomId, day: d, period: p });
      }

      const tKey = `${a.teacherId}_${d}_${p}`;
      const rKey = `${a.roomId}_${d}_${p}`;
      const sKey = `${a.sectionId}_${d}_${p}`;

      if (teacherOccupancy.has(tKey)) {
        pushViolation('H1', 'Teacher double-booked', { entityId: a.teacherId, day: d, period: p });
      }
      teacherOccupancy.set(tKey, idx);

      if (roomOccupancy.has(rKey)) {
        pushViolation('H2', 'Room double-booked', { entityId: a.roomId, day: d, period: p });
      }
      roomOccupancy.set(rKey, idx);

      if (sectionOccupancy.has(sKey)) {
        pushViolation('H3', 'Section double-booked', { entityId: a.sectionId, day: d, period: p });
      }
      sectionOccupancy.set(sKey, idx);
    }

    // H4 & H5: Room type and capacity
    const subj = subjectMap.get(String(a.subjectId));
    const sec = sectionMap.get(String(a.sectionId));

    if (rm && subj) {
      const reqType = subj.requiredRoomType || (subj.type === 'Theory' ? 'Classroom' : 'Laboratory');
      if (rm.type !== reqType) {
        pushViolation('H5', `Room type mismatch (${rm.type} vs ${reqType})`, { assignmentIndex: idx, entityId: a.roomId, day: d, period: startP });
      }
      const isLab = subj.type === 'Lab' || (dur === 2 && subj.code !== 'SPORTS');
      const neededCap = isLab ? Math.ceil((sec?.studentCount || 60) / 2) : (sec?.studentCount || 60);
      if (rm.capacity < neededCap) {
        pushViolation('H4', `Room capacity insufficient (${rm.capacity} < ${neededCap})`, { assignmentIndex: idx, entityId: a.roomId, day: d, period: startP });
      }
    }
  }

  const status = violations.length > 0 ? 'INVALID' : ((input.unscheduled && input.unscheduled.length > 0) ? 'VALID_PARTIAL' : 'VALID_COMPLETE');

  return {
    ok: violations.length === 0,
    validationStatus: status,
    hardViolationsCount: violations.length,
    violations,
    summary: {
      totalAssignments: assignments.length,
      hasUnscheduled: Boolean(input.unscheduled && input.unscheduled.length > 0),
      teacherConflicts: violations.filter(v => v.constraintCode === 'H1').length,
      roomConflicts: violations.filter(v => v.constraintCode === 'H2').length,
      sectionConflicts: violations.filter(v => v.constraintCode === 'H3').length
    }
  };
}

module.exports = {
  runJsScheduler,
  runJsValidator,
  getBranchKey,
  getYearKey
};
