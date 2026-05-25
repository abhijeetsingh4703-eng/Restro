const MenuItem = require('../models/MenuItem');
const Inventory = require('../models/Inventory');

// Get menu items (public - for customer)
exports.getMenuByRestaurant = async (req, res) => {
  try {
    const items = await MenuItem.find({
      restaurantId: req.params.restaurantId,
      isAvailable: true,
    }).sort({ category: 1, sortOrder: 1 });

    const grouped = {};
    items.forEach(item => {
      if (!grouped[item.category]) grouped[item.category] = [];
      grouped[item.category].push(item);
    });

    res.json({ items, grouped });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch menu.', error: error.message });
  }
};

// Get all menu items including unavailable (admin)
exports.getAllMenuItems = async (req, res) => {
  try {
    const items = await MenuItem.find({ restaurantId: req.restaurantId })
      .sort({ category: 1, sortOrder: 1 });
    res.json({ items });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch menu.', error: error.message });
  }
};

// Create menu item (admin)
exports.createMenuItem = async (req, res) => {
  try {
    const item = await MenuItem.create({
      ...req.body,
      restaurantId: req.restaurantId,
    });
    res.status(201).json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to create item.', error: error.message });
  }
};

// Update menu item (admin)
exports.updateMenuItem = async (req, res) => {
  try {
    const item = await MenuItem.findOneAndUpdate(
      { _id: req.params.id, restaurantId: req.restaurantId },
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    res.json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update item.', error: error.message });
  }
};

// Delete menu item (admin)
exports.deleteMenuItem = async (req, res) => {
  try {
    const item = await MenuItem.findOneAndDelete({
      _id: req.params.id,
      restaurantId: req.restaurantId,
    });
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    res.json({ message: 'Item deleted.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete item.', error: error.message });
  }
};

// Toggle availability (admin)
exports.toggleAvailability = async (req, res) => {
  try {
    const item = await MenuItem.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!item) return res.status(404).json({ message: 'Item not found.' });

    item.isAvailable = !item.isAvailable;
    await item.save();
    res.json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to toggle availability.', error: error.message });
  }
};

// Get single menu item with ingredients (for n8n integration)
exports.getMenuItemWithIngredients = async (req, res) => {
  try {
    const item = await MenuItem.findOne({
      _id: req.params.id,
      restaurantId: req.restaurantId
    }).populate('ingredients.inventoryId', 'name quantity unit lowStockThreshold isLowStock');

    if (!item) {
      return res.status(404).json({ message: 'Menu item not found.' });
    }

    res.json({ item });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get menu item.', error: error.message });
  }
};

// Get ingredients for multiple menu items (bulk)
// Also accepts restaurantId from body for n8n webhook calls (no auth)
exports.getBulkIngredients = async (req, res) => {
  try {
    const { menuItemIds, restaurantId: bodyRestaurantId } = req.body;
    const restaurantId = req.restaurantId || bodyRestaurantId;

    const query = { _id: { $in: menuItemIds } };
    if (restaurantId) query.restaurantId = restaurantId;

    const items = await MenuItem.find(query)
      .populate('ingredients.inventoryId', 'name quantity unit lowStockThreshold isLowStock');

    res.json({ items });
  } catch (error) {
    res.status(500).json({ message: 'Failed to get ingredients.', error: error.message });
  }
};

// ─── AI Recipe Parser ──────────────────────────────────────────────────────────

/**
 * POST /api/menu/:id/parse-recipe
 * Sends recipe text + restaurant's inventory list to AI.
 * Returns parsed ingredients with quantities matched to THIS restaurant's inventory.
 * Optionally saves the result if { save: true } is passed.
 */
