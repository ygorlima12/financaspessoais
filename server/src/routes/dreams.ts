import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { HttpError, onlySent, parse, requireAuth, zIdParam, zPositiveCents } from '../lib/http.js';
import { actionsFor, dreamsOverview, isoWeek, ownDream, weekSnapshot, weekStart } from '../lib/dreams.js';
import { aiCredentials, askClaude } from '../lib/ai.js';
import { getSettings } from '../lib/finance.js';

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const dreamBody = z.object({
  name: z.string().trim().min(1).max(80),
  why: z.string().trim().max(400).nullish(),
  icon: z.string().trim().min(1).max(8).default('🌟'),
  imageUrl: z.string().trim().url().max(500).nullish().or(z.literal('')),
  role: z.string().trim().max(40).nullish(),
  horizon: z.enum(['curto', '1ano', '3anos', 'longo']).default('1ano'),
  status: z.enum(['sonhando', 'planejando', 'andamento', 'realizado', 'pausado']).optional(),
  targetDate: zDate.nullish().or(z.literal('')),
  notes: z.string().trim().max(1000).nullish(),
  rank: z.coerce.number().int().optional(),
});

const actionBody = z.object({
  title: z.string().trim().min(1).max(120),
  kind: z.enum(['unica', 'recorrente']).default('unica'),
  owner: z.string().trim().max(40).nullish(),
  dueDate: zDate.nullish().or(z.literal('')),
  recurrence: z.enum(['semanal', 'mensal']).nullish(),
  recurDay: z.coerce.number().int().min(0).max(28).nullish(),
  amountCents: zPositiveCents.nullish(),
  goalId: z.string().uuid().nullish(),
  position: z.coerce.number().int().optional(),
});

