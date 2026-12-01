import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { money, pct } from '../format'
import { notifyChanged, useApi } from '../hooks'
import { Empty, ErrorBox, Field, MoneyField, Progress, Segmented, Sheet, Spinner, Switch, useSubmit } from '../components/ui'
import { GoalAdd, GoalForm } from './Growth'

type Action = {
  id: string; dreamId: string; title: string; kind: 'unica' | 'recorrente'; owner: string | null; dueDate: string | null
  recurrence: 'semanal' | 'mensal' | null; recurDay: number | null; amountCents: number | null; goalId: string | null; goalName: string | null
  done: boolean; doneAt: string | null; auto: boolean; period: string | null; contributedCents: number | null; late: boolean
}
type Plan = { id: string; name: string; icon: string; targetCents: number; currentCents: number; savedCents: number; progress: number; deadline: string | null; monthlyNeededCents: number | null; remainingCents: number; achieved: boolean; linkedInvestments: any[] }
type Dream = {
  id: string; name: string; why: string | null; icon: string; imageUrl: string | null; role: string | null; horizon: string; status: string; rank: number
  targetDate: string | null; realizedAt: string | null; notes: string | null
  plans: Plan[]; actions: Action[]; wishes: any[]; targetCents: number; currentCents: number; progress: number | null; monthlyNeededCents: number
  actionsTotal: number; actionsDone: number; actionsLate: number; nextAction: any | null
}
type Data = {
  dreams: Dream[]; totals: { active: number; targetCents: number; currentCents: number; monthlyNeededCents: number; actionsOpen: number; actionsLate: number }
  unlinkedGoals: any[]; members: string[]; reviewDoneThisWeek: boolean; week: string
}

const STATUS: Record<string, { label: string; color: string }> = {
  sonhando: { label: 'Sonhando', color: 'var(--text-2)' }, planejando: { label: 'Planejando', color: 'var(--blue)' },
  andamento: { label: 'Em andamento', color: 'var(--purple)' }, realizado: { label: 'Realizado 🎉', color: 'var(--green)' }, pausado: { label: 'Pausado', color: 'var(--text-2)' },
}
const HORIZON: Record<string, string> = { curto: 'próximos meses', '1ano': 'até 1 ano', '3anos': '1 a 3 anos', longo: 'mais de 3 anos' }
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const fmt = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '')
const fmtMY = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }) : '')

