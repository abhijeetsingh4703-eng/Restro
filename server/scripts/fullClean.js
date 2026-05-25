/**
 * fullClean.js — Remove all pre-seeded/orphan data.
 * Keeps: admin@restro.com + yo111@email.com linked to Demo Restaurant.
 * Removes: extra restaurants, orphan users, ALL menu items, all inventory.
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');

async function run() {
  try {
    await mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 3000 });
  } catch {
    await mongoose.connect('mongodb://localhost:27017/restro', { serverSelectionTimeoutMS: 3000 });
  }

  const db = mongoose.connection.db;
  const KEEP_REST_ID = '69fc8fa8268a655f949014ff'; // Demo Restaurant
  const KEEP_EMAILS  = ['admin@restro.com', 'yo111@email.com'];

  // 1. Delete extra restaurants
  const r = await db.collection('restaurants').deleteMany({
    _id: { $ne: new mongoose.Types.ObjectId(KEEP_REST_ID) }
  });
  console.log(`✅ Deleted ${r.deletedCount} extra restaurant(s)`);

  // 2. Delete orphan/unwanted users
  const u = await db.collection('users').deleteMany({
    email: { $nin: KEEP_EMAILS }
  });
  console.log(`✅ Deleted ${u.deletedCount} orphan user(s)`);

  // 3. Delete ALL menu items from ALL restaurants (start fresh)
  const m = await db.collection('menuitems').deleteMany({});
  console.log(`✅ Deleted ${m.deletedCount} menu item(s)`);

  // 4. Delete all inventory (already done but just in case)
  const i = await db.collection('inventories').deleteMany({});
  console.log(`✅ Deleted ${i.deletedCount} inventory item(s)`);

  // 5. Delete all tables for removed restaurants (keep Demo Restaurant tables)
  const t = await db.collection('tables').deleteMany({
    restaurantId: { $ne: new mongoose.Types.ObjectId(KEEP_REST_ID) }
  });
  console.log(`✅ Deleted ${t.deletedCount} orphan table(s)`);

  // 6. Clear logs
  const l = await db.collection('inventorylogs').deleteMany({});
  console.log(`✅ Deleted ${l.deletedCount} inventory log(s)`);

  // Final state
  console.log('\n📊 Final DB state:');
  const rests  = await db.collection('restaurants').find({}).toArray();
  const users  = await db.collection('users').find({}, { projection: { email:1, restaurantId:1 } }).toArray();
  const menus  = await db.collection('menuitems').countDocuments();
  const invs   = await db.collection('inventories').countDocuments();
  rests.forEach(r => console.log(`  🍽️  Restaurant: ${r.name} [${r._id}]`));
  users.forEach(u => console.log(`  👤 User: ${u.email} → ${u.restaurantId}`));
  console.log(`  📋 Menu items: ${menus}`);
  console.log(`  📦 Inventory:  ${invs}`);
  console.log('\n✅ Clean slate — ready to add your real menu and inventory!\n');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch(e => { console.error('Error:', e.message); process.exit(1); });
