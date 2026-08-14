const Income = require('../models/IncomeModel');
const Expense = require('../models/ExpenseModel');
const User = require('../models/userModel');
const { generateBudgetAdvice } = require('../services/ai');

exports.getBudgetCopilot = async (req, res) => {
    try {
        const userId = req.user.id;

        const [incomes, expenses, user] = await Promise.all([
            Income.find({ userId }).lean(),
            Expense.find({ userId }).lean(),
            User.findById(userId).lean(),
        ]);

        if (!user) {
            console.warn('getBudgetCopilot warning: user not found for id', userId);
        }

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

        let monthlyIncome = incomesByMonth[latestMonth] || 0;
        const monthlyExpense = expensesByMonth[latestMonth] || 0;

        // If the chosen latest month has no income records but there are incomes
        // in other months, fall back to the most recent income month so the
        // safe-to-spend forecast is not incorrectly zero.
        if (!monthlyIncome) {
            const incomeMonths = Object.keys(incomesByMonth).sort().reverse();
            if (incomeMonths.length > 0) {
                monthlyIncome = incomesByMonth[incomeMonths[0]] || 0;
            }
        }

        const categoryMap = expenses
            .filter((item) => getMonthKey(item.date) === latestMonth)
            .reduce((acc, item) => {
                const key = item.category || 'other';
                acc[key] = (acc[key] || 0) + Number(item.amount || 0);
                return acc;
            }, {});

        const topCategories = Object.entries(categoryMap)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([category, amount]) => ({ category, amount }));

        const aiAdvice = await generateBudgetAdvice({
            monthlyIncome,
            topCategories,
            currency: user?.currency || 'USD',
            incomes,
            expenses,
        });

        // Allow negative fallbackSafeToSpend so UI can show projected deficit when expenses exceed income
        const fallbackSafeToSpend = Math.round(monthlyIncome - monthlyExpense);

        // Debug: log key values to help diagnose why safeToSpend may be zero in the UI
        try {
            console.debug('[getBudgetCopilot] userId=%s latestMonth=%s monthlyIncome=%d monthlyExpense=%d fallbackSafeToSpend=%d aiSafeToSpend=%s isML=%s',
                userId, latestMonth, monthlyIncome, monthlyExpense, fallbackSafeToSpend,
                aiAdvice && typeof aiAdvice.safeToSpend !== 'undefined' ? String(aiAdvice.safeToSpend) : 'undefined',
                aiAdvice && typeof aiAdvice.isML !== 'undefined' ? String(aiAdvice.isML) : 'unknown'
            );
        } catch (e) {
            // ignore logging errors
        }

        return res.status(200).json({
            monthlyIncome,
            monthlyExpense,
            currency: user?.currency || 'USD',
            healthScore: aiAdvice?.healthScore ?? Math.max(0, Math.min(100, Math.round((fallbackSafeToSpend / (monthlyIncome || 1)) * 100))),
            safeToSpend: aiAdvice?.safeToSpend ?? fallbackSafeToSpend,
            categoryBudgets:
                aiAdvice?.categoryBudgets ??
                topCategories.map((row) => ({
                    category: row.category,
                    suggestedLimit: Math.round(row.amount * 0.9),
                })),
            recommendations:
                aiAdvice?.recommendations ?? [
                    'Reduce top spending category by 10% this month.',
                    'Set a weekly cap for discretionary spending.',
                ],
            message: aiAdvice?.message || 'Here is what your budget looks like and next steps to stay on track.',
            followUps: aiAdvice?.followUps || ['How can I save 10% more this month?', 'Help me plan for an emergency fund', 'Should I lower subscription expenses?'],
            isML: Boolean(aiAdvice?.isML),
            mlError: aiAdvice?.mlError || null,
        });
    } catch (error) {
        console.error('getBudgetCopilot error:', error);
        return res.status(500).json({ message: 'Server Error', detail: error.message });
    }
};