export default function Dreams() {
  const [params, setParams] = useSearchParams()
  const { data, loading, reload } = useApi<Data>('/dreams')
  const [edit, setEdit] = useState<Dream | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState(false)
  useEffect(() => { if (params.get('revisao')) { setReview(true); params.delete('revisao'); setParams(params, { replace: true }) } }, [params, setParams])
  if (loading && !data) return <Spinner />
  if (!data) return null
  const active = data.dreams.filter((d) => !['realizado', 'pausado'].includes(d.status))
  const rest = data.dreams.filter((d) => ['realizado', 'pausado'].includes(d.status))
  const open = openId ? data.dreams.find((d) => d.id === openId) ?? null : null

  return (
    <>
      {active.length > 0 && (
        <>
          <div className="grid grid-2" style={{ marginBottom: 12 }}>
            <div className="card stat"><div className="label">Guardado para sonhos</div><div className="value num" style={{ fontSize: 20 }}>{money(data.totals.currentCents)}</div>
              <div className="small muted">de {money(data.totals.targetCents)}</div></div>
            <div className="card stat"><div className="label">Precisa por mês</div><div className="value num" style={{ fontSize: 20 }}>{money(data.totals.monthlyNeededCents)}</div>
              <div className="small muted">{data.totals.actionsOpen} {data.totals.actionsOpen === 1 ? 'ação aberta' : 'ações abertas'}{data.totals.actionsLate ? ` · ${data.totals.actionsLate} atrasadas` : ''}</div></div>
          </div>
          <button className={`card row ${data.reviewDoneThisWeek ? '' : ''}`} style={{ width: '100%', textAlign: 'left', border: 0, cursor: 'pointer', marginBottom: 12, background: data.reviewDoneThisWeek ? undefined : 'color-mix(in srgb, var(--purple) 12%, var(--bg-elev))' }} onClick={() => setReview(true)}>
            <div className="icon-dot" style={{ background: 'color-mix(in srgb, var(--purple) 22%, transparent)' }}>📝</div>
            <div className="grow"><div className="title" style={{ fontWeight: 600 }}>{data.reviewDoneThisWeek ? 'Revisão desta semana feita' : 'Revisão semanal'}</div>
              <div className="meta">{data.reviewDoneThisWeek ? 'Toque para ver o resumo ou refazer' : '5 minutos: o que avançou, ritmo e a próxima ação de cada sonho'}</div></div>
            <span className="chev">›</span>
          </button>
        </>
      )}

      <div className="section-title">Sonhos <button className="link-btn" onClick={() => setEdit('new')}>+ Novo sonho</button></div>
      {data.dreams.length === 0 ? (
        <div className="card">
          <Empty icon="🌟" title="Que vida vocês querem?">
            Um sonho é o porquê (viagem, casa, reserva, estudo). Dentro dele ficam os planos (quanto custa, até quando) e as ações (o que fazer, financeiro ou não). Toda semana, 5 minutos de revisão.
          </Empty>
          <button className="btn block" style={{ marginTop: 8 }} onClick={() => setEdit('new')}>Começar pelo primeiro sonho</button>
        </div>
      ) : (
        <div className="grid grid-md-2">
          {active.map((d) => <DreamCard key={d.id} d={d} onOpen={() => setOpenId(d.id)} />)}
        </div>
      )}
      {rest.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 18 }}>Realizados e pausados</div>
          <div className="list">
            {rest.map((d) => (
              <button key={d.id} className="row" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, cursor: 'pointer', opacity: 0.7 }} onClick={() => setOpenId(d.id)}>
                <div className="icon-dot">{d.icon}</div>
                <div className="grow"><div className="title">{d.name}</div><div className="meta">{STATUS[d.status].label}{d.realizedAt ? ` · ${fmtMY(d.realizedAt)}` : ''}</div></div>
                <span className="chev">›</span>
              </button>
            ))}
          </div>
        </>
      )}
      {data.unlinkedGoals.length > 0 && (
        <div className="info-box small" style={{ marginTop: 16 }}>
          {data.unlinkedGoals.length === 1 ? 'Uma meta ainda não pertence a nenhum sonho' : `${data.unlinkedGoals.length} metas ainda não pertencem a nenhum sonho`}: {data.unlinkedGoals.map((g: any) => g.name).join(', ')}. Abra um sonho › Planos › "Ligar meta existente".
        </div>
      )}

      {edit && <DreamForm d={edit === 'new' ? null : edit} onClose={() => { setEdit(null); reload() }} />}
      {open && <DreamSheet d={open} members={data.members} unlinkedGoals={data.unlinkedGoals} onEdit={() => { setEdit(open); setOpenId(null) }} onClose={() => { setOpenId(null); reload() }} />}
      {review && <ReviewSheet onClose={() => { setReview(false); reload() }} />}
    </>
  )
}

