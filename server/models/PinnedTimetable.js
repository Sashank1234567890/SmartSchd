const mongoose = require('mongoose');

const pinnedTimetableSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    default: 'Generated Timetable'
  },
  isPinned: {
    type: Boolean,
    default: false,
    index: true
  },
  pinnedAt: {
    type: Date,
    default: null
  },
  scope: {
    type: String,
    default: 'ALL'
  },
  validationStatus: {
    type: String,
    enum: ['VALID_COMPLETE', 'VALID_PARTIAL', 'INVALID'],
    default: 'VALID_COMPLETE'
  },
  summary: {
    totalSections: { type: Number, default: 0 },
    scheduledCount: { type: Number, default: 0 },
    unscheduledCount: { type: Number, default: 0 },
    totalSessions: { type: Number, default: 0 }
  },
  assignments: {
    type: [Object],
    default: []
  },
  unscheduled: {
    type: [Object],
    default: []
  },
  // Self-contained snapshot so pinned timetables render accurately even if working data changes later
  snapshot: {
    sections: { type: [Object], default: [] },
    teachers: { type: [Object], default: [] },
    rooms: { type: [Object], default: [] },
    subjects: { type: [Object], default: [] },
    settings: { type: Object, default: null }
  },
  // Internal audit reference — never exposed to regular users
  internalRunId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AlgorithmRun',
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

pinnedTimetableSchema.index({ userId: 1, isPinned: -1, createdAt: -1 });

const PinnedTimetable = mongoose.model('PinnedTimetable', pinnedTimetableSchema);

module.exports = PinnedTimetable;
