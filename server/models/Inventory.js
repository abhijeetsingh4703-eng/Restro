const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  quantity: { type: Number, required: true, min: 0 },
  committedQuantity: { type: Number, default: 0, min: 0 }, // reserved for placed but unserved orders
  unit: { type: String, required: true }, // kg, litres, pieces
  lowStockThreshold: { type: Number, default: 10 },
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
  category: { type: String, default: 'general' },
  isLowStock: { type: Boolean, default: false },
}, { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } });

// Virtual: truly usable stock = total - reserved
inventorySchema.virtual('availableQuantity').get(function () {
  return Math.max(0, this.quantity - (this.committedQuantity || 0));
});

// isLowStock is based on AVAILABLE stock (total - committed)
inventorySchema.pre('save', async function () {
  const available = this.quantity - (this.committedQuantity || 0);
  this.isLowStock = available <= this.lowStockThreshold;
});

inventorySchema.index({ restaurantId: 1 });

module.exports = mongoose.model('Inventory', inventorySchema);
