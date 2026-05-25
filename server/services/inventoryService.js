/**
 * inventoryService.js — Production-grade inventory management service.
 *
 * Key improvements over the old inventoryHelper.js:
 *   1. Name-based ingredient resolution — survives DB resets/reseeds
 *   2. Stock validation BEFORE any writes — never goes negative silently
 *   3. bulkWrite + manual rollback for near-atomic operations
 *   4. Full audit trail via InventoryLog model
 *
 * Hybrid lifecycle:
 *   Order PLACED     → commitIngredients()   (committedQty ↑, quantity unchanged)
 *   Order CANCELLED  → releaseIngredients()  (committedQty ↓, quantity unchanged)
 *   Order SERVED     → deductIngredients()   (quantity ↓, committedQty ↓) [validated]
 */

const MenuItem    = require('../models/MenuItem');
const Inventory   = require('../models/Inventory');
const InventoryLog = require('../models/InventoryLog');
const { getIO }   = require('../socket/index');

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: Resolve ingredient names to current inventory IDs
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Safely convert units between recipe and inventory (e.g. grams to kg).
 */
const convertUnits = (qty, fromUnit, toUnit) => {
  if (!fromUnit || !toUnit) return qty;
  const from = String(fromUnit).toLowerCase().trim();
  const to = String(toUnit).toLowerCase().trim();
  if (from === to) return qty;

  // Weight conversions
  if ((from === 'g' || from === 'grams' || from === 'gram') && (to === 'kg' || to === 'kilograms' || to === 'kilogram')) return qty / 1000;
  if ((from === 'kg' || from === 'kilograms' || from === 'kilogram') && (to === 'g' || to === 'grams' || to === 'gram')) return qty * 1000;

  // Volume conversions
  if ((from === 'ml' || from === 'milliliters' || from === 'milliliter') && (to === 'l' || to === 'liters' || to === 'litre' || to === 'litres')) return qty / 1000;
  if ((from === 'l' || from === 'liters' || from === 'litre' || from === 'litres') && (to === 'ml' || to === 'milliliters' || to === 'milliliter')) return qty * 1000;

  return qty;
};

/**
 * Normalise a name for fuzzy comparison.
 */
