/**
 * starterKitController.js
 * Loads a cuisine starter kit: creates inventory items + menu items with linked ingredients.
 */

const Inventory = require('../models/Inventory');
const MenuItem  = require('../models/MenuItem');
const Restaurant = require('../models/Restaurant');
const { cuisineKits, getKitList } = require('../data/cuisineKits');

// GET /api/starter-kit — list all available kits
exports.listKits = (req, res) => {
  res.json({ kits: getKitList() });
};

// GET /api/starter-kit/status — check what this restaurant already has
exports.getStatus = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    const inventoryCount = await Inventory.countDocuments({ restaurantId });
    const menuCount      = await MenuItem.countDocuments({ restaurantId });
    res.json({ inventoryCount, menuCount, isEmpty: inventoryCount === 0 && menuCount === 0 });
  } catch (err) {
    res.status(500).json({ message: 'Failed to get status.', error: err.message });
  }
};

// POST /api/starter-kit/:cuisineType — load a kit
exports.loadKit = async (req, res) => {
  try {
    const { cuisineType } = req.params;
    const { overwrite = false } = req.body;
    const restaurantId = req.restaurantId;

    const kit = cuisineKits[cuisineType];
    if (!kit) {
      return res.status(400).json({ message: `Unknown cuisine type: ${cuisineType}` });
    }

    // Safety check — warn if data already exists
    const existingInv  = await Inventory.countDocuments({ restaurantId });
    const existingMenu = await MenuItem.countDocuments({ restaurantId });

    if ((existingInv > 0 || existingMenu > 0) && !overwrite) {
      return res.status(409).json({
        message: `Restaurant already has ${existingInv} inventory items and ${existingMenu} menu items. Pass overwrite:true to replace.`,
        existingInv,
        existingMenu,
      });
    }

    // If overwrite — clear existing kit-created data (leave manually added items intact if no overwrite)
    if (overwrite) {
      await Inventory.deleteMany({ restaurantId, fromKit: true });
      await MenuItem.deleteMany({ restaurantId, fromKit: true });
    }

    // ── 1. Create inventory items ─────────────────────────────────────────────
    const inventoryDocs = kit.inventory.map(item => ({
      ...item,
      restaurantId,
      fromKit: true,
      kitType: cuisineType,
    }));
    const createdInventory = await Inventory.insertMany(inventoryDocs);

    // Build name → ObjectId map for linking
    const nameToId = {};
    createdInventory.forEach(inv => {
      nameToId[inv.name.toLowerCase()] = inv._id;
    });

    // ── 2. Create menu items with resolved ingredient IDs ─────────────────────
    const restaurant = await Restaurant.findById(restaurantId);
    const menuDocs = kit.menuItems.map(item => {
      const resolvedIngredients = (item.ingredients || []).map(ing => {
        const invId = nameToId[ing.name.toLowerCase()];
        return {
          inventoryId:    invId || null,
          name:           ing.name,
          quantityPerUnit: ing.quantityPerUnit,
          unit:           ing.unit,
        };
      }).filter(ing => ing.inventoryId); // only include resolved ones

      return {
        name:         item.name,
        description:  item.description || '',
        price:        item.price,
        category:     item.category,
        isVeg:        item.isVeg,
        isAvailable:  true,
        prepTime:     item.prepTime || 15,
        tags:         item.tags || [],
        recipe:       item.recipe || '',
        ingredients:  resolvedIngredients,
        restaurantId,
        restaurantSlug: restaurant?.slug || '',
        fromKit:      true,
        kitType:      cuisineType,
        image:        '',
      };
    });
    const createdMenu = await MenuItem.insertMany(menuDocs);

    const linkedCount = createdMenu.filter(m => m.ingredients.length > 0).length;

    res.status(201).json({
      message:        `✅ ${kit.name} kit loaded successfully!`,
      kitName:        kit.name,
      inventoryCount: createdInventory.length,
      menuCount:      createdMenu.length,
      linkedCount,
      summary: `Created ${createdInventory.length} inventory items, ${createdMenu.length} menu items, ${linkedCount} auto-linked.`,
    });
  } catch (err) {
    console.error('[StarterKit] loadKit error:', err.message);
    res.status(500).json({ message: 'Failed to load starter kit.', error: err.message });
  }
};
