/**
 * User timetable persistence & pinning endpoints (/api/timetables/my*)
 * Admin raw algorithm run endpoints (/api/timetables, /api/timetables/runs*)
 */
const express = require('express');
const router = express.Router();
const AlgorithmRun = require('../models/AlgorithmRun');
const PinnedTimetable = require('../models/PinnedTimetable');
const { requireAuth, requireAdmin, getOwnerFilter } = require('../middleware/auth');

function envelope(success, data = null, error = null) {
  return { success, data, error };
}

function formatUserTimetable(doc, includeFullData = false) {
  const base = {
    _id: doc._id,
    title: doc.title,
    isPinned: Boolean(doc.isPinned),
    pinnedAt: doc.pinnedAt || null,
    scope: doc.scope || 'ALL',
    validationStatus: doc.validationStatus || 'VALID_COMPLETE',
    summary: doc.summary || {
      totalSections: doc.snapshot?.sections?.length || 0,
      scheduledCount: doc.assignments?.length || 0,
      unscheduledCount: doc.unscheduled?.length || 0,
      totalSessions: (doc.assignments?.length || 0) + (doc.unscheduled?.length || 0)
    },
    createdAt: doc.createdAt
  };
  if (includeFullData) {
    base.assignments = doc.assignments || [];
    base.unscheduled = doc.unscheduled || [];
    base.snapshot = doc.snapshot || null;
  }
  return base;
}

router.use(requireAuth);

// =========================================================================
// USER-ACCESSIBLE TIMETABLE & PINNING ENDPOINTS (ZERO ALGO DETAILS EXPOSED)
// =========================================================================

// GET /api/timetables/my — list user's generated & pinned timetables
router.get('/my', async (req, res) => {
  try {
    const pinnedOnly = req.query.pinned === 'true';
    const filter = { userId: req.user._id };
    if (pinnedOnly) filter.isPinned = true;

    const list = await PinnedTimetable.find(filter)
      .sort({ isPinned: -1, pinnedAt: -1, createdAt: -1 })
      .limit(50)
      .lean();

    return res.json(envelope(true, list.map(doc => formatUserTimetable(doc, false))));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// GET /api/timetables/my/pinned — shortcut for pinned timetables
router.get('/my/pinned', async (req, res) => {
  try {
    const list = await PinnedTimetable.find({ userId: req.user._id, isPinned: true })
      .sort({ pinnedAt: -1, createdAt: -1 })
      .lean();
    return res.json(envelope(true, list.map(doc => formatUserTimetable(doc, false))));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// GET /api/timetables/my/:id — get full user timetable with snapshot
router.get('/my/:id', async (req, res) => {
  try {
    const doc = await PinnedTimetable.findOne({ _id: req.params.id, userId: req.user._id }).lean();
    if (!doc) {
      return res.status(404).json(envelope(false, null, { code: 'E_NOT_FOUND', message: 'Timetable not found.' }));
    }
    return res.json(envelope(true, formatUserTimetable(doc, true)));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// PATCH /api/timetables/my/:id/pin — pin or unpin timetable to user profile
router.patch('/my/:id/pin', async (req, res) => {
  try {
    const doc = await PinnedTimetable.findOne({ _id: req.params.id, userId: req.user._id });
    if (!doc) {
      return res.status(404).json(envelope(false, null, { code: 'E_NOT_FOUND', message: 'Timetable not found.' }));
    }

    const nextPinned = typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : !doc.isPinned;
    doc.isPinned = nextPinned;
    doc.pinnedAt = nextPinned ? new Date() : null;

    if (req.body?.title && String(req.body.title).trim()) {
      doc.title = String(req.body.title).trim();
    }

    await doc.save();
    return res.json(envelope(true, formatUserTimetable(doc.toObject(), false)));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// PATCH /api/timetables/my/:id — rename or persist manual slot edits
router.patch('/my/:id', async (req, res) => {
  try {
    const doc = await PinnedTimetable.findOne({ _id: req.params.id, userId: req.user._id });
    if (!doc) {
      return res.status(404).json(envelope(false, null, { code: 'E_NOT_FOUND', message: 'Timetable not found.' }));
    }

    if (req.body?.title && String(req.body.title).trim()) {
      doc.title = String(req.body.title).trim();
    }
    if (Array.isArray(req.body?.assignments)) {
      doc.assignments = req.body.assignments;
    }
    if (req.body?.validationStatus) {
      doc.validationStatus = req.body.validationStatus;
    }

    await doc.save();
    return res.json(envelope(true, formatUserTimetable(doc.toObject(), false)));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// DELETE /api/timetables/my/:id — delete user timetable
router.delete('/my/:id', async (req, res) => {
  try {
    const result = await PinnedTimetable.deleteOne({ _id: req.params.id, userId: req.user._id });
    if (result.deletedCount === 0) {
      return res.status(404).json(envelope(false, null, { code: 'E_NOT_FOUND', message: 'Timetable not found.' }));
    }
    return res.json(envelope(true, { message: 'Timetable deleted.' }));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// =========================================================================
// ADMIN-ONLY RAW ALGORITHM RUNS ENDPOINTS
// =========================================================================

// List recent runs (last 50) — Admin only
router.get('/', requireAdmin, async (req, res) => {
  try {
    const runs = await AlgorithmRun.find(getOwnerFilter(req.ownerId))
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json(envelope(true, runs));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// List recent runs (last 50) - alias /runs — Admin only
router.get('/runs', requireAdmin, async (req, res) => {
  try {
    const runs = await AlgorithmRun.find(getOwnerFilter(req.ownerId))
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json(envelope(true, runs));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

// Get single run — Admin only
router.get('/runs/:id', requireAdmin, async (req, res) => {
  try {
    const run = await AlgorithmRun.findById(req.params.id).lean();
    if (!run) {
      return res.status(404).json(envelope(false, null, { code: 'E_NOT_FOUND', message: 'Run not found' }));
    }
    return res.json(envelope(true, run));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

module.exports = router;
