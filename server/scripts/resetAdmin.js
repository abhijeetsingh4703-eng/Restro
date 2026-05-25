/**
 * resetAdmin.js — Force-reset the admin password and ensure admin user exists.
 * Run: node scripts/resetAdmin.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');
const path     = require('path');
const fs       = require('fs');

const EMAIL    = 'admin@restro.com';
const PASSWORD = 'admin123';

async function connectLocal() {
  // Try system MongoDB first
  try {
    await mongoose.connect('mongodb://localhost:27017/restro', { serverSelectionTimeoutMS: 2000 });
    console.log('Using system MongoDB');
    return;
  } catch {}

  // Use bundled persistent MongoDB
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const dbPath = path.join(__dirname, '../data/db');
  if (!fs.existsSync(dbPath)) fs.mkdirSync(dbPath, { recursive: true });

  const lockFile = path.join(dbPath, 'mongod.lock');
  if (fs.existsSync(lockFile)) { try { fs.unlinkSync(lockFile); } catch {} }

  const mongod = await MongoMemoryServer.create({
    instance: { port: 27018, dbPath, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(mongod.getUri() + 'restro');
  console.log('Using bundled MongoDB');
}

async function run() {
  await connectLocal();
  const db = mongoose.connection.db;

  const users = await db.collection('users').find({}).toArray();
  console.log(`Found ${users.length} user(s):`, users.map(u => u.email).join(', ') || '(none)');

  const hash = await bcrypt.hash(PASSWORD, 12);

  // Ensure a restaurant exists
  let restaurant = await db.collection('restaurants').findOne({});
  if (!restaurant) {
    const r = await db.collection('restaurants').insertOne({
      name: 'Demo Restaurant', slug: 'demo-restaurant', tableCount: 10,
      isActive: true, isOpen: true, activeTemplate: 'royal-3d',
      createdAt: new Date(), updatedAt: new Date(),
    });
    restaurant = { _id: r.insertedId };
    console.log('Created restaurant:', restaurant._id);
  }

  // Upsert the admin user
  const existing = await db.collection('users').findOne({ email: EMAIL });
  if (existing) {
    await db.collection('users').updateOne(
      { email: EMAIL },
      { $set: { password: hash, isActive: true, onboardingStep: 6, restaurantId: restaurant._id } }
    );
    console.log(`Reset password for existing user: ${EMAIL}`);
  } else {
    await db.collection('users').insertOne({
      name: 'Admin', email: EMAIL, password: hash, role: 'admin',
      restaurantId: restaurant._id, isActive: true, onboardingStep: 6,
      createdAt: new Date(), updatedAt: new Date(),
    });
    console.log(`Created new admin: ${EMAIL}`);
  }

  // Verify
  const u = await db.collection('users').findOne({ email: EMAIL });
  const ok = await bcrypt.compare(PASSWORD, u.password);
  console.log(`\n✅ Login credentials verified: ${ok ? 'PASS' : 'FAIL'}`);
  console.log(`   Email:    ${EMAIL}`);
  console.log(`   Password: ${PASSWORD}`);

  await mongoose.disconnect();
  process.exit(0);
}

run().catch(e => { console.error('Error:', e.message); process.exit(1); });
