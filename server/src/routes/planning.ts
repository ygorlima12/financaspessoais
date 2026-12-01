import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { HttpError, monthRange, onlySent, parse, requireAuth, zCents, zIdParam } from '../lib/http.js';
import {
  accountsWithBalance, getSettings, goalsWithProgress, investmentsWithBalance,
  monthlyFlow, netWorthHistory, reserveSummary,
} from '../lib/finance.js';
import { billsForMonth, billsAnalysis } from '../lib/bills.js';
import { unreservedByCard } from '../lib/reserve.js';
import { divisionsMonth } from '../lib/divisions.js';
import { cardsSummary } from '../lib/cards.js';
import { dreamsOverview, weekStart } from '../lib/dreams.js';

const goalBody = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z.string().trim().min(1).max(8).default('🎯'),
  targetCents: z.coerce.number().int().positive(),
  savedCents: zCents.default(0),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  achieved: z.boolean().optional(),
});

export default async function planningRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // ---------- Metas ----------
  app.get('/api/goals', async (req) => goalsWithProgress(req.userId, req.entityId));

  app.post('/api/goals', async (req) => {
    const b = parse(goalBody, req.body);
    const [g] = await sql`
      insert into goals (user_id, entity_id, name, icon, target_cents, saved_cents, deadline)
      values (${req.userId}, ${req.entityId}, ${b.name}, ${b.icon}, ${b.targetCents}, ${b.savedCents}, ${b.deadline ?? null})
      returning *`;
    return g;
  });

  app.patch('/api/goals/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const fields: Record<string, unknown> = onlySent(parse(goalBody.partial(), req.body), req.body);
    if (req.body && typeof req.body === 'object' && 'deadline' in req.body) fields.deadline = (req.body as any).deadline || null;
    if (!Object.keys(fields).length) throw new HttpError(400, 'Nada para atualizar.');
    const [g] = await sql`update goals set ${sql(fields)} where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId} returning *`;
    if (!g) throw new HttpError(404, 'Meta não encontrada.');
    return g;
  });

  app.delete('/api/goals/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await sql`delete from goals where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId}`;
    return { ok: true };
  });

  // ---------- Reserva de emergência ----------
  app.get('/api/reserve', async (req) => reserveSummary(req.userId, req.entityId));

  // ---------- Configurações ----------
  app.get('/api/settings', async (req) => getSettings(req.userId, req.entityId));

  app.put('/api/settings', async (req) => {
    const b = parse(
      z.object({
        reserveMonths: z.coerce.number().int().min(1).max(36).optional(),
        reserveMonthlyCostCents: z.coerce.number().int().positive().nullish(),
        reserveCostSource: z.enum(['contas', 'media', 'manual']).optional(),
        autoConfirmCaptures: z.boolean().optional(),
      }),
      req.body,
    );
    await getSettings(req.userId, req.entityId);
    const fields: Record<string, unknown> = { updatedAt: new Date() };
    if (b.reserveMonths !== undefined) fields.reserveMonths = b.reserveMonths;
    if (b.reserveMonthlyCostCents !== undefined) fields.reserveMonthlyCostCents = b.reserveMonthlyCostCents ?? null;
    if (b.reserveCostSource !== undefined) fields.reserveCostSource = b.reserveCostSource;
    if (b.autoConfirmCaptures !== undefined) fields.autoConfirmCaptures = b.autoConfirmCaptures;
    const [s] = await sql`update entity_settings set ${sql(fields)} where entity_id = ${req.entityId} returning *`;
    return s;
  });

  // ---------- Painel ----------
  app.get('/api/dashboard', async (req) => {
    const uid = req.userId;
    const eid = req.entityId;
    const { start, end, month } = monthRange();
    const [accounts, investments, history, flow, reserve, goals, byCategory, pending, budgets, bills, billsInfo, unreserved, divisions, cardsAll, cardSpend] = await Promise.all([
      accountsWithBalance(uid, eid, true),
      investmentsWithBalance(uid, eid, true),
      netWorthHistory(uid, eid, 12),
      monthlyFlow(uid, eid, 6),
      reserveSummary(uid, eid),
      goalsWithProgress(uid, eid),
      sql`
        select c.id, c.name, c.icon, c.color, sum(t.amount_cents) as total_cents
        from transactions t join categories c on c.id = t.category_id
        where t.user_id = ${uid} and t.entity_id = ${eid} and t.kind in ('despesa', 'transferencia') and t.occurred_at >= ${start}::date and t.occurred_at < ${end}::date
        group by c.id order by total_cents desc`,
      sql`select count(*)::int as count from captures where user_id = ${uid} and entity_id = ${eid} and status = 'pendente'`,
      sql`
        select c.id, c.name, c.icon, c.color, c.monthly_budget_cents,
          coalesce(sum(t.amount_cents), 0) as spent_cents
        from categories c
        left join transactions t on t.category_id = c.id and t.kind in ('despesa', 'transferencia')
          and t.occurred_at >= ${start}::date and t.occurred_at < ${end}::date
        where c.user_id = ${uid} and c.entity_id = ${eid} and c.monthly_budget_cents is not null and not c.archived
        group by c.id order by coalesce(sum(t.amount_cents), 0)::float / c.monthly_budget_cents desc`,
      billsForMonth(uid, eid, month),
      billsAnalysis(uid, eid, month),
      unreservedByCard(uid, eid),
      divisionsMonth(uid, eid, month),
      cardsSummary(uid, eid),
      sql`
        select
          coalesce(sum(case when t.kind = 'despesa' then t.amount_cents when t.kind = 'receita' then -t.amount_cents end)
            filter (where t.occurred_at >= ${start}::date and t.occurred_at < ${end}::date), 0) as cur,
          coalesce(sum(case when t.kind = 'despesa' then t.amount_cents when t.kind = 'receita' then -t.amount_cents end)
            filter (where t.occurred_at >= (${start}::date - interval '1 month') and t.occurred_at < ${start}::date), 0) as prev
        from transactions t join accounts a on a.id = t.account_id
        where t.user_id = ${uid} and t.entity_id = ${eid} and a.type = 'cartao' and t.kind in ('despesa', 'receita')`,
    ]);
    const [dreamsOv, reviewRow] = await Promise.all([
      dreamsOverview(uid, eid),
      sql`select 1 from dream_reviews where entity_id = ${eid} and week_start = ${weekStart()}`,
    ]);
    const activeDreams = dreamsOv.dreams.filter((d) => !['realizado', 'pausado'].includes(d.status));
    const nextActions = activeDreams.filter((d) => d.nextAction).map((d) => ({ dreamId: d.id, dreamName: d.name, icon: d.icon, ...d.nextAction }))
      .sort((a: any, b: any) => (b.late ? 1 : 0) - (a.late ? 1 : 0) || String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999'))).slice(0, 3);
    const cardOwed = cardsAll.reduce((s, c) => s + Math.max(0, c.owedCents), 0);
    const cardDue = cardsAll.reduce((s, c) => {
      const inv = c.lastInvoice;
      return s + (inv && inv.dueDate.slice(0, 7) === month && inv.status !== 'paga' ? inv.remainingCents : 0);
    }, 0);
    const cardSpentCur = Number(cardSpend[0].cur);
    const cardSpentPrev = Number(cardSpend[0].prev);
    const [uncategorized] = await sql`
      select coalesce(sum(amount_cents), 0) as total from transactions
      where user_id = ${uid} and entity_id = ${eid} and kind = 'despesa' and category_id is null
        and occurred_at >= ${start}::date and occurred_at < ${end}::date`;

    const slim = (b: any) => ({ id: b.id, name: b.name, amountCents: b.amountCents, dueDate: b.dueDate, icon: b.categoryIcon, status: b.status, daysLeft: b.daysLeft });
    // "Em contas" = só contas bancárias/carteira; o cartão entra à parte como dívida (saldo negativo = fatura devida)
    const accountsTotal = accounts.filter((a) => a.type !== 'cartao').reduce((s, a) => s + a.balanceCents, 0);
    const cardsTotal = accounts.filter((a) => a.type === 'cartao').reduce((s, a) => s + a.balanceCents, 0);
    const investmentsTotal = investments.reduce((s, i) => s + i.balanceCents, 0);
    const current = flow[flow.length - 1] ?? { incomeCents: 0, expenseCents: 0, investedCents: 0 };
    const prevNetWorth = history.length > 1 ? history[history.length - 2].netWorthCents : 0;
    const netWorth = accountsTotal + cardsTotal + investmentsTotal;
    const categories = [...byCategory] as any[];
    if (uncategorized.total > 0) categories.push({ id: null, name: 'Sem categoria', icon: '❔', color: '#636366', totalCents: uncategorized.total });

    return {
      month,
      netWorthCents: netWorth,
      netWorthChangeCents: netWorth - prevNetWorth,
      accountsTotalCents: accountsTotal,
      cardsTotalCents: cardsTotal,
      investmentsTotalCents: investmentsTotal,
      incomeCents: current.incomeCents,
      expenseCents: current.expenseCents,
      investedThisMonthCents: current.investedCents,
      savingsRate: current.incomeCents > 0 ? (current.incomeCents - current.expenseCents) / current.incomeCents : null,
      accounts: accounts.filter((a) => !a.archived),
      history,
      flow,
      reserve,
      goals: goals.filter((g) => !g.achieved).slice(0, 4),
      expensesByCategory: categories,
      budgets,
      pendingCaptures: pending[0].count,
      dreams: {
        active: activeDreams.length,
        targetCents: dreamsOv.totals.targetCents,
        currentCents: dreamsOv.totals.currentCents,
        monthlyNeededCents: dreamsOv.totals.monthlyNeededCents,
        actionsOpen: dreamsOv.totals.actionsOpen,
        actionsLate: dreamsOv.totals.actionsLate,
        nextActions,
        reviewDue: activeDreams.length > 0 && reviewRow.length === 0 && [0, 6].includes(new Date().getDay()),
        top: activeDreams.slice(0, 3).map((d) => ({ id: d.id, name: d.name, icon: d.icon, progress: d.progress, currentCents: d.currentCents, targetCents: d.targetCents })),
      },
      cards: {
        count: cardsAll.length,
        owedCents: cardOwed,
        dueThisMonthCents: cardDue,
        openCents: cardsAll.reduce((s, c) => s + Math.max(0, c.openInvoice.totalCents), 0),
        spentMonthCents: cardSpentCur,
        spentPrevMonthCents: cardSpentPrev,
        shareOfExpenses: current.expenseCents > 0 ? Math.min(1, cardSpentCur / current.expenseCents) : null,
        shareOfIncome: billsInfo.income.cents > 0 ? cardOwed / billsInfo.income.cents : null,
        incomeCents: billsInfo.income.cents,
      },
      divisions: {
        configured: divisions.divisions.some((d: any) => d.active),
        pendingCents: divisions.pendingCents,
        pendingCount: divisions.pendingCount,
        doneCents: divisions.doneCents,
        plannedCents: divisions.plannedCents,
        unsplitCount: divisions.unsplit.length,
      },
      cardsUnreserved: unreserved.filter((c) => c.reserveRequired && c.count > 0).map((c) => ({ id: c.id, name: c.name, count: c.count, totalCents: c.totalCents })),
      bills: {
        total: bills.length,
        paid: bills.filter((b) => b.status === 'paga').length,
        late: bills.filter((b) => b.status === 'atrasada').map(slim),
        upcoming: bills.filter((b) => b.status === 'vence_hoje' || b.status === 'em_breve').slice(0, 3).map(slim),
        openCents: bills.filter((b) => b.status !== 'paga').reduce((s, b) => s + b.amountCents, 0),
        fixedRatio: billsInfo.fixedRatio,
        limitPct: billsInfo.limitPct,
        overLimit: billsInfo.overLimit,
        incomeCents: billsInfo.income.cents,
      },
    };
  });
}
