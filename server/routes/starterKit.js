const router = require('express').Router();
const ctrl   = require('../controllers/starterKitController');
const auth   = require('../middleware/auth');
const roleGuard = require('../middleware/roleGuard');
const tenantScope = require('../middleware/tenantScope');

const guard = [auth, roleGuard('admin'), tenantScope];

router.get('/',               ctrl.listKits);               // public — list all kits
router.get('/status', ...guard, ctrl.getStatus);            // how much data this restaurant has
router.post('/:cuisineType', ...guard, ctrl.loadKit);       // load a kit

module.exports = router;
