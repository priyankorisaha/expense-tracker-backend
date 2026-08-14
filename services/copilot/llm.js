const fetchJson = async (url, options) => {
    const response = await fetch(url, options);
    if (!response.ok) throw new Error(`LLM request failed (${response.status})`);
    return response.json();
};

const system = `You are a friendly, professional AI financial advisor inside an expense tracker. If finance tools are available, use them for user-specific finance facts or predictions and do not invent numbers. If no tools are available, answer the user's question conversationally using the preceding chat context. A request such as "elaborate", "explain that", or an unrelated casual question must be answered directly; do not claim you checked account data. Explain tool output plainly, mention uncertainty for forecasts, and do not provide regulated investment, tax, or legal advice.`;

const chat = async (messages, tools) => {
    const provider = (process.env.COPILOT_LLM_PROVIDER || 'ollama').toLowerCase();
    if (provider === 'openai') {
        const baseUrl = process.env.OPENAI_API_BASE_URL || 'https://api.openai.com/v1';
        const data = await fetchJson(`${baseUrl}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-4o-mini', messages: [{ role: 'system', content: system }, ...messages], tools, temperature: 0.2 }) });
        const message = data.choices[0].message;
        return { text: message.content, calls: (message.tool_calls || []).map((call) => ({ id: call.id, name: call.function.name, args: JSON.parse(call.function.arguments || '{}') })), raw: message };
    }
    if (provider === 'ollama') {
        const request = { model: process.env.OLLAMA_MODEL || 'llama3.2', messages: [{ role: 'system', content: system }, ...messages], stream: false };
        if (Array.isArray(tools) && tools.length > 0) request.tools = tools;
        const data = await fetchJson(`${process.env.OLLAMA_URL || 'http://127.0.0.1:11434'}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
        return { text: data.message.content, calls: (data.message.tool_calls || []).map((call, index) => ({ id: `ollama-${index}`, name: call.function.name, args: call.function.arguments || {} })), raw: data.message };
    }
    throw new Error('Set COPILOT_LLM_PROVIDER to openai or ollama.');
};

module.exports = { chat };
