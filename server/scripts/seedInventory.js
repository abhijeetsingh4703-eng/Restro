/**
 * seedInventory.js — One-time script to populate inventory items for your restaurant.
 * Run: node seedInventory.js
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

async function connectDB() {
  // Try system MongoDB first
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/restro', { serverSelectionTimeoutMS: 3000 });
    console.log('Connected to system MongoDB');
    return;
  } catch {}

  // Use bundled MongoDB with persistent storage
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const dbPath = path.join(__dirname, '../data/db');
  if (!fs.existsSync(dbPath)) fs.mkdirSync(dbPath, { recursive: true });

  const mongod = await MongoMemoryServer.create({
    instance: { dbPath, storageEngine: 'wiredTiger' },
  });

  await mongoose.connect(mongod.getUri() + 'restro');
  console.log('Connected to bundled persistent MongoDB');
}

const inventoryItems = [
  { name: 'Basmati Rice',   category: 'Grains',      quantity: 25,  unit: 'kg',    lowStockThreshold: 5 },
  { name: 'Chicken Breast', category: 'Meat',        quantity: 8,   unit: 'kg',    lowStockThreshold: 2 },
  { name: 'Paneer',         category: 'Dairy',       quantity: 6,   unit: 'kg',    lowStockThreshold: 2 },
  { name: 'Butter',         category: 'Dairy',       quantity: 4,   unit: 'kg',    lowStockThreshold: 1 },
  { name: 'Olive Oil',      category: 'Oils',        quantity: 5,   unit: 'litre', lowStockThreshold: 1 },
  { name: 'Tomatoes',       category: 'Vegetables',  quantity: 15,  unit: 'kg',    lowStockThreshold: 3 },
  { name: 'Garlic',         category: 'Vegetables',  quantity: 3,   unit: 'kg',    lowStockThreshold: 0.5 },
  { name: 'Cumin Seeds',    category: 'Spices',      quantity: 2,   unit: 'kg',    lowStockThreshold: 0.3 },
  { name: 'Onions',         category: 'Vegetables',  quantity: 10,  unit: 'kg',    lowStockThreshold: 2 },
  { name: 'Ginger',         category: 'Spices',      quantity: 2,   unit: 'kg',    lowStockThreshold: 0.3 },
  { name: 'Turmeric',       category: 'Spices',      quantity: 0.5, unit: 'kg',    lowStockThreshold: 0.1 },
  { name: 'Red Chilli',     category: 'Spices',      quantity: 0.5, unit: 'kg',    lowStockThreshold: 0.1 },
  { name: 'Wheat Flour',    category: 'Grains',      quantity: 10,  unit: 'kg',    lowStockThreshold: 2 },
  { name: 'Milk',           category: 'Dairy',       quantity: 10,  unit: 'litre', lowStockThreshold: 2 },
  { name: 'Eggs',           category: 'Protein',     quantity: 60,  unit: 'pieces',lowStockThreshold: 12 },
  { name: 'Lemon',          category: 'Vegetables',  quantity: 2,   unit: 'kg',    lowStockThreshold: 0.5 },
  { name: 'Coriander',      category: 'Herbs',       quantity: 1,   unit: 'kg',    lowStockThreshold: 0.2 },
  { name: 'Mustard Oil',    category: 'Oils',        quantity: 3,   unit: 'litre', lowStockThreshold: 0.5 },
];

async function seed() {
  await connectDB();

  const Inventory = require('../models/Inventory');
  const Restaurant = require('../models/Restaurant');

  const restaurant = await Restaurant.findOne({}).lean();
  if (!restaurant) {
    console.error('❌ No restaurant found. Complete onboarding at http://localhost:3000 first.');
    process.exit(1);
  }

  console.log(`\n🍽️  Restaurant: ${restaurant.name} (${restaurant._id})`);

  const existing = await Inventory.countDocuments({ restaurantId: restaurant._id });
  if (existing > 0) {
    console.log(`⚠️  ${existing} inventory items already exist. Skipping seed.`);
    console.log('   To re-seed, delete existing items from the admin panel first.');
    process.exit(0);
  }

  const docs = inventoryItems.map(item => ({ ...item, restaurantId: restaurant._id }));
  await Inventory.insertMany(docs);

  console.log(`\n✅ Seeded ${docs.length} inventory items for "${restaurant.name}":`);
  inventoryItems.forEach(i => console.log(`   • ${i.name.padEnd(16)} ${String(i.quantity).padStart(4)} ${i.unit}`));

  console.log('\n🔗 Next: Go to Inventory page and click "Auto-Link Menu" to link these to your menu items.');
  process.exit(0);
}

seed().catch(err => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
