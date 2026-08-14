const mongoose = require('mongoose');

const ConversationSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    messages: [{ role: { type: String, enum: ['user', 'assistant'], required: true }, content: { type: String, maxlength: 4000, required: true }, createdAt: { type: Date, default: Date.now } }],
}, { timestamps: true });

module.exports = mongoose.model('Conversation', ConversationSchema);
