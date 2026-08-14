const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/userModel');

const googleClient = new OAuth2Client();

const CURRENCY_ALIASES = {
    '$': 'USD',
    'us dollar': 'USD',
    usd: 'USD',
    '₹': 'INR',
    inr: 'INR',
    rupee: 'INR',
    rs: 'INR',
    '€': 'EUR',
    eur: 'EUR',
};

const TIMEZONE_ALIASES = {
    utc: 'UTC',
    gmt: 'UTC',
    ist: 'Asia/Kolkata',
    india: 'Asia/Kolkata',
    kolkata: 'Asia/Kolkata',
    'india standard time': 'Asia/Kolkata',
};

const signToken = (user) =>
    jwt.sign({ sub: user._id.toString(), email: user.email }, process.env.JWT_SECRET || 'dev_secret_change_me', {
        expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    });

const publicUser = (user) => ({ id: user._id, name: user.name, email: user.email, currency: user.currency, timezone: user.timezone });

const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

const sendResetEmail = async ({ email, name, resetUrl }) => {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        console.info(`[password-reset] SMTP is not configured. Reset link for ${email}: ${resetUrl}`);
        return;
    }
    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: email,
        subject: 'Reset your Expense Tracker password',
        text: `Hi ${name}, reset your password using this link: ${resetUrl}\n\nThis link expires in 30 minutes.`,
    });
};

const isValidCurrency = (currencyCode) => {
    try {
        new Intl.NumberFormat('en-US', { style: 'currency', currency: currencyCode }).format(10);
        return true;
    } catch (error) {
        return false;
    }
};

const normalizeCurrency = (value) => {
    const raw = (value || '').toString().trim();
    if (!raw) return 'USD';
    const alias = CURRENCY_ALIASES[raw.toLowerCase()] || CURRENCY_ALIASES[raw];
    const normalized = (alias || raw).toUpperCase();
    return normalized;
};

const isValidTimezone = (timezone) => {
    try {
        Intl.DateTimeFormat(undefined, { timeZone: timezone });
        return true;
    } catch (error) {
        return false;
    }
};

const normalizeTimezone = (value) => {
    const raw = (value || '').toString().trim();
    if (!raw) return 'UTC';
    return TIMEZONE_ALIASES[raw.toLowerCase()] || raw;
};

exports.register = async (req, res) => {
    try {
        const { name, email, password, currency, timezone } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ message: 'name, email, password are required' });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const existing = await User.findOne({ email: normalizedEmail });
        if (existing) {
            return res.status(409).json({ message: 'Email already registered' });
        }

        const normalizedCurrency = normalizeCurrency(currency);
        if (!isValidCurrency(normalizedCurrency)) {
            return res.status(400).json({
                message: 'Invalid currency. Use ISO code like USD or INR (symbols like ₹ are also accepted).',
            });
        }

        const normalizedTimezone = normalizeTimezone(timezone);
        if (!isValidTimezone(normalizedTimezone)) {
            return res.status(400).json({
                message: 'Invalid timezone. Use UTC or IANA value like Asia/Kolkata.',
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const user = await User.create({
            name,
            email: normalizedEmail,
            passwordHash,
            currency: normalizedCurrency,
            timezone: normalizedTimezone,
        });

        const token = signToken(user);
        return res.status(201).json({
            message: 'User created',
            token,
            user: publicUser(user),
        });
    } catch (error) {
        console.error('Registration error:', error);
        return res.status(500).json({ message: 'Server Error', detail: error.message });
    }
};

exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'email and password are required' });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const match = user.passwordHash && await bcrypt.compare(password, user.passwordHash);
        if (!match) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const token = signToken(user);
        return res.status(200).json({
            message: 'Login successful',
            token,
            user: publicUser(user),
        });
    } catch (error) {
        return res.status(500).json({ message: 'Server Error' });
    }
};

exports.googleLogin = async (req, res) => {
    try {
        const { credential } = req.body;
        if (!credential || !process.env.GOOGLE_CLIENT_ID) return res.status(400).json({ message: 'Google sign-in is not configured.' });
        const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
        const profile = ticket.getPayload();
        if (!profile?.email || !profile.email_verified) return res.status(401).json({ message: 'Google could not verify this email address.' });
        const email = profile.email.toLowerCase();
        let user = await User.findOne({ email });
        if (!user) user = await User.create({ name: profile.name || email.split('@')[0], email, currency: 'USD', timezone: 'UTC' });
        return res.status(200).json({ message: 'Google sign-in successful', token: signToken(user), user: publicUser(user) });
    } catch (error) {
        console.error('Google login error:', error.message);
        return res.status(401).json({ message: 'Google sign-in failed. Please try again.' });
    }
};

exports.requestPasswordReset = async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        // Always use this response so callers cannot discover registered emails.
        const accepted = { message: 'If an account exists for that email, a reset link has been sent.' };
        if (!email) return res.status(200).json(accepted);
        const user = await User.findOne({ email });
        if (!user || !user.passwordHash) return res.status(200).json(accepted);
        const token = crypto.randomBytes(32).toString('hex');
        user.passwordResetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
        user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await user.save();
        await sendResetEmail({ email: user.email, name: user.name, resetUrl: `${appUrl()}/?resetToken=${token}` });
        return res.status(200).json(accepted);
    } catch (error) {
        console.error('Forgot password error:', error.message);
        return res.status(500).json({ message: 'Unable to request a password reset right now.' });
    }
};

exports.resetPassword = async (req, res) => {
    try {
        const { token, password } = req.body;
        if (!token || !password || password.length < 8) return res.status(400).json({ message: 'Use a reset token and a password of at least 8 characters.' });
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const user = await User.findOne({ passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() } });
        if (!user) return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
        user.passwordHash = await bcrypt.hash(password, 10);
        user.passwordResetTokenHash = null;
        user.passwordResetExpiresAt = null;
        await user.save();
        return res.status(200).json({ message: 'Password reset successful. You can now log in.' });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to reset password right now.' });
    }
};