exports.parseRecipe = async (req, res) => {
  try {
    const { recipeText, save = false } = req.body;

    if (!recipeText?.trim()) {
      return res.status(400).json({ message: 'recipeText is required.' });
    }

    // Fetch the menu item
    const menuItem = await MenuItem.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!menuItem) return res.status(404).json({ message: 'Menu item not found.' });

    // Fetch THIS restaurant's inventory so AI only maps to real stock items
    const Inventory = require('../models/Inventory');
    const inventoryItems = await Inventory.find({ restaurantId: req.restaurantId }, 'name unit category');

    if (!inventoryItems.length) {
      return res.status(400).json({ message: 'No inventory items found. Please seed your inventory first.' });
    }

    const inventoryList = inventoryItems.map(i => `${i.name} (${i.unit})`).join(', ');

    // Build AI prompt
    const prompt = `You are a restaurant inventory assistant. Parse the following recipe and extract the exact ingredients with quantities needed per 1 serving.

DISH NAME: ${menuItem.name}
RECIPE: ${recipeText}

This restaurant's AVAILABLE INVENTORY: ${inventoryList}

RULES:
- Only use ingredients that exist in the available inventory list above
- Convert all quantities to the unit shown in brackets for each ingredient
- Be realistic about restaurant serving sizes
- Return ONLY a valid JSON array, no explanation text

REQUIRED FORMAT:
[
  { "name": "exact inventory name", "quantityPerUnit": 0.25, "unit": "kg" },
  { "name": "exact inventory name", "quantityPerUnit": 2, "unit": "pieces" }
]`;

    // Call Pollinations AI using Node.js built-in https (no extra dep needed)
    const https = require('https');
    const aiResponse = await new Promise((resolve, reject) => {
      const body = JSON.stringify({
        model: 'openai',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      });
      const options = {
        hostname: 'text.pollinations.ai',
        path: '/openai',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      };
      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try { resolve(JSON.parse(data)); }
          catch { reject(new Error('Invalid JSON from AI')); }
        });
      });
      req.on('error', reject);
      req.setTimeout(60000, () => { req.destroy(); reject(new Error('AI request timed out after 60s — try again')); });
      req.write(body);
      req.end();
    });

    const rawText = aiResponse?.choices?.[0]?.message?.content || '';

    // Extract JSON from response
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return res.status(422).json({ message: 'AI could not parse the recipe. Try a more detailed recipe description.', rawText });
    }

    let parsedIngredients;
    try {
      parsedIngredients = JSON.parse(jsonMatch[0]);
    } catch {
      return res.status(422).json({ message: 'AI returned invalid JSON. Try rephrasing the recipe.', rawText });
    }

    // Map parsed ingredients to actual inventory IDs
    const normalize = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    const linkedIngredients = parsedIngredients.map(ing => {
      const ingNorm = normalize(ing.name);
      const match = inventoryItems.find(inv =>
        normalize(inv.name) === ingNorm ||
        normalize(inv.name).includes(ingNorm) ||
        ingNorm.includes(normalize(inv.name))
      );
      return {
        inventoryId: match?._id || null,
        name:            ing.name,
        quantityPerUnit: Number(ing.quantityPerUnit) || 0.1,
        unit:            ing.unit || match?.unit || 'kg',
        matched:         !!match,
      };
    }).filter(i => i.quantityPerUnit > 0);

    // Optionally persist to DB
    if (save) {
      menuItem.recipe = recipeText;
      menuItem.ingredients = linkedIngredients.map(({ inventoryId, name, quantityPerUnit, unit }) =>
        ({ inventoryId, name, quantityPerUnit, unit })
      );
      await menuItem.save();
    }

    res.json({
      dishName:       menuItem.name,
      ingredients:    linkedIngredients,
      savedToDb:      save,
      unmatchedCount: linkedIngredients.filter(i => !i.matched).length,
      message: save
        ? `Recipe parsed and saved — ${linkedIngredients.length} ingredients linked.`
        : `Recipe parsed — ${linkedIngredients.length} ingredients found. Call again with save:true to apply.`,
    });
  } catch (error) {
    console.error('[RecipeParser] Error:', error.message);
    res.status(500).json({ message: 'Failed to parse recipe.', error: error.message });
  }
};

// ── Auto-Fetch Image (Wikipedia API) ─────────────────────────────────────────

exports.autoFetchImage = async (req, res) => {
  try {
    const menuItem = await MenuItem.findOne({ _id: req.params.id, restaurantId: req.restaurantId });
    if (!menuItem) return res.status(404).json({ message: 'Menu item not found.' });

    const https = require('https');
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&pithumbsize=800&generator=search&gsrsearch=${encodeURIComponent(menuItem.name)}&gsrlimit=1`;
    
    const wikiResult = await new Promise((resolve, reject) => {
      https.get(searchUrl, { headers: { 'User-Agent': 'RestroApp/1.0' } }, (response) => {
        let d = '';
        response.on('data', c => d += c);
        response.on('end', () => {
          try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
        });
      }).on('error', reject);
    });

    const pages = wikiResult?.query?.pages;
    if (!pages) {
      return res.status(404).json({ message: 'Could not find a real photo for this dish online.' });
    }
    
    const pageId = Object.keys(pages)[0];
    const imageUrl = pages[pageId]?.thumbnail?.source;
    if (!imageUrl) {
      return res.status(404).json({ message: 'Could not find a real photo for this dish online.' });
    }

    menuItem.image = imageUrl;
    await menuItem.save();

    res.json({ message: 'Real photo successfully fetched and applied!', image: imageUrl });
  } catch (error) {
    console.error('[AutoFetchImage] Error:', error.message);
    res.status(500).json({ message: 'Failed to auto-fetch image.', error: error.message });
  }
};

// ── Stock Status & Auto-Disable ──────────────────────────────────────────────

exports.getStockStatus = async (req, res) => {
  try {
    const menuItems = await MenuItem.find({ restaurantId: req.restaurantId, isAvailable: true }).populate('ingredients.inventoryId');
    const outOfStockItems = [];

    for (const item of menuItems) {
      if (!item.ingredients || item.ingredients.length === 0) continue;

      let outOfStock = false;
      const missingIngredients = [];

      for (const ingredient of item.ingredients) {
        if (!ingredient.inventoryId) continue;
        const invItem = ingredient.inventoryId;
        const available = Math.max(0, invItem.quantity - (invItem.committedQuantity || 0));
        
        if (available < ingredient.quantityPerUnit) {
          outOfStock = true;
          missingIngredients.push({
            name: invItem.name,
            required: ingredient.quantityPerUnit,
            available: available,
            unit: invItem.unit
          });
        }
      }

      if (outOfStock) {
        outOfStockItems.push({
          _id: item._id,
          name: item.name,
          category: item.category,
          missingIngredients
        });
      }
    }

    res.json({ outOfStockItems });
  } catch (error) {
    console.error('[GetStockStatus] Error:', error.message);
    res.status(500).json({ message: 'Failed to calculate stock status.', error: error.message });
  }
};

exports.bulkDisableItems = async (req, res) => {
  try {
    const { itemIds } = req.body;
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ message: 'No items provided.' });
    }

    await MenuItem.updateMany(
      { _id: { $in: itemIds }, restaurantId: req.restaurantId },
      { $set: { isAvailable: false } }
    );

    res.json({ message: `Successfully disabled ${itemIds.length} items.` });
  } catch (error) {
    console.error('[BulkDisableItems] Error:', error.message);
    res.status(500).json({ message: 'Failed to disable items.', error: error.message });
  }
};

