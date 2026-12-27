import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addIncome, ensurePeriod, update, useSt, useStore } from '../store'
import type { Currency, Session, State, TaxLine, TaxMonth } from '../types'
import { bankAmount, fillTransfer, lineFormula } from '../taxes'
import { tr, trn, getLang } from '../i18n'
import { BOUGHT_RE, budgetAccs, fitSize,
  diffDays, fmt, fmtCur, numText, periodFromKey, parseNum, revenueFromIncome, toMain, fmtClock, fmtDay, fmtHours, hours, monthKey, seriesOf, repeatCopy, sessionMain, ensureFees, isSkipped, fmtSum, needsRate, monthName, nextMonth, periodOf, prevMonth, r2, sessionAmt, sessionCur, shiftPeriod, summarize, taxFor, today, uid,
  setTaxPaid, isZus, zusOn, zusCalc, taxLinesOf, lineEndsIn, taxPays, monthRevenue, periodEnd, partsName, periodLabel, taxPeriod, addMonths, lagOf, dayOf, periodMonths, lineAmounts, curOptions, curSign, fmtTax, usesCosts, costsFor, autoCalc, isPit,
  lineName, hasRate
} from '../lib'
import { C, Chips, closeSheet, Field, Header, Icon, List, openSheet, popSheet, pushSheet, Row, Sheet, toast, registerSubs, useUi } from '../ui'
import { FormSheet, type FieldDef } from '../form'
import { Credits } from './Credits'
import { MoveToSavings, openMove, Savings } from './Savings'
import { nbpRateForInvoice } from '../rates'
import { ord, Subscriptions } from './Subscriptions'
import { Classes } from './Classes'
import { Selfcare } from './Selfcare'

const SUBTABS: [string, string][] = [['budget', 'Budget'], ['work', 'Work'], ['taxes', 'Taxes'], ['selfcare', 'Selfcare'], ['classes', 'Classes'], ['subs', 'Subscriptions'], ['credits', 'Credits'], ['savings', 'Savings']]
registerSubs('money', SUBTABS.map((x) => x[0]))

export const Money = () => {
  const sub = useUi((u) => u.sub.money)
  const setSub = useUi((u) => u.setSub)
  const title = sub === 'work' ? 'Work' : sub === 'taxes' ? 'Taxes' : sub === 'credits' ? 'Credits' : sub === 'savings' ? 'Savings' : sub === 'subs' ? 'Subscriptions' : sub === 'selfcare' ? 'Selfcare' : sub === 'classes' ? 'Classes' : 'Budget'
  return (
    <div className="screen">
      <Header sub="Money" title={title} />
      <Chips items={SUBTABS} value={sub as any} onChange={setSub} swipe />
      {sub === 'budget' && <Budget />}
      {sub === 'work' && <Work />}
      {sub === 'taxes' && <Taxes />}
      {sub === 'credits' && <Credits />}
      {sub === 'savings' && <Savings />}
      {sub === 'subs' && <Subscriptions />}
      {sub === 'selfcare' && <Selfcare />}
      {sub === 'classes' && <Classes />}
    </div>
  )
}

