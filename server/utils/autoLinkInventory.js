/**
 * autoLinkInventory.js
 * Automatically links MenuItem.ingredients[] to Inventory items by name similarity.
 * Run once per restaurant via POST /api/inventory/auto-link
 */

const MenuItem = require('../models/MenuItem');
const Inventory = require('../models/Inventory');

// Default quantity-per-serving by inventory category
const DEFAULT_QTY = {
  grains: 0.25,   // 250g rice/wheat per serve
  rice: 0.25,
  meat: 0.25,     // 250g meat per serve
  poultry: 0.25,
  seafood: 0.2,   // 200g seafood per serve
  dairy: 0.2,     // 200g paneer/butter/milk per serve
  vegetables: 0.15,
  vegetable: 0.15,
  oils: 0.03,     // 30ml oil per serve
  oil: 0.03,
  spices: 0.01,
  spice: 0.01,
  herbs: 0.02,
  lentils: 0.15,
  pulses: 0.15,
  protein: 0.2,   // eggs, paneer etc
  default: 0.15,
};

const getDefaultQty = (category = '') => {
  const key = category.toLowerCase().replace(/[^a-z]/g, '');
  return DEFAULT_QTY[key] || DEFAULT_QTY.default;
};

/** Normalize a name for comparison: lowercase, remove punctuation */
const normalize = (str) =>
  str.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

/** Split into significant words (skip short common words) */
const STOP_WORDS = new Set(['with', 'and', 'the', 'in', 'on', 'of', 'a', 'an']);
const getWords = (str) =>
  normalize(str).split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w));

// Indian cuisine keyword → inventory item name mappings
// If a menu item name contains any of these words, it also tries to link those inventory items
const KEYWORD_MAP = [
  { keywords: ['biryani', 'pulav', 'pulao', 'khichdi'],        inventoryName: 'basmati rice' },
  { keywords: ['biryani', 'pulav', 'pulao'],                    inventoryName: 'rice' },
  { keywords: ['roti', 'chapati', 'paratha', 'naan', 'kulcha'], inventoryName: 'wheat flour' },
  { keywords: ['chicken', 'chiken', 'chick'],                   inventoryName: 'chicken breast' },
  { keywords: ['mutton', 'lamb'],                               inventoryName: 'mutton' },
  { keywords: ['egg', 'burji', 'bhurji'],                       inventoryName: 'eggs' },
  { keywords: ['paneer'],                                       inventoryName: 'paneer' },
  { keywords: ['butter'],                                       inventoryName: 'butter' },
  { keywords: ['garlic'],                                       inventoryName: 'garlic' },
  { keywords: ['tomato', 'tomatoes'],                           inventoryName: 'tomatoes' },
  { keywords: ['rice', 'steamed rice'],                         inventoryName: 'basmati rice' },
  { keywords: ['fish', 'prawn', 'prawns', 'seafood'],           inventoryName: 'seafood' },
  { keywords: ['milk', 'shake', 'lassi', 'smoothie'],           inventoryName: 'milk' },
  { keywords: ['lemon', 'nimbu'],                               inventoryName: 'lemon' },
  { keywords: ['coriander', 'dhania'],                          inventoryName: 'coriander' },
];

/**
 * Score how well an inventory item name matches a menu item name.
 * Returns 0 (no match) to 1 (exact match).
 */
const matchScore = (inventoryName, menuName) => {
  const invNorm = normalize(inventoryName);
  const menuNorm = normalize(menuName);

  // Exact match
  if (invNorm === menuNorm) return 1.0;
  // Menu name contains inventory name fully
  if (menuNorm.includes(invNorm)) return 0.9;
  // Inventory name contains menu name fully
  if (invNorm.includes(menuNorm)) return 0.8;

  // Word overlap score — lowered threshold so partial matches work
  const invWords = getWords(inventoryName);
  const menuWords = getWords(menuName);
  if (!invWords.length || !menuWords.length) return 0;

  const matches = invWords.filter(w => menuWords.some(mw => mw.includes(w) || w.includes(mw)));
  const score = matches.length / invWords.length;
  return score >= 0.3 ? score * 0.9 : 0; // lowered from 0.5 → 0.3, multiplier 0.7 → 0.9
};

/**
 * Find the best matching inventory items for a menu item.
 * Also applies KEYWORD_MAP for Indian cuisine dishes.
 */
const findMatches = (menuItem, inventoryItems, threshold = 0.4) => {
  const menuNorm = normalize(menuItem.name);

  // Standard name-based matches
  const scored = inventoryItems
    .map(inv => ({ inventoryItem: inv, score: matchScore(inv.name, menuItem.name) }))
    .filter(m => m.score >= threshold)
    .sort((a, b) => b.score - a.score);

  // Keyword-based matches (add any not already found)
  const scoredIds = new Set(scored.map(m => m.inventoryItem._id.toString()));
  for (const { keywords, inventoryName } of KEYWORD_MAP) {
    const menuHasKeyword = keywords.some(kw => menuNorm.includes(kw));
    if (!menuHasKeyword) continue;
    const inv = inventoryItems.find(i => normalize(i.name) === inventoryName || normalize(i.name).includes(inventoryName));
    if (inv && !scoredIds.has(inv._id.toString())) {
      scored.push({ inventoryItem: inv, score: 0.6 }); // keyword match score
      scoredIds.add(inv._id.toString());
    }
  }

  return scored;
};

/**
 * Auto-link all menu items to inventory items for a restaurant.
 * Only links items that don't already have ingredients set.
 * Returns a summary of what was linked.
 */
const autoLinkMenuToInventory = async (restaurantId, { overwrite = false } = {}) => {
  const [menuItems, inventoryItems] = await Promise.all([
    MenuItem.find({ restaurantId }),
    Inventory.find({ restaurantId }),
  ]);

  if (!inventoryItems.length) {
    return { linked: 0, skipped: 0, message: 'No inventory items found. Add inventory items first.' };
  }

  const results = [];
  let linked = 0;
  let skipped = 0;

  for (const menuItem of menuItems) {
    // Skip if already linked and not overwriting
    if (!overwrite && menuItem.ingredients?.length > 0) {
      skipped++;
      results.push({ menuItem: menuItem.name, status: 'skipped', reason: 'already has ingredients' });
      continue;
    }

    const matches = findMatches(menuItem, inventoryItems);

    if (!matches.length) {
      skipped++;
      results.push({ menuItem: menuItem.name, status: 'skipped', reason: 'no matching inventory item found' });
      continue;
    }

    // Link the best match(es) — take top match, plus secondary matches if score > 0.7
    const toLink = matches.filter((m, i) => i === 0 || m.score >= 0.7);

    menuItem.ingredients = toLink.map(({ inventoryItem }) => ({
      inventoryId: inventoryItem._id,
      name: inventoryItem.name,
      quantityPerUnit: getDefaultQty(inventoryItem.category),
      unit: inventoryItem.unit,
    }));

    await menuItem.save();
    linked++;
    results.push({
      menuItem: menuItem.name,
      status: 'linked',
      linkedTo: toLink.map(m => `${m.inventoryItem.name} (score: ${m.score.toFixed(2)})`),
    });
  }

  return {
    linked,
    skipped,
    total: menuItems.length,
    results,
    message: `Linked ${linked} menu items to inventory. ${skipped} skipped.`,
  };
};

module.exports = { autoLinkMenuToInventory };
