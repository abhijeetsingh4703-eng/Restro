/**
 * autoSeed.js
 * Runs after DB connects ONLY if the database is completely empty.
 * Seeds the bare minimum: one admin user + restaurant + tables.
 *
 * Credentials are read from .env:
 *   ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME, ADMIN_RESTAURANT_NAME
 * Fallbacks are provided so it always works even without .env overrides.
 */

const User       = require('../models/User');
const Restaurant = require('../models/Restaurant');
const Table      = require('../models/Table');

const autoSeed = async () => {
  try {
    const count = await User.countDocuments();
    if (count > 0) return; // Data already exists — do nothing

    // Read from .env, with safe defaults
    const ADMIN_NAME      = process.env.ADMIN_NAME      || 'Admin';
    const ADMIN_EMAIL     = process.env.ADMIN_EMAIL     || 'admin@restro.com';
    const ADMIN_PASSWORD  = process.env.ADMIN_PASSWORD  || 'admin123';
    const RESTAURANT_NAME = process.env.ADMIN_RESTAURANT_NAME || 'My Restaurant';
    const TABLE_COUNT     = 10;

    console.log('[AutoSeed] Empty database — creating default admin account...');

    const slug = RESTAURANT_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const restaurant = await Restaurant.create({
      name: RESTAURANT_NAME,
      slug,
      tableCount: TABLE_COUNT,
      isActive: true,
      isOpen: true,
      activeTemplate: 'premium-customer',
    });

    const user = await User.create({
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD, // pre-save hook hashes this
      role: 'admin',
      restaurantId: restaurant._id,
      isActive: true,
      onboardingStep: 6,
    });

    restaurant.owner = user._id;
    await restaurant.save();

    const PORT = process.env.PORT || 5000;
    const serverUrl = process.env.PUBLIC_SERVER_URL || `http://localhost:${PORT}`;
    for (let i = 1; i <= TABLE_COUNT; i++) {
      await Table.create({
        number: i,
        restaurantId: restaurant._id,
        name: `Table ${i}`,
        qrCode: `${serverUrl}/template-preview/${slug}?table=${i}`,
      });
    }

    console.log('[AutoSeed] ✅ Done. Your account has been restored.');
    console.log(`[AutoSeed]   Email:    ${ADMIN_EMAIL}`);
    console.log(`[AutoSeed]   Password: ${ADMIN_PASSWORD}`);
    console.log(`[AutoSeed]   Restaurant: ${RESTAURANT_NAME}`);
  } catch (err) {
    console.error('[AutoSeed] Failed:', err.message);
  }
};

module.exports = autoSeed;