// ================= BUDGET =================
// Mandatory paid › a merged selfcare line: every payment in it, tap one to edit
const CarePaid = ({ ids, pkey, onEdit }: { ids: string[]; pkey: string; onEdit: (id: string) => void }) => {
  const st = useSt()
  const items = summarize(st, pkey).items.filter((i) => ids.includes(i.id)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  if (!items.length) return null
  return (
    <Sheet title={items[0].label}>
      <List>
        {items.map((i) => (
          <Row key={i.id} dot={C.closet} title={i.date ? fmtDay(i.date) : i.label} trail={!i.currency || i.currency === st.settings.mainCur ? fmt(i.amount) : fmtCur(i.amount, i.currency)} onClick={() => onEdit(i.id)} />
        ))}
      </List>
    </Sheet>
  )
}
// an expense already paid: switched to Paid in its edit form (one-off purchases from Supplies/Closet/Selfcare count as paid)
const isPaid = (i: { paid?: boolean; oneOff?: boolean }) => i.paid ?? !!i.oneOff
const Budget = () => {
  const st = useSt()
  const [key, setKey] = useState(() => periodOf(today(), st.settings).key)
  const s = summarize(st, key)
  const isNow = today() >= s.info.start && today() <= s.info.end
  const pct = s.income > 0 ? Math.max(0, Math.min(1, (s.fixed + s.spent + s.saved + s.carryOut) / s.income)) : 0

  const editItem = (id?: string, kind: 'income' | 'expense' = 'expense') => {
    const it = s.items.find((i) => i.id === id)
    openSheet(
      <FormSheet
        title={it ? 'Edit' : kind === 'income' ? 'Money in' : 'Mandatory expense'}
        initial={it ? { currency: st.settings.mainCur, ...it, paid: isPaid(it), repeat: !!it.repeat } : { kind, currency: st.settings.mainCur, date: kind === 'income' ? s.info.start : undefined, repeat: false }}
        fields={[
          { key: 'label', label: 'Name', type: 'text' },
          { key: 'amount', label: 'Amount', type: 'number' },
          { key: 'currency', label: 'Currency', type: 'select', options: curOptions(st.settings, it?.currency) },
          ...((it?.kind ?? kind) === 'income'
            ? (it?.fromClient
                ? ([{ key: 'date', label: 'Date', type: 'date' }] as const)
                : ([{ key: 'date', label: 'Date', type: 'date' }, { key: 'repeat', label: 'Repeat every month', type: 'toggle' }, { key: 'taxable', label: 'Counts as business revenue (for taxes)?', type: 'toggle' }] as const))
            : usesCosts(st.settings)
              ? ([{ key: 'repeat', label: 'Repeat every month', type: 'toggle' }, { key: 'paid', label: 'Paid', type: 'toggle' }, { key: 'cost', label: 'Business cost (for taxes)?', type: 'toggle' }] as const)
              : ([{ key: 'repeat', label: 'Repeat every month', type: 'toggle' }, { key: 'paid', label: 'Paid', type: 'toggle' }] as const))
        ]}
        onSave={(v) => {
          // a dated entry always lives in the half its date belongs to, whichever half it was added from
          const target = v.date ? periodOf(v.date, st.settings).key : key
          const repeat = !it?.fromClient && !!v.repeat
          update((d) => {
            const p = ensurePeriod(d, key)
            const data = { label: v.label, amount: v.amount ?? 0, currency: v.currency ?? d.settings.mainCur, date: v.date, ...(it?.fromClient ? {} : { taxable: v.taxable, repeat }), ...((it?.kind ?? kind) === 'expense' ? { paid: !!v.paid, cost: usesCosts(d.settings) ? (v.cost ? true : undefined) : it?.cost } : {}) }
            const item = it ? { ...p.items.find((x) => x.id === it.id)!, ...data } : { id: uid(), kind, ...data }
            if (it) p.items = p.items.filter((x) => x.id !== it.id)
            ensurePeriod(d, target).items.push(item as any)
            // repeat switched on: a copy goes into the months after that are already set up (later ones copy it by themselves);
            // switched off: the copies after this one go
            const ser = seriesOf(item.id)
            const later = Object.keys(d.periods).filter((k) => k > target)
            if (repeat && !it?.repeat) {
              for (const k of later) if (k.slice(8) === target.slice(8) && !d.periods[k].items.some((x) => seriesOf(x.id) === ser)) d.periods[k].items.push(repeatCopy(item as any, k))
            } else if (!repeat && it?.repeat) {
              for (const k of later) d.periods[k].items = d.periods[k].items.filter((x) => seriesOf(x.id) !== ser)
            }
          })
          if (target !== key) toast(tr('Moved to {x}', { x: periodFromKey(target, st.settings).label }))
        }}
        onDelete={it ? () => {
          if (it.repeat) { pushSheet(<DeleteRepeat label={it.label} id={it.id} pkey={key} />); return false }
          update((d) => { const p = ensurePeriod(d, key); p.items = p.items.filter((x) => x.id !== it.id) })
        } : undefined}
      />
    )
  }
  const editSpend = (id?: string) => {
    const sp = st.spends.find((x) => x.id === id)
    openSheet(<SpendSheet id={id} initial={sp} />)
  }

  // foreign amounts: "€25.00" with the main-currency value under it (at the rate of its day)
  const amt = (x: { amount: number; currency?: Currency; date?: string }) => !x.currency || x.currency === st.settings.mainCur ? fmt(x.amount) : <span style={{ textAlign: 'right', display: 'block' }}>{fmtCur(x.amount, x.currency)}<br /><span className="t13 muted" style={{ fontWeight: 400 }}>{fmt(toMain(st.settings, x.amount, x.currency, x.date ?? s.info.end))}</span></span>
  // regular (repeating) money in dated after today waits in "Expected income in budget"; on its date it moves to "Came in"
  const upcoming = (i: { repeat?: boolean; date?: string }) => !!i.repeat && !!i.date && i.date > today()
  const incomes = s.items.filter((i) => i.kind === 'income' && !upcoming(i))
  const expIncomes = s.items.filter((i) => i.kind === 'income' && upcoming(i))
  const isBought = (i: { bought?: boolean; label: string }) => !!i.bought || BOUGHT_RE.test(i.label)
  const expenses = s.items.filter((i) => i.kind === 'expense' && !isBought(i) && !isPaid(i))
  const paidItems = s.items.filter((i) => i.kind === 'expense' && !isBought(i) && isPaid(i))
  // paid selfcare of the same kind (logged from Selfcare; older ones matched by name) → one line
  const careNames = new Set((st.selfcare ?? []).map((x) => x.name))
  const careKey = (i: (typeof paidItems)[number]) => i.care ?? (i.oneOff && careNames.has(i.label) ? 'n:' + i.label : undefined)
  const careGroups = new Map<string, typeof paidItems>()
  for (const i of paidItems) { const k = careKey(i); if (k) careGroups.set(k, [...(careGroups.get(k) ?? []), i]) }
  // a paid line's dot = the colour of where it came from (older lines without `from` matched by their name / class payment)
  const classItems = new Set((st.classes ?? []).flatMap((c) => c.pays.map((p) => p.itemId)).filter(Boolean))
  const creditNames = (st.credits ?? []).map((c) => ' · ' + c.name)
  const closetNames = new Set(st.closet.map((x) => x.name))
  const paidDot = (i: (typeof paidItems)[number]) =>
    i.from === 'class' || classItems.has(i.id) ? C.money
    : careKey(i) || i.from === 'closet' || (i.oneOff && closetNames.has(i.label)) ? C.closet
    : i.from === 'credit' || (i.oneOff && creditNames.some((n) => i.label.endsWith(n))) ? C.money
    : C.line
  const paidRows: (typeof paidItems)[] = []
  for (const i of paidItems) {
    const k = careKey(i)
    const g = k ? careGroups.get(k)! : [i]
    if (g.length < 2) paidRows.push([i])
    else if (g[0] === i) paidRows.push(g)
  }
  const autoOut = s.auto.filter((a) => !a.income)
  const mainOf = (i: { amount: number; currency?: Currency; date?: string }) => toMain(st.settings, i.amount, i.currency, i.date ?? s.info.end)
  const plannedSum = autoOut.filter((a) => !a.paid).reduce((x, a) => x + a.amount, 0) + expenses.reduce((x, i) => x + mainOf(i), 0)
  const paidSum = autoOut.filter((a) => a.paid).reduce((x, a) => x + a.amount, 0) + paidItems.reduce((x, i) => x + mainOf(i), 0)
  const autoRow = (a: (typeof autoOut)[number]) => (
    <Row key={a.id} dot={a.kind === 'supplies' ? C.supplies : a.kind === 'care' ? C.closet : C.money} title={a.label} meta={a.meta} trail={fmt(a.amount)} onClick={() => a.kind === 'supplies' ? useUi.getState().go('supplies', a.id.replace('sup-', '')) : useUi.getState().go('money', a.kind === 'tax' ? 'taxes' : a.kind === 'subs' ? 'subs' : a.kind === 'care' ? 'selfcare' : a.kind === 'lessons' ? 'classes' : 'credits')} />
  )
  const bought = s.items.filter((i) => i.kind === 'expense' && isBought(i)).reverse().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  const boughtSum = bought.reduce((a, i) => a + toMain(st.settings, i.amount, i.currency, i.date ?? s.info.end), 0)
  // newest date first; within a day, last added on top (new spends are pushed to the end of st.spends; sort is stable)
  const spends = st.spends.filter((x) => x.date >= s.info.start && x.date <= s.info.end).reverse().sort((a, b) => b.date.localeCompare(a.date))
  const budgetMoves = budgetAccs(st).flatMap((a) => a.moves.filter((m) => m.budget && m.date >= s.info.start && m.date <= s.info.end).map((m) => ({ a, m }))).sort((x, y) => y.m.date.localeCompare(x.m.date))
  // moved into savings → "Moved to savings"; taken out and put back into the budget → "Came in" as "From savings"
  const toSavings = budgetMoves.filter(({ m }) => m.budget! > 0)
  const fromSavings = budgetMoves.filter(({ m }) => m.budget! < 0)
  return (
    <>
      <div className="between">
        <button className="btn soft sm" onClick={() => setKey(shiftPeriod(key, -1))}><Icon.chevL /></button>
        <div className="t17">{s.info.label}{isNow ? ' · ' + tr('now') : ''}</div>
        <button className="btn soft sm" onClick={() => setKey(shiftPeriod(key, 1))}><Icon.chevR /></button>
      </div>
      <div className="card money" style={{ gap: 8 }}>
        <div className="between" style={{ alignItems: 'flex-end' }}>
          <div className="col">
            <span className="t15 w5">{tr('Left this fortnight')}</span>
            <span className="big" style={{ fontSize: fitSize(fmt(s.left), 46, 8), color: s.left < 0 ? 'var(--alert)' : undefined }}>{fmt(s.left)}</span>
          </div>
          <div className="col" style={{ alignItems: 'flex-end' }}>
            <span className="t14 w5">{isNow ? trn(s.daysLeft, 'per day · {n} day left', 'per day · {n} days left') : tr('per day')}</span>
            <span className="mid" style={{ fontSize: fitSize(fmt(isNow ? s.perDay : s.left / (diffDays(s.info.start, s.info.end) + 1)), 23, 8) }}>{fmt(isNow ? s.perDay : s.left / (diffDays(s.info.start, s.info.end) + 1))}</span>
          </div>
        </div>
        <div className="bar"><div style={{ width: `${pct * 100}%` }} /></div>
        <span className="t14">{tr('Spent {a} of {b}', { a: fmt(s.fixed + s.spent), b: fmt(s.income) })}{s.saved ? ' · ' + tr('{a} to savings', { a: fmt(s.saved) }) : ''}{s.carryOut ? ' · ' + tr('{a} to next fortnight', { a: fmt(s.carryOut) }) : ''}</span>
        <div className="row" style={{ gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={() => openSheet(<MoveToSavings date={isNow ? today() : s.info.end} left={s.left} />)}>{tr('Move to savings')}</button>
          <button className="btn sm" onClick={() => openSheet(<CarryOver pkey={key} />)}>{tr('Move to next fortnight')}</button>
        </div>
      </div>
      <Fold id="in" open title="Came in" right={fmt(s.auto.filter((a) => a.income && !a.expected).reduce((x, a) => x + a.amount, 0) + incomes.reduce((x, i) => x + mainOf(i), 0) - fromSavings.reduce((x, { m }) => x + toMain(st.settings, m.budget!, m.budgetCur, m.date), 0) + s.carryIn)}>
        {s.auto.filter((a) => a.income && !a.expected).map((a) => (
          <Row key={a.id} dot={C.work} title={a.label} meta={a.meta} trail={fmt(a.amount)} onClick={() => useUi.getState().go('money', 'work')} />
        ))}
        {incomes.map((i) => (
          <Row key={i.id} dot={i.fromClient ? C.work : C.money} title={i.label} meta={[i.date && fmtDay(i.date), i.repeat && tr('every month'), (i.fromClient || i.taxable) && tr('business revenue')].filter(Boolean).join(' · ')} trail={amt(i)} onClick={() => editItem(i.id)} />
        ))}
        {fromSavings.map(({ a, m }) => (
          <Row key={m.id} dot={C.money} title={tr('From savings')} meta={[fmtDay(m.date), st.savingsGone?.includes(a) && a.name, m.note].filter(Boolean).join(' · ')} trail={fmt(-toMain(st.settings, m.budget!, m.budgetCur, m.date))} onClick={() => openMove(a.id, m.id)} />
        ))}
        {s.carryIn > 0 && (
          <Row dot={C.money} title={tr('From last fortnight')} meta={periodFromKey(shiftPeriod(key, -1), st.settings).label} trail={fmt(s.carryIn)} onClick={() => openSheet(<CarryOver pkey={shiftPeriod(key, -1)} />)} />
        )}
        <Row title={<span className="muted">{tr('+ Add money in')}</span>} onClick={() => editItem(undefined, 'income')} />
      </Fold>
      {(s.auto.some((a) => a.expected && a.counted) || expIncomes.length > 0) && (
        <Fold id="exp-in" open title="Expected income in budget" right={fmt(s.auto.filter((a) => a.expected && a.counted).reduce((x, a) => x + a.amount, 0) + expIncomes.reduce((x, i) => x + mainOf(i), 0))}>
          {s.auto.filter((a) => a.expected && a.counted).map((a) => (
            <Row key={a.id} dot={C.line} title={a.label} meta={a.meta} trail={fmt(a.amount)} onClick={() => useUi.getState().go('money', 'work')} />
          ))}
          {expIncomes.map((i) => (
            <Row key={i.id} dot={C.line} title={i.label} meta={[i.date && fmtDay(i.date), tr('every month'), i.taxable && tr('business revenue')].filter(Boolean).join(' · ')} trail={amt(i)} onClick={() => editItem(i.id)} />
          ))}
        </Fold>
      )}
      {s.auto.some((a) => a.expected && !a.counted) && (
        <Fold id="exp-out" open title="Expected income not in budget" right={<span className="muted">{fmt(s.auto.filter((a) => a.expected && !a.counted).reduce((x, a) => x + a.amount, 0))}</span>}>
          {s.auto.filter((a) => a.expected && !a.counted).map((a) => (
            <Row key={a.id} dot={C.line} title={a.label} meta={a.meta} trail={<span className="muted">{fmt(a.amount)}</span>} onClick={() => useUi.getState().go('money', 'work')} />
          ))}
        </Fold>
      )}
      <Fold id="planned" open title="Mandatory planned" right={fmt(plannedSum)}>
        {autoOut.filter((a) => !a.paid).map(autoRow)}
        {expenses.map((i) => (
          <Row key={i.id} dot={C.line} title={i.label} meta={[i.repeat && tr('every month'), i.cost && tr('business cost')].filter(Boolean).join(' · ') || undefined} trail={amt(i)} onClick={() => editItem(i.id)} />
        ))}
        <Row title={<span className="muted">{tr('+ Add mandatory expense')}</span>} onClick={() => editItem(undefined, 'expense')} />
      </Fold>
      {paidSum > 0 || autoOut.some((a) => a.paid) || paidItems.length > 0 ? (
        <Fold id="paid" open title="Mandatory paid" right={fmt(paidSum)}>
          {autoOut.filter((a) => a.paid).map(autoRow)}
          {paidRows.map((g) => {
            const i = g[0]
            if (g.length === 1) return <Row key={i.id} dot={paidDot(i)} title={i.label} meta={[i.date && fmtDay(i.date), i.cost && tr('business cost')].filter(Boolean).join(' · ') || undefined} trail={amt(i)} onClick={() => editItem(i.id)} />
            const total = g.reduce((x, y) => x + mainOf(y), 0)
            const cur = g.every((y) => y.currency === i.currency) ? i.currency : undefined
            const sum = cur && cur !== st.settings.mainCur ? fmtCur(g.reduce((x, y) => x + y.amount, 0), cur) : fmt(total)
            return <Row key={i.id} dot={C.closet} title={i.label} meta={trn(g.length, '{n} time', '{n} times') + ' · ' + sum} trail={fmt(total)} onClick={() => openSheet(<CarePaid ids={g.map((y) => y.id)} pkey={key} onEdit={editItem} />)} />
          })}
        </Fold>
      ) : null}
      {bought.length > 0 && (
        <Fold id="bought" title="Supplies bought" right={fmt(boughtSum)}>
          {bought.map((i) => (
            <Row key={i.id} dot={C.supplies} title={i.label.replace(BOUGHT_RE, '')} meta={[i.date && fmtDay(i.date), i.cost && tr('business cost')].filter(Boolean).join(' · ') || undefined} trail={amt(i)} onClick={() => editItem(i.id)} />
          ))}
        </Fold>
      )}
      {toSavings.length > 0 && (
        <Fold id="saved" title="Moved to savings" right={fmt(s.saved)}>
          {toSavings.map(({ a, m }) => (
            <Row key={m.id} dot={C.money} title={a.name} meta={[fmtDay(m.date), m.note].filter(Boolean).join(' · ')} trail={fmt(toMain(st.settings, m.budget!, m.budgetCur, m.date))} onClick={() => openMove(a.id, m.id)} />
          ))}
        </Fold>
      )}
      <Fold id="spent" title="Day-to-day spending" right={fmt(s.spent)}>
        {spends.length ? spends.map((x) => (
          <Row key={x.id} title={x.note || tr('Spending')} meta={[fmtDay(x.date), x.cost && tr('business cost')].filter(Boolean).join(' · ')} trail={amt(x)} onClick={() => editSpend(x.id)} />
        )) : <div className="list-empty">{tr('Nothing logged yet.')}</div>}
        <MergeSpends spends={spends} date={isNow ? today() : s.info.end} />
      </Fold>
      <button className="btn full soft" onClick={() => editSpend()}>{tr('+ Log spending')}</button>
    </>
  )
}

// Budget › Left this fortnight › Move to next fortnight: an amount (the leftover to start with) leaves this half and
// comes in to the next one as "From last fortnight"; one amount per half — saving again changes it, Delete takes it back
const CarryOver = ({ pkey }: { pkey: string }) => {
  const st = useSt()
  const main = st.settings.mainCur
  const s = summarize(st, pkey)
  const c = st.periods[pkey]?.carry
  const cur = c?.cur ?? main
  const next = periodFromKey(shiftPeriod(pkey, 1), st.settings).label
  return (
    <FormSheet title="Move to next fortnight" saveLabel={c ? 'Save' : 'Move'} twoTap
      initial={{ amount: c ? c.amount : Math.max(0, r2(s.left)) }}
      fields={[{ key: 'amount', label: tr('Amount ({x})', { x: curSign(cur) }), type: 'number' }]}
      extra={<span className="t14 muted">{tr('Left this fortnight: {a}. The money goes into the budget for {x}.', { a: fmt(s.left + s.carryOut), x: next })}</span>}
      onSave={(v) => {
        update((d) => { const p = ensurePeriod(d, pkey); if (v.amount > 0) p.carry = { amount: v.amount, cur }; else delete p.carry })
        if (v.amount > 0 && !c) toast(tr('Moved to {x}', { x: next }))
      }}
      onDelete={c ? () => update((d) => { if (d.periods[pkey]) delete d.periods[pkey].carry }) : undefined}
    />
  )
}

// deleting a line that repeats every month: just this one, or this one and every copy after it
const DeleteRepeat = ({ label, id, pkey }: { label: string; id: string; pkey: string }) => {
  const ser = seriesOf(id)
  const del = (after: boolean) => {
    update((d) => {
      const p = ensurePeriod(d, pkey)
      // just this one: next month's same half is set up first, so it still gets its copy and the series carries on
      if (!after) ensurePeriod(d, shiftPeriod(shiftPeriod(pkey, 1), 1))
      p.items = p.items.filter((x) => x.id !== id)
      if (after) for (const k of Object.keys(d.periods)) if (k > pkey) d.periods[k].items = d.periods[k].items.filter((x) => seriesOf(x.id) !== ser)
    })
    closeSheet()
  }
  return (
    <Sheet title={tr('Delete {x}?', { x: label })} onBack={popSheet}>
      <div className="t15 muted">{tr('It repeats every month. Delete just this one, or this one and all the months after it?')}</div>
      <button className="btn full soft" onClick={() => del(false)}>{tr('Just this one')}</button>
      <button className="btn full soft" onClick={() => del(true)}>{tr('This and all months after')}</button>
    </Sheet>
  )
}

// footer of Day-to-day spending: spends with the same "what for" become one, dated the day they're merged (two taps).
// Same currency: stays in it. Different ones: summed in the main currency, each at the rate of its own day
// (a currency with no rate yet only merges with itself)
const spendKey = (s: State['settings'], x: State['spends'][number]) => (x.note || 'Spending').trim().toLowerCase() + '|' + (hasRate(s, x.currency ?? s.mainCur) ? '' : x.currency) + (x.cost ? '|cost' : '')
const MergeSpends = ({ spends, date }: { spends: State['spends']; date: string }) => {
  const [sure, setSure] = useState(false)
  const s = useStore((z) => z.st.settings)
  const keyOf = (x: State['spends'][number]) => spendKey(s, x)
  const counts = new Map<string, number>()
  for (const x of spends) counts.set(keyOf(x), (counts.get(keyOf(x)) ?? 0) + 1)
  if (![...counts.values()].some((n) => n > 1)) return null
  const merge = () => {
    const ids = new Set(spends.map((x) => x.id))
    update((d) => {
      const groups = new Map<string, typeof d.spends>()
      for (const x of d.spends) if (ids.has(x.id) && counts.get(keyOf(x))! > 1) groups.set(keyOf(x), [...(groups.get(keyOf(x)) ?? []), x])
      const gone = new Set([...groups.values()].flat().map((x) => x.id))
      d.spends = d.spends.filter((x) => !gone.has(x.id))
      for (const g of groups.values()) {
        const same = g.every((x) => (x.currency ?? s.mainCur) === (g[0].currency ?? s.mainCur))
        const sum = g.reduce((a, x) => a + (same ? x.amount : toMain(s, x.amount, x.currency, x.date)), 0)
        d.spends.push({ id: uid(), amount: Math.round(sum * 100) / 100, currency: same ? g[0].currency : s.mainCur, note: g[0].note, date, ...(g[0].cost ? { cost: true } : {}) })
      }
    })
    setSure(false)
    toast('Merged')
  }
  return <Row title={<span className={sure ? undefined : 'muted'}>{sure ? tr('Tap again to merge') : tr('Merge identical spends')}</span>} onClick={() => sure ? merge() : setSure(true)} />
}

// a block that folds on tap (Budget, paid-off credits); how it was left (open or folded) is kept in settings.folds and comes back next time
export const Fold = ({ id, open: dflt = false, title, right, children }: { id: string; open?: boolean; title: string; right: ReactNode; children: ReactNode }) => {
  const open = useStore((z) => z.st.settings.folds?.[id]) ?? dflt
  const setOpen = (v: boolean) => update((d) => { d.settings.folds = { ...d.settings.folds, [id]: v } })
  return (
    <div className="list">
      <button className="list-h" style={{ width: '100%', paddingBottom: open ? undefined : 8 }} onClick={() => setOpen(!open)}>
        <span className="t17 row" style={{ gap: 6 }}>{tr(title)} <span className="muted" style={{ display: 'inline-flex', transform: open ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }}><Icon.chevR /></span></span>
        <span className="t14 w5 muted">{right}</span>
      </button>
      {open && children}
    </div>
  )
}

export const SpendSheet = ({ id, initial }: { id?: string; initial?: any }) => (
  <FormSheet
    title={id ? 'Edit spending' : 'Log spending'}
    initial={initial ? { currency: useStore.getState().st.settings.mainCur, ...initial } : { date: today(), currency: useStore.getState().st.settings.mainCur }}
    fields={[
      { key: 'amount', label: 'How much', type: 'number' },
      { key: 'currency', label: 'Currency', type: 'select', options: curOptions(useStore.getState().st.settings, initial?.currency) },
      { key: 'note', label: 'What for (optional)', type: 'text', placeholder: 'coffee, taxi…', suggest: ['Eat out', 'Delivery (food)', 'Taxi', 'Coffee', 'Movies', 'Meds', 'Clothes', 'Gifts', 'Travel'].map((x) => (x === 'Delivery (food)' && getLang() === 'en' ? 'Delivery' : tr(x))) },
      { key: 'date', label: 'Date', type: 'date' },
      ...(usesCosts(useStore.getState().st.settings) ? [{ key: 'cost', label: 'Business cost (for taxes)?', type: 'toggle' } as const] : [])
    ]}
    onSave={(v) => {
      if (!v.amount) return
      const cost = usesCosts(useStore.getState().st.settings) ? (v.cost ? true : undefined) : initial?.cost
      update((d) => {
        if (id) Object.assign(d.spends.find((x) => x.id === id)!, { amount: v.amount, currency: v.currency ?? d.settings.mainCur, note: v.note ?? '', date: v.date, cost })
        else d.spends.push({ id: uid(), amount: v.amount, currency: v.currency ?? d.settings.mainCur, note: v.note ?? '', date: v.date || today(), ...(cost ? { cost } : {}) })
      })
      toast('Logged')
    }}
    onDelete={id ? () => update((d) => { d.spends = d.spends.filter((x) => x.id !== id) }) : undefined}
  />
)

// ================= WORK =================
const useNow = (on: boolean) => {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

export const stopTimer = (st: State) => {
  if (!st.timer) return
  const t = st.timer
  const end = new Date().toISOString()
  update((d) => {
    if ((new Date(end).getTime() - new Date(t.startedAt).getTime()) / 60000 >= 1)
      d.sessions.push({ id: uid(), clientId: t.clientId, task: t.task, start: t.startedAt, end, invoiced: false, paid: false })
    d.timer = null
  })
  toast(tr('Saved to {x}', { x: st.clients.find((c) => c.id === t.clientId)?.name ?? tr('client') }))
}

export const StartTimerSheet = () => {
  const st = useSt()
  const clients = st.clients.filter((c) => !c.archived && (c.kind ?? 'hourly') === 'hourly')
  const last = [...st.sessions].sort((a, b) => b.start.localeCompare(a.start))[0]
  const [cid, setCid] = useState(last?.clientId ?? clients[0]?.id)
  const lastTask = [...st.sessions].filter((s) => s.clientId === cid).sort((a, b) => b.start.localeCompare(a.start))[0]?.task
  const [task, setTask] = useState('')
  return (
    <Sheet title="Start work timer">
      {!clients.length && <div className="t15 muted">{tr('No clients yet. Add one in Money → Work → “+ Add client”.')}</div>}
      <div className="field"><label>{tr('Client')}</label>
        <div className="seg">{clients.map((c) => <button key={c.id} className={'chip' + (cid === c.id ? ' on' : '')} onClick={() => setCid(c.id)}>{c.name}</button>)}</div>
      </div>
      <div className="field"><label>{tr('Task')}</label>
        <input className="input" value={task} placeholder={lastTask ?? tr('What are you working on?')} onChange={(e) => setTask(e.target.value)} />
        {lastTask && !task && <span className="t13 muted">{tr('Leave empty to continue “{x}”', { x: lastTask })}</span>}
      </div>
      <button className="btn full work" disabled={!cid} onClick={() => {
        update((d) => {
          if (d.timer) {
            const t = d.timer
            d.sessions.push({ id: uid(), clientId: t.clientId, task: t.task, start: t.startedAt, end: new Date().toISOString(), invoiced: false, paid: false })
          }
          d.timer = { clientId: cid!, task: task.trim() || lastTask || 'Work', startedAt: new Date().toISOString() }
        })
        closeSheet()
        useUi.getState().go('money', 'work')
      }}><Icon.play /> {tr('Start')}</button>
    </Sheet>
  )
}

const Work = () => {
  const st = useSt()
  const now = useNow(!!st.timer)
  const mk = monthKey(today())
  const t = st.timer
  const tc = t && st.clients.find((c) => c.id === t.clientId)
  const elapsed = t ? now - new Date(t.startedAt).getTime() : 0
  const clientStats = st.clients.filter((c) => !c.archived).map((c) => {
    const ss = st.sessions.filter((s) => s.clientId === c.id)
    const month = ss.filter((s) => monthKey(toLocalDate(s.start)) === mk)
    const mh = month.reduce((a, s) => a + hours(s), 0)
    const unInv = ss.filter((s) => !s.invoiced && !isSkipped(s))
    const unpaid = ss.filter((s) => s.invoiced && !s.paid)
    const eur = (l: Session[]) => fmtSum(st, l)
    const pln = (l: Session[]) => l.reduce((a, s) => a + sessionMain(st, s), 0)
    return { c, mh, monthEur: eur(month), monthPln: pln(month), unInv, unpaid, unInvEur: eur(unInv), unpaidEur: eur(unpaid), unpaidPln: pln(unpaid) }
  })
  const next = clientStats.find((x) => x.unpaid.length) ?? clientStats.find((x) => x.unInv.length)
  return (
    <>
      {t ? (
        <div className="card dark" style={{ gap: 6 }}>
          <div className="between t15 w5"><span>● {tr('Running')} · {tc?.name}</span><span>{tr('{x} / h', { x: fmtCur(tc?.rateEur ?? 0, tc?.cur ?? 'EUR', (tc?.rateEur ?? 0) % 1 !== 0) })}</span></div>
          <div className="big">{fmtClock(elapsed)}</div>
          <div className="t15">{t.task} · {tr('{x} so far', { x: fmtCur((elapsed / 3600000) * (tc?.rateEur ?? 0), tc?.cur ?? 'EUR') })}</div>
          <div className="row" style={{ paddingTop: 8 }}>
            <button className="btn work grow" onClick={() => stopTimer(st)}>{tr('Stop & save')}</button>
            <button className="btn ghost grow" onClick={() => openSheet(<StartTimerSheet />)}>{tr('Switch task')}</button>
          </div>
        </div>
      ) : (
        <button className="card work" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} onClick={() => openSheet(<StartTimerSheet />)}>
          <Icon.play size={22} />
          <span className="grow"><div className="t17">{tr('Start work timer')}</div><div className="t14 muted">{tr('Hours go straight onto the client’s invoice')}</div></span>
        </button>
      )}
      <List title="Clients" right={monthName(mk, true)}>
        {clientStats.map(({ c, mh, monthEur, monthPln, unInv, unpaid, unpaidEur, unInvEur }) => (
          <Row key={c.id} dot={C.work} title={c.name}
            meta={[c.kind === 'fixed' ? tr('{x} / month · on the {d}', { x: fmtCur(c.fixedEur ?? 0, c.fixedCur ?? 'EUR'), d: ord(c.payDay ?? 1) }) : c.kind === 'job' ? (monthPln ? tr('Jobs this month · {x}', { x: monthEur }) : tr('No jobs this month')) : mh ? `${fmtHours(mh)} · ${monthEur}` : tr('No hours this month'), unInv.length ? tr('{x} to invoice', { x: unInvEur }) : '', unpaid.length ? tr('{x} not paid yet', { x: unpaidEur }) : ''].filter(Boolean).join(' · ')}
            trail={mh || monthPln ? fmt(monthPln, true) : '—'} onClick={() => openSheet(<ClientSheet id={c.id} />)} />
        ))}
        <Row title={<span className="muted">{tr('+ Add client')}</span>} onClick={() => openSheet(<ClientEdit />)} />
      </List>
      {next && (
        <button className="card work" style={{ gap: 6 }} onClick={() => openSheet(<ClientSheet id={next.c.id} />)}>
          <span className="t14 w5">{tr('Next step')}</span>
          <span className="t17">
            {next.unpaid.length
              ? tr('{x} paid? Tap to mark it — {a} moves to income.', { x: next.c.name, a: fmt(next.unpaidPln, true) })
              : tr('Invoice {x}: {h} · {a}', { x: next.c.name, h: fmtHours(next.unInv.reduce((a, s) => a + hours(s), 0)), a: next.unInvEur })}
          </span>
        </button>
      )}
    </>
  )
}
const toLocalDate = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const timeOf = (iso: string) => new Date(iso).toTimeString().slice(0, 5)
const toLocalInput = (iso: string) => `${toLocalDate(iso)}T${timeOf(iso)}`

type ClientKind = 'hourly' | 'fixed' | 'job'
const KINDS: [ClientKind, string, string][] = [
  ['hourly', 'By the hour', 'Track hours with the timer, invoice them in their currency.'],
  ['fixed', 'Fixed monthly fee', 'Same amount every month — an entry appears each month by itself.'],
  ['job', 'Fee per job', 'Irregular work: add each job with its amount when it comes.']
]

// new client: pick the type first, then a short form with only what that type needs
const ClientEdit = ({ id, kind }: { id?: string; kind?: ClientKind }) => {
  const st = useSt()
  const c = st.clients.find((x) => x.id === id)
  const k: ClientKind | undefined = kind ?? c?.kind ?? (c ? 'hourly' : undefined)
  if (!k) return (
    <Sheet title="New client">
      <span className="t15 muted">{tr('How do they pay you?')}</span>
      {KINDS.map(([key, name, hint]) => (
        <button key={key} className="card" style={{ gap: 4, textAlign: 'left', padding: 16, background: 'var(--card)' }} onClick={() => openSheet(<ClientEdit kind={key} />)}>
          <span className="t17">{tr(name)}</span>
          <span className="t14 muted">{tr(hint)}</span>
        </button>
      ))}
    </Sheet>
  )
  const fields: FieldDef[] = [{ key: 'name', label: 'Name', type: 'text' }]
  if (k === 'hourly') fields.push({ key: 'rateEur', label: 'Per hour', type: 'number' }, { key: 'cur', label: 'Currency', type: 'select', options: curOptions(st.settings, c?.cur ?? 'EUR') })
  if (k === 'fixed') fields.push(
    { key: 'fixedEur', label: 'Amount per month', type: 'number' },
    { key: 'fixedCur', label: 'Currency', type: 'select', options: curOptions(st.settings, c?.fixedCur ?? 'EUR') },
    { key: 'payDay', label: 'Due on day of the month', type: 'number', step: 1 },
    { key: 'since', label: 'First month (any day in it)', type: 'date' }
  )
  const hint = k === 'hourly' ? 'Invoiced with the NBP rate of the invoice date.'
    : k === 'fixed' ? 'Each month gets its own entry. It shows in the budget as expected until you mark it paid.'
    : 'Add jobs in the client’s card, in any currency, whenever they come.'
  return (
    <FormSheet title={c ? `${c.name} · ${tr(KINDS.find((x) => x[0] === k)![1]).toLowerCase()}` : KINDS.find((x) => x[0] === k)![1]}
      initial={c ? { fixedCur: 'EUR', cur: 'EUR', payDay: 1, ...c, since: c.since ? c.since + '-01' : today().slice(0, 8) + '01' } : { rateEur: 12, cur: 'EUR', fixedCur: 'EUR', payDay: 1, since: today().slice(0, 8) + '01' }}
      fields={fields}
      extra={<>
        <span className="t13 muted">{tr(hint)}</span>
        {c && <button type="button" className="t14 w5 muted" style={{ alignSelf: 'flex-start', padding: '4px 0' }} onClick={() => openSheet(<KindPick id={c.id} />)}>{tr('Change how they pay →')}</button>}
      </>}
      onSave={(v) => update((d) => {
        const data = { name: v.name, kind: k, rateEur: v.rateEur ?? c?.rateEur ?? 0, fixedEur: v.fixedEur ?? c?.fixedEur, cur: v.cur ?? c?.cur ?? 'EUR', fixedCur: v.fixedCur ?? c?.fixedCur ?? 'EUR', payDay: Math.min(31, Math.max(1, Math.round(v.payDay ?? c?.payDay ?? 1))), since: v.since ? String(v.since).slice(0, 7) : c?.since }
        if (c) Object.assign(d.clients.find((x) => x.id === c.id)!, data)
        else d.clients.push({ id: uid(), ...data })
        ensureFees(d)
      })}
      onDelete={c ? () => update((d) => { d.clients.find((x) => x.id === c.id)!.archived = true }) : undefined}
    />
  )
}
const KindPick = ({ id }: { id: string }) => (
  <Sheet title="How do they pay you?">
    {KINDS.map(([key, name, hint]) => (
      <button key={key} className="card" style={{ gap: 4, textAlign: 'left', padding: 16, background: 'var(--card)' }} onClick={() => openSheet(<ClientEdit id={id} kind={key} />)}>
        <span className="t17">{tr(name)}</span>
        <span className="t14 muted">{tr(hint)}</span>
      </button>
    ))}
  </Sheet>
)

const SessionEdit = ({ clientId, id, onBack }: { clientId: string; id?: string; onBack?: () => void }) => {
  const st = useSt()
  const s = st.sessions.find((x) => x.id === id)
  const c = st.clients.find((x) => x.id === clientId)
  const paidAt = s?.paid ? s.paidDate ?? Object.values(st.periods).flatMap((p) => p.items).find((i) => i.fromSession === s.id)?.date ?? s.invoiceDate ?? toLocalDate(s.start) : undefined
  // fee entries (monthly or per job) have an amount and a date instead of start/stop times
  if (s?.fee !== undefined || (!s && c?.kind && c.kind !== 'hourly')) {
    const init = s ? { task: s.task, fee: s.fee, feeCur: s.feeCur ?? 'EUR', invoiceDate: s.invoiceDate, paidDate: paidAt } : { feeCur: c?.kind === 'job' ? ([...st.sessions].reverse().find((x) => x.clientId === c.id && x.fee != null)?.feeCur ?? st.settings.mainCur) : (c?.fixedCur ?? 'EUR') }
    return (
      <FormSheet title={s ? (s.feeMonth ? 'Edit monthly fee' : 'Edit job') : 'New job'} initial={init} onBack={onBack}
        fields={[{ key: 'task', label: 'What for', type: 'text', placeholder: 'Logo redesign' }, { key: 'fee', label: 'Amount', type: 'number' }, { key: 'feeCur', label: 'Currency', type: 'select', options: curOptions(st.settings, init.feeCur) }, { key: 'invoiceDate', label: 'Invoice date', type: 'date', clearable: true }, { key: 'paidDate', label: 'Paid on', type: 'date', clearable: true }]}
        extra={<span className="t13 muted">{tr('Leave a date empty until it happens. Invoice date → counts for taxes that month. Paid on → goes into the budget as income on that day.')}{s?.feeMonth ? ' ' + tr('Amount 0 = this month is skipped.') : ''}</span>}
        onSave={(v) => update((d) => {
          const data = { task: v.task, fee: v.fee ?? 0, feeCur: (v.feeCur ?? 'EUR') as Currency }
          const sid = s?.id ?? uid()
          if (s) {
            const x = d.sessions.find((y) => y.id === s.id)!
            if (x.fee !== data.fee || (x.feeCur ?? 'EUR') !== data.feeCur) { delete x.nbpRate; delete x.nbpTable }
            Object.assign(x, data)
          } else {
            const at = new Date((v.invoiceDate || v.paidDate || today()) + 'T12:00:00').toISOString()
            d.sessions.push({ id: sid, clientId, ...data, start: at, end: at, invoiced: false, paid: false })
          }
          // a job sits in the month it was invoiced (monthly fees keep their due date)
          const x = d.sessions.find((y) => y.id === sid)!
          if (!x.feeMonth && v.invoiceDate) x.start = x.end = new Date(v.invoiceDate + 'T12:00:00').toISOString()
          setStatus(d, sid, { invoiced: !!v.invoiceDate, invoiceDate: v.invoiceDate || undefined, paid: !!v.paidDate, paidDate: v.paidDate || undefined })
          setTimeout(() => fetchMissingRates([sid]))
        })}
        onDelete={s ? () => update((d) => { d.sessions = d.sessions.filter((x) => x.id !== s.id) }) : undefined}
      />
    )
  }
  const now = new Date()
  const init = s ? { task: s.task, start: toLocalInput(s.start), end: toLocalInput(s.end), invoiceDate: s.invoiceDate, paidDate: paidAt }
    : { start: toLocalInput(new Date(now.getTime() - 3600000).toISOString()), end: toLocalInput(now.toISOString()) }
  // older hours invoiced before invoice dates existed stay invoiced (they count for taxes when paid)
  const oldInvoiced = !!s?.invoiced && !s.invoiceDate
  return (
    <FormSheet title={s ? 'Edit hours' : 'Add hours'} initial={init} onBack={onBack}
      fields={[{ key: 'task', label: 'Task', type: 'text' }, { key: 'start', label: 'Start', type: 'datetime' }, { key: 'end', label: 'Stop', type: 'datetime' }, { key: 'invoiceDate', label: oldInvoiced ? 'Invoice date (invoiced earlier)' : 'Invoice date', type: 'date', clearable: true }, { key: 'paidDate', label: 'Paid on', type: 'date', clearable: true }]}
      extra={<span className="t13 muted">{tr('Leave a date empty until it happens. Invoice date → counts for taxes that month. Paid on → goes into the budget as income on that day.')}</span>}
      onSave={(v) => update((d) => {
        const data = { task: v.task, start: new Date(v.start).toISOString(), end: new Date(v.end).toISOString() }
        const sid = s?.id ?? uid()
        if (s) Object.assign(d.sessions.find((x) => x.id === s.id)!, data)
        else d.sessions.push({ id: sid, clientId, ...data, invoiced: false, paid: false })
        setStatus(d, sid, { invoiced: !!v.invoiceDate || oldInvoiced, invoiceDate: v.invoiceDate || undefined, paid: !!v.paidDate, paidDate: v.paidDate || undefined })
        setTimeout(() => fetchMissingRates([sid]))
      })}
      onDelete={s ? () => update((d) => { d.sessions = d.sessions.filter((x) => x.id !== s.id) }) : undefined}
    />
  )
}

// set invoiced / paid on one entry and keep taxes and the budget in step:
// invoiced → revenue in the invoice month (needs an invoice date); paid → income in today's half
const setStatus = (d: State, id: string, o: { invoiced: boolean; invoiceDate?: string; paid: boolean; paidDate?: string }) => {
  const s = d.sessions.find((x) => x.id === id)
  if (!s) return
  if (o.invoiced) {
    if (o.invoiceDate && o.invoiceDate !== s.invoiceDate) { s.invoiceDate = o.invoiceDate; delete s.nbpRate; delete s.nbpTable }
    if (!s.invoiced) s.invoiceDate ??= today()
  } else { delete s.invoiceDate; delete s.nbpRate; delete s.nbpTable }
  s.invoiced = o.invoiced
  const items = () => Object.values(d.periods).flatMap((p) => p.items).filter((i) => i.fromSession === s.id)
  const drop = () => { for (const p of Object.values(d.periods)) p.items = p.items.filter((i) => i.fromSession !== s.id) }
  if (o.paid) {
    const day = o.paidDate ?? s.paidDate ?? today()
    const had = items()
    // payment moved to another day → move its budget line too
    if (s.paid && had.length && had[0].date !== day) drop()
    if (!s.paid || (had.length && had[0].date !== day)) {
      const c = d.clients.find((x) => x.id === s.clientId)
      // already counted as revenue in its invoice month → plain income; paid without an invoice → revenue now
      addIncome(d, periodOf(day, d.settings).key, { label: c?.name ?? 'Client', amount: r2(sessionMain(d, s)), currency: d.settings.mainCur, date: day, taxable: !s.invoiceDate, fromClient: s.clientId, fromSession: s.id })
    }
    s.paid = true
    s.paidDate = day
  } else {
    if (s.paid) drop()
    s.paid = false
    delete s.paidDate
  }
}
// € entries invoiced from the form get their NBP rate in the background
const fetchMissingRates = (ids: string[]) => {
  const st = useStore.getState().st
  for (const s of st.sessions.filter((x) => ids.includes(x.id) && x.invoiced && x.invoiceDate && !x.nbpRate && needsRate(st, x)))
    nbpRateForInvoice(s.invoiceDate!, sessionCur(st, s)).then((r) => update((d) => {
      const x = d.sessions.find((y) => y.id === s.id)
      if (x && x.invoiceDate === s.invoiceDate) { x.nbpRate = r.rate; x.nbpTable = r.table }
    })).catch(() => {})
}

const invoiceLines = (st: State, l: Session[]) =>
  l.map((s) => `${toLocalDate(s.start)}  ${s.task}  ${s.fee !== undefined ? '' : fmtHours(hours(s)) + '  '}${fmtSum(st, [s])}`).join('\n') +
  `\nTotal: ${fmtHours(l.reduce((a, s) => a + hours(s), 0))} · ${fmtSum(st, l)}`

// Mark hours as invoiced with the invoice date: the zł amount uses the NBP rate (table A) from the
// last working day before that date — the same one inFakt puts on the invoice.
const InvoiceSheet = ({ ids, fix }: { ids: string[]; fix?: boolean }) => {
  const st = useSt()
  const ss = st.sessions.filter((s) => ids.includes(s.id))
  const first = ss.find((s) => s.invoiceDate)
  const [date, setDate] = useState(first?.invoiceDate ?? today())
  const [rate, setRate] = useState(first?.nbpRate ? numText(first.nbpRate) : '')
  const [table, setTable] = useState(first?.nbpTable ?? '')
  const [state, setState] = useState<'idle' | 'loading' | 'fail'>('idle')
  const load = async (d: string, rateCur: string) => {
    setState('loading')
    try {
      const r = await nbpRateForInvoice(d, rateCur)
      setRate(numText(r.rate)); setTable(`${r.table} (${fmtDay(r.date)})`); setState('idle')
    } catch { setState('fail'); setTable('') }
  }
  const foreign = ss.filter((s) => needsRate(st, s)) // zł fees need no exchange rate
  const anyEur = foreign.length > 0
  const rateCur = foreign[0] ? sessionCur(st, foreign[0]) : 'EUR'
  useEffect(() => { if (anyEur && !first?.nbpRate) load(date, rateCur) }, [])
  const eur = foreign.reduce((a, s) => a + sessionAmt(st, s), 0)
  const plnPart = ss.filter((s) => !needsRate(st, s)).reduce((a, s) => a + sessionAmt(st, s), 0)
  const r = parseNum(rate)
  const ok = !!date && (!anyEur || !!r)
  return (
    <Sheet title={fix ? (anyEur ? 'Invoice date & rate' : 'Invoice date') : 'Mark invoiced'}>
      <span className="t15 muted">{trn(ss.length, '{n} entry', '{n} entries')} · {fmtSum(st, ss)}</span>
      <Field label="Invoice date"><input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); if (e.target.value && anyEur) load(e.target.value, rateCur) }} /></Field>
      {anyEur && <Field label={tr('1 {x} in zł — NBP, last working day before the invoice', { x: curSign(rateCur) })}>
        <input className="input" inputMode="decimal" value={rate} placeholder={state === 'loading' ? tr('Getting the NBP rate…') : tr('e.g. 4,3955')} onChange={(e) => { setRate(e.target.value); setTable('typed by hand') }} />
        <span className="t13 muted">{state === 'loading' ? tr('Getting the rate from NBP…') : state === 'fail' ? tr('Couldn’t reach NBP — type the rate from the invoice') : table ? tr('Table {x}', { x: table === 'typed by hand' ? tr(table) : table }) : ''}</span>
      </Field>}
      {ok ? <div className="card money" style={{ gap: 2, padding: 16 }}><span className="t14 w5">{tr('On the invoice')}</span><span className="mid">{fmtCur(r2(eur * (r ?? 0) + plnPart), 'PLN')}</span></div> : null}
      <button className="btn full" disabled={!ok} onClick={() => {
        if (!fix) copyText(invoiceLines(st, ss), 'Marked invoiced · lines copied for your invoice')
        update((d) => { for (const s of d.sessions) if (ids.includes(s.id)) Object.assign(s, needsRate(d, s) ? { invoiced: true, invoiceDate: date, nbpRate: r, nbpTable: table.split(' (')[0] } : { invoiced: true, invoiceDate: date }) })
        closeSheet()
      }}>{fix ? tr('Save') : tr('Mark invoiced (copies the lines)')}</button>
    </Sheet>
  )
}

