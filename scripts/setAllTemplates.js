const mongoose = require('mongoose');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const Restaurant = require('../models/Restaurant');

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
    const res = await Restaurant.updateMany({}, { $set: { activeTemplate: 'premium-customer' } });
    console.log('Updated restaurants:', res.nModified);
    process.exit(0);
  } catch (e) {
    console.error('Error:', e);
    process.exit(1);
  }
})();
