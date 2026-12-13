const User = require('../models/User');
const Section = require('../models/Section');
const Room = require('../models/Room');
const Teacher = require('../models/Teacher');
const Settings = require('../models/Settings');
const { hashPassword } = require('./auth');

let initialized = false;

async function ensureAuthSetup() {
  if (initialized) return;

  try {
    // 1. Ensure default admin exists when ADMIN_EMAIL and ADMIN_PASSWORD env vars are configured
    const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
    const adminPassword = process.env.ADMIN_PASSWORD || '';

    if (adminEmail && adminPassword) {
      const existingAdmin = await User.findOne({ role: 'admin' });
      if (!existingAdmin) {
        await User.create({
          name: 'System Administrator',
          email: adminEmail,
          passwordHash: hashPassword(adminPassword),
          role: 'admin',
          department: 'Administration',
          institution: ''
        });
        console.log(`Seeded default admin account: ${adminEmail}`);
      }
    }

    // 2. Drop legacy single-field unique indexes on Section, Room, Teacher so multi-user workspaces work
    const dropLegacyIndex = async (Model, indexName) => {
      try {
        const indexes = await Model.collection.indexes();
        const found = indexes.find(idx => idx.name === indexName);
        if (found) {
          await Model.collection.dropIndex(indexName);
          console.log(`Dropped legacy unique index '${indexName}' on ${Model.modelName}`);
        }
      } catch (_) {
        // Ignore if collection or index doesn't exist yet
      }
    };

    await Promise.all([
      dropLegacyIndex(Section, 'name_1'),
      dropLegacyIndex(Room, 'roomNumber_1'),
      dropLegacyIndex(Teacher, 'teacherCode_1'),
      dropLegacyIndex(Settings, 'key_1')
    ]);

    await Promise.all([
      Section.syncIndexes().catch(() => {}),
      Room.syncIndexes().catch(() => {}),
      Teacher.syncIndexes().catch(() => {}),
      Settings.syncIndexes().catch(() => {})
    ]);

    initialized = true;
  } catch (err) {
    console.error('Auth/Index setup warning:', err.message);
  }
}

module.exports = { ensureAuthSetup };
