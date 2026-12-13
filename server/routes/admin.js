const express = require('express');
const router = express.Router();
const User = require('../models/User');
const AlgorithmRun = require('../models/AlgorithmRun');
const Comparison = require('../models/Comparison');
const PinnedTimetable = require('../models/PinnedTimetable');
const { requireAuth, requireAdmin } = require('../middleware/auth');

router.use(requireAuth, requireAdmin);

// GET /api/admin/overview
router.get('/overview', async (req, res, next) => {
  try {
    const [totalUsers, totalRuns, totalComparisons, totalPinned, recentUsers] = await Promise.all([
      User.countDocuments({ role: 'user' }),
      AlgorithmRun.countDocuments(),
      Comparison.countDocuments(),
      PinnedTimetable.countDocuments({ isPinned: true }),
      User.find({ role: 'user' }).sort({ createdAt: -1 }).limit(10).lean()
    ]);

    res.json({
      success: true,
      data: {
        totalUsers,
        totalRuns,
        totalComparisons,
        totalPinned,
        recentUsers: recentUsers.map(u => ({
          id: u._id,
          name: u.name,
          email: u.email,
          department: u.department,
          institution: u.institution,
          createdAt: u.createdAt
        }))
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
