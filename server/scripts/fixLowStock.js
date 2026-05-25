/**
 * fixLowStock.js — Recalculates isLowStock for every inventory item in every restaurant.
 * Fixes stale isLowStock values that got stuck due to bypassed pre-save hooks.
 * Run: node scripts/fixLowStock.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const Inventory = require('../models/Inventory');

async function run() {
  try {
    await mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 3000 });
  } catch {
    await mongoose.connect('mongodb://localhost:27017/restro', { serverSelectionTimeoutMS: 3000 });
  }

  const items = await Inventory.find({});
  console.log(`Found ${items.length} inventory items. Recalculating isLowStock...`);

  let fixed = 0;
  for (const item of items) {
    const available = item.quantity - (item.committedQuantity || 0);
    const shouldBeLowStock = available <= item.lowStockThreshold;
    if (item.isLowStock !== shouldBeLowStock) {
      item.isLowStock = shouldBeLowStock;
      await item.save();
      console.log(`  Fixed: ${item.name} — available: ${available} ${item.unit}, threshold: ${item.lowStockThreshold} ${item.unit} → isLowStock: ${shouldBeLowStock}`);
      fixed++;
    } else {
      console.log(`  OK:    ${item.name} — available: ${available} ${item.unit}, isLowStock: ${item.isLowStock} (correct)`);
    }
  }

  console.log(`\n✅ Done — fixed ${fixed} items, ${items.length - fixed} were already correct.`);
  await mongoose.disconnect();
  process.exit(0);
}

run().catch(e => { console.error('Error:', e.message); process.exit(1); });
