const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const Section = require('../models/Section');
const Room = require('../models/Room');
const Teacher = require('../models/Teacher');
const Subject = require('../models/Subject');
const Settings = require('../models/Settings');
const AlgorithmRun = require('../models/AlgorithmRun');
const PinnedTimetable = require('../models/PinnedTimetable');
const { requireAuth, getOwnerFilter } = require('../middleware/auth');

router.use(requireAuth);

// Helper to load seed object into MongoDB with high-performance bulk insertion, scoped to ownerId
async function loadSeedObject(rawData, isClean = false, ownerId = null) {
  const summary = {
    sectionsImported: 0,
    roomsImported: 0,
    teachersImported: 0,
    subjectsImported: 0,
    warnings: []
  };

  const ownerFilter = getOwnerFilter(ownerId);
  const settingsDoc = await Settings.getSingleton(ownerId);
  const D = settingsDoc.workingDays.length;
  const P = settingsDoc.periods.length;
  const defaultMatrix = Array.from({ length: D }, () => Array(P).fill(true));

  if (isClean) {
    // 1. Bulk Sections
    const sectionMap = new Map();
    if (Array.isArray(rawData.sections) && rawData.sections.length > 0) {
      const secDocs = rawData.sections.filter(s => s.name).map(s => ({
        ownerId,
        name: s.name.trim(),
        department: s.department || 'General',
        studentCount: parseInt(s.studentCount, 10) || 60
      }));
      const createdSecs = await Section.insertMany(secDocs);
      createdSecs.forEach(s => {
        sectionMap.set(s.name.toUpperCase(), s._id);
        sectionMap.set(s._id.toString(), s._id);
      });
      summary.sectionsImported = createdSecs.length;
    }

    // 2. Bulk Rooms
    if (Array.isArray(rawData.rooms) && rawData.rooms.length > 0) {
      const validRoomTypes = [
        'Classroom', 'Laboratory', 'ComputerLab', 'ElectronicsLab',
        'ElectricalLab', 'MechanicalWorkshop', 'CivilLab', 'PhysicsLab',
        'ChemistryLab', 'SportsGround'
      ];
      const roomDocs = rawData.rooms.filter(r => r.roomNumber).map(r => {
        const rType = validRoomTypes.includes(r.type) ? r.type : (r.type === 'Lab' ? 'Laboratory' : 'Classroom');
        return {
          ownerId,
          name: r.name || `Room ${r.roomNumber}`,
          roomNumber: r.roomNumber.trim(),
          type: rType,
          capacity: parseInt(r.capacity, 10) || 75,
          department: r.department || 'General',
          availability: Array.isArray(r.availability) && r.availability.length === D ? r.availability : defaultMatrix
        };
      });
      const createdRooms = await Room.insertMany(roomDocs);
      summary.roomsImported = createdRooms.length;
    }

    // 3. Bulk Teachers
    const teacherMap = new Map();
    if (Array.isArray(rawData.teachers) && rawData.teachers.length > 0) {
      const teacherDocs = rawData.teachers.filter(t => t.teacherCode).map(t => {
        const tCode = t.teacherCode.trim().toUpperCase();
        const teachableCodes = Array.isArray(t.teachableSubjectCodes)
          ? t.teachableSubjectCodes.map(c => c.trim().toUpperCase())
          : (t.teachableCodes ? t.teachableCodes.map(c => c.trim().toUpperCase()) : []);
        return {
          ownerId,
          name: t.name || `Faculty ${tCode}`,
          teacherCode: tCode,
          teachableSubjectCodes: teachableCodes,
          maxWeeklyPeriods: parseInt(t.maxWeeklyPeriods, 10) || 18,
          availability: Array.isArray(t.availability) && t.availability.length === D ? t.availability : defaultMatrix,
          preferredSlots: Array.isArray(t.preferredSlots) ? t.preferredSlots : []
        };
      });
      const createdTeachers = await Teacher.insertMany(teacherDocs);
      createdTeachers.forEach(t => {
        teacherMap.set(t.teacherCode.toUpperCase(), t._id);
        teacherMap.set(t._id.toString(), t._id);
      });
      summary.teachersImported = createdTeachers.length;
    }

    // 4. Bulk Subjects
    if (Array.isArray(rawData.subjects) && rawData.subjects.length > 0) {
      const subDocs = [];
      for (const sub of rawData.subjects) {
        if (!sub.code) continue;
        const subCode = sub.code.trim().toUpperCase();
        const secId = sectionMap.get(String(sub.sectionId || sub.sectionName || sub.section || '').toUpperCase());
        const tId = teacherMap.get(String(sub.teacherId || sub.teacherCode || sub.teacher || '').toUpperCase());
        if (!secId || !tId) continue;

        const subType = sub.type === 'Lab' || sub.type === 'Practical' ? sub.type : 'Theory';
        const duration = parseInt(sub.durationPeriods, 10) || (subType === 'Theory' ? 1 : 2);
        const weekly = parseInt(sub.weeklySessions, 10) || 3;
        const reqRoomType = sub.requiredRoomType || (subType === 'Theory' ? 'Classroom' : 'Laboratory');

        subDocs.push({
          ownerId,
          name: sub.name || `Course ${subCode}`,
          code: subCode,
          type: subType,
          sectionId: secId,
          teacherId: tId,
          weeklySessions: weekly,
          durationPeriods: duration,
          requiredRoomType: reqRoomType,
          notes: sub.notes || ''
        });
      }
      const createdSubs = await Subject.insertMany(subDocs);
      summary.subjectsImported = createdSubs.length;
    }

    return summary;
  }

  // Incremental upsert scoped to ownerId
  const sectionMap = new Map();
  if (Array.isArray(rawData.sections)) {
    for (const s of rawData.sections) {
      if (!s.name) continue;
      const sName = s.name.trim();
      const sec = await Section.findOneAndUpdate(
        { name: sName, ...ownerFilter },
        {
          ownerId,
          name: sName,
          department: s.department || 'General',
          studentCount: parseInt(s.studentCount, 10) || 60
        },
        { upsert: true, new: true, runValidators: true }
      );
      sectionMap.set(sName.toUpperCase(), sec._id);
      sectionMap.set(sec._id.toString(), sec._id);
      summary.sectionsImported++;
    }
  }

  if (Array.isArray(rawData.rooms)) {
    for (const r of rawData.rooms) {
      if (!r.roomNumber) continue;
      const rNum = r.roomNumber.trim();
      const validRoomTypes = [
        'Classroom', 'Laboratory', 'ComputerLab', 'ElectronicsLab',
        'ElectricalLab', 'MechanicalWorkshop', 'CivilLab', 'PhysicsLab',
        'ChemistryLab', 'SportsGround'
      ];
      const rType = validRoomTypes.includes(r.type) ? r.type : (r.type === 'Lab' ? 'Laboratory' : 'Classroom');

      await Room.findOneAndUpdate(
        { roomNumber: rNum, ...ownerFilter },
        {
          ownerId,
          name: r.name || `Room ${rNum}`,
          roomNumber: rNum,
          type: rType,
          capacity: parseInt(r.capacity, 10) || 70,
          department: r.department || 'General',
          availability: Array.isArray(r.availability) && r.availability.length === D
            ? r.availability
            : defaultMatrix
        },
        { upsert: true, new: true, runValidators: true }
      );
      summary.roomsImported++;
    }
  }

  const teacherMap = new Map();
  if (Array.isArray(rawData.teachers)) {
    for (const t of rawData.teachers) {
      if (!t.teacherCode) continue;
      const tCode = t.teacherCode.trim().toUpperCase();
      const teachableCodes = Array.isArray(t.teachableSubjectCodes)
        ? t.teachableSubjectCodes.map(c => c.trim().toUpperCase())
        : (t.teachableCodes ? t.teachableCodes.map(c => c.trim().toUpperCase()) : []);

      const teacher = await Teacher.findOneAndUpdate(
        { teacherCode: tCode, ...ownerFilter },
        {
          ownerId,
          name: t.name || `Faculty ${tCode}`,
          teacherCode: tCode,
          teachableSubjectCodes: teachableCodes,
          maxWeeklyPeriods: parseInt(t.maxWeeklyPeriods, 10) || 18,
          availability: Array.isArray(t.availability) && t.availability.length === D
            ? t.availability
            : defaultMatrix,
          preferredSlots: Array.isArray(t.preferredSlots) ? t.preferredSlots : []
        },
        { upsert: true, new: true, runValidators: true }
      );
      teacherMap.set(tCode, teacher._id);
      teacherMap.set(teacher._id.toString(), teacher._id);
      summary.teachersImported++;
    }
  }

  const allTeachers = await Teacher.find(ownerFilter);
  allTeachers.forEach(t => {
    teacherMap.set(t.teacherCode.toUpperCase(), t._id);
    teacherMap.set(t._id.toString(), t._id);
  });
  const allSections = await Section.find(ownerFilter);
  allSections.forEach(s => {
    sectionMap.set(s.name.toUpperCase(), s._id);
    sectionMap.set(s._id.toString(), s._id);
  });

  if (Array.isArray(rawData.subjects)) {
    for (const sub of rawData.subjects) {
      if (!sub.code) continue;
      const subCode = sub.code.trim().toUpperCase();

      let secId = null;
      if (sub.sectionId && sectionMap.has(sub.sectionId.toString())) {
        secId = sectionMap.get(sub.sectionId.toString());
      } else if (sub.sectionName && sectionMap.has(sub.sectionName.toUpperCase())) {
        secId = sectionMap.get(sub.sectionName.toUpperCase());
      } else if (sub.section && sectionMap.has(sub.section.toUpperCase())) {
        secId = sectionMap.get(sub.section.toUpperCase());
      } else if (allSections.length > 0) {
        secId = allSections[0]._id;
      }

      let tId = null;
      if (sub.teacherId && teacherMap.has(sub.teacherId.toString())) {
        tId = teacherMap.get(sub.teacherId.toString());
      } else if (sub.teacherCode && teacherMap.has(sub.teacherCode.toUpperCase())) {
        tId = teacherMap.get(sub.teacherCode.toUpperCase());
      } else if (sub.teacher && teacherMap.has(sub.teacher.toUpperCase())) {
        tId = teacherMap.get(sub.teacher.toUpperCase());
      } else if (allTeachers.length > 0) {
        tId = allTeachers[0]._id;
      }

      if (!secId || !tId) continue;

      const subType = sub.type === 'Lab' || sub.type === 'Practical' ? sub.type : 'Theory';
      const duration = parseInt(sub.durationPeriods, 10) || (subType === 'Theory' ? 1 : 2);
      const weekly = parseInt(sub.weeklySessions, 10) || 3;

      await Subject.findOneAndUpdate(
        { code: subCode, sectionId: secId },
        {
          ownerId,
          name: sub.name || `Course ${subCode}`,
          code: subCode,
          type: subType,
          sectionId: secId,
          teacherId: tId,
          weeklySessions: weekly,
          durationPeriods: duration,
          requiredRoomType: sub.requiredRoomType || null,
          notes: sub.notes || ''
        },
        { upsert: true, new: true, runValidators: true }
      );
      summary.subjectsImported++;
    }
  }

  return summary;
}

