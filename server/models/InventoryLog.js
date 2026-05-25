const mongoose = require('mongoose');

/**
 * InventoryLog — Audit trail for every inventory operation.
 * One document per action (commit / release / deduct).
 */
const inventoryLogSchema = new mongoose.Schema({
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
  orderId:      { type: mongoose.Schema.Types.ObjectId, ref: 'Order',      default: null },
  orderNumber:  { type: String, default: '' },

  // What happened
  action: {
    type: String,
    enum: ['commit', 'release', 'deduct', 'manual_adjust'],
    required: true,
  },

  // Detailed per-ingredient breakdown
  items: [{
    inventoryId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Inventory' },
    name:           { type: String, required: true },
    unit:           { type: String, default: '' },
    quantityBefore: { type: Number, required: true },
    quantityAfter:  { type: Number, required: true },
    delta:          { type: Number, required: true }, // positive = added, negative = deducted
    isLowStock:     { type: Boolean, default: false },
  }],

  // Any items that failed stock validation (deduct only)
  insufficientItems: [{
    name:      { type: String },
    available: { type: Number },
    required:  { type: Number },
  }],

  success:     { type: Boolean, default: true },
  note:        { type: String, default: '' },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

inventoryLogSchema.index({ restaurantId: 1, createdAt: -1 });
inventoryLogSchema.index({ orderId: 1 });
inventoryLogSchema.index({ action: 1 });

module.exports = mongoose.model('InventoryLog', inventoryLogSchema);
