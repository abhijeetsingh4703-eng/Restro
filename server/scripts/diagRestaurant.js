const mongoose = require('mongoose');

mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 5000 }).then(async () => {
  const db = mongoose.connection.db;
  const TARGET = '69e49dee91f913197849bb22';

  // Find which user owns the target restaurant
  const users = await db.collection('users').find({}).project({ name:1, email:1, role:1, restaurantId:1 }).toArray();
  console.log('=== All Users + Their Restaurant IDs ===');
  users.forEach(u => console.log(
    u.email.padEnd(25), '|', (u.role||'').padEnd(10), '| restaurantId:', u.restaurantId?.toString(),
    u.restaurantId?.toString() === TARGET ? '  <-- YOUR RESTAURANT (where orders/menu live)' : ''
  ));

  // Inventory count per restaurant
  const invItems = await db.collection('inventories').find({}).project({ restaurantId:1, name:1 }).toArray();
  const invMap = {};
  invItems.forEach(i => {
    const rid = i.restaurantId?.toString();
    if (!invMap[rid]) invMap[rid] = [];
    invMap[rid].push(i.name);
  });
  console.log('\n=== Inventory Per Restaurant ===');
  Object.entries(invMap).forEach(([rid, names]) => {
    console.log('restaurantId:', rid, '| items:', names.length, '|', names.slice(0,4).join(', '), names.length > 4 ? '...' : '');
  });

  console.log('\n=== Target restaurant (where menu/orders are) ===');
  console.log('restaurantId:', TARGET);
  console.log('Has inventory?', invMap[TARGET] ? 'YES (' + invMap[TARGET].length + ' items)' : 'NO ❌ — This is why deduction fails');

  mongoose.disconnect();
}).catch(e => console.error('Error:', e.message));
