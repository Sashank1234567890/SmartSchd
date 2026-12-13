const mongoose = require('mongoose');

const sectionSchema = new mongoose.Schema({
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  name: {
    type: String,
    required: [true, 'Section name is required'],
    trim: true
  },
  department: {
    type: String,
    required: [true, 'Department is required'],
    trim: true
  },
  studentCount: {
    type: Number,
    required: [true, 'Student count is required'],
    min: [1, 'Student count must be at least 1']
  }
}, {
  timestamps: true
});

sectionSchema.index({ name: 1, ownerId: 1 }, { unique: true });

const Section = mongoose.model('Section', sectionSchema);

module.exports = Section;
