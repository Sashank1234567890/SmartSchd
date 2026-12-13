const express = require('express');
const router = express.Router();
const User = require('../models/User');
const PinnedTimetable = require('../models/PinnedTimetable');
const { hashPassword, verifyPassword, signToken } = require('../utils/auth');
const { requireAuth } = require('../middleware/auth');
const { ensureAuthSetup } = require('../utils/seedAdmin');

function sanitizeUser(u) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    role: u.role,
    department: u.department || '',
    institution: u.institution || 'NIT Delhi',
    createdAt: u.createdAt
  };
}

// POST /api/auth/register — creates a standard 'user' account
router.post('/register', async (req, res, next) => {
  try {
    await ensureAuthSetup();
    const { name, email, password, department, institution } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_VALIDATION', message: 'Full name is required.' }
      });
    }
    if (!email || !String(email).includes('@')) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_VALIDATION', message: 'A valid email address is required.' }
      });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_VALIDATION', message: 'Password must be at least 6 characters.' }
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        data: null,
        error: { code: 'E_EMAIL_EXISTS', message: 'An account with this email already exists.' }
      });
    }

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      role: 'user',
      department: department ? String(department).trim() : '',
      institution: institution ? String(institution).trim() : 'NIT Delhi'
    });

    const token = signToken({ userId: user._id.toString(), role: user.role, email: user.email });
    res.status(201).json({
      success: true,
      data: { token, user: sanitizeUser(user) },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login — signs in either user or admin
router.post('/login', async (req, res, next) => {
  try {
    await ensureAuthSetup();
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_VALIDATION', message: 'Email and password are required.' }
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({
        success: false,
        data: null,
        error: { code: 'E_INVALID_CREDENTIALS', message: 'Invalid email or password.' }
      });
    }

    const token = signToken({ userId: user._id.toString(), role: user.role, email: user.email });
    res.json({
      success: true,
      data: { token, user: sanitizeUser(user) },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const pinnedCount = await PinnedTimetable.countDocuments({ userId: req.user._id, isPinned: true });
    const totalTimetables = await PinnedTimetable.countDocuments({ userId: req.user._id });
    res.json({
      success: true,
      data: {
        user: sanitizeUser(req.user),
        stats: { pinnedCount, totalTimetables }
      },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/profile
router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    const { name, department, institution, currentPassword, newPassword } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({
        success: false,
        data: null,
        error: { code: 'E_NOT_FOUND', message: 'User not found.' }
      });
    }

    if (name && String(name).trim()) user.name = String(name).trim();
    if (department !== undefined) user.department = String(department).trim();
    if (institution !== undefined) user.institution = String(institution).trim();

    if (newPassword) {
      if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
        return res.status(400).json({
          success: false,
          data: null,
          error: { code: 'E_INVALID_PASSWORD', message: 'Current password is incorrect.' }
        });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({
          success: false,
          data: null,
          error: { code: 'E_VALIDATION', message: 'New password must be at least 6 characters.' }
        });
      }
      user.passwordHash = hashPassword(newPassword);
    }

    await user.save();
    res.json({
      success: true,
      data: { user: sanitizeUser(user) },
      error: null
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
