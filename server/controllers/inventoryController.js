const Inventory    = require('../models/Inventory');
const InventoryLog = require('../models/InventoryLog');
const { commitIngredients, releaseIngredients, deductIngredients, autoDisableMenuItems, autoEnableMenuItems } = require('../services/inventoryService');
const { autoLinkMenuToInventory } = require('../utils/autoLinkInventory');
const https = require('https');

// ─── Basic CRUD ───────────────────────────────────────────────────────────────

exports.getInventory = async (req, res) => {
  try {
    const items = await Inventory.find({ restaurantId: req.restaurantId }).sort({ name: 1 });
    res.json({ items });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get inventory.', error: error.message });
  }
};

exports.addItem = async (req, res) => {
  try {
    const item = await Inventory.create({ ...req.body, restaurantId: req.restaurantId });
    res.status(201).json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to add item.', error: error.message });
  }
};

exports.updateItem = async (req, res) => {
  try {
    // Use findById + save() so the pre-save hook (isLowStock recalculation) always fires
    const item = await Inventory.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    const allowed = ['name', 'category', 'quantity', 'unit', 'lowStockThreshold', 'committedQuantity'];
    allowed.forEach(field => { if (req.body[field] !== undefined) item[field] = req.body[field]; });
    await item.save(); // triggers pre-save → recalculates isLowStock correctly

// Auto-disable or auto-enable based on the new quantity
if (item.quantity <= 0) {
  await autoDisableMenuItems(req.restaurantId, [item._id]);
} else {
  await autoEnableMenuItems(req.restaurantId, [item._id]);
}

    res.json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update item.', error: error.message });
  }
};

exports.deleteItem = async (req, res) => {
  try {
    await Inventory.findOneAndDelete({ _id: req.params.id, restaurantId: req.restaurantId });
    res.json({ message: 'Deleted.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete item.', error: error.message });
  }
};

exports.clearAllInventory = async (req, res) => {
  try {
    await Inventory.deleteMany({ restaurantId: req.restaurantId });
    res.json({ message: 'All inventory items deleted successfully.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to clear inventory.', error: error.message });
  }
};

exports.getItem = async (req, res) => {
  try {
    const item = await Inventory.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    res.json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get item.', error: error.message });
  }
};

exports.getLowStock = async (req, res) => {
  try {
    const items = await Inventory.find({ restaurantId: req.restaurantId, isLowStock: true });
    res.json({ items });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get low stock.', error: error.message });
  }
};

// ─── Single-item reduce (legacy / n8n single-item calls) ─────────────────────

exports.reduceStock = async (req, res) => {
  try {
    const { quantity } = req.body;
    const inventory = await Inventory.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!inventory) return res.status(404).json({ message: 'Inventory item not found.' });

    inventory.quantity = Math.max(0, inventory.quantity - quantity);
    await inventory.save();
    res.json({ item: inventory, wasLowStock: inventory.isLowStock });
  } catch (error) {
    res.status(500).json({ message: 'Failed to reduce stock.', error: error.message });
  }
};

// ─── Legacy bulk-reduce (kept for backward compat) ───────────────────────────

exports.bulkReduceStock = async (req, res) => {
  try {
    const { items, restaurantId: bodyRestaurantId } = req.body;
    const restaurantId = req.restaurantId || bodyRestaurantId;

    const results = await Promise.all(items.map(async (item) => {
      const inventory = await Inventory.findOne({ _id: item.inventoryId, restaurantId });
      if (!inventory) return { inventoryId: item.inventoryId, success: false, error: 'Not found' };

      const previousQuantity = inventory.quantity;
      inventory.quantity = Math.max(0, inventory.quantity - item.quantity);
      await inventory.save();
      return { inventoryId: item.inventoryId, success: true, previousQuantity, remainingQuantity: inventory.quantity, wasLowStock: inventory.isLowStock };
    }));

    res.json({ results });
  } catch (error) {
    res.status(500).json({ message: 'Failed to bulk reduce stock.', error: error.message });
  }
};

// ─── Hybrid Model Endpoints ───────────────────────────────────────────────────

/**
 * COMMIT — Reserve stock when order is placed.
 * POST /api/inventory/bulk-commit
 */
exports.bulkCommitStock = async (req, res) => {
  try {
    const { restaurantId: bodyRestaurantId, items } = req.body;
    const restaurantId = req.restaurantId || bodyRestaurantId;
    if (!restaurantId || !items?.length) {
      return res.status(400).json({ message: 'restaurantId and items are required.' });
    }
    const results = await commitIngredients(restaurantId, items);
    res.json({ results, message: 'Stock committed (reserved) for order.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to commit stock.', error: error.message });
  }
};

/**
 * RELEASE — Unreserve stock when order is cancelled or rejected.
 * POST /api/inventory/bulk-release
 */
