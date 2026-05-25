require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const Inventory = require('../models/Inventory');

async function test() {
  await mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 3000 });
  
  // Find a valid restaurantId
  const db = mongoose.connection.db;
  const rest = await db.collection('restaurants').findOne({});
  console.log('Using restaurant:', rest._id);

  try {
    const item = await Inventory.create({
      name: 'Test Chicken',
      category: 'Meat',
      quantity: 10,
      unit: 'kg',
      lowStockThreshold: 2,
      restaurantId: rest._id,
    });
    console.log('✅ Inventory.create SUCCESS:', item.name, item._id);
    // Clean up
    await Inventory.findByIdAndDelete(item._id);
    console.log('✅ Cleaned up test item');
  } catch (err) {
    console.error('❌ Inventory.create FAILED:', err.message);
    console.error('Stack:', err.stack);
  }

  await mongoose.disconnect();
  process.exit(0);
}

test().catch(e => { console.error(e); process.exit(1); });
