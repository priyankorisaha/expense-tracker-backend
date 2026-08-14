const router = require('express').Router();
const { register, login, googleLogin, requestPasswordReset, resetPassword } = require('../controllers/auth');

router.post('/auth/register', register);
router.post('/auth/login', login);
router.post('/auth/google', googleLogin);
router.post('/auth/forgot-password', requestPasswordReset);
router.post('/auth/reset-password', resetPassword);

module.exports = router;
