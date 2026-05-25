const router = require('express').Router();
const ctrl = require('../controllers/restaurantController');
const auth = require('../middleware/auth');
const roleGuard = require('../middleware/roleGuard');
const tenantScope = require('../middleware/tenantScope');
const qrCtrl = require('../controllers/qrController');

// Public
router.get('/slug/:slug', ctrl.getBySlug);
router.get('/:id/public', ctrl.getPublicById);
// Public QR scan — no auth (customer facing)
router.get('/slug/:slug/table/:tableNumber/scan', ctrl.scanTableQr);

// Admin - Staff management
router.get('/staff', auth, roleGuard('admin'), tenantScope, ctrl.getStaff);
router.put('/staff/:id', auth, roleGuard('admin'), tenantScope, ctrl.updateStaff);
router.delete('/staff/:id', auth, roleGuard('admin'), tenantScope, ctrl.deleteStaff);

// Admin - Settings
router.get('/settings', auth, roleGuard('admin'), tenantScope, ctrl.getSettings);
router.put('/settings', auth, roleGuard('admin'), tenantScope, ctrl.updateSettings);

// Admin
router.put('/update', auth, roleGuard('admin'), tenantScope, ctrl.updateRestaurant);
router.get('/tables', auth, roleGuard('admin', 'waiter'), tenantScope, ctrl.getTables);
router.put('/tables/:tableId', auth, roleGuard('admin', 'waiter'), tenantScope, ctrl.updateTable);
router.get('/tables/:tableId/qr', auth, roleGuard('admin'), tenantScope, qrCtrl.generateTableQr);
router.put('/tables-positions', auth, roleGuard('admin'), tenantScope, ctrl.updateTablePositions);
router.get('/qr/analytics', auth, roleGuard('admin'), tenantScope, qrCtrl.getQrAnalytics);
router.get('/stats', auth, roleGuard('admin'), tenantScope, ctrl.getStats);

// Cuisine Starter Kits
router.get('/kits', ctrl.getAvailableKits); // public — used in onboarding before auth
router.post('/apply-kit', auth, roleGuard('admin'), tenantScope, ctrl.applyStarterKit);

module.exports = router;
