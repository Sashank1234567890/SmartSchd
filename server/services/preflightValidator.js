const Section = require('../models/Section');
const Teacher = require('../models/Teacher');
const Room = require('../models/Room');
const Subject = require('../models/Subject');
const Settings = require('../models/Settings');

const { getOwnerFilter } = require('../middleware/auth');

/**
 * Validates scheduling inputs before running any algorithm.
 * Errors block execution with HTTP 422.
 * Warnings inform the user about potential capacity or workload tightness.
 *
 * @param {string[]} [sectionIds] - Optional array of section IDs to validate. If omitted, validates all sections.
 * @param {string|null} [ownerId] - Workspace owner ID (null for admin/global).
 * @returns {Promise<{ isValid: boolean, errors: Array<{code: string, message: string, details?: any}>, warnings: Array<{code: string, message: string, details?: any}> }>}
 */
async function validatePreflight(sectionIds = null, ownerId = null, preloaded = null) {
  const errors = [];
  const warnings = [];
  const ownerFilter = getOwnerFilter(ownerId);

  const sectionQuery = sectionIds && sectionIds.length > 0
    ? { ...ownerFilter, _id: { $in: sectionIds } }
    : ownerFilter;

  const [settings, sections, allTeachers, allRooms, allSubjects] = preloaded
    ? [
        preloaded.settings,
        preloaded.sections,
        preloaded.teachers,
        preloaded.rooms,
        preloaded.allSubjects || (
          (!sectionIds || sectionIds.length === 0) && preloaded.subjects
            ? preloaded.subjects
            : await Subject.find(ownerFilter).lean()
        )
      ]
    : await Promise.all([
        Settings.getSingleton(ownerId),
        Section.find(sectionQuery).lean(),
        Teacher.find(ownerFilter).lean(),
        Room.find(ownerFilter).lean(),
        Subject.find(ownerFilter).lean()
      ]);

  const workingDays = settings.workingDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const dayTimingMap = new Map((settings.dayTimings || []).map(dt => [dt.day, dt]));
  let totalWeeklyTeachingPeriods = 0;
  let maxConsecutiveDaily = 0;

  for (const dayName of workingDays) {
    const dt = dayTimingMap.get(dayName);
    const dayPeriods = (dt?.periods && dt.periods.length > 0) ? dt.periods : settings.periods;
    const limit = typeof dt?.maxPeriodIndex === 'number' ? Math.min(dayPeriods.length, dt.maxPeriodIndex) : dayPeriods.length;
    let currentRun = 0;
    for (let i = 0; i < limit; i++) {
      const p = dayPeriods[i];
      if (!p?.isBreak) {
        totalWeeklyTeachingPeriods++;
        currentRun++;
        if (currentRun > maxConsecutiveDaily) {
          maxConsecutiveDaily = currentRun;
        }
      } else {
        currentRun = 0;
      }
    }
  }

  if (sections.length === 0) {
    errors.push({
      code: 'E_NO_SECTIONS',
      message: 'No sections selected or available for scheduling.'
    });
    return { isValid: false, errors, warnings };
  }

  const teacherMap = new Map(allTeachers.map(t => [t._id.toString(), t]));
  const subjectsBySection = new Map();
  const subjectsByTeacher = new Map();
  for (const sub of allSubjects) {
    const secKey = sub.sectionId?.toString();
    if (secKey) {
      if (!subjectsBySection.has(secKey)) subjectsBySection.set(secKey, []);
      subjectsBySection.get(secKey).push(sub);
    }
    const teaKey = sub.teacherId?.toString();
    if (teaKey) {
      if (!subjectsByTeacher.has(teaKey)) subjectsByTeacher.set(teaKey, []);
      subjectsByTeacher.get(teaKey).push(sub);
    }
  }

  // Validate each section and its subjects
  for (const section of sections) {
    if (!section.studentCount || section.studentCount <= 0) {
      errors.push({
        code: 'E_INVALID_SECTION_SIZE',
        message: `Section '${section.name}' has invalid student count (${section.studentCount}). Must be > 0.`,
        details: { sectionId: section._id, studentCount: section.studentCount }
      });
    }

    const subjects = subjectsBySection.get(section._id.toString()) || [];
    if (subjects.length === 0) {
      warnings.push({
        code: 'W_NO_SUBJECTS',
        message: `Section '${section.name}' has no subjects registered.`,
        details: { sectionId: section._id }
      });
      continue;
    }

    let sectionTotalPeriods = 0;

    for (const sub of subjects) {
      const periodRequirement = sub.weeklySessions * sub.durationPeriods;
      sectionTotalPeriods += periodRequirement;

      // Check teacher reference
      const teacher = teacherMap.get(sub.teacherId?.toString());
      if (!teacher) {
        errors.push({
          code: 'E_MISSING_TEACHER',
          message: `Subject '${sub.code} - ${sub.name}' references non-existent teacher ID ${sub.teacherId}.`,
          details: { subjectId: sub._id, teacherId: sub.teacherId }
        });
        continue;
      }

      // Check A4: Teachable subjects qualification
      if (teacher.teachableSubjectCodes && teacher.teachableSubjectCodes.length > 0) {
        if (!teacher.teachableSubjectCodes.includes(sub.code)) {
          errors.push({
            code: 'E_TEACHER_NOT_QUALIFIED',
            message: `Teacher '${teacher.name}' (${teacher.teacherCode}) is not qualified to teach subject code '${sub.code}'.`,
            details: {
              subjectId: sub._id,
              subjectCode: sub.code,
              teacherId: teacher._id,
              qualifiedCodes: teacher.teachableSubjectCodes
            }
          });
        }
      }

      // Check if session duration exceeds longest non-break block
      if (sub.durationPeriods > maxConsecutiveDaily) {
        errors.push({
          code: 'E_DURATION_EXCEEDS_BLOCK',
          message: `Subject '${sub.code}' requires ${sub.durationPeriods} consecutive periods, but the longest non-break period run in a day is ${maxConsecutiveDaily}.`,
          details: { subjectId: sub._id, durationPeriods: sub.durationPeriods, maxConsecutiveDaily }
        });
      }

      // Check Room suitability warning (A7)
      // When batch is divided into G1/G2 for labs, needed lab room capacity is ~section.studentCount / 2
      const isLabOrSports = sub.type === 'Lab' || sub.type === 'Practical' || sub.durationPeriods === 2;
      const expectedRoomType = sub.requiredRoomType || (isLabOrSports ? 'Laboratory' : 'Classroom');
      const neededCapacity = isLabOrSports ? Math.ceil(section.studentCount / 2) : section.studentCount;
      const suitableRooms = allRooms.filter(r => 
        (r.type === expectedRoomType || (expectedRoomType === 'Laboratory' && r.type.includes('Lab'))) &&
        r.capacity >= neededCapacity
      );

      if (suitableRooms.length === 0) {
        warnings.push({
          code: 'W_NO_SUITABLE_ROOM',
          message: `No ${expectedRoomType} exists with capacity >= ${neededCapacity} for section '${section.name}' (Subject: ${sub.code}).`,
          details: { sectionId: section._id, subjectId: sub._id, requiredType: expectedRoomType, neededCapacity, studentCount: section.studentCount }
        });
      }
    }

    if (sectionTotalPeriods > totalWeeklyTeachingPeriods) {
      errors.push({
        code: 'E_SECTION_PERIODS_EXCEEDED',
        message: `Section '${section.name}' requires ${sectionTotalPeriods} teaching periods per week, which exceeds the total available teaching periods (${totalWeeklyTeachingPeriods}).`,
        details: { sectionId: section._id, sectionTotalPeriods, totalWeeklyTeachingPeriods }
      });
    }
  }

  // Workload Warnings for Teachers
  for (const teacher of allTeachers) {
    const assignedSubjects = subjectsByTeacher.get(teacher._id.toString()) || [];
    const totalAssignedPeriods = assignedSubjects.reduce((sum, s) => sum + (s.weeklySessions * s.durationPeriods), 0);

    if (totalAssignedPeriods > teacher.maxWeeklyPeriods) {
      warnings.push({
        code: 'W_TEACHER_OVERLOAD',
        message: `Teacher '${teacher.name}' is assigned ${totalAssignedPeriods} weekly periods, which exceeds their max limit of ${teacher.maxWeeklyPeriods}.`,
        details: { teacherId: teacher._id, totalAssignedPeriods, maxWeeklyPeriods: teacher.maxWeeklyPeriods }
      });
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

module.exports = {
  validatePreflight
};
