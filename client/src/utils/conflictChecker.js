const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function getSectionLunchPeriod(section) {
  if (!section) return 4;
  const name = (section.name || '').toUpperCase();
  const dept = (section.department || '').toUpperCase();
  if (
    name.includes('CSE') ||
    name.includes('CS') ||
    name.includes('IT') ||
    name.includes('AIDS') ||
    dept.includes('COMPUTER') ||
    dept.includes('INFORMATION')
  ) {
    return 3;
  }
  return 4;
}

export function isSameAssignment(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const spA = a.startPeriod !== undefined ? a.startPeriod : a.period;
  const spB = b.startPeriod !== undefined ? b.startPeriod : b.period;
  return (
    String(a.sectionId) === String(b.sectionId) &&
    String(a.subjectId) === String(b.subjectId) &&
    a.day === b.day &&
    spA === spB
  );
}

export function buildSwappedAssignments(allAssignments, sourceAssignment, sourceDay, sourcePeriod, targetAssignment, targetDay, targetPeriod) {
  return (allAssignments || []).map((a) => {
    if (isSameAssignment(a, sourceAssignment)) {
      return { ...a, day: targetDay, startPeriod: targetPeriod, period: targetPeriod };
    }
    if (targetAssignment && isSameAssignment(a, targetAssignment)) {
      return { ...a, day: sourceDay, startPeriod: sourcePeriod, period: sourcePeriod };
    }
    return a;
  });
}

function describeClass(a, { sectionMap, teacherMap, roomMap, subjectMap, periodLabels }) {
  const sec = sectionMap[a.sectionId];
  const tea = teacherMap[a.teacherId];
  const rm = roomMap[a.roomId];
  const sub = subjectMap[a.subjectId];
  const startP = a.startPeriod !== undefined ? a.startPeriod : a.period;
  const dur = a.durationPeriods || 1;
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
    day: a.day,
    dayName: DAYS[a.day] || `Day ${a.day + 1}`,
    startPeriod: startP,
    periodLabel: periodLabels[startP]?.label || `P${startP + 1}`,
    durationPeriods: dur
  };
}

/**
 * Client-side instant simulation of moving/swapping sourceAssignment to (targetDay, targetPeriod).
 * Used both for proactive slot badges when a class is selected and as fallback enrichment.
 */
