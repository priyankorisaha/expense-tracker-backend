const Expense = require('../../models/ExpenseModel');
const Income = require('../../models/IncomeModel');

const money = (value) => Math.round(Number(value || 0) * 100) / 100;
const recent = async (userId, limit = 10) => Expense.find({ userId }).sort({ date: -1 }).limit(Math.min(limit, 50)).lean();

const buildContext = async (userId) => {
    const [incomes, expenses] = await Promise.all([
        Income.find({ userId }).sort({ date: -1 }).limit(100).lean(),
        Expense.find({ userId }).sort({ date: -1 }).limit(100).lean(),
    ]);
    const month = new Date().toISOString().slice(0, 7);
    const thisMonth = (rows) => rows.filter((row) => new Date(row.date).toISOString().slice(0, 7) === month);
    const currentIncome = thisMonth(incomes).reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const currentExpenses = thisMonth(expenses);
    const currentExpense = currentExpenses.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const categories = currentExpenses.reduce((all, row) => ({ ...all, [row.category || 'other']: (all[row.category || 'other'] || 0) + Number(row.amount || 0) }), {});
    return { totalIncome: money(currentIncome), totalExpense: money(currentExpense), balance: money(currentIncome - currentExpense),
        topCategories: Object.entries(categories).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([category, amount]) => ({ category, amount: money(amount) })),
        recentExpenses: expenses.map((row) => ({ title: row.title, description: row.description, amount: row.amount, date: row.date, category: row.category })),
        incomes: incomes.map((row) => ({ amount: row.amount, date: row.date, category: row.category })) };
};

const definitions = [
    { type: 'function', function: { name: 'get_monthly_summary', description: 'Get the user’s current-month income, expense, balance, and top categories.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'get_recent_transactions', description: 'Get the most recent expense transactions.', parameters: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } } } } },
    { type: 'function', function: { name: 'get_category_expenses', description: 'Get current-month category-wise expense totals.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'forecast_spending', description: 'Predict next-month total spending using the existing Python hybrid forecast model.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'get_financial_health', description: 'Get the financial health score from the existing Python ML model.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'get_savings_recommendation', description: 'Get the ML savings target based on current financial context.', parameters: { type: 'object', properties: {} } } },
];

const execute = async (name, args, userId, callMl) => {
    if (name === 'get_recent_transactions') return (await recent(userId, args.limit)).map((row) => ({ title: row.title, amount: money(row.amount), date: row.date, category: row.category }));
    const context = await buildContext(userId);
    if (name === 'get_monthly_summary') return { income: context.totalIncome, expenses: context.totalExpense, balance: context.balance, topCategories: context.topCategories };
    if (name === 'get_category_expenses') return context.topCategories;
    const response = await callMl('/chat-advice-v2', { question: `Use the ${name} tool. Return tool data only.`, session_id: String(userId), context });
    if (!response?.toolContext) throw new Error('The finance prediction service is unavailable.');
    if (name === 'forecast_spending') return response.toolContext.forecast;
    if (name === 'get_financial_health') return response.toolContext.health;
    if (name === 'get_savings_recommendation') return response.toolContext.savings;
    throw new Error(`Unknown copilot tool: ${name}`);
};

module.exports = { definitions, execute, buildContext };
