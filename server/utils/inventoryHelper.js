/**
 * inventoryHelper.js — backward-compat shim.
 * All logic has moved to services/inventoryService.js
 * This file is kept so existing require() calls don't break.
 */
module.exports = require('../services/inventoryService');