const normaliseName = (str) =>
  String(str || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

/**
 * Given a list of ingredient entries (each has `name` + optionally `inventoryId`),
 * resolve each to the current Inventory document by:
 *   1. Trying the stored `inventoryId` first (fast path).
 *   2. If that's missing/stale, find by normalised name match (self-healing).
 *
 * Returns: Map<inventoryId_string, { inventoryDoc, quantityNeeded }>
 */
const resolveIngredients = async (restaurantId, orderItems) => {
  // 1. Fetch menu items with their ingredient recipes
  const menuItemIds = orderItems
    .map(i => i.menuItemId?._id?.toString() || i.menuItemId?.toString())
    .filter(Boolean);

  if (!menuItemIds.length) return new Map();

  const menuItems = await MenuItem.find({
    _id: { $in: menuItemIds },
    restaurantId,
  }).populate('ingredients.inventoryId', '_id name unit category');

  // 2. Build a reduction map: inventoryId → total quantity needed
  const reductionMap = new Map(); // inventoryId_str → { inventoryDoc, qty }

  // Also fetch all inventory for name-based fallback
  let allInventory = null; // lazy loaded

  for (const orderItem of orderItems) {
    const menuItemId = orderItem.menuItemId?._id?.toString() || orderItem.menuItemId?.toString();
    const menuItem   = menuItems.find(m => m._id.toString() === menuItemId);

    if (!menuItem || !menuItem.ingredients?.length) continue;

    for (const ing of menuItem.ingredients) {
      const qty = (ing.quantityPerUnit || 0) * (orderItem.quantity || 1);
      if (qty <= 0) continue;

      let inventoryDoc = null;

      // ── Fast path: use stored inventoryId ──────────────────────────────────
      if (ing.inventoryId && ing.inventoryId._id) {
        inventoryDoc = ing.inventoryId; // already populated
        // Double-check it belongs to this restaurant
        if (inventoryDoc.restaurantId && inventoryDoc.restaurantId.toString() !== restaurantId.toString()) {
          inventoryDoc = null; // stale cross-restaurant ref, fall through
        }
      }

      // ── Fallback: resolve by name ──────────────────────────────────────────
      if (!inventoryDoc && ing.name) {
        if (!allInventory) {
          allInventory = await Inventory.find({ restaurantId });
        }
        const ingNorm = normaliseName(ing.name);
        inventoryDoc  = allInventory.find(inv =>
          normaliseName(inv.name) === ingNorm ||
          normaliseName(inv.name).includes(ingNorm) ||
          ingNorm.includes(normaliseName(inv.name))
        ) || null;

        // Opportunistically heal the stored inventoryId for next time
        if (inventoryDoc) {
          ing.inventoryId = inventoryDoc._id;
          // Don't await — fire and forget to avoid slowing down the request
          menuItem.save().catch(() => {});
        }
      }

      if (!inventoryDoc) continue;

      const invId = inventoryDoc._id.toString();
      const normalizedQty = convertUnits(qty, ing.unit, inventoryDoc.unit);

      if (reductionMap.has(invId)) {
        reductionMap.get(invId).qty += normalizedQty;
      } else {
        reductionMap.set(invId, { inventoryDoc, qty: normalizedQty });
      }
    }
  }

  return reductionMap;
};

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: Stock validation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validate that each inventory item has enough AVAILABLE stock.
 * available = quantity - committedQuantity
 *
 * Returns: { valid: boolean, insufficient: [{ name, available, required }] }
 */
const validateStock = async (reductionMap) => {
  const insufficient = [];

  for (const [invId, { inventoryDoc, qty }] of reductionMap) {
    // Re-fetch for latest values (avoid stale reads)
    const fresh = await Inventory.findById(invId);
    if (!fresh) continue;

    const available = Math.max(0, fresh.quantity - (fresh.committedQuantity || 0));
    if (available < qty) {
      insufficient.push({
        inventoryId: invId,
        name:        fresh.name,
        available:   +available.toFixed(4),
        required:    +qty.toFixed(4),
        unit:        fresh.unit,
      });
    }
  }

  return {
    valid:        insufficient.length === 0,
    insufficient,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: Write audit log
// ─────────────────────────────────────────────────────────────────────────────

const writeLog = async ({ restaurantId, orderId, orderNumber, action, items, insufficientItems, success, note, performedBy }) => {
  try {
    await InventoryLog.create({
      restaurantId,
      orderId:    orderId    || null,
      orderNumber: orderNumber || '',
      action,
      items:      items      || [],
      insufficientItems: insufficientItems || [],
      success:    success    !== undefined ? success : true,
      note:       note       || '',
      performedBy: performedBy || null,
    });
  } catch (err) {
    // Never let logging failure break the main flow
    console.error('[InventoryLog] Failed to write log:', err.message);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: Auto-Disable Menu Items
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Checks the given inventory items. If any have dropped to 0 or below,
 * automatically disables any MenuItems that depend on them.
 */
const autoDisableMenuItems = async (restaurantId, affectedInventoryIds) => {
  try {
    if (!affectedInventoryIds || !affectedInventoryIds.length) return;

    // 1. Find which of these inventory items are now out of stock
    const outOfStockItems = await Inventory.find({
      _id: { $in: affectedInventoryIds },
      restaurantId,
      quantity: { $lte: 0 }
    });

    if (!outOfStockItems.length) return; // None are completely out of stock

    const outOfStockIds = outOfStockItems.map(i => i._id.toString());
    const outOfStockNames = outOfStockItems.map(i => i.name);

    // 2. Find ALL menu items that use these out-of-stock ingredients AND are currently available
    const affectedMenuItems = await MenuItem.find({
      restaurantId,
      isAvailable: true,
      'ingredients.inventoryId': { $in: outOfStockIds }
    });

    if (!affectedMenuItems.length) return; // No active menu items affected

    const affectedMenuIds = affectedMenuItems.map(m => m._id);
    const affectedMenuNames = affectedMenuItems.map(m => m.name);

    // 3. Auto-disable them
    await MenuItem.updateMany(
      { _id: { $in: affectedMenuIds } },
      { $set: { isAvailable: false } }
    );

    console.log(`[InventoryService] Auto-disabled ${affectedMenuIds.length} menu items because ${outOfStockNames.join(', ')} ran out of stock.`);

    // 4. Notify admin dashboard via Socket.IO
    try {
      const io = getIO();
      if (io) {
        io.to(restaurantId.toString()).emit('menu:auto-disabled', {
          inventoryItems: outOfStockNames,
          menuItems: affectedMenuNames,
          message: `${affectedMenuNames.length} menu item(s) auto-disabled because ${outOfStockNames.join(', ')} ran out of stock.`
        });
      }
    } catch (socketErr) {
      console.warn('[InventoryService] Failed to emit menu:auto-disabled socket event:', socketErr.message);
    }

  } catch (err) {
    console.error('[InventoryService] Error in autoDisableMenuItems:', err.message);
  }
};

/**
 * AUTO-ENABLE menu items when inventory is restocked (>0).
 * Finds any disabled menu items that depend on the given inventory IDs and enables them.
 */
const autoEnableMenuItems = async (restaurantId, affectedInventoryIds) => {
  try {
    if (!affectedInventoryIds || !affectedInventoryIds.length) return;

    // 1. Find which inventory items are now in stock (>0)
    const inStockItems = await Inventory.find({
      _id: { $in: affectedInventoryIds },
      restaurantId,
      quantity: { $gt: 0 },
    });
    if (!inStockItems.length) return;

    const inStockIds = inStockItems.map(i => i._id.toString());
    const inStockNames = inStockItems.map(i => i.name);

    // 2. Find menu items that use these ingredients and are currently unavailable
    const affectedMenuItems = await MenuItem.find({
      restaurantId,
      isAvailable: false,
      'ingredients.inventoryId': { $in: inStockIds },
    });
    if (!affectedMenuItems.length) return;

    const affectedMenuIds = affectedMenuItems.map(m => m._id);
    const affectedMenuNames = affectedMenuItems.map(m => m.name);

    // 3. Auto-enable them
    await MenuItem.updateMany({ _id: { $in: affectedMenuIds } }, { $set: { isAvailable: true } });

    console.log(`[InventoryService] Auto-enabled ${affectedMenuIds.length} menu items because ${inStockNames.join(', ')} restocked.`);

    // 4. Notify admins via Socket.IO
    try {
      const io = getIO();
      if (io) {
        io.to(restaurantId.toString()).emit('menu:auto-enabled', {
          inventoryItems: inStockNames,
          menuItems: affectedMenuNames,
          message: `${affectedMenuNames.length} menu item(s) auto-enabled because ${inStockNames.join(', ')} restocked.`,
        });
      }
    } catch (socketErr) {
      console.warn('[InventoryService] Failed to emit menu:auto-enabled socket event:', socketErr.message);
    }
  } catch (err) {
    console.error('[InventoryService] Error in autoEnableMenuItems:', err.message);
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * COMMIT — Reserve stock when order is placed.
 * Increases committedQuantity (does NOT touch actual quantity).
 * Non-blocking warning if stock is low — does NOT reject the order.
 */
const commitIngredients = async (restaurantId, orderItems, { orderId, orderNumber, performedBy } = {}) => {
  try {
    const reductionMap = await resolveIngredients(restaurantId, orderItems);
    if (!reductionMap.size) {
      console.warn(`[InventoryService] No ingredients resolved for commit (order ${orderNumber || '?'}). Run Auto-Link.`);
      return { success: true, results: [], warnings: [] };
    }

    // Soft validation — warn but don't block
    const { insufficient } = await validateStock(reductionMap);
    if (insufficient.length) {
      console.warn(`[InventoryService] LOW STOCK WARNING for order ${orderNumber}:`,
        insufficient.map(i => `${i.name} needs ${i.required}${i.unit} but only ${i.available}${i.unit} available`).join('; ')
      );
    }

    // bulkWrite: increment committedQuantity atomically per item
    const bulkOps = [];
    for (const [invId, { qty }] of reductionMap) {
      bulkOps.push({
        updateOne: {
          filter: { _id: invId, restaurantId },
          update: { $inc: { committedQuantity: qty } },
        },
      });
    }
    await Inventory.bulkWrite(bulkOps, { ordered: false });

    // Parallelized fetch, pre-save hook refresh (for isLowStock), and logging list assembly
    const logItems = [];
    await Promise.all(
      Array.from(reductionMap.entries()).map(async ([invId, { qty }]) => {
        const doc = await Inventory.findById(invId);
        if (doc) {
          await doc.save();
          logItems.push({
            inventoryId:    doc._id,
            name:           doc.name,
            unit:           doc.unit,
            quantityBefore: doc.quantity,
            quantityAfter:  doc.quantity, // commit doesn't change quantity, only committedQuantity
            delta:          qty,
            isLowStock:     doc.isLowStock,
          });
        }
      })
    );

    await writeLog({ restaurantId, orderId, orderNumber, action: 'commit', items: logItems, success: true, performedBy });

    console.log(`[InventoryService] Committed ${logItems.length} ingredients for order ${orderNumber || '?'}`);
    return { success: true, results: logItems, warnings: insufficient };
  } catch (err) {
    console.error('[InventoryService] commitIngredients error:', err.message);
    return { success: false, results: [], error: err.message };
  }
};

/**
 * RELEASE — Unreserve stock when order is cancelled or rejected.
 * Decreases committedQuantity (does NOT touch actual quantity).
 */
const releaseIngredients = async (restaurantId, orderItems, { orderId, orderNumber, performedBy } = {}) => {
  try {
    const reductionMap = await resolveIngredients(restaurantId, orderItems);
    if (!reductionMap.size) return { success: true, results: [] };

    const bulkOps = [];
    for (const [invId, { qty }] of reductionMap) {
      bulkOps.push({
        updateOne: {
          filter: { _id: invId, restaurantId },
          // Use $inc with negative but floor at 0 via a conditional update
          update: [
            {
              $set: {
                committedQuantity: {
                  $max: [0, { $subtract: ['$committedQuantity', qty] }],
                },
              },
            },
          ],
        },
      });
    }
    await Inventory.bulkWrite(bulkOps, { ordered: false });

    // Parallelized fetch, pre-save hook refresh (for isLowStock), and logging list assembly
    const logItems = [];
    await Promise.all(
      Array.from(reductionMap.entries()).map(async ([invId, { qty }]) => {
        const doc = await Inventory.findById(invId);
        if (doc) {
          await doc.save();
          logItems.push({
            inventoryId:    doc._id,
            name:           doc.name,
            unit:           doc.unit,
            quantityBefore: doc.quantity,
            quantityAfter:  doc.quantity,
            delta:          -qty,
            isLowStock:     doc.isLowStock,
          });
        }
      })
    );

    await writeLog({ restaurantId, orderId, orderNumber, action: 'release', items: logItems, success: true, performedBy });

    console.log(`[InventoryService] Released ${logItems.length} ingredients for order ${orderNumber || '?'}`);
    return { success: true, results: logItems };
  } catch (err) {
    console.error('[InventoryService] releaseIngredients error:', err.message);
    return { success: false, results: [], error: err.message };
  }
};

/**
 * DEDUCT — Permanently consume stock when order is served.
 * VALIDATES first — returns error if stock is insufficient.
 * Decreases BOTH quantity AND committedQuantity.
 */
const deductIngredients = async (restaurantId, orderItems, { orderId, orderNumber, performedBy } = {}) => {
  try {
    const reductionMap = await resolveIngredients(restaurantId, orderItems);
    if (!reductionMap.size) {
      console.warn(`[InventoryService] No ingredients resolved for deduct (order ${orderNumber || '?'}). Run Auto-Link.`);
      return { success: true, results: [], warnings: ['No ingredients linked — run Auto-Link in inventory settings.'] };
    }

    // ── HARD STOCK VALIDATION ──────────────────────────────────────────────
    const { valid, insufficient } = await validateStock(reductionMap);
    if (!valid) {
      await writeLog({
        restaurantId, orderId, orderNumber,
        action: 'deduct',
        items: [],
        insufficientItems: insufficient,
        success: false,
        note: 'Deduction blocked — insufficient stock',
        performedBy,
      });
      return {
        success: false,
        insufficientStock: true,
        insufficient,
        message: `Insufficient stock: ${insufficient.map(i => `${i.name} (needs ${i.required}, has ${i.available})`).join(', ')}`,
      };
    }

    // ── Capture state BEFORE writes (for audit log) ────────────────────────
    const beforeState = new Map();
    await Promise.all(
      Array.from(reductionMap.keys()).map(async (invId) => {
        const doc = await Inventory.findById(invId);
        if (doc) beforeState.set(invId, doc.quantity);
      })
    );

    // ── bulkWrite: decrement both quantity and committedQuantity ───────────
    const bulkOps = [];
    for (const [invId, { qty }] of reductionMap) {
      bulkOps.push({
        updateOne: {
          filter: { _id: invId, restaurantId },
          update: [
            {
              $set: {
                quantity: { $max: [0, { $subtract: ['$quantity', qty] }] },
                committedQuantity: { $max: [0, { $subtract: ['$committedQuantity', qty] }] },
              },
            },
          ],
        },
      });
    }

    let bulkResult;
    try {
      bulkResult = await Inventory.bulkWrite(bulkOps, { ordered: true });
    } catch (bulkErr) {
      // Manual rollback: restore previous quantities
      console.error('[InventoryService] bulkWrite failed, rolling back:', bulkErr.message);
      const rollbackOps = [];
      for (const [invId, { qty }] of reductionMap) {
        rollbackOps.push({
          updateOne: {
            filter: { _id: invId, restaurantId },
            update: [
              {
                $set: {
                  quantity: { $add: ['$quantity', qty] },
                  committedQuantity: { $add: ['$committedQuantity', qty] },
                },
              },
            ],
          },
        });
      }
      await Inventory.bulkWrite(rollbackOps, { ordered: false }).catch(e =>
        console.error('[InventoryService] Rollback also failed:', e.message)
      );
      throw bulkErr;
    }

    // ── Build log items & update isLowStock ────────────────────────────────
    const logItems = [];
    const lowStockItems = [];

    await Promise.all(
      Array.from(reductionMap.entries()).map(async ([invId, { qty }]) => {
        const fresh = await Inventory.findById(invId);
        if (fresh) {
          // Recalculate isLowStock and save it
          const available = Math.max(0, fresh.quantity - (fresh.committedQuantity || 0));
          fresh.isLowStock = available <= fresh.lowStockThreshold;
          await fresh.save();

          const qtyBefore = beforeState.get(invId) || 0;
          logItems.push({
            inventoryId:    fresh._id,
            name:           fresh.name,
            unit:           fresh.unit,
            quantityBefore: qtyBefore,
            quantityAfter:  fresh.quantity,
            delta:          -qty,
            isLowStock:     fresh.isLowStock,
          });

          if (fresh.isLowStock) lowStockItems.push(fresh);
        }
      })
    );

    await writeLog({ restaurantId, orderId, orderNumber, action: 'deduct', items: logItems, success: true, performedBy });

    console.log(
      `[InventoryService] Deducted for order ${orderNumber || '?'}: ` +
      logItems.map(r => `${r.name}: ${r.quantityBefore}→${r.quantityAfter} ${r.unit}`).join(', ')
    );

    // Trigger auto-disable check on all affected inventory items
    const affectedIds = Array.from(reductionMap.keys());
    await autoDisableMenuItems(restaurantId, affectedIds);

    return { success: true, results: logItems, lowStockItems };
  } catch (err) {
    console.error('[InventoryService] deductIngredients error:', err.message);
    return { success: false, results: [], error: err.message };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// NAMED EXPORT (same API as old inventoryHelper.js for backward compat)
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  commitIngredients,
  releaseIngredients,
  deductIngredients,
  resolveIngredients, // exported for testing
  validateStock,      // exported for testing
  autoDisableMenuItems,
  autoEnableMenuItems,
};