// POST /api/dev/import-json
router.post('/import-json', async (req, res, next) => {
  try {
    const rawData = req.body;
    if (!rawData || typeof rawData !== 'object') {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_INVALID_JSON', message: 'Request body must be a valid JSON object.' }
      });
    }
    const summary = await loadSeedObject(rawData, false, req.ownerId);
    res.json({ success: true, data: summary, error: null });
  } catch (err) {
    next(err);
  }
});

// GET /api/dev/presets
router.get('/presets', (req, res) => {
  const presetFiles = [
    {
      id: 'preset_1_nit_delhi',
      title: 'NIT Delhi Spring 2026 (Official Curriculum)',
      category: 'Engineering & Technology',
      badge: '37 Sections • 72 Rooms • 340 Subjects',
      desc: 'Extracted directly from NIT Delhi Spring Semester (Jan–May 2026) Smart Timetable: 37 batches across B.Tech Y1–Y3, M.Tech, and MCA with exact LT 201–504 halls, faculty, and G1/G2 labs.'
    },
    {
      id: 'preset_2_iit_tech',
      title: 'IIT Advanced Tech & Research',
      category: 'Deep Tech & Science',
      badge: '54 Sections • 54 Rooms • 270 Subjects',
      desc: 'High-Performance Computing, Robotics, VLSI Microelectronics, Aerospace, Quantum Systems, and Nano-materials.'
    },
    {
      id: 'preset_3_delhi_university',
      title: 'Central Multidisciplinary University',
      category: 'Sciences & Humanities',
      badge: '49 Sections • 53 Rooms • 245 Subjects',
      desc: 'Mathematical Sciences, Computer Applications, Physical Sciences, Chemical Sciences, Economics, Commerce, and Humanities.'
    },
    {
      id: 'preset_4_aiims_medical',
      title: 'AIIMS Medical & Healthcare Sciences',
      category: 'Medicine & Healthcare',
      badge: '40 Sections • 49 Rooms • 200 Subjects',
      desc: 'Pre-Clinical, Para-Clinical, Clinical Medicine, Surgical Disciplines, Nursing, Medical Biotech, and Community Health.'
    },
    {
      id: 'preset_5_nlu_law',
      title: 'National Law University (Legal Studies)',
      category: 'Law & Public Policy',
      badge: '32 Sections • 45 Rooms • 160 Subjects',
      desc: 'B.A. LL.B (5-year integrated), B.B.A. LL.B, Constitutional, Corporate, Criminal, Cyber & International Law with Moot Courts.'
    },
    {
      id: 'preset_6_nid_architecture',
      title: 'Institute of Design & Architecture',
      category: 'Architecture & Design',
      badge: '35 Sections • 46 Rooms • 175 Subjects',
      desc: 'B.Arch (5-yr studio), Industrial Design, Visual Comm, UI/UX, and Textile Innovation with drafting halls & 3D fab labs.'
    },
    {
      id: 'preset_7_iim_management',
      title: 'Indian Institute of Management (Business & Analytics)',
      category: 'Management & Business',
      badge: '33 Sections • 44 Rooms • 165 Subjects',
      desc: 'MBA/PGP Core, Quantitative Finance, Marketing Analytics, Global Logistics, and FinTech with Bloomberg trading labs.'
    }
  ];

  return res.json({
    success: true,
    data: presetFiles,
    error: null
  });
});

