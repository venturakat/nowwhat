import { useState } from 'react'
import { ensurePeriod, update, useSt, useStore } from '../store'
import type { ID, SelfCare } from '../types'
import { fitSize, curOptions, curSign, timeSpan, addDays, careInMonth, careInPeriod, careNext, careVisits, diffDays, fmt, fmtBoth, fmtCur, fmtDay, monthKey, monthName, periodOf, today, uid } from '../lib'
import { C, closeSheet, List, openSheet, popSheet, pushSheet, Row, Sheet, toast } from '../ui'
import { FormSheet } from '../form'
import { tr, trn } from '../i18n'

// quick starts for an empty tab (name, every N days)
const IDEAS: [string, number][] = [['Manicure', 21], ['Pedicure', 42], ['Massage', 30], ['Haircut', 60], ['Esthetician', 30], ['Doctor', 365]]

export const everyText = (n: number) => (n === 1 ? tr('Every day') : n === 7 ? tr('Every week') : n % 7 === 0 ? trn(n / 7, 'Every {n} week', 'Every {n} weeks') : trn(n, 'Every {n} day', 'Every {n} days'))
const whenText = (d: string, t: string) => {
  const n = diffDays(t, d)
  return n < 0 ? tr('not booked yet') : n === 0 ? tr('today') : n === 1 ? tr('tomorrow') : fmtDay(d)
}

export const Selfcare = () => {
  const st = useSt()
  const t = today()
  const all = (st.selfcare ?? []).slice().sort((a, b) => Number(!!a.paused) - Number(!!b.paused) || a.next.localeCompare(b.next))
  const p = periodOf(t, st.settings)
  const half = careInPeriod(st, p.start, p.end)
  const halfSum = half.reduce((a, c) => a + c.pln, 0)
  const active = all.filter((x) => !x.paused)
  const mk = monthKey(t)
  const month = careInMonth(st, mk)
  return (
    <>
      {active.length > 0 && (
        <div className="card closet" style={{ gap: 6 }}>
          <span className="t15 w5">{tr('Selfcare')} · {monthName(mk, true)} · {trn(month.length, '{n} time', '{n} times')}</span>
          <span className="big" style={{ fontSize: fitSize(fmt(month.reduce((a, c) => a + c.pln, 0)), 46, 10) }}>{fmt(month.reduce((a, c) => a + c.pln, 0))}</span>
          <span className="t14">{half.length ? tr('{x} planned this fortnight · already in your budget', { x: fmt(halfSum) }) : tr('Nothing planned this fortnight')}</span>
        </div>
      )}
      <List title="Coming up" right="next time" empty="Add what you do for yourself regularly.">
        {all.map((x) => {
          const late = diffDays(t, x.next) < 0
          return (
            <Row key={x.id} dot={x.paused ? C.line : late ? C.warn : C.closet} done={x.paused} title={x.name}
              meta={<>{x.details && <div className="details">{x.details}</div>}{x.paused ? tr('Paused') : `${everyText(x.everyDays)} · ${whenText(x.next, t)}${x.time ? ' ' + tr('at {t}', { t: timeSpan(x.time, x.endTime) ?? '' }) : ''}${month.filter((c) => c.x.id === x.id).length > 1 ? ' · ' + tr('{n}× in {m}', { n: month.filter((c) => c.x.id === x.id).length, m: monthName(mk, true) }) : ''}`}</>}
              trail={fmtBoth(st.settings, x.price, x.currency)} onClick={() => openSheet(<CareSheet id={x.id} />)} />
          )
        })}
      </List>
      {all.length === 0 && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {IDEAS.map(([name, everyDays]) => <button key={name} className="chip" onClick={() => openSheet(<CareEdit preset={{ name: tr(name), everyDays }} />)}>+ {tr(name)}</button>)}
        </div>
      )}
      <button className="btn full soft" onClick={() => openSheet(<CareEdit />)}>{tr('+ Add selfcare')}</button>
      <div className="t13 muted" style={{ padding: '0 4px' }}>{tr('Planned times go into your budget. Once the day passes, the ones with a time are logged as paid at the usual price.')}</div>
    </>
  )
}

// the date after the one planned now
const skipTo = (x: SelfCare) => addDays(careNext(x), Math.max(1, x.everyDays))
export const skipCare = (id: ID) => {
  const x = useStore.getState().st.selfcare?.find((y) => y.id === id)
  if (!x) return
  const next = skipTo(x)
  update((d) => { const y = d.selfcare!.find((z) => z.id === id)!; y.next = next; y.time = undefined; y.endTime = undefined })
  toast(tr('Skipped · next time {d}', { d: fmtDay(next) }))
}

const yearDay = (d: string) => fmtDay(d) + (d.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + d.slice(0, 4))

