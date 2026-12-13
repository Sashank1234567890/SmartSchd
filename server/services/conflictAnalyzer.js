/**
 * Analyzes timetable assignments against all scheduling constraints and produces
 * rich, human-readable conflict diagnostics showing which teacher, room, section,
 * break, or existing class caused each violation.
 */

const DEFAULT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getLunchPeriodForSection(section) {
  if (!section) return 4;
  const sName = (section.name || '').toUpperCase();
  const sDept = (section.department || '').toUpperCase();
  if (
    sName.includes('CSE') ||
    sName.includes('CS') ||
    sName.includes('IT') ||
    sName.includes('AIDS') ||
    sDept.includes('COMPUTER') ||
    sDept.includes('INFORMATION')
  ) {
    return 3; // Shift 1 Lunch (12:30 - 13:15)
  }
  return 4; // Shift 2 Lunch (13:15 - 14:00)
}

function describeAssignment(a, maps) {
  const sec = maps.sections.get(String(a.sectionId));
  const tea = maps.teachers.get(String(a.teacherId));
  const rm = maps.rooms.get(String(a.roomId));
  const sub = maps.subjects.get(String(a.subjectId));
  const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
  const dur = a.durationPeriods || a.duration || 1;
  const dayName = maps.days[a.day] || `Day ${a.day + 1}`;
  const periodLabel = maps.periodLabels[startP] || `P${startP + 1}`;

  return {
    subjectId: a.subjectId,
    subjectCode: sub?.code || 'Subject',
    subjectName: sub?.name || 'Course',
    sectionId: a.sectionId,
    sectionName: sec?.name || 'Section',
    teacherId: a.teacherId,
    teacherName: tea?.name || 'Teacher',
    teacherCode: tea?.teacherCode || '',
    roomId: a.roomId,
    roomName: rm?.name || rm?.roomNumber || 'Room',
    roomNumber: rm?.roomNumber || '',
    day: a.day,
    dayName,
    startPeriod: startP,
    periodLabel,
    durationPeriods: dur
  };
}