exports.bulkReleaseStock = async (req, res) => {
  try {
    const { restaurantId: bodyRestaurantId, items } = req.body;
    const restaurantId = req.restaurantId || bodyRestaurantId;
    if (!restaurantId || !items?.length) {
      return res.status(400).json({ message: 'restaurantId and items are required.' });
    }
    const results = await releaseIngredients(restaurantId, items);
    res.json({ results, message: 'Stock released (unreserved) for order.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to release stock.', error: error.message });
  }
};

/**
 * DEDUCT — Permanently consume stock when order is served.
 * Called by n8n webhook when order status → 'served'.
 * POST /api/inventory/bulk-deduct
 */
exports.bulkDeductStock = async (req, res) => {
  try {
    const { restaurantId: bodyRestaurantId, items, orderId, orderNumber } = req.body;
    const restaurantId = req.restaurantId || bodyRestaurantId;
    if (!restaurantId || !items?.length) {
      return res.status(400).json({ message: 'restaurantId and items are required.' });
    }

    const result = await deductIngredients(restaurantId, items, { orderId, orderNumber });

    // Insufficient stock — return 409 with details instead of silently clamping
    if (result.insufficientStock) {
      return res.status(409).json({
        message:           result.message,
        insufficientStock: true,
        insufficient:      result.insufficient,
      });
    }

    if (!result.success) {
      return res.status(500).json({ message: result.error || 'Deduction failed.' });
    }

    const lowStockItems = (result.lowStockItems || []);
    res.json({ results: result.results, lowStockItems, message: 'Stock permanently deducted.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to deduct stock.', error: error.message });
  }
};

// ─── Smart Features ───────────────────────────────────────────────────────────

/**
 * AUTO-LINK — Match menu items to inventory by name similarity.
 * POST /api/inventory/auto-link
 */
exports.autoLinkMenu = async (req, res) => {
  try {
    const { overwrite = false } = req.body;
    const result = await autoLinkMenuToInventory(req.restaurantId, { overwrite });
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: 'Auto-link failed.', error: error.message });
  }
};

/**
 * STOCK SUMMARY — Overview of total/committed/available.
 * GET /api/inventory/summary
 */
exports.getStockSummary = async (req, res) => {
  try {
    const items = await Inventory.find({ restaurantId: req.restaurantId });
    const summary = {
      totalItems: items.length,
      lowStockCount: items.filter(i => i.isLowStock).length,
      totalCommitted: items.reduce((s, i) => s + (i.committedQuantity || 0), 0),
      categories: {},
    };
    items.forEach(i => {
      if (!summary.categories[i.category]) summary.categories[i.category] = { count: 0, lowStock: 0 };
      summary.categories[i.category].count++;
      if (i.isLowStock) summary.categories[i.category].lowStock++;
    });
    res.json({ summary, items });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get summary.', error: error.message });
  }
};

/**
 * SEED — Populate default inventory items for this restaurant.
 * POST /api/inventory/seed
 * Only seeds if inventory is currently empty.
 */
exports.seedInventory = async (req, res) => {
  try {
    const existing = await Inventory.countDocuments({ restaurantId: req.restaurantId });
    if (existing > 0) {
      return res.status(400).json({
        message: `Inventory already has ${existing} items. Delete them first if you want to reseed.`,
        existing,
      });
    }

    const defaultItems = [
      { name: 'Basmati Rice',   category: 'Grains',     quantity: 25,  unit: 'kg',     lowStockThreshold: 5 },
      { name: 'Chicken Breast', category: 'Meat',       quantity: 8,   unit: 'kg',     lowStockThreshold: 2 },
      { name: 'Paneer',         category: 'Dairy',      quantity: 6,   unit: 'kg',     lowStockThreshold: 2 },
      { name: 'Butter',         category: 'Dairy',      quantity: 4,   unit: 'kg',     lowStockThreshold: 1 },
      { name: 'Olive Oil',      category: 'Oils',       quantity: 5,   unit: 'litre',  lowStockThreshold: 1 },
      { name: 'Tomatoes',       category: 'Vegetables', quantity: 15,  unit: 'kg',     lowStockThreshold: 3 },
      { name: 'Garlic',         category: 'Vegetables', quantity: 3,   unit: 'kg',     lowStockThreshold: 0.5 },
      { name: 'Cumin Seeds',    category: 'Spices',     quantity: 2,   unit: 'kg',     lowStockThreshold: 0.3 },
      { name: 'Onions',         category: 'Vegetables', quantity: 10,  unit: 'kg',     lowStockThreshold: 2 },
      { name: 'Ginger',         category: 'Spices',     quantity: 2,   unit: 'kg',     lowStockThreshold: 0.3 },
      { name: 'Turmeric',       category: 'Spices',     quantity: 0.5, unit: 'kg',     lowStockThreshold: 0.1 },
      { name: 'Red Chilli',     category: 'Spices',     quantity: 0.5, unit: 'kg',     lowStockThreshold: 0.1 },
      { name: 'Wheat Flour',    category: 'Grains',     quantity: 10,  unit: 'kg',     lowStockThreshold: 2 },
      { name: 'Milk',           category: 'Dairy',      quantity: 10,  unit: 'litre',  lowStockThreshold: 2 },
      { name: 'Eggs',           category: 'Protein',    quantity: 60,  unit: 'pieces', lowStockThreshold: 12 },
      { name: 'Lemon',          category: 'Vegetables', quantity: 2,   unit: 'kg',     lowStockThreshold: 0.5 },
      { name: 'Coriander',      category: 'Herbs',      quantity: 1,   unit: 'kg',     lowStockThreshold: 0.2 },
      { name: 'Mustard Oil',    category: 'Oils',       quantity: 3,   unit: 'litre',  lowStockThreshold: 0.5 },
    ];

    const docs = defaultItems.map(item => ({ ...item, restaurantId: req.restaurantId }));
    const created = await Inventory.insertMany(docs);

    res.status(201).json({
      message: `✅ Seeded ${created.length} inventory items. Now click "Auto-Link Menu" to connect them to your menu.`,
      count: created.length,
      items: created,
    });
  } catch (error) {
    res.status(500).json({ message: 'Seed failed.', error: error.message });
  }
};

