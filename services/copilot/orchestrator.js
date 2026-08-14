const Conversation = require('../../models/ConversationModel');
const { chat } = require('./llm');
const { definitions, execute } = require('./tools');

// Small local models can over-eagerly select a function when tools are offered
// for every message.  Give them tools only when the user is asking for a fact,
// calculation, or prediction about their own finances.  Follow-ups such as
// "explain that more" can then use the saved conversation naturally.
const needsFinanceTools = (question = '') => /\b(income|salary|expense|spend(?:ing)?|transaction|balance|budget|saving(?:s)?|save|category|categories|forecast|predict(?:ion)?|next month|health score|financial health|cash flow|recent purchases?|monthly summary|how much|how many|my (?:money|finances?|account|bills?))\b/i.test(question);

const runCopilot = async ({ userId, question, callMl }) => {
    const record = await Conversation.findOne({ userId }).lean();
    const history = (record?.messages || []).slice(-10).map(({ role, content }) => ({ role, content }));
    let messages = [...history, { role: 'user', content: question }];
    let result;
    const tools = needsFinanceTools(question) ? definitions : [];
    for (let step = 0; step < 4; step += 1) {
        result = await chat(messages, tools);
        if (!result.calls.length) break;
        messages.push({ role: 'assistant', content: result.text || '', tool_calls: result.raw.tool_calls });
        for (const call of result.calls) {
            const output = await execute(call.name, call.args, userId, callMl);
            messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: JSON.stringify(output) });
        }
    }
    const answer = result?.text || 'I could not complete that request right now.';
    await Conversation.findOneAndUpdate({ userId }, { $push: { messages: { $each: [{ role: 'user', content: question }, { role: 'assistant', content: answer }], $slice: -20 } } }, { upsert: true, new: true });
    return { answer, followUps: ['Show my monthly summary', 'What spending is forecast next month?', 'How can I improve my savings?'], provider: process.env.COPILOT_LLM_PROVIDER || 'ollama', isML: true };
};
module.exports = { runCopilot };