function analyzeScheduleConflicts({
  assignments = [],
  sections = [],
  teachers = [],
  rooms = [],
  subjects = [],
  settings = {}
}) {
  const days = settings?.workingDays?.length ? settings.workingDays : DEFAULT_DAYS.slice(0, 5);
  const periods = settings?.periods?.length ? settings.periods : [];
  const P = periods.length || 9;
  const D = days.length;
  const periodLabels = periods.map((p, i) => p.label || `P${i + 1}`);

  const breakPeriods = new Set();
  periods.forEach((p, idx) => {
    if (p.isBreak) breakPeriods.add(idx);
  });

  const dayMaxPeriods = Array(D).fill(P);
  if (Array.isArray(settings?.dayTimings)) {
    for (const dt of settings.dayTimings) {
      const dIdx = days.indexOf(dt.day);
      if (dIdx !== -1 && typeof dt.maxPeriodIndex === 'number') {
        dayMaxPeriods[dIdx] = Math.min(P, dt.maxPeriodIndex);
      }
    }
  }

  const maps = {
    sections: new Map(sections.map(s => [String(s._id || s.id), s])),
    teachers: new Map(teachers.map(t => [String(t._id || t.id), t])),
    rooms: new Map(rooms.map(r => [String(r._id || r.id), r])),
    subjects: new Map(subjects.map(sb => [String(sb._id || sb.id), sb])),
    days,
    periodLabels
  };

  const conflicts = [];
  const teacherOcc = new Map(); // `${tId}_${d}_${p}` -> { assignment, desc }
  const roomOcc = new Map();
  const sectionOcc = new Map();
  const teacherWeeklyLoad = new Map();

  for (let idx = 0; idx < assignments.length; idx++) {
    const a = assignments[idx];
    const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
    const dur = a.durationPeriods || a.duration || 1;
    const d = a.day;
    const desc = describeAssignment(a, maps);
    const sec = maps.sections.get(String(a.sectionId));
    const tea = maps.teachers.get(String(a.teacherId));
    const rm = maps.rooms.get(String(a.roomId));
    const sub = maps.subjects.get(String(a.subjectId));

    const dayName = days[d] || `Day ${d + 1}`;
    const startLabel = periodLabels[startP] || `P${startP + 1}`;

    // H11: Bounds & early wrap-up
    const effectiveMaxP = (d >= 0 && d < D) ? dayMaxPeriods[d] : P;
    if (d < 0 || d >= D || startP < 0 || (startP + dur) > effectiveMaxP) {
      const dt = Array.isArray(settings?.dayTimings) ? settings.dayTimings.find(t => t.day === dayName) : null;
      const isEarlyCutoff = effectiveMaxP < P && (startP + dur) > effectiveMaxP;
      conflicts.push({
        rule: 'H11',
        category: isEarlyCutoff ? `${dayName} Early Dismissal` : 'Outside Working Hours',
        title: `${desc.subjectCode} (${desc.sectionName}) does not fit in ${dayName} hours`,
        message: isEarlyCutoff
          ? `${desc.subjectCode} (${dur}h) at ${dayName} ${startLabel} extends past ${dayName}'s ${dt?.end ? `${dt.end} ` : ''}early dismissal cutoff.`
          : `${desc.subjectCode} (${dur}h) at ${dayName} ${startLabel} exceeds daily working period bounds.`,
        day: d,
        dayName,
        period: startP,
        periodLabel: startLabel,
        entityType: 'section',
        entityId: a.sectionId,
        entityName: desc.sectionName,
        sourceAssignment: desc,
        conflictingAssignment: null
      });
    }

    // H10: Breaks & Lunch
    const lunchSlot = getLunchPeriodForSection(sec);
    for (let off = 0; off < dur; off++) {
      const p = startP + off;
      const pLabel = periodLabels[p] || `P${p + 1}`;

      if (breakPeriods.has(p)) {
        conflicts.push({
          rule: 'H10',
          category: 'Break Period Overlap',
          title: `Overlaps scheduled break at ${dayName} ${pLabel}`,
          message: `${desc.subjectCode} (${desc.sectionName}) overlaps the designated break period at ${dayName} ${pLabel}.`,
          day: d,
          dayName,
          period: p,
          periodLabel: pLabel,
          entityType: 'section',
          entityId: a.sectionId,
          entityName: desc.sectionName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }

      if (sec && p === lunchSlot) {
        conflicts.push({
          rule: 'H10',
          category: 'Lunch Break Conflict',
          title: `${desc.sectionName} has Lunch Break at ${dayName} ${pLabel}`,
          message: `${desc.subjectCode} cannot be placed at ${dayName} ${pLabel} because it is ${desc.sectionName}'s lunch break (${lunchSlot === 3 ? '12:30 – 1:15 PM' : '1:15 – 2:00 PM'}).`,
          day: d,
          dayName,
          period: p,
          periodLabel: pLabel,
          entityType: 'section',
          entityId: a.sectionId,
          entityName: desc.sectionName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }

      // H6: Teacher & Room availability grids
      if (tea && Array.isArray(tea.availability) && tea.availability[d] && tea.availability[d][p] === false) {
        conflicts.push({
          rule: 'H6',
          category: 'Teacher Unavailable',
          title: `${desc.teacherName} is unavailable on ${dayName} ${pLabel}`,
          message: `${desc.teacherName} (${desc.teacherCode || 'Faculty'}) is marked unavailable on ${dayName} ${pLabel}.`,
          day: d,
          dayName,
          period: p,
          periodLabel: pLabel,
          entityType: 'teacher',
          entityId: a.teacherId,
          entityName: desc.teacherName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }

      if (rm && Array.isArray(rm.availability) && rm.availability[d] && rm.availability[d][p] === false) {
        conflicts.push({
          rule: 'H6',
          category: 'Room Unavailable',
          title: `${desc.roomName} is unavailable on ${dayName} ${pLabel}`,
          message: `Room ${desc.roomName} is marked unavailable on ${dayName} ${pLabel}.`,
          day: d,
          dayName,
          period: p,
          periodLabel: pLabel,
          entityType: 'room',
          entityId: a.roomId,
          entityName: desc.roomName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }

      // H1: Teacher double-booking
      if (a.teacherId) {
        const tKey = `${a.teacherId}_${d}_${p}`;
        if (teacherOcc.has(tKey)) {
          const existing = teacherOcc.get(tKey);
          conflicts.push({
            rule: 'H1',
            category: 'Teacher Conflict',
            title: `${desc.teacherName} is already teaching on ${dayName} ${pLabel}`,
            message: `${desc.teacherName}${desc.teacherCode ? ` (${desc.teacherCode})` : ''} cannot take ${desc.subjectCode} (${desc.sectionName}) on ${dayName} ${pLabel} because they are already teaching ${existing.subjectCode} (${existing.subjectName}) for ${existing.sectionName} in ${existing.roomName}.`,
            day: d,
            dayName,
            period: p,
            periodLabel: pLabel,
            entityType: 'teacher',
            entityId: a.teacherId,
            entityName: desc.teacherName,
            sourceAssignment: desc,
            conflictingAssignment: existing
          });
        } else {
          teacherOcc.set(tKey, desc);
        }
      }

      // H2: Room double-booking
      if (a.roomId) {
        const rKey = `${a.roomId}_${d}_${p}`;
        if (roomOcc.has(rKey)) {
          const existing = roomOcc.get(rKey);
          conflicts.push({
            rule: 'H2',
            category: 'Room Conflict',
            title: `Room ${desc.roomName} is already occupied on ${dayName} ${pLabel}`,
            message: `Room ${desc.roomName} cannot host ${desc.subjectCode} (${desc.sectionName}) on ${dayName} ${pLabel} because ${existing.sectionName} already has ${existing.subjectCode} with ${existing.teacherName} in that room.`,
            day: d,
            dayName,
            period: p,
            periodLabel: pLabel,
            entityType: 'room',
            entityId: a.roomId,
            entityName: desc.roomName,
            sourceAssignment: desc,
            conflictingAssignment: existing
          });
        } else {
          roomOcc.set(rKey, desc);
        }
      }

      // H3: Section double-booking
      if (a.sectionId) {
        const sKey = `${a.sectionId}_${d}_${p}`;
        if (sectionOcc.has(sKey)) {
          const existing = sectionOcc.get(sKey);
          conflicts.push({
            rule: 'H3',
            category: 'Section Conflict',
            title: `${desc.sectionName} already has a class on ${dayName} ${pLabel}`,
            message: `Section ${desc.sectionName} cannot attend ${desc.subjectCode} on ${dayName} ${pLabel} because they already have ${existing.subjectCode} (${existing.subjectName}) with ${existing.teacherName} in ${existing.roomName}.`,
            day: d,
            dayName,
            period: p,
            periodLabel: pLabel,
            entityType: 'section',
            entityId: a.sectionId,
            entityName: desc.sectionName,
            sourceAssignment: desc,
            conflictingAssignment: existing
          });
        } else {
          sectionOcc.set(sKey, desc);
        }
      }
    }

    // H4 & H5: Room capacity & type
    if (rm && sub) {
      const reqType = sub.requiredRoomType || (sub.type === 'Theory' ? 'Classroom' : 'Laboratory');
      if (reqType && rm.type !== reqType) {
        conflicts.push({
          rule: 'H5',
          category: 'Room Type Mismatch',
          title: `${desc.subjectCode} requires ${reqType}, not ${rm.type}`,
          message: `${desc.subjectCode} (${desc.sectionName}) requires a ${reqType}, but ${desc.roomName} is a ${rm.type}.`,
          day: d,
          dayName,
          period: startP,
          periodLabel: startLabel,
          entityType: 'room',
          entityId: a.roomId,
          entityName: desc.roomName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }

      const isLab = sub.type === 'Lab' || (dur === 2 && sub.code !== 'SPORTS');
      const neededCap = isLab ? Math.ceil((sec?.studentCount || 60) / 2) : (sec?.studentCount || 60);
      if (rm.capacity < neededCap) {
        conflicts.push({
          rule: 'H4',
          category: 'Room Capacity Too Small',
          title: `${desc.roomName} capacity (${rm.capacity}) < needed (${neededCap})`,
          message: `Room ${desc.roomName} seats ${rm.capacity}, which is smaller than the ${neededCap} seats required for ${desc.sectionName}.`,
          day: d,
          dayName,
          period: startP,
          periodLabel: startLabel,
          entityType: 'room',
          entityId: a.roomId,
          entityName: desc.roomName,
          sourceAssignment: desc,
          conflictingAssignment: null
        });
      }
    }

    if (a.teacherId) {
      teacherWeeklyLoad.set(String(a.teacherId), (teacherWeeklyLoad.get(String(a.teacherId)) || 0) + dur);
    }
  }

  // H8: Teacher weekly workload limit
  for (const [tId, total] of teacherWeeklyLoad.entries()) {
    const tea = maps.teachers.get(tId);
    const maxW = tea?.maxWeeklyPeriods || 24;
    if (total > maxW) {
      conflicts.push({
        rule: 'H8',
        category: 'Teacher Load Exceeded',
        title: `${tea?.name || 'Teacher'} weekly load (${total}) exceeds limit (${maxW})`,
        message: `${tea?.name || 'Teacher'} is assigned ${total} periods per week, exceeding their maximum of ${maxW}.`,
        day: -1,
        dayName: 'Weekly',
        period: -1,
        periodLabel: 'Total',
        entityType: 'teacher',
        entityId: tId,
        entityName: tea?.name || tId,
        sourceAssignment: null,
        conflictingAssignment: null
      });
    }
  }

  return conflicts;
}

module.exports = {
  analyzeScheduleConflicts,
  getLunchPeriodForSection
};
