const express = require('express');
const router = express.Router();
const Room = require('../models/Room');
const Settings = require('../models/Settings');
const { requireAuth, getOwnerFilter } = require('../middleware/auth');

router.use(requireAuth);

async function getNormalizedAvailability(availability, ownerId) {
  const settings = await Settings.getSingleton(ownerId);
  const D = settings.workingDays.length;
  const P = settings.periods.length;

  if (Array.isArray(availability) && availability.length === D) {
    return availability.map(row => {
      if (Array.isArray(row) && row.length === P) {
        return row.map(cell => Boolean(cell));
      }
      return Array(P).fill(true);
    });
  }

  return Array.from({ length: D }, () => Array(P).fill(true));
}

// GET /api/rooms
router.get('/', async (req, res, next) => {
  try {
    const { search, type } = req.query;
    const filter = { ...getOwnerFilter(req.ownerId) };

    if (type) {
      filter.type = type;
    }

    if (search) {
      filter.$and = [
        {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { roomNumber: { $regex: search, $options: 'i' } }
          ]
        }
      ];
    }

    const rooms = await Room.find(filter).sort({ roomNumber: 1 });
    res.json({ success: true, data: rooms, error: null });
  } catch (err) {
    next(err);
  }
});

// GET /api/rooms/:id
router.get('/:id', async (req, res, next) => {
  try {
    const room = await Room.findOne({ _id: req.params.id, ...getOwnerFilter(req.ownerId) });
    if (!room) {
      return res.status(404).json({
        success: false,
        data: null,
        error: { code: 'E_NOT_FOUND', message: `Room '${req.params.id}' not found.` }
      });
    }
    res.json({ success: true, data: room, error: null });
  } catch (err) {
    next(err);
  }
});

// POST /api/rooms
router.post('/', async (req, res, next) => {
  try {
    const { name, roomNumber, type, capacity, availability, department } = req.body;
    const normalizedAvailability = await getNormalizedAvailability(availability, req.ownerId);

    const room = await Room.create({
      ownerId: req.ownerId,
      name,
      roomNumber,
      type,
      capacity,
      department: department || 'General',
      availability: normalizedAvailability
    });

    res.status(201).json({ success: true, data: room, error: null });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_DUPLICATE_ROOM_NUMBER', message: `Room with number '${req.body.roomNumber}' already exists.` }
      });
    }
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

// PUT /api/rooms/:id
router.put('/:id', async (req, res, next) => {
  try {
    const { name, roomNumber, type, capacity, availability, department } = req.body;
    const updateData = { name, roomNumber, type, capacity };
    if (department !== undefined) updateData.department = department;

    if (availability) {
      updateData.availability = await getNormalizedAvailability(availability, req.ownerId);
    }

    const room = await Room.findOneAndUpdate(
      { _id: req.params.id, ...getOwnerFilter(req.ownerId) },
      updateData,
      { new: true, runValidators: true }
    );

    if (!room) {
      return res.status(404).json({
        success: false,
        data: null,
        error: { code: 'E_NOT_FOUND', message: `Room '${req.params.id}' not found.` }
      });
    }

    res.json({ success: true, data: room, error: null });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({
        success: false,
        data: null,
        error: { code: 'E_DUPLICATE_ROOM_NUMBER', message: `Room with number '${req.body.roomNumber}' already exists.` }
      });
    }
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

// DELETE /api/rooms/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const ownerFilter = getOwnerFilter(req.ownerId);
    const room = await Room.findOne({ _id: req.params.id, ...ownerFilter });
    if (!room) {
      return res.status(404).json({
        success: false,
        data: null,
        error: { code: 'E_NOT_FOUND', message: `Room '${req.params.id}' not found.` }
      });
    }

    await Room.deleteOne({ _id: req.params.id, ...ownerFilter });
    res.json({ success: true, data: { message: `Room '${room.roomNumber}' deleted successfully.` }, error: null });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
