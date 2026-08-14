const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxLength: 80,
        },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        passwordHash: {
            type: String,
            default: null,
        },
        currency: {
            type: String,
            default: 'USD',
            trim: true,
        },
        timezone: {
            type: String,
            default: 'UTC',
            trim: true,
        },
        passwordResetTokenHash: { type: String, default: null },
        passwordResetExpiresAt: { type: Date, default: null },
    },
    { timestamps: true }
);

module.exports = mongoose.model('User', UserSchema);
