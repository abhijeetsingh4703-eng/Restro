/**
 * cleanAll.js — Wipe ALL inventory from every restaurant and clear menu ingredient links.
 * Run: node scripts/cleanAll.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

async function run() {
  // Connect to bundled MongoDB
  try {
    await mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 3000 });
  } catch {
    await mongoose.connect('mongodb://localhost:27017/restro', { serverSelectionTimeoutMS: 3000 });
  }

  const db = mongoose.connection.db;

  // Show all restaurants
  const rests = await db.collection('restaurants').find({}).toArray();
  console.log(`\nRestaurants (${rests.length}):`);
  rests.forEach(r => console.log(`  [${r._id}] ${r.name}`));

  // Show all users
  const users = await db.collection('users').find({}, { projection: { email: 1, restaurantId: 1, onboardingStep: 1 } }).toArray();
  console.log(`\nUsers (${users.length}):`);
  users.forEach(u => console.log(`  ${u.email} → restaurantId: ${u.restaurantId} | step: ${u.onboardingStep}`));

  // Delete ALL inventory items across ALL restaurants
  const invDel = await db.collection('inventories').deleteMany({});
  console.log(`\n✅ Deleted ${invDel.deletedCount} inventory items`);

  // Clear ingredients from ALL menu items
  const menuUpd = await db.collection('menuitems').updateMany({}, { $set: { ingredients: [] } });
  console.log(`✅ Cleared ingredients from ${menuUpd.modifiedCount} menu items`);

  // Also clear inventory logs
  const logDel = await db.collection('inventorylogs').deleteMany({});
  console.log(`✅ Deleted ${logDel.deletedCount} inventory log entries`);

  console.log('\n📦 Inventory is now empty across all restaurants.');
  console.log('   Add your real items via Admin → Inventory → Add Item, then click Auto-Link Menu.\n');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch(e => { console.error('Error:', e.message); process.exit(1); });
