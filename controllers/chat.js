const Income = require('../models/IncomeModel');
const Expense = require('../models/ExpenseModel');
const User = require('../models/userModel');
const { chatWithFinanceAssistant } = require('../services/ai');

exports.askFinanceChat = async (req, res) => {
    try {
        const userId = req.user.id;
        const { question } = req.body;

        if (!question) {
            return res.status(400).json({ message: 'question is required' });
        }

        const [incomes, expenses, user] = await Promise.all([
            Income.find({ userId }).sort({ date: -1 }).limit(100).lean(),
            Expense.find({ userId }).sort({ date: -1 }).limit(100).lean(),
            User.findById(userId).lean(),
        ]);

        // Helper to group by YYYY-MM
        const getMonthKey = (dateStr) => {
            if (!dateStr) return null;
            try {
                return new Date(dateStr).toISOString().slice(0, 7);
            } catch (e) {
                return null;
            }
        };

        const incomesByMonth = incomes.reduce((acc, item) => {
            const month = getMonthKey(item.date);
            if (month) {
                acc[month] = (acc[month] || 0) + Number(item.amount || 0);
            }
            return acc;
        }, {});

        const expensesByMonth = expenses.reduce((acc, item) => {
            const month = getMonthKey(item.date);
            if (month) {
                acc[month] = (acc[month] || 0) + Number(item.amount || 0);
            }
            return acc;
        }, {});

        const activeMonths = [...new Set([
            ...Object.keys(incomesByMonth),
            ...Object.keys(expensesByMonth)
        ])].sort().reverse();

        const latestMonth = activeMonths[0] || new Date().toISOString().slice(0, 7);

        const latestMonthlyIncome = incomesByMonth[latestMonth] || 0;
        const latestMonthlyExpense = expensesByMonth[latestMonth] || 0;

        const byCategory = expenses
            .filter((item) => getMonthKey(item.date) === latestMonth)
            .reduce((acc, item) => {
                const key = item.category || 'other';
                acc[key] = (acc[key] || 0) + Number(item.amount || 0);
                return acc;
            }, {});

        const context = {
            totalIncome: latestMonthlyIncome,
            totalExpense: latestMonthlyExpense,
            balance: latestMonthlyIncome - latestMonthlyExpense,
            topCategories: Object.entries(byCategory)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .map(([category, amount]) => ({ category, amount })),
            recentExpenses: expenses.map((e) => ({
                title: e.title,
                amount: e.amount,
                date: e.date,
                category: e.category,
            })),
            currency: user?.currency || 'USD',
        };

        const ai = await chatWithFinanceAssistant({ question, context, sessionId: userId });
        return res.status(200).json(ai);
    } catch (error) {
        console.error('askFinanceChat error:', error);
        return res.status(500).json({ message: 'Server Error' });
    }
};
