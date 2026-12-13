const User = require('../models/User');
const { verifyToken } = require('../utils/auth');

function getOwnerFilter(ownerId) {
  if (!ownerId) {
    return { $or: [{ ownerId: null }, { ownerId: { $exists: false } }] };
  }
  return { ownerId };
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return res.status(401).json({
        success: false,
        data: null,
        error: { code: 'E_UNAUTHORIZED', message: 'Authentication required. Please log in.' }
      });
    }

    const decoded = verifyToken(token);
    if (!decoded || !decoded.userId) {
      return res.status(401).json({
        success: false,
        data: null,
        error: { code: 'E_INVALID_TOKEN', message: 'Session expired or invalid. Please log in again.' }
      });
    }

    const user = await User.findById(decoded.userId).lean();
    if (!user) {
      return res.status(401).json({
        success: false,
        data: null,
        error: { code: 'E_USER_NOT_FOUND', message: 'User account no longer exists.' }
      });
    }

    req.user = user;
    // Admins operate on the global college workspace (ownerId = null);
    // regular users operate on their isolated personal workspace (ownerId = user._id).
    req.ownerId = user.role === 'admin' ? null : user._id;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      data: null,
      error: {
        code: 'E_FORBIDDEN',
        message: 'Admin privileges are required to access this resource.'
      }
    });
  }
  next();
}

module.exports = {
  requireAuth,
  requireAdmin,
  getOwnerFilter
};
