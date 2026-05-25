const mongoose = require('mongoose');

mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 5000 }).then(async () => {
  const db = mongoose.connection.db;

  // Get all menu items with their linked ingredients
  const menuItems = await db.collection('menuitems').find({}).toArray();
  const inventory = await db.collection('inventories').find({}).toArray();

  const invMap = {};
  inventory.forEach(i => { invMap[i._id.toString()] = i.name; });

  console.log('\n=== MENU ITEMS WITH INGREDIENT LINKS ===');
  menuItems.forEach(m => {
    const ings = (m.ingredients || []).map(i => {
      const name = invMap[i.inventoryId?.toString()] || '???';
      return `${name} (${i.quantityPerUnit} ${i.unit})`;
    });
    const status = ings.length > 0 ? `✅ → ${ings.join(', ')}` : '❌ NOT LINKED';
    console.log(`  ${m.name}: ${status}`);
  });

  console.log('\n=== PANEER INVENTORY ITEM ===');
  const paneer = inventory.find(i => i.name.toLowerCase().includes('paneer'));
  console.log(paneer ? `  ${paneer.name}: ${paneer.quantity} ${paneer.unit}` : '  NOT FOUND');

  mongoose.disconnect();
}).catch(e => console.error('DB error:', e.message));
