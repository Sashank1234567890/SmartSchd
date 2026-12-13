const express = require('express');
const router = express.Router();
const { validatePreflight } = require('../services/preflightValidator');
const { runEngine, verifyBinaryExists } = require('../services/engineRunner');
const { analyzeScheduleConflicts } = require('../services/conflictAnalyzer');
const Settings = require('../models/Settings');
const Section = require('../models/Section');
const Teacher = require('../models/Teacher');
const Room = require('../models/Room');
const Subject = require('../models/Subject');
const { requireAuth, getOwnerFilter } = require('../middleware/auth');

router.use(requireAuth);

// POST /api/validate/schedule
router.post('/schedule', async (req, res, next) => {
  try {
    const { assignments = [], unscheduled = [], snapshot = null } = req.body;
    const ownerFilter = getOwnerFilter(req.ownerId);

    let settings, sections, teachers, rooms, subjects;
    if (snapshot && Array.isArray(snapshot.sections) && snapshot.sections.length > 0) {
      settings = snapshot.settings || (await Settings.getSingleton(req.ownerId));
      sections = snapshot.sections;
      teachers = snapshot.teachers || [];
      rooms = snapshot.rooms || [];
      subjects = snapshot.subjects || [];
    } else {
      [settings, sections, teachers, rooms, subjects] = await Promise.all([
        Settings.getSingleton(req.ownerId),
        Section.find(ownerFilter).lean(),
        Teacher.find(ownerFilter).lean(),
        Room.find(ownerFilter).lean(),
        Subject.find(ownerFilter).lean()
      ]);
    }

    const sanitizedSubjects = (subjects || []).map(s => ({
      ...s,
      requiredRoomType: s.requiredRoomType || (s.type === 'Theory' ? 'Classroom' : 'Laboratory')
    }));

    const validatorInput = {
      mode: 'validate',
      settings,
      sections,
      teachers,
      rooms,
      subjects: sanitizedSubjects,
      assignments,
      unscheduled
    };

    if (!verifyBinaryExists('validator')) {
      throw new Error('validator binary not found');
    }

    const validationResult = await runEngine('validator', validatorInput);
    const conflicts = analyzeScheduleConflicts({
      assignments,
      sections,
      teachers,
      rooms,
      subjects: sanitizedSubjects,
      settings
    });

    const effectiveStatus = conflicts.length > 0
      ? 'INVALID'
      : validationResult.validationStatus;

    return res.json({
      success: true,
      data: {
        ...validationResult,
        validationStatus: effectiveStatus,
        hardViolationsCount: Math.max(validationResult.hardViolationsCount || 0, conflicts.length),
        conflicts
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/validate/preflight
router.post('/preflight', async (req, res, next) => {
  try {
    const { sectionIds } = req.body;
    const result = await validatePreflight(sectionIds, req.ownerId);

    if (!result.isValid) {
      return res.status(422).json({
        success: false,
        data: result,
        error: {
          code: 'E_PREFLIGHT_FAILED',
          message: 'Pre-flight validation detected hard constraint impossibilities.',
          details: result.errors
        }
      });
    }

    res.json({
      success: true,
      data: result,
      error: null
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