// when it was done before, newest first; tap one to change or delete it
export const CareHistory = ({ x }: { x: SelfCare }) => {
  const st = useSt()
  const [all, setAll] = useState(false)
  const visits = careVisits(st, x)
  if (!visits.length) return null
  return (
    <List title="History">
      {(all ? visits : visits.slice(0, 6)).map((v) => <Row key={v.id} dot={C.closet} title={yearDay(v.date)} trail={fmtCur(v.amount, v.currency)} onClick={() => pushSheet(<VisitEdit id={v.id} />)} />)}
      {!all && visits.length > 6 && <Row title={<span className="muted">{tr('Show all')}</span>} onClick={() => setAll(true)} />}
    </List>
  )
}

// one past visit = its expense in the Budget: what was paid and when
export const VisitEdit = ({ id }: { id: ID }) => {
  const st = useStore.getState().st
  const v = careVisits(st).find((i) => i.id === id)
  if (!v) return null
  // take it out of its fortnight (its date may have been moved to another one)
  const take = (d: typeof st) => {
    for (const p of Object.values(d.periods)) { const k = p.items.findIndex((i) => i.id === id); if (k >= 0) return p.items.splice(k, 1)[0] }
  }
  return (
    <FormSheet title={v.label} initial={{ amount: v.amount, date: v.date }} onBack={() => popSheet()} full={false} twoTap
      fields={[{ key: 'amount', label: tr('Amount ({x})', { x: curSign(v.currency ?? st.settings.mainCur) }), type: 'number' }, { key: 'date', label: 'Date', type: 'date' }]}
      onSave={(f) => update((d) => {
        const date = f.date || v.date
        const it = take(d)
        if (it) ensurePeriod(d, periodOf(date, d.settings).key).items.push({ ...it, amount: f.amount ?? 0, date })
      })}
      onDelete={() => update((d) => { take(d); const y = d.selfcare?.find((z) => z.id === v.care); if (y?.lastDone === v.date) delete y.lastDone })}
    />
  )
}

// one thing: skip its next time, look back, or edit
const CareSheet = ({ id }: { id: string }) => {
  const st = useSt()
  const x = st.selfcare?.find((y) => y.id === id)
  if (!x) return null
  const last = careVisits(st, x)[0]?.date ?? x.lastDone
  return (
    <Sheet title={x.name}>
      {x.details && <div className="t17" style={{ marginTop: -4 }}>{x.details}</div>}
      <div className="t15 muted">{x.paused ? tr('Paused') : `${everyText(x.everyDays)} · ${tr(x.time ? 'next booked {d}' : 'next planned {d}', { d: whenText(careNext(x), today()) })}${x.time ? ' ' + tr('at {t}', { t: timeSpan(x.time, x.endTime) ?? '' }) : ''}`}{last ? ' · ' + tr('last time {d}', { d: yearDay(last) }) : ''}</div>
      <CareHistory x={x} />
      {!x.paused && <button className="btn full soft" onClick={() => { skipCare(id); closeSheet() }}>{tr('Skip this time')}</button>}
      <button className="btn full soft" onClick={() => openSheet(<CareEdit id={x.id} />)}>{tr('Edit')}</button>
    </Sheet>
  )
}

const CareEdit = ({ id, preset }: { id?: string; preset?: Partial<SelfCare> }) => {
  const st = useSt()
  const x = st.selfcare?.find((y) => y.id === id)
  const init = x ? { ...x, next: careNext(x) } : { currency: st.settings.mainCur, everyDays: 30, next: today(), ...preset }
  return (
    <FormSheet title={x ? x.name : 'New selfcare'} initial={init}
      fields={[
        { key: 'name', label: 'Name', type: 'text', placeholder: 'Manicure' },
        { key: 'details', label: 'Details', type: 'text', placeholder: 'Place, master, what exactly…' },
        { key: 'price', label: 'Price per time', type: 'number' },
        { key: 'currency', label: 'Currency', type: 'select', options: curOptions(st.settings, x?.currency) },
        { key: 'everyDays', label: 'Repeat every (days)', type: 'number', step: 1 },
        { key: 'next', label: 'Next time', type: 'date' },
        { key: 'time', label: 'Starts (when it’s booked)', type: 'time' },
        { key: 'endTime', label: 'Ends', type: 'time' },
        ...(x ? ([{ key: 'paused', label: 'Paused', type: 'toggle' }] as const) : [])
      ]}
      onSave={(v) => update((d) => {
        d.selfcare ??= []
        const data = { name: v.name.trim(), details: v.details?.trim() || undefined, price: v.price ?? 0, currency: v.currency ?? st.settings.mainCur, everyDays: Math.max(1, Math.round(v.everyDays || 30)), next: v.next ? v.next : x ? skipTo(x) : today(), time: v.time || undefined, endTime: (v.time && v.endTime) || undefined, paused: !!v.paused || undefined }
        if (x) Object.assign(d.selfcare.find((y) => y.id === x.id)!, data)
        else d.selfcare.push({ id: uid(), ...data })
      })}
      twoTap
      onDelete={x ? () => update((d) => { d.selfcare = (d.selfcare ?? []).filter((y) => y.id !== x.id) }) : undefined}
    />
  )
}