// POST /api/dev/preset/:presetId — load a preset into the caller's workspace
router.post('/preset/:presetId', async (req, res, next) => {
  try {
    const { presetId } = req.params;
    const cleanId = presetId.replace(/[^a-zA-Z0-9_-]/g, '');
    const presetPath = path.resolve(__dirname, `../seeds/${cleanId}.json`);

    if (!fs.existsSync(presetPath)) {
      return res.status(404).json({
        success: false,
        data: null,
        error: { code: 'E_PRESET_NOT_FOUND', message: `Preset '${presetId}' not found.` }
      });
    }

    const fileContent = fs.readFileSync(presetPath, 'utf8');
    const rawData = JSON.parse(fileContent);
    const ownerFilter = getOwnerFilter(req.ownerId);

    const isClean = (req.query.clean !== 'false');
    if (isClean) {
      await Promise.all([
        Subject.deleteMany(ownerFilter),
        Teacher.deleteMany(ownerFilter),
        Room.deleteMany(ownerFilter),
        Section.deleteMany(ownerFilter)
      ]);
    }

    const summary = await loadSeedObject(rawData, isClean, req.ownerId);
    summary.presetLoaded = cleanId;
    summary.title = rawData.title || cleanId;

    res.json({ success: true, data: summary, error: null });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/dev/timetables
router.delete('/timetables', async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      const result = await AlgorithmRun.deleteMany(getOwnerFilter(req.ownerId));
      return res.json({
        success: true,
        data: {
          message: `Successfully cleared ${result.deletedCount} generated timetables/runs.`,
          deletedCount: result.deletedCount
        },
        error: null
      });
    }
    const result = await PinnedTimetable.deleteMany({ userId: req.user._id, isPinned: false });
    res.json({
      success: true,
      data: {
        message: `Cleared ${result.deletedCount} unpinned draft timetable(s). Your pinned timetables remain safe in your profile.`,
        deletedCount: result.deletedCount
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/dev/college-data
router.delete('/college-data', async (req, res, next) => {
  try {
    const ownerFilter = getOwnerFilter(req.ownerId);
    const [sec, rm, tea, sub] = await Promise.all([
      Section.deleteMany(ownerFilter),
      Room.deleteMany(ownerFilter),
      Teacher.deleteMany(ownerFilter),
      Subject.deleteMany(ownerFilter)
    ]);
    res.json({
      success: true,
      data: {
        message: 'All academic data (sections, rooms, teachers, subjects) cleared successfully.',
        deleted: {
          sections: sec.deletedCount,
          rooms: rm.deletedCount,
          teachers: tea.deletedCount,
          subjects: sub.deletedCount
        }
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/dev/all
router.delete('/all', async (req, res, next) => {
  try {
    const ownerFilter = getOwnerFilter(req.ownerId);
    const [runs, sec, rm, tea, sub] = await Promise.all([
      req.user.role === 'admin'
        ? AlgorithmRun.deleteMany(ownerFilter)
        : PinnedTimetable.deleteMany({ userId: req.user._id, isPinned: false }),
      Section.deleteMany(ownerFilter),
      Room.deleteMany(ownerFilter),
      Teacher.deleteMany(ownerFilter),
      Subject.deleteMany(ownerFilter)
    ]);
    res.json({
      success: true,
      data: {
        message: 'Workspace data and unpinned timetables cleared successfully.',
        deleted: {
          timetables: runs.deletedCount,
          sections: sec.deletedCount,
          rooms: rm.deletedCount,
          teachers: tea.deletedCount,
          subjects: sub.deletedCount
        }
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/dev/seed/:datasetName
router.post('/seed/:datasetName', async (req, res, next) => {
  try {
    const { datasetName } = req.params;
    const cleanName = datasetName.replace(/[^a-zA-Z0-9_-]/g, '');
    const seedPath = path.resolve(__dirname, `../seeds/${cleanName}.json`);

    if (!fs.existsSync(seedPath)) {
      return res.status(404).json({
        success: false,
        data: null,
        error: {
          code: 'E_SEED_NOT_FOUND',
          message: `Seed dataset '${datasetName}' not found.`
        }
      });
    }

    const fileContent = fs.readFileSync(seedPath, 'utf8');
    const rawData = JSON.parse(fileContent);
    const ownerFilter = getOwnerFilter(req.ownerId);

    if (req.query.clean === 'true') {
      await Promise.all([
        Subject.deleteMany(ownerFilter),
        Teacher.deleteMany(ownerFilter),
        Room.deleteMany(ownerFilter),
        Section.deleteMany(ownerFilter)
      ]);
    }

    const summary = await loadSeedObject(rawData, false, req.ownerId);
    summary.datasetLoaded = cleanName;

    res.json({ success: true, data: summary, error: null });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/dev/seed
router.delete('/seed', async (req, res, next) => {
  try {
    const ownerFilter = getOwnerFilter(req.ownerId);
    await Promise.all([
      Subject.deleteMany(ownerFilter),
      Teacher.deleteMany(ownerFilter),
      Room.deleteMany(ownerFilter),
      Section.deleteMany(ownerFilter)
    ]);

    res.json({
      success: true,
      data: { message: 'All sections, rooms, teachers, and subjects cleared from workspace.' },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/dev/export-json
router.get('/export-json', async (req, res, next) => {
  try {
    const ownerFilter = getOwnerFilter(req.ownerId);
    const [settings, sections, rooms, teachers, subjects] = await Promise.all([
      Settings.getSingleton(req.ownerId),
      Section.find(ownerFilter).sort({ name: 1 }),
      Room.find(ownerFilter).sort({ roomNumber: 1 }),
      Teacher.find(ownerFilter).sort({ teacherCode: 1 }),
      Subject.find(ownerFilter).populate('teacherId', 'teacherCode name').populate('sectionId', 'name').sort({ code: 1 })
    ]);

    const formattedSubjects = subjects.map(s => ({
      name: s.name,
      code: s.code,
      type: s.type,
      sectionName: s.sectionId?.name || '',
      teacherCode: s.teacherId?.teacherCode || '',
      weeklySessions: s.weeklySessions,
      durationPeriods: s.durationPeriods,
      requiredRoomType: s.requiredRoomType,
      notes: s.notes
    }));

    const exportPayload = {
      metadata: {
        exportedAt: new Date().toISOString(),
        system: 'SmartSched Timetable System'
      },
      settings: {
        workingDays: settings.workingDays,
        periods: settings.periods,
        constraintConfig: settings.constraintConfig
      },
      sections: sections.map(s => ({ name: s.name, department: s.department, studentCount: s.studentCount })),
      rooms: rooms.map(r => ({ name: r.name, roomNumber: r.roomNumber, type: r.type, capacity: r.capacity, availability: r.availability })),
      teachers: teachers.map(t => ({
        name: t.name,
        teacherCode: t.teacherCode,
        teachableSubjectCodes: t.teachableSubjectCodes,
        maxWeeklyPeriods: t.maxWeeklyPeriods,
        availability: t.availability,
        preferredSlots: t.preferredSlots
      })),
      subjects: formattedSubjects
    };

    res.json({
      success: true,
      data: exportPayload,
      error: null
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