export function simulateMoveConflicts({
  allAssignments,
  sourceAssignment,
  sourceDay,
  sourcePeriod,
  targetAssignment,
  targetDay,
  targetPeriod,
  sectionMap,
  teacherMap,
  roomMap,
  subjectMap,
  periodLabels,
  dayTimings,
  numDays
}) {
  const simulated = buildSwappedAssignments(
    allAssignments,
    sourceAssignment,
    sourceDay,
    sourcePeriod,
    targetAssignment,
    targetDay,
    targetPeriod
  );

  const dayTimingMap = Object.fromEntries((dayTimings || []).map((dt) => [dt.day, dt]));
  const maxP = periodLabels.length || 9;

  // Focus conflict checks on the moved assignment(s) against the rest of the schedule
  const movedTargets = [
    { ...sourceAssignment, day: targetDay, startPeriod: targetPeriod, period: targetPeriod }
  ];
  if (targetAssignment) {
    movedTargets.push({ ...targetAssignment, day: sourceDay, startPeriod: sourcePeriod, period: sourcePeriod });
  }

  const conflicts = [];
  const seenKeys = new Set();
  const addConflict = (c) => {
    const key = `${c.rule}_${c.day}_${c.period}_${c.entityId || ''}_${c.conflictingAssignment?.subjectCode || ''}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      conflicts.push(c);
    }
  };

  const maps = { sectionMap, teacherMap, roomMap, subjectMap, periodLabels };

  for (const moved of movedTargets) {
    const startP = moved.startPeriod !== undefined ? moved.startPeriod : moved.period;
    const dur = moved.durationPeriods || 1;
    const d = moved.day;
    const dName = DAYS[d] || `Day ${d + 1}`;
    const dt = dayTimingMap[dName];
    const dayMax = (dt && typeof dt.maxPeriodIndex === 'number') ? Math.min(maxP, dt.maxPeriodIndex) : maxP;
    const isEarlyCutoff = dayMax < maxP;

    const movedDesc = describeClass(moved, maps);
    const sec = sectionMap[moved.sectionId];
    const tea = teacherMap[moved.teacherId];
    const rm = roomMap[moved.roomId];
    const lunchSlot = getSectionLunchPeriod(sec);

    // 1. Bounds / Day cutoff
    if (d < 0 || d >= numDays || startP < 0 || startP + dur > dayMax) {
      addConflict({
        rule: 'H11',
        category: isEarlyCutoff ? `${dName} Early Dismissal` : 'Outside Working Hours',
        shortTag: isEarlyCutoff ? `${dName} Cutoff` : 'Out of Bounds',
        title: `${movedDesc.subjectCode} (${dur}h) doesn't fit on ${dName} ${movedDesc.periodLabel}`,
        message: isEarlyCutoff
          ? `${movedDesc.subjectCode} (${dur}h) at ${dName} ${movedDesc.periodLabel} runs past ${dName}'s ${dt?.end ? `${dt.end} ` : ''}dismissal.`
          : `${movedDesc.subjectCode} (${dur}h) at ${dName} ${movedDesc.periodLabel} exceeds daily period limits.`,
        day: d,
        dayName: dName,
        period: startP,
        periodLabel: movedDesc.periodLabel,
        entityType: 'section',
        entityId: moved.sectionId,
        entityName: movedDesc.sectionName,
        sourceAssignment: movedDesc,
        conflictingAssignment: null
      });
    }

    for (let off = 0; off < dur; off++) {
      const p = startP + off;
      const pLabel = periodLabels[p]?.label || `P${p + 1}`;

      // 2. Break & Lunch
      if (periodLabels[p]?.isBreak) {
        addConflict({
          rule: 'H10',
          category: 'Break Overlap',
          shortTag: 'Break',
          title: `Overlaps break at ${dName} ${pLabel}`,
          message: `${movedDesc.subjectCode} overlaps the designated break period at ${dName} ${pLabel}.`,
          day: d,
          dayName: dName,
          period: p,
          periodLabel: pLabel,
          entityType: 'section',
          entityId: moved.sectionId,
          entityName: movedDesc.sectionName,
          sourceAssignment: movedDesc,
          conflictingAssignment: null
        });
      }

      if (sec && p === lunchSlot) {
        addConflict({
          rule: 'H10',
          category: 'Lunch Break Conflict',
          shortTag: 'Lunch',
          title: `${movedDesc.sectionName} has Lunch at ${dName} ${pLabel}`,
          message: `${movedDesc.subjectCode} overlaps ${movedDesc.sectionName}'s Lunch Break (${lunchSlot === 3 ? '12:30–1:15 PM' : '1:15–2:00 PM'}).`,
          day: d,
          dayName: dName,
          period: p,
          periodLabel: pLabel,
          entityType: 'section',
          entityId: moved.sectionId,
          entityName: movedDesc.sectionName,
          sourceAssignment: movedDesc,
          conflictingAssignment: null
        });
      }

      // 3. Teacher / Room availability
      if (tea?.availability?.[d]?.[p] === false) {
        addConflict({
          rule: 'H6',
          category: 'Teacher Unavailable',
          shortTag: 'Faculty Off',
          title: `${movedDesc.teacherName} is unavailable on ${dName} ${pLabel}`,
          message: `${movedDesc.teacherName} is marked unavailable in this slot.`,
          day: d,
          dayName: dName,
          period: p,
          periodLabel: pLabel,
          entityType: 'teacher',
          entityId: moved.teacherId,
          entityName: movedDesc.teacherName,
          sourceAssignment: movedDesc,
          conflictingAssignment: null
        });
      }

      if (rm?.availability?.[d]?.[p] === false) {
        addConflict({
          rule: 'H6',
          category: 'Room Unavailable',
          shortTag: 'Room Off',
          title: `${movedDesc.roomName} is unavailable on ${dName} ${pLabel}`,
          message: `Room ${movedDesc.roomName} is marked unavailable in this slot.`,
          day: d,
          dayName: dName,
          period: p,
          periodLabel: pLabel,
          entityType: 'room',
          entityId: moved.roomId,
          entityName: movedDesc.roomName,
          sourceAssignment: movedDesc,
          conflictingAssignment: null
        });
      }

      // 4. Collisions against all other assignments in simulated schedule
      for (const other of simulated) {
        if (isSameAssignment(other, moved)) continue;
        const oStart = other.startPeriod !== undefined ? other.startPeriod : other.period;
        const oDur = other.durationPeriods || 1;
        if (other.day !== d || p < oStart || p >= oStart + oDur) continue;

        const otherDesc = describeClass(other, maps);

        if (moved.teacherId && String(other.teacherId) === String(moved.teacherId)) {
          addConflict({
            rule: 'H1',
            category: 'Teacher Conflict',
            shortTag: 'Teacher Busy',
            title: `${movedDesc.teacherName} is already teaching on ${dName} ${pLabel}`,
            message: `${movedDesc.teacherName} is already teaching ${otherDesc.subjectCode} (${otherDesc.subjectName}) for ${otherDesc.sectionName} in ${otherDesc.roomName} at ${dName} ${pLabel}.`,
            day: d,
            dayName: dName,
            period: p,
            periodLabel: pLabel,
            entityType: 'teacher',
            entityId: moved.teacherId,
            entityName: movedDesc.teacherName,
            sourceAssignment: movedDesc,
            conflictingAssignment: otherDesc
          });
        }

        if (moved.roomId && String(other.roomId) === String(moved.roomId)) {
          addConflict({
            rule: 'H2',
            category: 'Room Conflict',
            shortTag: 'Room Busy',
            title: `Room ${movedDesc.roomName} is already occupied on ${dName} ${pLabel}`,
            message: `Room ${movedDesc.roomName} is already occupied by ${otherDesc.sectionName} (${otherDesc.subjectCode} with ${otherDesc.teacherName}) at ${dName} ${pLabel}.`,
            day: d,
            dayName: dName,
            period: p,
            periodLabel: pLabel,
            entityType: 'room',
            entityId: moved.roomId,
            entityName: movedDesc.roomName,
            sourceAssignment: movedDesc,
            conflictingAssignment: otherDesc
          });
        }

        if (moved.sectionId && String(other.sectionId) === String(moved.sectionId)) {
          addConflict({
            rule: 'H3',
            category: 'Section Conflict',
            shortTag: 'Section Busy',
            title: `${movedDesc.sectionName} already has a class on ${dName} ${pLabel}`,
            message: `${movedDesc.sectionName} already has ${otherDesc.subjectCode} (${otherDesc.subjectName}) with ${otherDesc.teacherName} in ${otherDesc.roomName} at ${dName} ${pLabel}.`,
            day: d,
            dayName: dName,
            period: p,
            periodLabel: pLabel,
            entityType: 'section',
            entityId: moved.sectionId,
            entityName: movedDesc.sectionName,
            sourceAssignment: movedDesc,
            conflictingAssignment: otherDesc
          });
        }
      }
    }
  }

  return {
    valid: conflicts.length === 0,
    conflicts,
    shortTag: conflicts[0]?.shortTag || null
  };
}
