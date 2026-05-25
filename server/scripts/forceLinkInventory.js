/**
 * Force-link all menu items to inventory by keyword matching.
 * Run this once: node scripts/forceLinkInventory.js
 */
const mongoose = require('mongoose');

mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 5000 }).then(async () => {
  const db = mongoose.connection.db;

  const menuItems = await db.collection('menuitems').find({}).toArray();
  const inventory = await db.collection('inventories').find({}).toArray();

  // Build inventory lookup by name (normalized)
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const invByName = {};
  inventory.forEach(i => { invByName[norm(i.name)] = i; });

  const findInv = (name) => invByName[norm(name)] || null;

  // Default qty per serving by category
  const qty = (cat) => {
    const c = norm(cat || '');
    if (c.includes('protein') || c.includes('dairy')) return 0.2;
    if (c.includes('meat') || c.includes('poultry')) return 0.25;
    if (c.includes('grain') || c.includes('rice')) return 0.25;
    if (c.includes('vegetable')) return 0.15;
    if (c.includes('spice') || c.includes('herb')) return 0.01;
    if (c.includes('oil')) return 0.03;
    return 0.15;
  };

  // Keyword → inventory name mapping
  const RULES = [
    { match: ['rice', 'steamed rice'],              inv: ['basmati rice'] },
    { match: ['biryani', 'biryani'],                inv: ['basmati rice'] },
    { match: ['pulav', 'pulao', 'pulav'],            inv: ['basmati rice'] },
    { match: ['khichdi'],                            inv: ['basmati rice'] },
    { match: ['chicken', 'chiken', 'chick'],         inv: ['chicken breast'] },
    { match: ['mutton', 'lamb'],                     inv: ['mutton'] },
    { match: ['egg', 'burji', 'bhurji'],             inv: ['eggs'] },
    { match: ['paneer'],                             inv: ['paneer'] },
    { match: ['butter'],                             inv: ['butter'] },
    { match: ['garlic'],                             inv: ['garlic'] },
    { match: ['tomato'],                             inv: ['tomatoes'] },
    { match: ['fish'],                               inv: ['mustard oil'] },
    { match: ['prawn', 'prawns'],                    inv: ['mustard oil'] },
    { match: ['roti', 'chapati', 'naan', 'paratha'], inv: ['wheat flour'] },
    { match: ['milk', 'shake', 'lassi'],             inv: ['milk'] },
    { match: ['lemon', 'nimbu'],                     inv: ['lemon'] },
    { match: ['coriander'],                          inv: ['coriander'] },
    { match: ['soup'],                               inv: ['tomatoes'] },
    { match: ['masala'],                             inv: ['tomatoes', 'onions', 'ginger'] },
    { match: ['curry'],                              inv: ['tomatoes', 'onions'] },
    { match: ['thali'],                              inv: ['basmati rice', 'onions'] },
  ];

  let linked = 0;
  let unchanged = 0;

  for (const menuItem of menuItems) {
    const nameNorm = norm(menuItem.name);
    const ingredientMap = {}; // inventoryId → { inventoryId, name, quantityPerUnit, unit }

    for (const rule of RULES) {
      const hit = rule.match.some(kw => nameNorm.includes(norm(kw)));
      if (!hit) continue;
      for (const invName of rule.inv) {
        const invItem = findInv(invName);
        if (!invItem) continue;
        const id = invItem._id.toString();
        if (!ingredientMap[id]) {
          ingredientMap[id] = {
            inventoryId: invItem._id,
            name: invItem.name,
            quantityPerUnit: qty(invItem.category),
            unit: invItem.unit,
          };
        }
      }
    }

    const ingredients = Object.values(ingredientMap);

    if (ingredients.length === 0) {
      unchanged++;
      continue;
    }

    await db.collection('menuitems').updateOne(
      { _id: menuItem._id },
      { $set: { ingredients } }
    );
    linked++;
    console.log(`✅ ${menuItem.name} → ${ingredients.map(i => i.name).join(', ')}`);
  }

  console.log(`\n=== Done: ${linked} linked, ${unchanged} unlinked (no keyword match) ===`);
  mongoose.disconnect();
}).catch(e => console.error('Error:', e.message));
