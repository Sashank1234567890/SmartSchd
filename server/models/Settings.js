const mongoose = require('mongoose');

const periodSchema = new mongoose.Schema({
  index: { type: Number, required: true },
  label: { type: String, required: true },
  start: { type: String, required: true }, // "09:30"
  end: { type: String, required: true },   // "10:25"
  durationMinutes: { type: Number, default: null },
  isBreak: { type: Boolean, default: false },
  breakType: { 
    type: String, 
    enum: ['short', 'lunch', null], 
    default: null 
  }
}, { _id: false });

const dayTimingSchema = new mongoose.Schema({
  day: { type: String, required: true },
  start: { type: String, default: '09:30' },
  end: { type: String, default: '17:30' },
  maxPeriodIndex: { type: Number, default: 9 }, // Index after which classes wrap up
  note: { type: String, default: 'Full Day (9:30 AM - 5:30 PM)' },
  templateId: { type: String, default: null },
  periods: { type: [periodSchema], default: [] }
}, { _id: false });

const dayTemplateSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: { type: String, required: true },
  startTime: { type: String, default: '09:30' },
  days: { type: [String], default: [] },
  periods: { type: [periodSchema], default: [] }
}, { _id: false });

const defaultPeriods = [
  { index: 0, label: 'P1', start: '09:30', end: '10:25', isBreak: false, breakType: null },
  { index: 1, label: 'P2', start: '10:25', end: '11:20', isBreak: false, breakType: null },
  { index: 2, label: 'P3', start: '11:25', end: '12:20', isBreak: false, breakType: null },
  { index: 3, label: 'P4', start: '12:20', end: '13:15', isBreak: false, breakType: null },
  { index: 4, label: 'Lunch Break', start: '13:15', end: '14:00', isBreak: true, breakType: 'lunch' },
  { index: 5, label: 'P5', start: '14:00', end: '14:50', isBreak: false, breakType: null },
  { index: 6, label: 'P6', start: '14:50', end: '15:40', isBreak: false, breakType: null },
  { index: 7, label: 'P7', start: '15:45', end: '16:35', isBreak: false, breakType: null },
  { index: 8, label: 'P8', start: '16:35', end: '17:30', isBreak: false, breakType: null }
];

const defaultDayTimings = [
  { day: 'Mon', start: '09:30', end: '17:30', maxPeriodIndex: 9, note: 'Full Day (9:30 AM - 5:30 PM)' },
  { day: 'Tue', start: '09:30', end: '17:30', maxPeriodIndex: 9, note: 'Full Day (9:30 AM - 5:30 PM)' },
  { day: 'Wed', start: '09:30', end: '15:30', maxPeriodIndex: 6, note: 'Early Wrap-Up (9:30 AM - 3:30 PM)' },
  { day: 'Thu', start: '09:30', end: '17:30', maxPeriodIndex: 9, note: 'Full Day (9:30 AM - 5:30 PM)' },
  { day: 'Fri', start: '09:30', end: '17:30', maxPeriodIndex: 9, note: 'Full Day (9:30 AM - 5:30 PM)' }
];

const settingsSchema = new mongoose.Schema({
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  workingDays: {
    type: [String],
    default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  },
  periods: {
    type: [periodSchema],
    default: defaultPeriods
  },
  dayTimings: {
    type: [dayTimingSchema],
    default: defaultDayTimings
  },
  dayTemplates: {
    type: [dayTemplateSchema],
    default: []
  },
  constraintConfig: {
    weights: {
      gaps: { type: Number, default: 1 },
      workloadBalance: { type: Number, default: 1 },
      consecutiveTeaching: { type: Number, default: 1 },
      preferredSlots: { type: Number, default: 1 },
      distribution: { type: Number, default: 1 },
      earlyLate: { type: Number, default: 1 }
    },
    maxConsecutivePeriods: { type: Number, default: 3 },
    maxConsecutiveStudentPeriods: { type: Number, default: 4 },
    preferredTimeWindow: {
      type: String,
      enum: ['any', 'morning', 'midday', 'afternoon'],
      default: 'any'
    },
    preferredPeriodIndices: { type: [Number], default: [] },
    avoidSameSubjectSameDay: { type: Boolean, default: true }
  },
  engineDefaults: {
    backtrackingTimeLimitMs: { type: Number, default: 10000 },
    backtrackingNodeLimit: { type: Number, default: 5000000 }
  }
}, {
  timestamps: true
});

settingsSchema.statics.getSingleton = async function(ownerId = null) {
  const filter = ownerId
    ? { ownerId }
    : { $or: [{ ownerId: null }, { ownerId: { $exists: false } }] };
  let doc = await this.findOne(filter);
  if (!doc) {
    const payload = {
      ownerId: ownerId || null,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      periods: defaultPeriods,
      dayTimings: defaultDayTimings,
      constraintConfig: {
        weights: {
          gaps: 1,
          workloadBalance: 1,
          consecutiveTeaching: 1,
          preferredSlots: 1,
          distribution: 1,
          earlyLate: 1
        },
        maxConsecutivePeriods: 3,
        maxConsecutiveStudentPeriods: 4,
        preferredTimeWindow: 'any',
        preferredPeriodIndices: [],
        avoidSameSubjectSameDay: true
      },
      engineDefaults: {
        backtrackingTimeLimitMs: 10000,
        backtrackingNodeLimit: 5000000
      }
    };
    try {
      doc = await this.create(payload);
    } catch (err) {
      if (err.code === 11000) {
        if (err.message && err.message.includes('key_1')) {
          await this.collection.dropIndex('key_1').catch(() => {});
          doc = await this.create(payload).catch(async () => await this.findOne(filter));
        } else {
          doc = await this.findOne(filter);
        }
      } else {
        throw err;
      }
    }
  } else {
    // If doc exists but dayTimings or modern periods not populated, update it
    let modified = false;
    if (!doc.dayTimings || doc.dayTimings.length === 0) {
      doc.dayTimings = defaultDayTimings;
      modified = true;
    } else if (doc.periods && doc.periods.length > 0) {
      const totalP = doc.periods.length;
      const lastEnd = doc.periods[totalP - 1]?.end || '17:30';
      const toMins = (t) => {
        const [h, m] = String(t || '').split(':').map(Number);
        return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
      };
      const lastMins = toMins(lastEnd);
      for (const d of doc.dayTimings) {
        if (d.periods && d.periods.length > 0) continue; // Respect explicit custom per-day period templates
        const dEndMins = toMins(d.end);
        if (lastMins !== null && dEndMins !== null && dEndMins >= lastMins && d.maxPeriodIndex < totalP) {
          d.maxPeriodIndex = totalP;
          if (!d.note || /early|wrap-up/i.test(d.note)) {
            d.note = `Full Day (${d.start || '09:30'} - ${d.end})`;
          }
          modified = true;
        }
      }
    }
    if (doc.periods && doc.periods.length <= 7) {
      doc.periods = defaultPeriods;
      modified = true;
    }
    if (modified) {
      await doc.save();
    }
  }
  return doc;
};

const Settings = mongoose.model('Settings', settingsSchema);

module.exports = Settings;