function DreamCard({ d, onOpen }: { d: Dream; onOpen: () => void }) {
  const st = STATUS[d.status]
  return (
    <button className="card" style={{ textAlign: 'left', border: 0, cursor: 'pointer', padding: 0, overflow: 'hidden' }} onClick={onOpen}>
      {d.imageUrl && <div style={{ height: 110, background: `url(${d.imageUrl}) center/cover` }} />}
      <div style={{ padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 17 }}>{d.icon} {d.name}</div>
            <div className="small muted">{[d.role, HORIZON[d.horizon], d.targetDate ? `até ${fmtMY(d.targetDate)}` : null].filter(Boolean).join(' · ')}</div>
          </div>
          <span className="pill" style={{ color: st.color, background: `color-mix(in srgb, ${st.color} 15%, transparent)`, whiteSpace: 'nowrap' }}>{st.label}</span>
        </div>
        {d.why && <div className="small" style={{ marginTop: 6, fontStyle: 'italic', color: 'var(--text-2)' }}>“{d.why}”</div>}
        {d.targetCents > 0 ? (
          <>
            <div className="num" style={{ fontSize: 20, fontWeight: 700, marginTop: 10 }}>{money(d.currentCents)} <span className="muted small" style={{ fontWeight: 400 }}>de {money(d.targetCents)} · {pct(d.progress ?? 0)}</span></div>
            <div style={{ margin: '6px 0' }}><Progress value={d.progress ?? 0} color="var(--purple)" /></div>
            {d.monthlyNeededCents > 0 && <div className="small muted">Guardar {money(d.monthlyNeededCents)}/mês para chegar no prazo</div>}
          </>
        ) : <div className="small muted" style={{ marginTop: 10 }}>Sem plano financeiro ainda. Toque para criar.</div>}
        <div className="small" style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span className="muted">{d.actionsTotal === 0 ? 'Sem ações' : `${d.actionsDone}/${d.actionsTotal} ações`}{d.actionsLate ? <span style={{ color: 'var(--red)' }}> · {d.actionsLate} atrasadas</span> : null}</span>
        </div>
        {d.nextAction && <div className="small" style={{ marginTop: 4, color: d.nextAction.late ? 'var(--red)' : 'var(--text)' }}>{d.nextAction.late ? '⚠️' : '→'} {d.nextAction.title}{d.nextAction.owner ? ` · ${d.nextAction.owner}` : ''}{d.nextAction.dueDate ? ` · ${fmt(d.nextAction.dueDate)}` : ''}</div>}
      </div>
    </button>
  )
}

function DreamForm({ d, onClose }: { d: Dream | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: d?.name ?? '', why: d?.why ?? '', icon: d?.icon ?? '🌟', imageUrl: d?.imageUrl ?? '', role: d?.role ?? '',
    horizon: (d?.horizon ?? '1ano') as 'curto' | '1ano' | '3anos' | 'longo', status: d?.status ?? 'sonhando', targetDate: d?.targetDate?.slice(0, 10) ?? '', notes: d?.notes ?? '',
  })
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }))
  const { busy, error, run } = useSubmit()
  const save = () => run(async () => {
    if (!v.name.trim()) throw new Error('Dê um nome ao sonho.')
    const body = { ...v, why: v.why || null, imageUrl: v.imageUrl || '', role: v.role || null, targetDate: v.targetDate || '', notes: v.notes || null }
    if (d) await api(`/dreams/${d.id}`, { method: 'PATCH', body })
    else await api('/dreams', { body })
    notifyChanged(); onClose()
  })
  return (
    <Sheet title={d ? 'Editar sonho' : 'Novo sonho'} onClose={onClose} action={<button className="link-btn" style={{ fontWeight: 600 }} disabled={busy} onClick={save}>Salvar</button>}>
      <div className="row-fields" style={{ gridTemplateColumns: '64px 1fr' }}>
        <Field label="Ícone"><input className="input" value={v.icon} maxLength={4} style={{ textAlign: 'center' }} onChange={(e) => set({ icon: e.target.value })} /></Field>
        <Field label="Sonho"><input className="input" value={v.name} placeholder="Ex.: Viagem aos EUA, Apê quitado" autoFocus={!d} onChange={(e) => set({ name: e.target.value })} /></Field>
      </div>
      <Field label="Por quê? (o que muda quando realizar)"><input className="input" value={v.why} placeholder="Ex.: Conhecer o mundo com a Rebeca antes dos filhos" onChange={(e) => set({ why: e.target.value })} /></Field>
      <div className="row-fields">
        <Field label="Papel da vida"><input className="input" value={v.role} placeholder="marido, pai, empresário…" list="papeis" onChange={(e) => set({ role: e.target.value })} />
          <datalist id="papeis">{['marido', 'esposa', 'pai', 'mãe', 'família', 'empresário', 'profissional', 'igreja', 'saúde', 'estudos', 'lazer'].map((r) => <option key={r} value={r} />)}</datalist></Field>
        <Field label="Quando"><input className="input" type="month" value={v.targetDate.slice(0, 7)} onChange={(e) => set({ targetDate: e.target.value ? `${e.target.value}-01` : '' })} /></Field>
      </div>
      <div className="field"><span>Horizonte</span></div>
      <Segmented value={v.horizon} onChange={(horizon) => set({ horizon })} options={[['curto', 'Meses'], ['1ano', '1 ano'], ['3anos', '3 anos'], ['longo', 'Longo']]} />
      {d && (
        <Field label="Estado">
          <select className="input" value={v.status} onChange={(e) => set({ status: e.target.value })}>
            {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
        </Field>
      )}
      <Field label="Imagem (link, opcional)"><input className="input" value={v.imageUrl} placeholder="https://…" onChange={(e) => set({ imageUrl: e.target.value })} /></Field>
      <Field label="Observações"><input className="input" value={v.notes} placeholder="Opcional" onChange={(e) => set({ notes: e.target.value })} /></Field>
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={save}>Salvar</button>
      {d && <button className="btn danger block" style={{ marginTop: 8 }} disabled={busy} onClick={() => confirm('Excluir este sonho? Os planos (metas) continuam existindo, só perdem o vínculo. As ações são apagadas.') && run(async () => { await api(`/dreams/${d.id}`, { method: 'DELETE' }); notifyChanged(); onClose() })}>Excluir sonho</button>}
    </Sheet>
  )
}

