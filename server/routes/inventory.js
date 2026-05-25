const router = require('express').Router();
const ctrl = require('../controllers/inventoryController');
const auth = require('../middleware/auth');
const roleGuard = require('../middleware/roleGuard');
const tenantScope = require('../middleware/tenantScope');

// ── Named GET routes FIRST (must come before /:id wildcard) ──────────────────
router.get('/low-stock', auth, roleGuard('admin'), tenantScope, ctrl.getLowStock);
router.get('/summary',   auth, roleGuard('admin'), tenantScope, ctrl.getStockSummary);
router.get('/logs',      auth, roleGuard('admin'), tenantScope, ctrl.getLogs);

// ── Collection routes ─────────────────────────────────────────────────────────
router.get('/',  auth, roleGuard('admin'), tenantScope, ctrl.getInventory);
router.post('/', auth, roleGuard('admin'), tenantScope, ctrl.addItem);

// ── Hybrid Model (POST — no :id conflict) ─────────────────────────────────────
router.post('/bulk-commit',  ctrl.bulkCommitStock);   // reserve on order placed
router.post('/bulk-release', ctrl.bulkReleaseStock);  // unreserve on cancel/reject
router.post('/bulk-deduct',  ctrl.bulkDeductStock);   // permanent deduct on served
router.post('/bulk-reduce',  ctrl.bulkReduceStock);   // legacy

// ── Smart Features (POST — no :id conflict) ───────────────────────────────────
router.post('/auto-link', auth, roleGuard('admin'), tenantScope, ctrl.autoLinkMenu);
router.post('/seed',      auth, roleGuard('admin'), tenantScope, ctrl.seedInventory);
router.post('/ai-recipe', auth, roleGuard('admin'), tenantScope, ctrl.generateAIRecipe);

// ── Wildcard /:id routes LAST ─────────────────────────────────────────────────
router.delete('/clear-all', auth, roleGuard('admin'), tenantScope, ctrl.clearAllInventory);
router.get('/:id',          ctrl.getItem);
router.put('/:id',          auth, roleGuard('admin'), tenantScope, ctrl.updateItem);
router.delete('/:id',       auth, roleGuard('admin'), tenantScope, ctrl.deleteItem);
router.put('/:id/reduce',   ctrl.reduceStock);  // n8n / legacy

module.exports = router;
