const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/restro', { useNewUrlParser: true, useUnifiedTopology: true })
  .then(async () => {
    const Restaurant = require('../server/models/Restaurant');
    const docs = await Restaurant.find({});
    console.log('Restaurants:', docs.map(r => ({ slug: r.slug, template: r.activeTemplate })));
    process.exit(0);
  })
  .catch(err => {
    console.error('Connection error:', err);
    process.exit(1);
  });
