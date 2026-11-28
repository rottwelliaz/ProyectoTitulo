import { Router } from 'express';
import { forgotPassword, resetPassword } from '../controllers/passwordRecovery';
import { rateLimit } from '../middleware/security';
import { changePassword, getMe, login, updateBankingData, updateBookingSettings, updateMe, updateProfilePhoto } from '../controllers/auth';
import { authenticate } from '../middleware/auth';
import { loginIpLimit, loginAccountLimit, passwordChangeIpLimit, passwordChangeAccountLimit } from '../middleware/security';

const router = Router();

router.use((_, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.post('/login', loginIpLimit, loginAccountLimit, login);
const recoveryIp = (req: import('express').Request) => req.ip || req.socket.remoteAddress || 'unknown';
router.post('/forgot-password', rateLimit(20, 15 * 60_000, recoveryIp), rateLimit(3, 15 * 60_000, req => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : recoveryIp(req)), forgotPassword);
router.post('/reset-password', rateLimit(20, 15 * 60_000, recoveryIp), rateLimit(5, 15 * 60_000, req => typeof req.body?.token === 'string' ? req.body.token : recoveryIp(req)), resetPassword);
router.get('/me', authenticate, getMe);
router.put('/me', authenticate, updateMe);
router.put('/me/password', authenticate, passwordChangeIpLimit, passwordChangeAccountLimit, changePassword);
router.put('/me/photo', authenticate, updateProfilePhoto);
router.put('/me/banking', authenticate, updateBankingData);
router.put('/me/booking-settings', authenticate, updateBookingSettings);

export default router;