function DreamSheet({ d: initial, members, unlinkedGoals, onEdit, onClose }: { d: Dream; members: string[]; unlinkedGoals: any[]; onEdit: () => void; onClose: () => void }) {
  const { data, reload } = useApi<Dream>(`/dreams/${initial.id}`)
  const d = data ?? initial
  const [plan, setPlan] = useState<'new' | 'link' | any | null>(null)
  const [add, setAdd] = useState<Plan | null>(null)
  const [action, setAction] = useState<Action | 'new' | null>(null)
  const { busy, error, run } = useSubmit()
  const toggle = (a: Action) => run(async () => {
    if (a.done) await api(`/actions/${a.id}/undo`, { body: {} })
    else {
      const contribute = !!(a.amountCents && a.goalId) && confirm(`Registrar também o aporte de ${money(a.amountCents!)} em "${a.goalName}"? (Cancelar = só marcar como feita)`)
      await api(`/actions/${a.id}/done`, { body: { contribute } })
    }
    notifyChanged(); reload()
  })
  const st = STATUS[d.status]
  const openActs = d.actions.filter((a) => !a.done)
  const doneActs = d.actions.filter((a) => a.done)
  return (
    <Sheet title={`${d.icon} ${d.name}`} onClose={onClose} action={<button className="link-btn" onClick={onEdit}>Editar</button>}>
      <div className="small muted" style={{ marginBottom: 4 }}>
        <span style={{ color: st.color, fontWeight: 600 }}>{st.label}</span>{[d.role, HORIZON[d.horizon], d.targetDate ? `até ${fmtMY(d.targetDate)}` : null].filter(Boolean).map((x) => ` · ${x}`).join('')}
      </div>
      {d.why && <div style={{ fontStyle: 'italic', color: 'var(--text-2)', marginBottom: 12 }}>“{d.why}”</div>}
      {d.targetCents > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="num" style={{ fontSize: 24, fontWeight: 700 }}>{money(d.currentCents)} <span className="muted small" style={{ fontWeight: 400 }}>de {money(d.targetCents)}</span></div>
          <div style={{ margin: '8px 0 4px' }}><Progress value={d.progress ?? 0} color="var(--purple)" /></div>
          <div className="small muted">{pct(d.progress ?? 0)} · falta {money(d.targetCents - d.currentCents)}{d.monthlyNeededCents > 0 ? ` · ${money(d.monthlyNeededCents)}/mês para chegar no prazo` : ''}</div>
        </div>
      )}
      <ErrorBox error={error} />

      <div className="section-title">Planos (quanto custa) <span style={{ display: 'flex', gap: 10 }}><button className="link-btn" onClick={() => setPlan('new')}>+ Plano</button>{unlinkedGoals.length > 0 && <button className="link-btn" onClick={() => setPlan('link')}>Ligar meta existente</button>}</span></div>
      {d.plans.length === 0 ? <div className="card small muted">Quanto custa este sonho? Crie um plano com valor e prazo; pode ter mais de um (passagens, hospedagem…).</div> : (
        <div className="list" style={{ marginBottom: 4 }}>
          {d.plans.map((p) => (
            <div key={p.id} className="row" style={{ flexWrap: 'wrap' }}>
              <div className="icon-dot">{p.icon}</div>
              <div className="grow"><div className="title">{p.name}{p.achieved ? ' ✓' : ''}</div>
                <div className="meta">{money(p.currentCents)} de {money(p.targetCents)}{p.deadline ? ` · até ${fmtMY(p.deadline)}` : ''}{p.monthlyNeededCents ? ` · ${money(p.monthlyNeededCents)}/mês` : ''}{p.linkedInvestments.length ? ` · inclui ${p.linkedInvestments.map((i: any) => i.name).join(', ')}` : ''}</div></div>
              <div className="end num">{pct(p.progress)}</div>
              <div style={{ width: '100%', marginTop: 6, display: 'flex', gap: 6 }}>
                <button className="btn sm" onClick={() => setAdd(p)}>+ Guardar</button>
                <button className="btn sm secondary" onClick={() => setPlan(p)}>Editar</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="small muted" style={{ margin: '6px 4px 14px' }}>Para abastecer sozinho: em Divisões, aponte um pote para este plano; ou vincule um investimento a ele.</div>

      <div className="section-title">Ações (o que fazer) <button className="link-btn" onClick={() => setAction('new')}>+ Ação</button></div>
      {d.actions.length === 0 ? <div className="card small muted">Ações financeiras ("guardar R$ 500 todo dia 10") se marcam sozinhas quando o dinheiro acontece. As outras ("tirar o visto") você tica aqui.</div> : (
        <div className="list">
          {[...openActs, ...doneActs].map((a) => (
            <div key={a.id} className="row" style={{ opacity: a.done ? 0.6 : 1 }}>
              <button className="icon-dot" style={{ border: 0, cursor: 'pointer', background: a.done ? 'color-mix(in srgb, var(--green) 22%, transparent)' : a.late ? 'color-mix(in srgb, var(--red) 18%, transparent)' : undefined }} disabled={busy} onClick={() => toggle(a)}>{a.done ? '✓' : '☐'}</button>
              <button className="grow" style={{ textAlign: 'left', background: 'none', border: 0, cursor: 'pointer', color: 'inherit', padding: 0 }} onClick={() => setAction(a)}>
                <div className="title" style={{ textDecoration: a.done ? 'line-through' : undefined }}>{a.title}</div>
                <div className="meta" style={{ color: a.late ? 'var(--red)' : undefined }}>
                  {a.kind === 'recorrente' ? (a.recurrence === 'mensal' ? `todo mês${a.recurDay ? `, dia ${a.recurDay}` : ''}` : `toda semana${a.recurDay != null ? `, ${DOW[a.recurDay]}` : ''}`) : a.dueDate ? `até ${fmt(a.dueDate)}` : 'sem prazo'}
                  {a.owner ? ` · ${a.owner}` : ''}{a.amountCents ? ` · ${money(a.amountCents)}${a.goalName ? ` → ${a.goalName}` : ''}` : ''}
                  {a.done && a.auto ? ' · ✓ sozinha' : ''}{!a.done && a.contributedCents != null && a.amountCents ? ` · ${money(a.contributedCents)} de ${money(a.amountCents)} este período` : ''}{a.late ? ' · atrasada' : ''}
                </div>
              </button>
            </div>
          ))}
        </div>
      )}

      {plan === 'new' && <PlanForm dreamId={d.id} icon={d.icon} onClose={() => { setPlan(null); reload(); notifyChanged() }} />}
      {plan === 'link' && <LinkGoalSheet dreamId={d.id} goals={unlinkedGoals} onClose={() => { setPlan(null); reload(); notifyChanged() }} />}
      {plan && plan !== 'new' && plan !== 'link' && <GoalForm goal={plan} onClose={() => { setPlan(null); reload() }} />}
      {add && <GoalAdd goal={add} onClose={() => { setAdd(null); reload() }} />}
      {action && <ActionForm dreamId={d.id} a={action === 'new' ? null : action} plans={d.plans} members={members} onClose={() => { setAction(null); reload(); notifyChanged() }} />}
    </Sheet>
  )
}

function PlanForm({ dreamId, icon, onClose }: { dreamId: string; icon: string; onClose: () => void }) {
  const [v, setV] = useState({ name: '', targetCents: null as number | null, deadline: '' })
  const { busy, error, run } = useSubmit()
  const save = () => run(async () => {
    if (!v.name.trim()) throw new Error('Dê um nome ao plano.')
    if (!v.targetCents) throw new Error('Informe o valor.')
    await api(`/dreams/${dreamId}/plans`, { body: { name: v.name, icon, targetCents: v.targetCents, deadline: v.deadline || '' } })
    onClose()
  })
  return (
    <Sheet title="Novo plano" onClose={onClose} action={<button className="link-btn" style={{ fontWeight: 600 }} disabled={busy} onClick={save}>Salvar</button>}>
      <Field label="O que é"><input className="input" value={v.name} placeholder="Ex.: Passagens, Entrada do apê" autoFocus onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="Quanto custa"><MoneyField cents={v.targetCents} onChange={(c) => setV({ ...v, targetCents: c })} /></Field>
      <Field label="Até quando (opcional)"><input className="input" type="date" value={v.deadline} onChange={(e) => setV({ ...v, deadline: e.target.value })} /></Field>
      <div className="small muted" style={{ marginBottom: 12 }}>Com prazo, o app calcula quanto guardar por mês. O plano é uma meta: dá para vincular investimentos e potes das divisões a ele.</div>
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={save}>Criar plano</button>
    </Sheet>
  )
}

function LinkGoalSheet({ dreamId, goals, onClose }: { dreamId: string; goals: any[]; onClose: () => void }) {
  const { busy, error, run } = useSubmit()
  return (
    <Sheet title="Ligar meta existente" onClose={onClose}>
      <ErrorBox error={error} />
      <div className="list">
        {goals.map((g) => (
          <button key={g.id} className="row" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, cursor: 'pointer' }} disabled={busy} onClick={() => run(async () => { await api(`/dreams/${dreamId}/plans`, { body: { goalId: g.id } }); onClose() })}>
            <div className="icon-dot">{g.icon}</div>
            <div className="grow"><div className="title">{g.name}</div><div className="meta">{money(g.currentCents)} de {money(g.targetCents)}</div></div>
            <span className="chev">›</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

function ActionForm({ dreamId, a, plans, members, onClose }: { dreamId: string; a: Action | null; plans: Plan[]; members: string[]; onClose: () => void }) {
  const [v, setV] = useState({
    title: a?.title ?? '', kind: (a?.kind ?? 'unica') as 'unica' | 'recorrente', owner: a?.owner ?? '', dueDate: a?.dueDate?.slice(0, 10) ?? '',
    recurrence: (a?.recurrence ?? 'mensal') as 'semanal' | 'mensal', recurDay: a?.recurDay != null ? String(a.recurDay) : '', financial: !!a?.amountCents,
    amountCents: a?.amountCents ?? null as number | null, goalId: a?.goalId ?? plans[0]?.id ?? '',
  })
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }))
  const { busy, error, run } = useSubmit()
  const save = () => run(async () => {
    if (!v.title.trim()) throw new Error('Descreva a ação.')
    if (v.financial && !v.amountCents) throw new Error('Informe o valor da ação financeira.')
    const body = {
      title: v.title, kind: v.kind, owner: v.owner || null, dueDate: v.kind === 'unica' ? v.dueDate || '' : '',
      recurrence: v.kind === 'recorrente' ? v.recurrence : null, recurDay: v.kind === 'recorrente' && v.recurDay !== '' ? Number(v.recurDay) : null,
      amountCents: v.financial ? v.amountCents : null, goalId: v.financial && v.goalId ? v.goalId : null,
    }
    if (a) await api(`/actions/${a.id}`, { method: 'PATCH', body })
    else await api(`/dreams/${dreamId}/actions`, { body })
    onClose()
  })
  return (
    <Sheet title={a ? 'Editar ação' : 'Nova ação'} onClose={onClose} action={<button className="link-btn" style={{ fontWeight: 600 }} disabled={busy} onClick={save}>Salvar</button>}>
      <Field label="O que fazer"><input className="input" value={v.title} placeholder="Ex.: Tirar o visto, Guardar para as passagens" autoFocus={!a} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="field"><span>Quando</span></div>
      <Segmented value={v.kind} onChange={(kind) => set({ kind })} options={[['unica', 'Uma vez'], ['recorrente', 'Recorrente']]} />
      {v.kind === 'unica' ? (
        <Field label="Prazo (opcional)"><input className="input" type="date" value={v.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></Field>
      ) : (
        <div className="row-fields">
          <Field label="Repete">
            <select className="input" value={v.recurrence} onChange={(e) => set({ recurrence: e.target.value as any, recurDay: '' })}>
              <option value="mensal">Todo mês</option><option value="semanal">Toda semana</option>
            </select>
          </Field>
          <Field label={v.recurrence === 'mensal' ? 'Dia do mês' : 'Dia da semana'}>
            <select className="input" value={v.recurDay} onChange={(e) => set({ recurDay: e.target.value })}>
              <option value="">Qualquer</option>
              {v.recurrence === 'mensal' ? Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>) : DOW.map((n, i) => <option key={i} value={i}>{n}</option>)}
            </select>
          </Field>
        </div>
      )}
      {members.length > 0 && (
        <Field label="Quem faz">
          <select className="input" value={v.owner} onChange={(e) => set({ owner: e.target.value })}>
            <option value="">Qualquer um</option>
            {members.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
      )}
      <div className="check"><span><b>Ação financeira</b><br /><span className="small muted">Tem um valor e cai em um plano. Marca sozinha quando o dinheiro entra no plano no período.</span></span><Switch checked={v.financial} onChange={(financial) => set({ financial })} /></div>
      {v.financial && (
        <>
          <Field label={v.kind === 'recorrente' ? `Quanto por ${v.recurrence === 'mensal' ? 'mês' : 'semana'}` : 'Quanto'}><MoneyField cents={v.amountCents} onChange={(c) => set({ amountCents: c })} /></Field>
          <Field label="Em qual plano">
            <select className="input" value={v.goalId} onChange={(e) => set({ goalId: e.target.value })}>
              <option value="">Nenhum (só marcar)</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name}</option>)}
            </select>
          </Field>
        </>
      )}
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={save}>Salvar</button>
      {a && <button className="btn danger block" style={{ marginTop: 8 }} disabled={busy} onClick={() => confirm('Excluir esta ação?') && run(async () => { await api(`/actions/${a.id}`, { method: 'DELETE' }); onClose() })}>Excluir ação</button>}
    </Sheet>
  )
}

function ReviewSheet({ onClose }: { onClose: () => void }) {
  const { data, reload } = useApi<{ snapshot: any; review: any | null; history: any[] }>('/dreams/review/current')
  const ai = useApi<{ configured: boolean }>('/ai/status')
  const [mood, setMood] = useState<'bem' | 'ok' | 'dificil' | ''>('')
  const [notes, setNotes] = useState('')
  const [useAi, setUseAi] = useState(true)
  const { busy, error, run } = useSubmit()
  useEffect(() => { if (data?.review) { setMood(data.review.mood ?? ''); setNotes(data.review.notes ?? '') } }, [data?.review])
  if (!data) return <Sheet title="Revisão semanal" onClose={onClose}><Spinner /></Sheet>
  const s = data.snapshot
  const save = () => run(async () => { await api('/dreams/review', { body: { mood: mood || null, notes: notes || null, useAi: useAi && !!ai.data?.configured } }); notifyChanged(); reload() })
  return (
    <Sheet title="Revisão semanal" onClose={onClose}>
      <div className="small muted" style={{ marginBottom: 10 }}>Semana de {fmt(s.week)} a {fmt(s.weekEnd)}</div>
      <div className="grid grid-2" style={{ marginBottom: 12 }}>
        <div className="card stat"><div className="label">Ações feitas</div><div className="value num" style={{ fontSize: 22 }}>{s.actionsDoneWeek}</div><div className="small muted">{s.actionsOpen} abertas{s.actionsLate ? `, ${s.actionsLate} atrasadas` : ''}</div></div>
        <div className="card stat"><div className="label">Guardado no mês</div><div className="value num" style={{ fontSize: 22, color: s.onPace == null ? undefined : s.onPace >= 1 ? 'var(--green)' : s.onPace >= 0.6 ? 'var(--orange)' : 'var(--red)' }}>{money(s.savedMonthCents)}</div>
          <div className="small muted">{s.neededMonthCents > 0 ? `de ${money(s.neededMonthCents)} · ${pct(s.onPace)} do ritmo` : `${money(s.savedWeekCents)} nesta semana`}</div></div>
      </div>
      {s.dreams.length > 0 && (
        <div className="list" style={{ marginBottom: 12 }}>
          {s.dreams.map((d: any) => (
            <div key={d.id} className="row">
              <div className="icon-dot">{d.icon}</div>
              <div className="grow"><div className="title">{d.name} <span className="muted small">{d.progress != null ? pct(d.progress) : ''}</span></div>
                <div className="meta" style={{ color: d.actionsLate ? 'var(--red)' : undefined }}>{d.nextAction ? `→ ${d.nextAction.title}` : 'sem próxima ação'}{d.actionsLate ? ` · ${d.actionsLate} atrasadas` : ''}</div></div>
            </div>
          ))}
        </div>
      )}
      {data.review?.summary && <div className="info-box" style={{ marginBottom: 12 }}>📝 {data.review.summary}</div>}
      <div className="field"><span>Como foi a semana?</span></div>
      <Segmented value={mood || 'ok'} onChange={(m) => setMood(m as any)} options={[['bem', '😀 Bem'], ['ok', '🙂 Ok'], ['dificil', '😓 Difícil']]} />
      <Field label="Anotações (opcional)"><textarea className="input" rows={3} value={notes} placeholder="O que travou, o que ajudou, decisões…" onChange={(e) => setNotes(e.target.value)} /></Field>
      {ai.data?.configured && <div className="check"><span><b>Resumo com IA</b><br /><span className="small muted">Usa a sua chave configurada em Ajustes.</span></span><Switch checked={useAi} onChange={setUseAi} /></div>}
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={save}>{busy ? 'Salvando…' : data.review ? 'Refazer a revisão' : 'Concluir revisão'}</button>
      {data.history.length > 1 && (
        <>
          <div className="section-title" style={{ marginTop: 18 }}>Semanas anteriores</div>
          <div className="list">
            {data.history.filter((h: any) => h.weekStart !== s.week).map((h: any) => (
              <div key={h.weekStart} className="row"><div className="grow"><div className="title">{fmt(h.weekStart)} {h.mood === 'bem' ? '😀' : h.mood === 'dificil' ? '😓' : '🙂'}</div><div className="meta" style={{ whiteSpace: 'normal' }}>{h.summary}</div></div></div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}
