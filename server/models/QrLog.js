const mongoose = require('mongoose');

const qrLogSchema = new mongoose.Schema({
  tableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Table', required: true },
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
  shortCode: { type: String, required: true },
  ipAddress: { type: String },
  userAgent: { type: String },
}, { timestamps: true });

qrLogSchema.index({ restaurantId: 1, createdAt: -1 });
qrLogSchema.index({ tableId: 1 });

module.exports = mongoose.model('QrLog', qrLogSchema);
