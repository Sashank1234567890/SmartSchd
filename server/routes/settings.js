const express = require('express');
const router = express.Router();
const Settings = require('../models/Settings');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);

// GET /api/settings
router.get('/', async (req, res, next) => {
  try {
    const settings = await Settings.getSingleton(req.ownerId);
    if (req.user.role !== 'admin') {
      return res.json({
        success: true,
        data: {
          _id: settings._id,
          workingDays: settings.workingDays,
          periods: settings.periods,
          dayTimings: settings.dayTimings,
          dayTemplates: settings.dayTemplates || [],
          constraintConfig: settings.constraintConfig,
          engineDefaults: settings.engineDefaults
        },
        error: null
      });
    }
    res.json({ success: true, data: settings, error: null });
  } catch (err) {
    next(err);
  }
});

// PUT /api/settings
router.put('/', async (req, res, next) => {
  try {
    const { workingDays, periods, dayTimings, dayTemplates, constraintConfig, engineDefaults } = req.body;
    let settings = await Settings.getSingleton(req.ownerId);

    if (workingDays && Array.isArray(workingDays) && workingDays.length > 0) {
      settings.workingDays = workingDays;
    }

    if (periods && Array.isArray(periods) && periods.length > 0) {
      settings.periods = periods;
    }

    if (Array.isArray(dayTemplates)) {
      settings.dayTemplates = dayTemplates;
    }

    if (dayTimings && Array.isArray(dayTimings) && dayTimings.length > 0) {
      const activePeriods = settings.periods || [];
      const totalP = activePeriods.length || 9;
      const lastEnd = activePeriods[totalP - 1]?.end || '17:30';
      const toMins = (t) => {
        const [h, m] = String(t || '').split(':').map(Number);
        return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
      };
      const lastMins = toMins(lastEnd);

      settings.dayTimings = dayTimings.map((dt) => {
        if (Array.isArray(dt.periods) && dt.periods.length > 0) {
          return {
            ...dt,
            maxPeriodIndex: typeof dt.maxPeriodIndex === 'number' ? Math.min(dt.periods.length, dt.maxPeriodIndex) : dt.periods.length
          };
        }
        const dEndMins = toMins(dt.end);
        if (lastMins !== null && dEndMins !== null && dEndMins >= lastMins) {
          return {
            ...dt,
            maxPeriodIndex: totalP,
            note: (!dt.note || /early|wrap-up/i.test(dt.note))
              ? `Full Day (${dt.start || '09:30'} - ${dt.end})`
              : dt.note
          };
        }
        return dt;
      });
    }

    if (constraintConfig) {
      if (constraintConfig.weights) {
        settings.constraintConfig.weights = {
          ...settings.constraintConfig.weights,
          ...constraintConfig.weights
        };
      }
      if (typeof constraintConfig.maxConsecutivePeriods === 'number') {
        settings.constraintConfig.maxConsecutivePeriods = Math.min(6, Math.max(2, constraintConfig.maxConsecutivePeriods));
      }
      if (typeof constraintConfig.maxConsecutiveStudentPeriods === 'number') {
        settings.constraintConfig.maxConsecutiveStudentPeriods = Math.min(6, Math.max(2, constraintConfig.maxConsecutiveStudentPeriods));
      }
      if (['any', 'morning', 'midday', 'afternoon'].includes(constraintConfig.preferredTimeWindow)) {
        settings.constraintConfig.preferredTimeWindow = constraintConfig.preferredTimeWindow;
      }
      if (Array.isArray(constraintConfig.preferredPeriodIndices)) {
        settings.constraintConfig.preferredPeriodIndices = [...new Set(
          constraintConfig.preferredPeriodIndices
            .map(n => parseInt(n, 10))
            .filter(n => Number.isFinite(n) && n >= 0 && n < 20)
        )].sort((a, b) => a - b);
      }
      if (typeof constraintConfig.avoidSameSubjectSameDay === 'boolean') {
        settings.constraintConfig.avoidSameSubjectSameDay = constraintConfig.avoidSameSubjectSameDay;
      }
    }

    if (engineDefaults) {
      if (typeof engineDefaults.backtrackingTimeLimitMs === 'number') {
        settings.engineDefaults.backtrackingTimeLimitMs = engineDefaults.backtrackingTimeLimitMs;
      }
      if (typeof engineDefaults.backtrackingNodeLimit === 'number') {
        settings.engineDefaults.backtrackingNodeLimit = engineDefaults.backtrackingNodeLimit;
      }
    }

    await settings.save();
    res.json({ success: true, data: settings, error: null });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_VALIDATION_ERROR', message: err.message }
      });
    }
    next(err);
  }
});

module.exports = router;