export default async function dreamRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/dreams', async (req) => {
    const [ov, settings, review] = await Promise.all([
      dreamsOverview(req.userId, req.entityId),
      getSettings(req.userId, req.entityId),
      sql`select id, week_start from dream_reviews where entity_id = ${req.entityId} and week_start = ${weekStart()}`,
    ]);
    return { ...ov, members: settings.members ?? [], reviewDoneThisWeek: review.length > 0, week: weekStart() };
  });

  app.get('/api/dreams/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const ov = await dreamsOverview(req.userId, req.entityId);
    const d = ov.dreams.find((x) => x.id === id);
    if (!d) throw new HttpError(404, 'Sonho não encontrado.');
    return d;
  });

  app.post('/api/dreams', async (req) => {
    const b = parse(dreamBody, req.body);
    const [{ next }] = await sql`select coalesce(max(rank), -1) + 1 as next from dreams where entity_id = ${req.entityId}`;
    const [d] = await sql`
      insert into dreams (user_id, entity_id, name, why, icon, image_url, role, horizon, status, target_date, notes, rank)
      values (${req.userId}, ${req.entityId}, ${b.name}, ${b.why || null}, ${b.icon}, ${b.imageUrl || null}, ${b.role || null}, ${b.horizon},
              ${b.status ?? 'sonhando'}, ${b.targetDate || null}, ${b.notes || null}, ${b.rank ?? Number(next)})
      returning *`;
    return d;
  });

  app.patch('/api/dreams/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await ownDream(req.userId, req.entityId, id);
    const b = onlySent(parse(dreamBody.partial(), req.body), req.body);
    const f: Record<string, unknown> = {};
    for (const k of ['name', 'why', 'icon', 'role', 'horizon', 'status', 'notes', 'rank'] as const) if (b[k] !== undefined) f[k] = b[k] === '' ? null : b[k];
    if (b.imageUrl !== undefined) f.imageUrl = b.imageUrl || null;
    if (b.targetDate !== undefined) f.targetDate = b.targetDate || null;
    if (b.status === 'realizado') f.realizedAt = new Date().toISOString().slice(0, 10);
    else if (b.status) f.realizedAt = null;
    if (!Object.keys(f).length) throw new HttpError(400, 'Nada para atualizar.');
    const [d] = await sql`update dreams set ${sql(f)} where id = ${id} returning *`;
    return d;
  });

  app.delete('/api/dreams/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await ownDream(req.userId, req.entityId, id);
    await sql`delete from dreams where id = ${id}`; // planos (goals) ficam, só perdem o vínculo
    return { ok: true };
  });

  /** Reordena: lista de ids na ordem desejada. */
  app.put('/api/dreams/order', async (req) => {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).max(200) }), req.body);
    await sql.begin(async (tx) => {
      for (let i = 0; i < b.ids.length; i++) await tx`update dreams set rank = ${i} where id = ${b.ids[i]} and entity_id = ${req.entityId}`;
    });
    return { ok: true };
  });

  /** Plano: cria uma meta já ligada ao sonho (ou liga uma existente). */
  app.post('/api/dreams/:id/plans', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await ownDream(req.userId, req.entityId, id);
    const b = parse(z.object({
      goalId: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(60).optional(),
      icon: z.string().trim().max(8).optional(),
      targetCents: zPositiveCents.optional(),
      deadline: zDate.nullish().or(z.literal('')),
    }), req.body);
    if (b.goalId) {
      const [g] = await sql`update goals set dream_id = ${id} where id = ${b.goalId} and user_id = ${req.userId} and entity_id = ${req.entityId} returning *`;
      if (!g) throw new HttpError(400, 'Meta inválida.');
      return g;
    }
    if (!b.name || !b.targetCents) throw new HttpError(400, 'Informe nome e valor do plano.');
    const [d] = await sql`select icon from dreams where id = ${id}`;
    const [g] = await sql`
      insert into goals (user_id, entity_id, name, icon, target_cents, deadline, dream_id)
      values (${req.userId}, ${req.entityId}, ${b.name}, ${b.icon || d.icon}, ${b.targetCents}, ${b.deadline || null}, ${id}) returning *`;
    await sql`update dreams set status = case when status = 'sonhando' then 'planejando' else status end where id = ${id}`;
    return g;
  });

  /** Aporte direto em um plano (meta), com data, para contar no ritmo do mês. */
  app.post('/api/goals/:id/contribute', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const b = parse(z.object({ amountCents: z.coerce.number().int().refine((n) => n !== 0, 'valor'), note: z.string().trim().max(120).nullish() }), req.body);
    const [g] = await sql`update goals set saved_cents = greatest(0, saved_cents + ${b.amountCents}) where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId} returning *`;
    if (!g) throw new HttpError(404, 'Meta não encontrada.');
    await sql`insert into goal_contributions (goal_id, amount_cents, source, note) values (${id}, ${b.amountCents}, 'manual', ${b.note ?? null})`;
    if (g.dreamId) await sql`update dreams set status = 'andamento' where id = ${g.dreamId} and status in ('sonhando', 'planejando')`;
    return g;
  });

  // ---------- Ações ----------
  app.get('/api/dreams/:id/actions', async (req) => {
    const { id } = parse(zIdParam, req.params);
    return actionsFor(req.userId, req.entityId, id);
  });

  app.post('/api/dreams/:id/actions', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await ownDream(req.userId, req.entityId, id);
    const b = parse(actionBody, req.body);
    if (b.kind === 'recorrente' && !b.recurrence) throw new HttpError(400, 'Escolha se a ação é semanal ou mensal.');
    if (b.goalId) {
      const [g] = await sql`select 1 from goals where id = ${b.goalId} and entity_id = ${req.entityId}`;
      if (!g) throw new HttpError(400, 'Plano inválido.');
    }
    const [{ next }] = await sql`select coalesce(max(position), -1) + 1 as next from dream_actions where dream_id = ${id}`;
    const [a] = await sql`
      insert into dream_actions (user_id, entity_id, dream_id, title, kind, owner, due_date, recurrence, recur_day, amount_cents, goal_id, position)
      values (${req.userId}, ${req.entityId}, ${id}, ${b.title}, ${b.kind}, ${b.owner || null}, ${b.kind === 'unica' ? b.dueDate || null : null},
              ${b.kind === 'recorrente' ? b.recurrence ?? null : null}, ${b.kind === 'recorrente' ? b.recurDay ?? null : null},
              ${b.amountCents ?? null}, ${b.goalId ?? null}, ${b.position ?? Number(next)})
      returning *`;
    await sql`update dreams set status = case when status = 'sonhando' then 'planejando' else status end where id = ${id}`;
    return a;
  });

  app.patch('/api/actions/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const [cur] = await sql`select * from dream_actions where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId}`;
    if (!cur) throw new HttpError(404, 'Ação não encontrada.');
    const b = onlySent(parse(actionBody.partial().extend({ archived: z.boolean().optional() }), req.body), req.body);
    const f: Record<string, unknown> = {};
    for (const k of ['title', 'kind', 'owner', 'recurrence', 'recurDay', 'amountCents', 'goalId', 'position', 'archived'] as const) if (b[k] !== undefined) f[k] = b[k] === '' ? null : b[k];
    if (b.dueDate !== undefined) f.dueDate = b.dueDate || null;
    if (!Object.keys(f).length) throw new HttpError(400, 'Nada para atualizar.');
    const [a] = await sql`update dream_actions set ${sql(f)} where id = ${id} returning *`;
    return a;
  });

  app.delete('/api/actions/:id', async (req) => {
    const { id } = parse(zIdParam, req.params);
    await sql`delete from dream_actions where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId}`;
    return { ok: true };
  });

  /** Marca feita (única: done_at; recorrente: log do período atual). Com valor + plano, registra o aporte. */
  app.post('/api/actions/:id/done', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const b = parse(z.object({ contribute: z.boolean().optional(), amountCents: zPositiveCents.nullish() }), req.body ?? {});
    const [a] = await sql`select * from dream_actions where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId}`;
    if (!a) throw new HttpError(404, 'Ação não encontrada.');
    const amount = b.amountCents ?? (a.amountCents != null ? Number(a.amountCents) : null);
    return sql.begin(async (tx) => {
      if (b.contribute && amount && a.goalId) {
        await tx`update goals set saved_cents = saved_cents + ${amount} where id = ${a.goalId}`;
        await tx`insert into goal_contributions (goal_id, amount_cents, source, ref_id, note) values (${a.goalId}, ${amount}, 'acao', ${id}, ${a.title})`;
      }
      if (a.kind === 'unica') {
        await tx`update dream_actions set done_at = now() where id = ${id}`;
      } else {
        const period = a.recurrence === 'semanal' ? isoWeek() : new Date().toISOString().slice(0, 7);
        await tx`insert into dream_action_log (action_id, period, auto, amount_cents) values (${id}, ${period}, false, ${amount})
                 on conflict (action_id, period) do update set done_at = now(), auto = false, amount_cents = excluded.amount_cents`;
      }
      await tx`update dreams set status = 'andamento' where id = ${a.dreamId} and status in ('sonhando', 'planejando')`;
      return { ok: true };
    });
  });

  app.post('/api/actions/:id/undo', async (req) => {
    const { id } = parse(zIdParam, req.params);
    const [a] = await sql`select * from dream_actions where id = ${id} and user_id = ${req.userId} and entity_id = ${req.entityId}`;
    if (!a) throw new HttpError(404, 'Ação não encontrada.');
    await sql.begin(async (tx) => {
      // devolve aportes registrados por esta ação no período
      const period = a.recurrence === 'semanal' ? isoWeek() : new Date().toISOString().slice(0, 7);
      const contribs = await tx<any[]>`select id, goal_id, amount_cents from goal_contributions where source = 'acao' and ref_id = ${id}
        ${a.kind === 'unica' ? tx`` : tx`and to_char(occurred_at, 'YYYY-MM') = ${period.slice(0, 7)}`}`;
      for (const c of contribs) {
        await tx`update goals set saved_cents = greatest(0, saved_cents - ${c.amountCents}) where id = ${c.goalId}`;
        await tx`delete from goal_contributions where id = ${c.id}`;
      }
      if (a.kind === 'unica') await tx`update dream_actions set done_at = null where id = ${id}`;
      else await tx`delete from dream_action_log where action_id = ${id} and period = ${period}`;
    });
    return { ok: true };
  });

  // ---------- Revisão semanal ----------
  app.get('/api/dreams/review/current', async (req) => {
    const snap = await weekSnapshot(req.userId, req.entityId);
    const [saved] = await sql`select * from dream_reviews where entity_id = ${req.entityId} and week_start = ${snap.week}`;
    const history = await sql`select week_start, mood, summary, snapshot from dream_reviews where entity_id = ${req.entityId} order by week_start desc limit 8`;
    return { snapshot: snap, review: saved ?? null, history };
  });

  app.post('/api/dreams/review', async (req) => {
    const b = parse(z.object({ mood: z.enum(['bem', 'ok', 'dificil']).nullish(), notes: z.string().trim().max(2000).nullish(), useAi: z.boolean().optional() }), req.body ?? {});
    const snap = await weekSnapshot(req.userId, req.entityId);
    let summary = basicSummary(snap);
    let ai = false;
    if (b.useAi) {
      const cred = await aiCredentials(req.userId);
      if (cred) {
        try {
          summary = await askClaude(cred, REVIEW_SYSTEM, JSON.stringify({ semana: snap, humor: b.mood ?? null, anotacoes: b.notes ?? null }), 500);
          ai = true;
        } catch { /* fica com o resumo básico */ }
      }
    }
    const [r] = await sql`
      insert into dream_reviews (user_id, entity_id, week_start, mood, notes, summary, snapshot)
      values (${req.userId}, ${req.entityId}, ${snap.week}, ${b.mood ?? null}, ${b.notes ?? null}, ${summary}, ${sql.json(snap as any)})
      on conflict (entity_id, week_start) do update set mood = excluded.mood, notes = excluded.notes, summary = excluded.summary, snapshot = excluded.snapshot, created_at = now()
      returning *`;
    return { ...r, ai };
  });
}

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function basicSummary(s: Awaited<ReturnType<typeof weekSnapshot>>) {
  const parts: string[] = [];
  parts.push(`${s.actionsDoneWeek} ${s.actionsDoneWeek === 1 ? 'ação feita' : 'ações feitas'} na semana; ${s.actionsOpen} em aberto${s.actionsLate ? `, ${s.actionsLate} atrasadas` : ''}.`);
  if (s.neededMonthCents > 0) {
    const pace = s.onPace ?? 0;
    parts.push(`Guardados ${brl(s.savedMonthCents)} de ${brl(s.neededMonthCents)} previstos para o mês (${Math.round(pace * 100)}%): ${pace >= 1 ? 'no ritmo.' : pace >= 0.6 ? 'um pouco abaixo do ritmo.' : 'bem abaixo do ritmo.'}`);
  } else if (s.savedWeekCents > 0) parts.push(`Guardados ${brl(s.savedWeekCents)} na semana.`);
  const late = s.dreams.filter((d) => d.lateActions.length);
  if (late.length) parts.push(`Atenção: ${late.map((d) => `${d.name} (${d.lateActions.slice(0, 2).join(', ')})`).join('; ')}.`);
  return parts.join(' ');
}

const REVIEW_SYSTEM = `Você é o assistente de finanças e planos de vida de uma família brasileira. Recebe um JSON com a semana:
ações feitas/abertas/atrasadas, dinheiro guardado nos planos da semana e do mês, o quanto era necessário por mês,
e cada sonho com progresso, próxima ação e ações atrasadas; além do humor e anotações da pessoa.
Escreva um resumo da revisão semanal em português do Brasil, em até 5 frases, segunda pessoa (você/vocês), tom de
mentor direto e encorajador, sem floreio. Diga: o que avançou; se o ritmo de guardar está dentro do necessário;
o que está atrasado e a única próxima coisa mais importante para a semana que vem. Sem listas, sem markdown.`;
