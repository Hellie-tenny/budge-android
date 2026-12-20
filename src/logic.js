// Plain helpers with no React in them, kept separate so they are easy to test.

const pad = n => String(n).padStart(2, '0')
const DAY = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Local calendar day as yyyy-mm-dd
export const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}` }

// Calendar month (yyyy-mm) of a timestamp in local time. Reading the month straight off the UTC
// string puts entries made just after midnight (or just before it, west of UTC) in the wrong month.
export const monthKey = d => ymd(d).slice(0, 7)

// Turns a chosen day into a timestamp. Keeps the original time if the day is unchanged,
// uses the current time for today, and noon for any other day.
export const toISO = (day, orig) => {
  if (orig && ymd(orig) === day) return orig
  if (day === ymd(new Date())) return new Date().toISOString()
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12).toISOString()
}

// The days a recurring rule is due, from its start up to `upTo` (yyyy-mm-dd),
// leaving out anything already posted (on or before rule.last).
// rule = { freq: 'weekly' | 'monthly', day, start, last }. Weekly day is 0-6 (Sunday = 0).
// Monthly day is 1-31; short months use their last day.
export function dueDates(r, upTo) {
  const out = []
  if (!DAY.test(r.start || '')) return out
  const seen = ds => !r.last || ds > r.last
  if (r.freq === 'weekly') {
    const [y, m, d] = r.start.split('-').map(Number)
    const dt = new Date(y, m - 1, d, 12)
    const wd = Number.isInteger(r.day) && r.day >= 0 && r.day <= 6 ? r.day : dt.getDay()
    while (dt.getDay() !== wd) dt.setDate(dt.getDate() + 1)
    for (; ymd(dt) <= upTo && out.length < 400; dt.setDate(dt.getDate() + 7)) if (seen(ymd(dt))) out.push(ymd(dt))
  } else {
    let [y, m] = r.start.split('-').map(Number)
    const day = Number.isInteger(r.day) && r.day >= 1 && r.day <= 31 ? r.day : Number(r.start.slice(8))
    while (out.length < 400) {
      const ds = `${y}-${pad(m)}-${pad(Math.min(day, new Date(y, m, 0).getDate()))}`
      if (ds > upTo) break
      if (ds >= r.start && seen(ds)) out.push(ds)
      if (++m > 12) { m = 1; y++ }
    }
  }
  return out
}

const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]) }
export const describeRule = r => r.freq === 'weekly' ? `every ${WEEKDAYS[r.day]}` : `monthly on the ${ordinal(r.day)}`

export const wrapBackup = data => ({ app: 'sprout', version: 2, exported: new Date().toISOString(), data })

// Returns '' if the data looks like a usable backup, otherwise a message for the user.
export function checkBackup(d) {
  if (!d || typeof d !== 'object') return "That doesn't look like a Sprout backup."
  if (!Array.isArray(d.pockets) || !d.pockets.length || d.pockets.some(p => !p || typeof p.name !== 'string' || typeof (p.opening ?? p.balance) !== 'number')) return 'The accounts in this file look wrong.'
  if (!Array.isArray(d.txs) || d.txs.some(t => !t || typeof t.amount !== 'number' || typeof t.date !== 'string' || typeof t.pocket !== 'string')) return 'The transactions in this file look wrong.'
  if (d.budgets != null && (typeof d.budgets !== 'object' || Array.isArray(d.budgets))) return 'The budgets in this file look wrong.'
  for (const k of ['goals', 'cats', 'shop', 'recurring', 'loans', 'loanPays', 'tombs']) if (d[k] != null && !Array.isArray(d[k])) return `The ${k} in this file look wrong.`
  return ''
}

// ---- Balances and goal savings are worked out from the transactions -------------------------
// Accounts are stored as { id, name, opening } and goals as { id, name, target, base }. The balance
// and the saved amount are never stored, so two devices can never disagree about them.

const r2 = n => Math.round(n * 100) / 100

// How one transaction changes one account (accounts are matched by name, as transactions do)
export const effect = (t, name) => {
  let d = 0
  if (t.pocket === name && t.type !== 'sv') d += t.type === 'in' ? t.amount : -t.amount // money set aside for a goal stays in the account
  if (t.type === 'tr' && t.to === name) d += t.amount
  return d
}
export const net = (txs, name) => r2(txs.reduce((a, t) => a + effect(t, name), 0))
// Money set aside for goals from one account. It is still in the account, but it is not free to spend.
export const reservedIn = (txs, name) => r2(txs.reduce((a, t) => a + (t.type === 'sv' && t.pocket === name ? t.amount : 0), 0))
const saving = (txs, goalId) => r2(txs.reduce((a, t) => a + (t.type === 'sv' && t.goalId === goalId ? t.amount : 0), 0))

// Older data stored a running `balance` / `saved`. Those are read as opening = balance - (what the
// transactions add up to), so every number on screen stays exactly what it was.
export const withBalances = (pockets, txs) => pockets.map(p => {
  const n = net(txs, p.name), opening = p.opening ?? r2((p.balance ?? 0) - n)
  const balance = r2(opening + n), reserved = Math.min(Math.max(0, balance), reservedIn(txs, p.name))
  return { ...p, opening, balance, reserved, available: r2(balance - reserved) }
})
export const withSaved = (goals, txs) => goals.map(g => {
  const s = saving(txs, g.id), base = g.base ?? r2((g.saved ?? 0) - s)
  return { ...g, base, saved: Math.max(0, r2(base + s)) }
})

// The stored shapes (no balance / saved fields)
export const migratePockets = (pockets, txs) => withBalances(pockets, txs).map(({ balance, reserved, available, ...p }) => p)
export const migrateGoals = (goals, txs) => withSaved(goals, txs).map(({ saved, ...g }) => g)
export const migrateData = d => ({ ...d, pockets: migratePockets(d.pockets || [], d.txs || []), goals: migrateGoals(d.goals || [], d.txs || []) })
export const legacyPockets = ps => ps.some(p => p.opening === undefined || 'balance' in p)
export const legacyGoals = gs => gs.some(g => g.base === undefined || 'saved' in g)

// ---- Housekeeping for syncing ---------------------------------------------------------------
// Every record carries `updatedAt`, and removed records are noted in a log of tombstones
// ({ c: collection, id, at }). A merge can then tell "deleted here" from "not synced yet".

const same = (a, b) => { const { updatedAt: x, ...p } = a, { updatedAt: y, ...q } = b; return JSON.stringify(p) === JSON.stringify(q) }

// Stamps records that are new or changed since `prev`; untouched records keep their old stamp.
export function stampChanges(prev, next, now) {
  const before = new Map(prev.map(r => [r.id, r]))
  return next.map(r => { const o = before.get(r.id); return o && same(o, r) ? (o.updatedAt ? { ...r, updatedAt: o.updatedAt } : r) : { ...r, updatedAt: now } })
}
export const removedIds = (prev, next) => { const keep = new Set(next.map(r => r.id)); return prev.filter(r => !keep.has(r.id)).map(r => r.id) }

// A recurring entry always gets the same id for the same day, so two devices posting it produce one record.
export const recurringTxId = (rule, day) => `rec_${rule.id}_${day}`

// ---- Monthly figures (the Insights summary and the month-end report) ----------------------------
// Income and spending leave out transfers, money put into goals, and the opening balance of a new account.
// Pass only the transactions of one space (Personal or Business).

// Loan money and balance corrections from an audit move an account's balance but are neither income nor spending.
export const notCounted = t => !!(t.loanId || t.audit)
const isIncome = t => t.type === 'in' && t.note !== 'Opening balance' && !notCounted(t)
const total = (list, f = () => true) => r2(list.reduce((a, t) => a + (f(t) ? t.amount : 0), 0))
const byCategory = list => {
  const m = new Map()
  list.forEach(t => m.set(t.category, (m.get(t.category) || 0) + t.amount))
  return [...m].map(([id, value]) => ({ id, value: r2(value) })).filter(d => d.value > 0).sort((a, b) => b.value - a.value)
}

export const prevMonthKey = key => { const [y, m] = key.split('-').map(Number); return monthKey(new Date(y, m - 2, 15)) }
export const monthName = (key, style = 'long') => new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, 15).toLocaleDateString('en', { month: style })

export function monthStats(txs, key, today = new Date()) {
  const inM = txs.filter(t => monthKey(t.date) === key)
  const income = total(inM, isIncome), outs = inM.filter(t => t.type === 'out' && !notCounted(t)), spending = total(outs)
  const nowKey = monthKey(today), [y, m] = key.split('-').map(Number)
  const days = key === nowKey ? today.getDate() : key < nowKey ? new Date(y, m, 0).getDate() : 0 // days that have passed, for the daily average
  return {
    key, income, spending, net: r2(income - spending), saved: total(inM, t => t.type === 'sv'),
    count: inM.filter(t => isIncome(t) || (t.type === 'out' && !notCounted(t))).length,
    days, avgDaily: days ? r2(spending / days) : 0,
    rate: income > 0 ? Math.round(((income - spending) / income) * 100) : null, // share of the income that was kept
    byCat: byCategory(outs), inCat: byCategory(inM.filter(isIncome)),
    biggest: [...outs].sort((a, b) => b.amount - a.amount).slice(0, 3),
  }
}

// One entry per budget that has a limit, fullest first. byCat is monthStats(...).byCat.
export const budgetResults = (budgets, byCat) => Object.entries(budgets || {}).filter(([, l]) => l > 0)
  .map(([id, limit]) => { const spent = byCat.find(d => d.id === id)?.value || 0; return { id, limit, spent, over: spent > limit } })
  .sort((a, b) => b.spent / b.limit - a.spent / a.limit)

// The total balance at the end of a month, worked back from today's total balance.
// `names` (optional) = the account names of the space the figures are for. It lets a transfer between Personal and Business count for the side it touches.
export const balanceAtEnd = (txs, now, key, names) => r2(now - txs.filter(t => monthKey(t.date) > key).reduce((a, t) => a + (t.type === 'in' ? t.amount : t.type === 'out' ? -t.amount : t.type === 'tr' && names ? (names.has(t.to) ? t.amount : 0) - (names.has(t.pocket) ? t.amount : 0) : 0), 0))

// Spending against the budget through the current month. Only categories that have a limit count, as on Home.
// cum[i] is the total spent by the end of day i + 1; paceToday is where an even spread of the budget would be today.
export function paceSeries(txs, budgets, today = new Date()) {
  const limited = new Set(Object.entries(budgets || {}).filter(([, l]) => l > 0).map(([c]) => c))
  const limit = r2(Object.values(budgets || {}).reduce((a, l) => a + (l > 0 ? l : 0), 0))
  if (!limit) return null
  const key = monthKey(today), dim = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate(), now = today.getDate()
  const daily = Array(now).fill(0)
  txs.forEach(t => {
    if (t.type !== 'out' || !limited.has(t.category) || monthKey(t.date) !== key) return
    const d = new Date(t.date).getDate()
    if (d >= 1 && d <= now) daily[d - 1] += t.amount
  })
  let run = 0
  const cum = daily.map(v => (run = r2(run + v)))
  return { limit, dim, now, cum, spent: run, paceToday: r2((limit * now) / dim) }
}

// ---- Loans ---------------------------------------------------------------------------------
// Loans are stored as { id, dir: 'borrowed' | 'lent', who, amount, total, date, due, note, txId?, space? } and every
// repayment as its own record { id, loanId, amount, date, note, txId? }. What is left to pay is worked out from them,
// never stored, so two devices adding payments to the same loan can never overwrite each other.
// When a loan or payment is also recorded in an account, the transaction it makes carries `loanId` and the
// category 'Loan'. Those transactions move the account balance but are not income or spending (see monthStats).

export function loanState(loan, pays, today = ymd(new Date())) {
  const paid = r2(pays.reduce((a, p) => a + (p.loanId === loan.id ? p.amount : 0), 0))
  const left = Math.max(0, r2(loan.total - paid)), settled = left <= 0
  return { paid, left, settled, pct: loan.total > 0 ? Math.min(100, Math.round((paid / loan.total) * 100)) : 100, overdue: !settled && !!loan.due && loan.due < today }
}

// What you still owe, what you are still owed, and how many open loans there are (overdue ones counted separately).
export function loanTotals(loans, pays, today = ymd(new Date())) {
  const t = { owe: 0, owed: 0, open: 0, overdue: 0 }
  loans.forEach(l => {
    const s = loanState(l, pays, today)
    if (s.settled) return
    t.open++; if (s.overdue) t.overdue++
    if (l.dir === 'borrowed') t.owe = r2(t.owe + s.left); else t.owed = r2(t.owed + s.left)
  })
  return t
}

// The account transaction for a loan (pay = null) or for one of its payments.
// Borrowing brings money in and repaying sends it out; lending sends it out and being paid back brings it in.
export function loanTx(loan, pay, pocket, id) {
  const incoming = loan.dir === 'borrowed' ? !pay : !!pay
  const note = pay ? (loan.dir === 'borrowed' ? `Repaid ${loan.who}` : `${loan.who} paid back`) : (loan.dir === 'borrowed' ? `Loan from ${loan.who}` : `Loan to ${loan.who}`)
  return { id, type: incoming ? 'in' : 'out', amount: pay ? pay.amount : loan.amount, pocket, category: 'Loan', note, loanId: loan.id, date: toISO(pay ? pay.date : loan.date) }
}

// True when the person has logged (or changed) something on this day. Entries the app posts by itself (recurring ones)
// and an account's opening balance do not count. A backdated entry made today counts too, through its updatedAt stamp.
export const loggedOn = (txs, day = ymd(new Date())) => txs.some(t => !t.recurId && t.note !== 'Opening balance' && (ymd(t.date) === day || (!!t.updatedAt && ymd(t.updatedAt) === day)))
