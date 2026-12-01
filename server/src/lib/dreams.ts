import { sql } from '../db.js';
import { HttpError } from './http.js';
import { goalsWithProgress } from './finance.js';

export const HORIZON_LABEL: Record<string, string> = { curto: 'Próximos meses', '1ano': 'Até 1 ano', '3anos': '1 a 3 anos', longo: 'Mais de 3 anos' };

/** Segunda-feira (YYYY-MM-DD) da semana de uma data, em horário local do servidor. */
export function weekStart(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7; // 0 = segunda
  x.setDate(x.getDate() - day);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
export function isoWeek(d = new Date()) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((x.getTime() - y.getTime()) / 86400000 + 1) / 7);
  return `${x.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const periodOf = (a: any, d = new Date()) => (a.recurrence === 'semanal' ? isoWeek(d) : monthKey(d));
const today = () => new Date().toISOString().slice(0, 10);

/** Contribuições do período (mês ou semana) em um plano: aportes diretos + divisões + investimentos vinculados. */
async function contributedInPeriod(goalId: string, recurrence: 'semanal' | 'mensal' | null) {
  const d = new Date();
  let start: Date, end: Date;
  if (recurrence === 'semanal') {
    start = new Date(weekStart(d) + 'T00:00:00'); end = new Date(start); end.setDate(end.getDate() + 7);
  } else {
    start = new Date(d.getFullYear(), d.getMonth(), 1); end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  const [r] = await sql`
    select coalesce((select sum(amount_cents) from goal_contributions where goal_id = ${goalId} and occurred_at >= ${start.toISOString()} and occurred_at < ${end.toISOString()}), 0)
         + coalesce((select sum(case m.kind when 'resgate' then -m.amount_cents when 'aporte' then m.amount_cents else 0 end)
                     from investments i join investment_movements m on m.investment_id = i.id
                     where i.goal_id = ${goalId} and m.occurred_at >= ${start.toISOString()} and m.occurred_at < ${end.toISOString()}), 0) as total`;
  return Number(r.total);
}

/** Lista de ações de um sonho com estado no período atual; marca sozinha as financeiras cumpridas. */
export async function actionsFor(userId: string, entityId: string, dreamId?: string) {
  const rows = await sql<any[]>`
    select a.*, g.name as goal_name, d.name as dream_name, d.icon as dream_icon
    from dream_actions a join dreams d on d.id = a.dream_id left join goals g on g.id = a.goal_id
    where a.user_id = ${userId} and a.entity_id = ${entityId} and not a.archived ${dreamId ? sql`and a.dream_id = ${dreamId}` : sql``}
    order by a.position, a.created_at`;
  const out = [];
  const t = today();
  for (const a of rows) {
    let done = false, doneAt: string | null = null, auto = false, period: string | null = null, contributed: number | null = null;
    if (a.kind === 'unica') { done = !!a.doneAt; doneAt = a.doneAt; }
    else {
      period = periodOf(a);
      const [log] = await sql`select done_at, auto from dream_action_log where action_id = ${a.id} and period = ${period}`;
      if (log) { done = true; doneAt = log.doneAt; auto = log.auto; }
      else if (a.amountCents && a.goalId) {
        contributed = await contributedInPeriod(a.goalId, a.recurrence);
        if (contributed >= Number(a.amountCents)) {
          await sql`insert into dream_action_log (action_id, period, auto, amount_cents) values (${a.id}, ${period}, true, ${contributed}) on conflict do nothing`;
          done = true; auto = true; doneAt = new Date().toISOString();
        }
      }
    }
    // atraso: única com prazo vencido; recorrente mensal depois do dia; semanal depois do dia da semana
    let late = false;
    if (!done) {
      if (a.kind === 'unica' && a.dueDate && String(a.dueDate).slice(0, 10) < t) late = true;
      if (a.kind === 'recorrente' && a.recurrence === 'mensal' && a.recurDay && new Date().getDate() > a.recurDay) late = true;
      if (a.kind === 'recorrente' && a.recurrence === 'semanal' && a.recurDay != null && new Date().getDay() > a.recurDay) late = true;
    }
    out.push({ ...a, amountCents: a.amountCents != null ? Number(a.amountCents) : null, done, doneAt, auto, period, contributedCents: contributed, late });
  }
  return out;
}

export async function dreamsOverview(userId: string, entityId: string) {
  const [dreams, goals, actions, wishes] = await Promise.all([
    sql<any[]>`select * from dreams where user_id = ${userId} and entity_id = ${entityId} order by (status = 'realizado'), (status = 'pausado'), rank, created_at`,
    goalsWithProgress(userId, entityId),
    actionsFor(userId, entityId),
    sql<any[]>`select id, dream_id, name, price_cents, status from wishes where user_id = ${userId} and entity_id = ${entityId} and dream_id is not null`,
  ]);
  const items = dreams.map((d) => {
    const plans = goals.filter((g) => g.dreamId === d.id);
    const acts = actions.filter((a) => a.dreamId === d.id);
    const target = plans.reduce((s, g) => s + Number(g.targetCents), 0);
    const current = plans.reduce((s, g) => s + Number(g.currentCents), 0);
    const monthlyNeeded = plans.reduce((s, g) => s + Number(g.monthlyNeededCents ?? 0), 0);
    const open = acts.filter((a) => !a.done);
    const next = open.sort((a, b) => (b.late ? 1 : 0) - (a.late ? 1 : 0) || String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999')))[0] ?? null;
    return {
      ...d,
      plans,
      actions: acts,
      wishes: wishes.filter((w) => w.dreamId === d.id).map((w) => ({ ...w, priceCents: Number(w.priceCents) })),
      targetCents: target,
      currentCents: current,
      progress: target > 0 ? Math.min(1, current / target) : null,
      monthlyNeededCents: monthlyNeeded,
      actionsTotal: acts.length,
      actionsDone: acts.filter((a) => a.done).length,
      actionsLate: acts.filter((a) => a.late).length,
      nextAction: next ? { id: next.id, title: next.title, owner: next.owner, dueDate: next.dueDate, late: next.late, kind: next.kind, amountCents: next.amountCents } : null,
    };
  });
  const active = items.filter((d) => !['realizado', 'pausado'].includes(d.status));
  return {
    dreams: items,
    totals: {
      active: active.length,
      targetCents: active.reduce((s, d) => s + d.targetCents, 0),
      currentCents: active.reduce((s, d) => s + d.currentCents, 0),
      monthlyNeededCents: active.reduce((s, d) => s + d.monthlyNeededCents, 0),
      actionsOpen: active.reduce((s, d) => s + (d.actionsTotal - d.actionsDone), 0),
      actionsLate: active.reduce((s, d) => s + d.actionsLate, 0),
    },
    unlinkedGoals: goals.filter((g) => !g.dreamId && !g.achieved),
  };
}

/** Números da semana para a revisão: ações feitas/abertas, dinheiro guardado nos planos, ritmo por sonho. */
export async function weekSnapshot(userId: string, entityId: string, week = weekStart()) {
  const start = new Date(week + 'T00:00:00');
  const end = new Date(start); end.setDate(end.getDate() + 7);
  const ov = await dreamsOverview(userId, entityId);
  const [doneWeek] = await sql`
    select count(*)::int as n from (
      select a.id from dream_actions a where a.user_id = ${userId} and a.entity_id = ${entityId} and a.done_at >= ${start.toISOString()} and a.done_at < ${end.toISOString()}
      union all
      select l.id from dream_action_log l join dream_actions a on a.id = l.action_id where a.user_id = ${userId} and a.entity_id = ${entityId} and l.done_at >= ${start.toISOString()} and l.done_at < ${end.toISOString()}
    ) x`;
  const [saved] = await sql`
    select coalesce((select sum(c.amount_cents) from goal_contributions c join goals g on g.id = c.goal_id where g.user_id = ${userId} and g.entity_id = ${entityId} and c.occurred_at >= ${start.toISOString()} and c.occurred_at < ${end.toISOString()}), 0)
         + coalesce((select sum(case m.kind when 'aporte' then m.amount_cents when 'resgate' then -m.amount_cents else 0 end)
                     from investments i join investment_movements m on m.investment_id = i.id
                     where i.user_id = ${userId} and i.entity_id = ${entityId} and i.goal_id is not null and m.occurred_at >= ${start.toISOString()} and m.occurred_at < ${end.toISOString()}), 0) as total`;
  const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
  const monthEnd = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const [savedMonth] = await sql`
    select coalesce((select sum(c.amount_cents) from goal_contributions c join goals g on g.id = c.goal_id where g.user_id = ${userId} and g.entity_id = ${entityId} and c.occurred_at >= ${monthStart.toISOString()} and c.occurred_at < ${monthEnd.toISOString()}), 0)
         + coalesce((select sum(case m.kind when 'aporte' then m.amount_cents when 'resgate' then -m.amount_cents else 0 end)
                     from investments i join investment_movements m on m.investment_id = i.id
                     where i.user_id = ${userId} and i.entity_id = ${entityId} and i.goal_id is not null and m.occurred_at >= ${monthStart.toISOString()} and m.occurred_at < ${monthEnd.toISOString()}), 0) as total`;
  const active = ov.dreams.filter((d) => !['realizado', 'pausado'].includes(d.status));
  return {
    week,
    weekEnd: end.toISOString().slice(0, 10),
    actionsDoneWeek: doneWeek.n,
    actionsOpen: ov.totals.actionsOpen,
    actionsLate: ov.totals.actionsLate,
    savedWeekCents: Number(saved.total),
    savedMonthCents: Number(savedMonth.total),
    neededMonthCents: ov.totals.monthlyNeededCents,
    onPace: ov.totals.monthlyNeededCents > 0 ? Number(savedMonth.total) / ov.totals.monthlyNeededCents : null,
    dreams: active.map((d) => ({
      id: d.id, name: d.name, icon: d.icon, status: d.status, progress: d.progress, currentCents: d.currentCents, targetCents: d.targetCents,
      monthlyNeededCents: d.monthlyNeededCents, actionsDone: d.actionsDone, actionsTotal: d.actionsTotal, actionsLate: d.actionsLate,
      nextAction: d.nextAction,
      lateActions: d.actions.filter((a: any) => a.late).map((a: any) => a.title),
    })),
  };
}

export async function ownDream(userId: string, entityId: string, id: string) {
  const [d] = await sql`select * from dreams where id = ${id} and user_id = ${userId} and entity_id = ${entityId}`;
  if (!d) throw new HttpError(404, 'Sonho não encontrado.');
  return d;
}
