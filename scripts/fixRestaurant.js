const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

// Load DB connection (this will require mongoose internally)
const connectDB = require('../server/config/db');

(async () => {
  try {
    await connectDB(); // ensure DB is connected
    console.log('Connected to MongoDB');
    const Restaurant = require('../server/models/Restaurant');
    const slug = 'kitch';
    let restaurant = await Restaurant.findOne({ slug });
    if (restaurant) {
      console.log('Restaurant exists – updating fields');
      restaurant.activeTemplate = 'default'; // use older template that worked
      restaurant.isActive = true;
      restaurant.isOpen = true;
      await restaurant.save();
      console.log('Updated restaurant:', restaurant._id);
    } else {
      console.log('Creating new restaurant with slug kitch');
      const newRest = await Restaurant.create({
        name: 'Kitch',
        slug,
        activeTemplate: 'default',
        isActive: true,
        isOpen: true,
      });
      console.log('Created restaurant:', newRest._id);
    }
    process.exit(0);
  } catch (err) {
    console.error('Error:', err);
    process.exit(1);
  }
})();