const ClientSheet = ({ id }: { id: string }) => {
  const st = useSt()
  const c = st.clients.find((x) => x.id === id)!
  const ss = st.sessions.filter((s) => s.clientId === id).sort((a, b) => b.start.localeCompare(a.start))
  const unInv = ss.filter((s) => !s.invoiced && !isSkipped(s))
  const unpaid = ss.filter((s) => s.invoiced && !s.paid)
  const eur = (l: Session[]) => fmtSum(st, l)
  const pln = (l: Session[]) => l.reduce((a, s) => a + sessionMain(st, s), 0)
  const noRate = unpaid.filter((s) => !s.nbpRate && needsRate(st, s))
  const tables = [...new Set(unpaid.filter((s) => s.nbpTable).map((s) => s.nbpTable))]
  const [all, setAll] = useState(false)
  const shown = all ? ss : ss.slice(0, 8)
  const markPaid = () => {
    const amount = r2(pln(unpaid))
    // hours with an invoice date are already counted as revenue (in their invoice month), so that part
    // of the payment is plain income; older hours without one still count as revenue when paid
    const old = r2(pln(unpaid.filter((s) => !s.invoiceDate)))
    if (c.kind && c.kind !== 'hourly') {
      update((d) => { for (const s of unpaid) setStatus(d, s.id, { invoiced: true, paid: true, paidDate: today() }) })
      toast(tr('{x} added to income', { x: fmt(amount, true) }))
      return
    }
    update((d) => {
      for (const s of d.sessions) if (s.clientId === id && s.invoiced && !s.paid) { s.paid = true; s.paidDate = today() }
      const key = periodOf(today(), d.settings).key
      if (amount - old > 0.004) addIncome(d, key, { label: c.name, amount: r2(amount - old), currency: d.settings.mainCur, date: today(), taxable: false, fromClient: id })
      if (old > 0) addIncome(d, key, { label: c.name, amount: old, currency: d.settings.mainCur, date: today(), taxable: true, fromClient: id })
    })
    toast(tr('{x} added to income', { x: fmt(amount, true) }))
  }
  return (
    <Sheet title={c.name} full>
      <div className="t15 muted">{c.kind === 'job' ? tr('Fixed fee per job') : c.kind === 'fixed' ? tr('{x} a month, due on the {d}', { x: fmtCur(c.fixedEur ?? 0, c.fixedCur ?? 'EUR'), d: ord(c.payDay ?? 1) }) : tr('{x} per hour', { x: fmtCur(c.rateEur, c.cur ?? 'EUR', c.rateEur % 1 !== 0) })}</div>
      {unInv.length > 0 && (
        <div className="card work" style={{ gap: 6 }}>
          <span className="t14 w5">{tr('Not invoiced yet')}</span>
          <span className="mid">{c.kind && c.kind !== 'hourly' ? eur(unInv) : `${fmtHours(unInv.reduce((a, s) => a + hours(s), 0))} · ${eur(unInv)}`}</span>
          <span className="t14">{tr('{x} at today’s rate', { x: fmt(pln(unInv), true) })}</span>
          <button className="btn" onClick={() => openSheet(<InvoiceSheet ids={unInv.map((s) => s.id)} />)}>{tr('Mark invoiced…')}</button>
        </div>
      )}
      {unpaid.length > 0 && (
        <div className="card money" style={{ gap: 6 }}>
          <span className="t14 w5">{tr('Invoiced, waiting for payment')}</span>
          <span className="mid" style={{ fontSize: fitSize(fmt(pln(unpaid), true), 26.5, 14) }}>{fmt(pln(unpaid), true)}</span>
          <span className="t14">{eur(unpaid)} · {trn(unpaid.length, '{n} entry', '{n} entries')}{tables.length ? ` · NBP ${tables.join(', ')}` : ''}</span>
          {noRate.length > 0 && <button className="btn soft sm" style={{ alignSelf: 'flex-start' }} onClick={() => openSheet(<InvoiceSheet ids={noRate.map((s) => s.id)} fix />)}>{tr('Set invoice date for the NBP rate')}</button>}
          <button className="btn" onClick={markPaid}>{tr('They paid → add to income')}</button>
        </div>
      )}
      <List title="Hours" right={trn(ss.length, '{n} entry', '{n} entries')} empty="No hours yet">
        {shown.map((s) => (
          <Row key={s.id} title={s.task} meta={`${fmtDay(toLocalDate(s.start))} · ${timeOf(s.start)}–${timeOf(s.end)} · ${isSkipped(s) ? tr('skipped') : s.paid ? tr('paid') : s.invoiced ? tr('invoiced') : tr('not invoiced')}`}
            trail={s.fee !== undefined ? fmtSum(st, [s]) : `${fmtHours(hours(s))}`} dot={isSkipped(s) ? C.line : s.paid ? C.ok : s.invoiced ? C.money : C.work} onClick={() => pushSheet(<SessionEdit clientId={id} id={s.id} onBack={popSheet} />)} />
        ))}
        {!all && ss.length > 8 && <Row title={<span className="muted">{tr('Show all')}</span>} onClick={() => setAll(true)} />}
      </List>
      <div className="row">
        <button className="btn soft grow" onClick={() => pushSheet(<SessionEdit clientId={id} onBack={popSheet} />)}>{tr(c.kind === 'job' ? '+ Add a job' : c.kind === 'fixed' ? '+ Add extra payment' : '+ Add hours')}</button>
        <button className="btn soft grow" onClick={() => openSheet(<ClientEdit id={id} />)}>{tr('Edit client')}</button>
      </div>
    </Sheet>
  )
}