// ─── Audit Log ────────────────────────────────────────────────────────────────

/**
 * GET /api/inventory/logs
 * Returns the inventory audit log for the restaurant (latest 200 entries).
 */
exports.getLogs = async (req, res) => {
  try {
    const { action, limit = 200, page = 1 } = req.query;
    const filter = { restaurantId: req.restaurantId };
    if (action) filter.action = action;

    const skip  = (parseInt(page) - 1) * parseInt(limit);
    const total = await InventoryLog.countDocuments(filter);
    const logs  = await InventoryLog
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('orderId', 'orderNumber tableNumber')
      .populate('performedBy', 'name email');

    res.json({ logs, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get inventory logs.', error: error.message });
  }
};

/**
 * AI RECIPE GENERATOR
 * POST /api/inventory/ai-recipe
 * Uses Pollinations AI to build a recipe using ONLY the restaurant's current inventory.
 */
exports.generateAIRecipe = async (req, res) => {
  try {
    const { menuItemName } = req.body;
    if (!menuItemName) return res.status(400).json({ message: 'Menu item name is required.' });

    // Fetch current inventory
    const inventory = await Inventory.find({ restaurantId: req.restaurantId }).select('_id name unit');
    if (!inventory.length) {
      return res.status(400).json({ message: 'No inventory items found. Please add inventory first.' });
    }

    const inventoryList = inventory.map(i => `- ${i.name} (${i.unit})`).join('\n');

    const prompt = `You are an expert chef and restaurant inventory manager.
I need a realistic recipe for 1 serving of: "${menuItemName}".

Here is the exact list of inventory items I have available, and their tracking units:
${inventoryList}

Your task:
1. Figure out which of my inventory items are used in "${menuItemName}".
2. Estimate a realistic quantity for 1 serving (using the exact unit provided for that item).
3. Do NOT invent new ingredients. ONLY use the names from the list above. If a key ingredient is missing, just skip it.
4. Output the result strictly as a JSON array of objects. Do not write any explanations, markdown, or other text.

Format required:
[{"name": "Exact Inventory Item Name", "quantityPerUnit": 0.2, "unit": "kg"}]
`;

    const body = JSON.stringify({
      model: 'openai',
      messages: [{ role: 'user', content: prompt }],
      seed: Date.now(), // randomize a bit
    });

    const reqAI = https.request({
      hostname: 'text.pollinations.ai',
      path: '/',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (resAI) => {
      let data = '';
      resAI.on('data', c => data += c);
      resAI.on('end', () => {
        try {
          const match = data.match(/\[[\s\S]*\]/);
          if (!match) return res.status(500).json({ message: 'AI returned invalid format.' });
          let items = JSON.parse(match[0]);
          
          // Map back to inventory IDs to ensure flawless linking
          items = items.map(aiItem => {
            const inv = inventory.find(i => String(i.name).toLowerCase() === String(aiItem.name).toLowerCase());
            if (inv) {
              return { inventoryId: inv._id, name: inv.name, quantityPerUnit: Number(aiItem.quantityPerUnit), unit: inv.unit };
            }
            return null;
          }).filter(Boolean);

          res.json({ ingredients: items });
        } catch (e) { 
          res.status(500).json({ message: 'Failed to parse AI response.', error: e.message }); 
        }
      });
    });
    
    reqAI.on('error', (err) => res.status(500).json({ message: 'AI request failed.', error: err.message }));
    reqAI.setTimeout(30000, () => { reqAI.destroy(); res.status(504).json({ message: 'AI request timed out.' }); });
    reqAI.write(body);
    reqAI.end();

  } catch (error) {
    res.status(500).json({ message: 'Failed to generate AI recipe.', error: error.message });
  }
};

