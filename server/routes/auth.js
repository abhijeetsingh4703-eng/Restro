const router = require('express').Router();
const {
  registerUser, registerAdmin, login, getMe, createStaff,
  setupRestaurant, saveMenu, saveBranding, selectTemplate, completeOnboarding
} = require('../controllers/authController');
const auth = require('../middleware/auth');
const roleGuard = require('../middleware/roleGuard');

// Auth
router.post('/register', registerUser);
router.post('/register-legacy', registerAdmin);
router.post('/login', login);
router.get('/me', auth, getMe);

// Onboarding steps (all require auth)
router.post('/onboarding/restaurant', auth, setupRestaurant);
router.post('/onboarding/menu', auth, saveMenu);
router.post('/onboarding/branding', auth, saveBranding);
router.post('/onboarding/template', auth, selectTemplate);
router.post('/onboarding/complete', auth, completeOnboarding);

// Staff
router.post('/staff', auth, roleGuard('admin'), createStaff);
router.post('/register-staff', auth, roleGuard('admin'), createStaff);

// Dev-only: reset password by email (remove in production)
if (process.env.NODE_ENV !== 'production') {
  const bcrypt = require('bcryptjs');
  const User = require('../models/User');
  router.post('/dev/reset-password', async (req, res) => {
    try {
      const { email, newPassword } = req.body;
      const hash = await bcrypt.hash(newPassword || 'admin123', 10);
      const user = await User.findOneAndUpdate({ email }, { password: hash }, { new: true });
      if (!user) return res.status(404).json({ message: 'User not found' });
      res.json({ message: `Password for ${email} reset to: ${newPassword || 'admin123'}` });
    } catch (e) {
      res.status(500).json({ message: e.message });
    }
  });
}

module.exports = router;