// ================= TAXES =================
const Taxes = () => {
  const st = useSt()
  const s = st.settings
  const ft = (n: number, dec = false) => fmtTax(s, n, dec) // taxes are in their own currency
  const t = today()
  const curM = monthKey(t)
  const year = curM.slice(0, 4)
  const lines = taxLinesOf(s)
  const [details, setDetails] = useState(false) // transfer details, closed until it's time to pay
  const editMonth = (m: string) => openSheet(<TaxMonthSheet m={m} />)
  // the payment to show: the earliest unpaid one up to this month
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  // only months since taxes were first tracked here (fixed amounts are due every period, so older ones would all look unpaid)
  // periods before the first one tracked here don't count (fixed amounts would all look unpaid); nothing tracked yet → start from this month's payments
  const first = Object.keys(st.taxMonths).sort()[0]
  const candidates: string[] = []
  for (let m = first ?? curM, i = 0; m <= curM && i < 60; m = nextMonth(m), i++) candidates.push(m)
  const open = (pm: string) => taxFor(st, pm).parts.some((p) => !p.paid && p.amount > 0 && (!first || p.end >= first))
  // earliest pay month with something unpaid; if everything is paid, the next payment coming up (one with an amount, if there is one)
  let due = candidates.find(open)
  if (!due) {
    const ahead = Array.from({ length: 14 }, (_, i) => addMonths(curM, i + 1))
    // amounts not filled in yet (0): still show this month's payment first, not a later one
    const unpaid = (m: string) => { const x = taxFor(st, m); return x.parts.length > 0 && !x.paid }
    due = ahead.find(open) ?? [curM, ...ahead].find(unpaid) ?? ahead.find((m) => taxFor(st, m).parts.length) ?? nextMonth(curM)
  }
  const tx = taxFor(st, due)
  const pays = taxPays(st, due, tx)
  const next = pays.find((x) => !x.paid) ?? pays[0]
  const inDays = next ? diffDays(t, next.due) : 0
  const revs = months.map((m) => monthRevenue(st, m))
  const past = months.map((m, i) => (m <= curM ? revs[i] : 0))
  const ytd = past.reduce((a, b) => a + b, 0)
  const nonZero = past.filter((r) => r > 0).length || 1
  const max = Math.max(...revs, 1)
  // the footer speaks about the periods running now (paid after they end)
  const pctLines = lines.filter((l) => l.kind !== 'fixed')
  const transfer = (s.transfer ?? []).map((r) => [r.label, fillTransfer(r.text, tx.month).trim() || undefined] as [string, string | undefined])
  const paidNames = tx.groups.filter((g) => g.paid).map((g) => g.name).join(' + ')
  return (
    <>
      <div className="card dark" style={{ gap: 6 }}>
        {!lines.length ? (
          <span className="t15">{tr('No tax lines yet. Add them in Settings › Taxes.')}</span>
        ) : (
          <>
            <div className="between">
              <span className="t15 w5">{partsName(tx.parts) || monthName(tx.month, true)} · {!next ? '' : inDays < 0 && !tx.paid ? tr('{n} days late', { n: -inDays }) : tr('you pay {pay} · deadline {due}', { pay: fmtDay(next.pay), due: fmtDay(next.due) })}</span>
              {paidNames && <span className="pill"><Icon.check color="#1E1E1E" size={13} /> {tx.paid ? tr('paid') : tr('{x} paid', { x: paidNames })}</span>}
            </div>
            <div className="big" style={{ fontSize: fitSize(ft(tx.paid ? tx.total : tx.left), 53, 9) }}>{ft(tx.paid ? tx.total : tx.left)}</div>
            <div className="parts" style={{ paddingTop: 6, flexWrap: 'wrap' }}>
              {tx.groups.map((g) => <Quota key={g.key} label={g.name} amount={g.amount} paid={g.paid} />)}
            </div>
            <span className="t13" style={{ opacity: 0.7 }}>{tr('Tap an amount to copy it')}</span>
            {/* the parts are sometimes paid on different days */}
            <div className="btn2" style={{ paddingTop: 4, gridTemplateColumns: tx.groups.length === 1 ? '1fr' : undefined }}>
              {tx.groups.map((g) => (
                <button key={g.key} className={'btn ' + (g.paid ? 'ghost' : 'money')} onClick={() => update((d) => setTaxPaid(d, due!, g.key, !g.paid))}>{g.paid ? tr('Undo {x} paid', { x: g.name }) : tr('Mark {x} paid', { x: g.name })}</button>
              ))}
            </div>
            <span className="t13" style={{ opacity: 0.7 }}>{next ? tr('Already in your budget for {d}.', { d: fmtDay(next.pay) }) + ' ' : ''}{tr('Revenue')} {ft(tx.revenue, true)}{usesCosts(s) ? ` · ${tr('Costs')} ${ft(costsFor(st, tx.month), true)}` : ''} · <u onClick={() => editMonth(tx.month)}>{tr('edit')}</u></span>
          </>
        )}
      </div>
      {/* everything typed into the transfer form */}
      {transfer.length > 0 && (
        <div className="card" style={{ gap: 0, padding: '4px 0' }}>
          <button className="between" style={{ padding: '14px 20px', alignItems: 'center' }} onClick={() => setDetails(!details)}>
            <span className="t17">{tr('Transfer details to copy')}</span>
            <span style={{ display: 'flex', transform: details ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .15s', color: 'var(--ink2)' }}><Icon.chevR /></span>
          </button>
          {details && (
            <div className="copylist">
              {transfer.map(([label, value], i) => (
                <button key={i} className="copyrow" disabled={!value} onClick={() => value && copyText(value, tr('{x} copied', { x: label }))}>
                  <span className="k">{label}</span>
                  <span className="v">{value ?? tr('add in Settings')}</span>
                  {value && <span className="c" aria-hidden><Icon.copy /></span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="card" style={{ gap: 10, paddingTop: 16, paddingBottom: 16 }}>
        <div className="between" style={{ alignItems: 'flex-end' }}>
          <button className="col" style={{ textAlign: 'left' }} onClick={() => copyText(bankAmount(ytd), tr('{x} copied', { x: bankAmount(ytd) }))}><span className="t14 w5 muted">{tr('Revenue {y} so far', { y: year })}</span><span className="mid" style={{ fontSize: fitSize(ft(ytd), 26.5, 9) }}>{ft(ytd)}</span></button>
          <div className="col" style={{ alignItems: 'flex-end' }}><span className="t14 w5 muted">{tr('avg / month')}</span><span className="t17" style={{ fontSize: 17.5 }}>{ft(ytd / nonZero)}</span></div>
        </div>
        <div className="chart">
          {months.map((m, i) => (
            <button key={m} className="c" onClick={() => editMonth(m)}>
              <div className={'b' + (m === tx.month ? ' cur' : revs[i] ? '' : ' zero')} data-future={m > curM ? '1' : undefined} style={{ height: Math.max(4, Math.round((revs[i] / max) * 64)) }} />
              <span className="t13" style={{ fontWeight: m === tx.month ? 600 : 400, color: m === tx.month ? 'var(--ink)' : 'var(--ink2)' }}>{monthName(m)[0]}</span>
            </button>
          ))}
        </div>
      </div>
      <List>
        <Row dot={C.money} title={tr('{m} cash flow', { m: monthName(curM, true) })} meta={tr('Revenue so far · grows as you invoice')} trail={ft(monthRevenue(st, curM))} onClick={() => editMonth(curM)} />
        {/* what the % taxes of the running period will roughly be, from the revenue counted so far */}
        {/* lines paid together (e.g. ZUS health + social) make one estimate */}
        {[...new Set(pctLines.map((l) => l.group?.trim() || l.id))].map((key) => {
          const ls = pctLines.filter((l) => (l.group?.trim() || l.id) === key), l = ls[0]
          const end = periodEnd(l, curM)
          const parts = taxPeriod(st, end).parts.filter((p) => ls.some((x) => x.id === p.line.id))
          const name = ls.length > 1 ? l.group!.trim() : lineName(l)
          return <Row key={'e' + key} dot={C.money} title={tr('Estimated {x} for {p}', { x: name, p: periodLabel(l, end) })} meta={tr('So far · to be paid by {d}', { d: fmtDay(dayOf(addMonths(end, lagOf(l)), l.dueDay)) })} trail={ft(parts.reduce((x, p) => x + p.amount, 0))} onClick={() => editMonth(end)} />
        })}
        {pctLines.map((l) => {
          // what was actually paid in this year's months (marked paid), whichever period it was for
          const sum = months.reduce((a, pm) => a + taxFor(st, pm).parts.filter((p) => p.line.id === l.id && p.paid).reduce((b, p) => b + p.amount, 0), 0)
          return <Row key={'y' + l.id} dot={C.money} title={tr('{x} in {y}', { x: lineName(l), y: year })} meta={tr('Paid so far this year')} trail={ft(sum)} />
        })}
      </List>
      <div className="t13 muted" style={{ padding: '0 4px' }}>{tr('Taxes and contributions are worked out from Settings › Taxes – check them against your accounting and filed forms before paying. Tap any month to check or correct it.')}</div>
    </>
  )
}

const TaxMonthSheet = ({ m }: { m: string }) => {
  const st = useSt()
  const ft = (n: number, dec = false) => fmtTax(st.settings, n, dec) // taxes are in their own currency
  const tx = taxPeriod(st, m)
  const fromIncome = revenueFromIncome(st, m)
  const lines = tx.parts.map((p) => p.line)
  // amounts follow the revenue until you type your own number
  const [rev, setRev] = useState(numText(r2(tx.revenue)))
  const [own, setOwn] = useState<Record<string, string | undefined>>(() => Object.fromEntries(tx.parts.filter((p) => p.own).map((p) => [p.line.id, numText(p.amount)])))
  const [paid, setPaid] = useState<Record<string, boolean>>(() => Object.fromEntries(tx.groups.map((g) => [g.key, g.paid])))
  const revNum = parseNum(rev) ?? 0
  const revOf = (l: TaxLine) => periodMonths(l, m).reduce((a, x) => a + (x === m ? revNum : monthRevenue(st, x)), 0)
  const ownNum: Record<string, number | undefined> = {}
  for (const [k, v] of Object.entries(own)) if (v !== undefined) ownNum[k] = parseNum(v) ?? 0
  const { amounts, calc } = lineAmounts(lines, revOf, ownNum, (l) => autoCalc(st, l, m, monthRevenue, revNum))
  const total = r2(lines.reduce((a, l) => a + amounts[l.id], 0))
  return (
    <Sheet title={`${monthName(m, true)} ${m.slice(0, 4)}`}>
      <Field label={tr('Revenue (invoices + business income: {x})', { x: ft(fromIncome, true) })}>
        <input className="input" inputMode="decimal" value={rev} onChange={(e) => setRev(e.target.value)} />
      </Field>
      {usesCosts(st.settings) && <span className="t13 muted">{tr('Business costs {x} · expenses and spending marked “Business cost” in the Budget', { x: ft(costsFor(st, m), true) })}</span>}
      {lines.map((l) => {
        const mine = own[l.id] !== undefined
        const usual = l.kind === 'fixed' || (isZus(l) && !zusOn(st.settings))
        const how = usual ? tr('usual amount') : isZus(l) || isPit(l) ? tr('worked out') : tr('calculated: {f}', { f: lineFormula(l, taxLinesOf(st.settings)).split(' = ')[1] })
        return (
          <Field key={l.id} label={`${lineName(l)} (${mine ? tr('your number') : how})`}>
            <input className="input" inputMode="decimal" value={mine ? own[l.id] : numText(calc[l.id])} onChange={(e) => setOwn({ ...own, [l.id]: e.target.value })} />
            {mine && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setOwn({ ...own, [l.id]: undefined })}>{usual ? tr('Use the usual amount') : tr('Use the calculated amount')}</button>}
          </Field>
        )
      })}
      {tx.groups.length > 0 && (
        <div className="seg">
          {tx.groups.map((g) => <button key={g.key} className={'chip' + (paid[g.key] ? ' on' : '')} onClick={() => setPaid({ ...paid, [g.key]: !paid[g.key] })}>{paid[g.key] ? '✓ ' : ''}{tr('{x} paid', { x: g.name })}</button>)}
        </div>
      )}
      {lines.length > 0 && <div className="t14 muted">{lines.map((l) => `${lineName(l)} ${ft(amounts[l.id], true)}`).join(' · ')} = <b>{ft(total, true)}</b></div>}
      <button className="btn full" onClick={() => {
        update((d) => {
          const x: TaxMonth = { ...(d.taxMonths[m] ?? {}) }
          x.revenueOverride = Math.abs(revNum - fromIncome) < 0.005 ? undefined : revNum
          const ls = { ...(x.lines ?? {}) }
          for (const g of tx.groups) for (const p of g.parts) {
            const o: { paid?: boolean; amount?: number } = {}
            if (paid[g.key]) o.paid = true
            if (ownNum[p.line.id] !== undefined) o.amount = ownNum[p.line.id]
            if (o.paid || o.amount !== undefined) ls[p.line.id] = o; else delete ls[p.line.id]
          }
          x.lines = ls
          d.taxMonths[m] = x
        })
        closeSheet()
      }}>{tr('Save')}</button>
    </Sheet>
  )
}

export { bankAmount }

export const copyText = (text: string, msg: string) => {
  const done = () => { toast(msg); navigator.vibrate?.(15) }
  const fallback = () => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    ta.remove()
    ok ? done() : toast('Could not copy')
  }
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback)
  else fallback()
}

// Tap = copy its amount as 954,54
const Quota = ({ label, amount, paid }: { label: string; amount: number; paid?: boolean }) => (
  <button className="quota" onClick={() => copyText(bankAmount(amount), tr('{x} copied', { x: bankAmount(amount) }))}>
    <span className="t13 w5">{label}{paid ? ' · ' + tr('paid') : ''}</span>
    <span className="t17" style={paid ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{fmtTax(useStore.getState().st.settings, amount, true)}</span>
  </button>
)
