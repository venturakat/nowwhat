export type ID = string
export type Energy = 'low' | 'okay' | 'lots'
export type CleanMode = 1 | 2 | 3 // 1 light, 2 regular, 3 extra
export type SupplyCat = 'meds' | 'groceries' | 'pets' | 'home' | 'care'

// ISO 4217 code ('PLN', 'EUR', 'ARS'…). The app shows totals in the main currency (Settings › Currencies);
// every amount keeps its own currency and is converted with the rate of its day (see lib: toMain).
export type Currency = string
export type PayCur = Currency // what a class can be paid in
// where a currency's rate comes from: market (mid-market, any currency), official (the central bank of the
// main currency's country: NBP for zł, NBU for ₴, Banco Nación / dólar oficial for pesos), manual (typed in)
export type RateSrc = 'market' | 'official' | 'manual' | 'blue' // blue: dólar blue (pesos, or dollars when pesos are the main currency)
// one day of rates: m = the main currency then, r = how much of it 1 unit of each currency was worth
export interface RateDay { m: Currency; r: Record<Currency, number> }

// Calendar: things from the tabs it can show (chosen in Settings) and your own appointments
export type CalKey = 'taxes' | 'subs' | 'credits' | 'classes' | 'selfcare' | 'shopping' | 'deliveries' | 'cleaning'
export interface CalEvent {
  id: ID
  title: string
  date: string // YYYY-MM-DD (first time, for repeating ones)
  time?: string // HH:MM
  end?: string // HH:MM
  note?: string
  repeat?: 'day' | 'week' | 'month' | 'year'
  every?: number // repeat every this many days/weeks/months (Other); unset = 1
  // Travel: time = departure, end = arrival, place = airport / station; both ways = two events linked by pair
  kind?: 'travel'
  place?: string
  pair?: ID // the other way
  back?: boolean // this one is the way back
  ticked?: boolean // ticked on the Parking lot the day before
}

export interface Place { name: string; lat: number; lon: number }

export interface Birthday {
  id: ID
  name: string
  md: string // MM-DD
  year?: number // birth year, when their age should show
}

export interface Settings {
  mainCur: Currency // totals, budget and per-day money are shown in this
  curs: Currency[] // other currencies offered in the currency pickers
  rates: Record<Currency, number> // today: how much main currency 1 unit is worth
  rateSrc?: Record<Currency, RateSrc> // default market
  rateNote?: Record<Currency, string> // where today's rate came from ("NBP 215/A", "market", "kept")
  rateLog?: Record<string, RateDay> // by YYYY-MM-DD: past amounts keep the rate of their day
  ratesAt?: string // when they were last updated
  taxCur?: Currency // taxes are worked out and shown in this (default PLN)
  // before v9 (moved into rates on load)
  eurPln?: number
  uahPln?: number
  ratesAuto?: boolean
  ratesNote?: string
  subsFrom?: string // budget half from which subscriptions are added automatically
  taxLines?: TaxLine[] // what is paid in taxes (v10; replaces pitRate / dra / rca)
  taxSince?: string // month (YYYY-MM) taxes were first set up here; the budget gets taxes from then on, plus earlier months of that year that have revenue
  taxRule?: TaxRule // how invoices in other currencies count for taxes
  zus?: ZusSettings // Poland: what the ZUS lines are worked out from
  transfer?: TransferRow[] // Taxes › Transfer details (label + text to copy)
  // before v10 (kept, no longer read)
  pitRate?: number
  dra?: number
  rca?: number
  lang?: string // 'en' | 'uk' | 'ru' | 'es'; unset = start in the phone's language if the app has it, else English
  splitDay: number // second half starts on this day (15)
  taxDueDay?: number // before v10
  taxPayDay?: number // before v10
  leadDays: number // meds, pets, care: shop this many days before running out
  leadDaysShort?: number // groceries, home: shop this many days before
  usdPln?: number // before v9
  blueArs?: number // dólar blue (sell): pesos for 1 USD
  blueAt?: string
  oficialArs?: number // dólar oficial (sell): pesos for 1 USD
  taxAccount?: string // mikrorachunek podatkowy
  zusAccount?: string // rachunek składkowy
  zusBasis?: number // podstawa wymiaru składek ZUS (shown in Taxes as Basis, to copy)
  nip?: string
  regon?: string
  pesel?: string
  taxIdKind?: 'nip' | 'regon' | 'pesel' // which one identifies you in tax transfers (shown in Taxes)
  // about you (for daily protein / fiber needs in Recipes)
  age?: number
  weightKg?: number
  activity?: 'low' | 'light' | 'active' | 'very'
  proteinGoal?: number // g a day, set by hand; empty = from weight and activity
  calendar?: Partial<Record<CalKey, boolean>> // what the calendar shows from the tabs (all off until chosen)
  weather?: Place // the calendar's forecast is for here
  weatherOff?: boolean // no weather block in the calendar
  notify?: { events?: number | number[]; tasks?: number[]; taxes?: number[]; payments?: number[]; classes?: number[]; trips?: number[]; selfcare?: number[]; birthdays?: number[]; at?: string } // notifications: minutes before an appointment / a dated Parking lot task / a tax pay day / another payment (0 = on the day) / a class / a trip / a selfcare time / a birthday (0 = on the day), several allowed (unset = 60, [] = off, 1440 = the day before; a single number, -1 = off, is the older form), HH:MM for ones without a time (unset = 09:00)
  moneyOff?: string[] // Money sub-tabs switched off in Settings › Money tabs (hidden only; their data still counts)
  folds?: Record<string, boolean> // Money › Budget blocks: true = open, false = folded (missing = the block's default)
  setup?: string[] // Today › Fresh start buttons already tapped ('backup' | 'currencies' | 'taxes'); all three = block gone
  period?: { on?: boolean; cycle?: number; days?: number; phases?: boolean } // period tracking: cycle length in days (28 if unset), period length in days (5 if unset), cycle phase block on the calendar's day
  travelUsual?: string[] // travel necessities offered under a packing list's Other field (not set = the starter list)
}

export interface BudgetItem {
  id: ID
  kind: 'income' | 'expense'
  label: string
  amount: number // in `currency`
  currency?: Currency // filled in on save (the main currency when not chosen)
  date?: string // YYYY-MM-DD
  taxable?: boolean // counts as revenue for PIT/ZUS
  cost?: boolean // expense: a business cost (liniowy / skala take it off the revenue)
  fromClient?: ID
  fromSession?: ID // a client payment marked paid — removed again if it's unmarked
  bought?: boolean // a supply marked bought — listed under "Supplies bought"
  oneOff?: boolean // purchases logged from Supplies/Closet: not copied to next month
  from?: 'class' | 'credit' | 'closet' // logged from Money › Classes / Credits or Closet — its dot takes that group's colour
  care?: ID // logged from Money › Selfcare (that thing's id) — same ones merge into one line in "Mandatory paid"
  repeat?: boolean // "Repeat every month": copied into the same half of the months after (copies share the id before '@'); unset = one-time
  paid?: boolean // expense already paid → Budget's "Mandatory paid" (unset: one-off purchases count as paid)
}

export interface Period {
  items: BudgetItem[]
  carry?: { amount: number; cur: Currency } // Budget › Move to next fortnight: leftover taken out of this half and added to the next one (main currency of the time)
}

export interface Spend {
  id: ID
  date: string
  amount: number
  currency?: Currency
  note: string
  cost?: boolean // a business cost (liniowy / skala take it off the revenue)
}

export interface Client {
  id: ID
  name: string
  rateEur: number // hourly clients: per hour, in `cur`
  cur?: Currency // the client's currency (hourly rate); default EUR
  kind?: 'hourly' | 'fixed' | 'job' // job = a fixed fee per piece of work, whenever it comes
  fixedEur?: number // fixed clients: monthly fee (in fixedCur)
  fixedCur?: Currency // default EUR
  payDay?: number // fixed clients: day of the month the fee is due
  since?: string // fixed clients: first month (YYYY-MM)
  archived?: boolean
}

export interface Session {
  id: ID
  clientId: ID
  task: string
  start: string // ISO datetime
  end: string // ISO datetime
  invoiced: boolean
  paid: boolean
  invoiceDate?: string
  paidDate?: string // when the money came in — the budget adds it to that half
  fee?: number // fixed fee (instead of hours × rate), in feeCur
  feeCur?: Currency // default EUR
  feeMonth?: string // YYYY-MM the fee is for
  nbpRate?: number // NBP mid rate (1 unit = this many zł) from the last working day before the invoice date
  nbpTable?: string // e.g. 212/A/NBP/2026
}

export interface Timer {
  clientId: ID
  task: string
  startedAt: string
}

// one thing paid in taxes: fixed, % of revenue, or % of (revenue − part of another line)
// zusSocial / zusHealth: Polish ZUS worked out from Settings › Taxes › ZUS (until the start date is set they use `amount`)
// zusHealthIncome: health contribution of liniowy / skala = pct (4.9 / 9) of last month's income, at least the year's minimum
// pitLinear (pct, 19) / pitScale (12 / 32%): Polish PIT advances on this year's income (revenue − business costs − ZUS paid)
export type TaxKind = 'fixed' | 'pct' | 'pctLess' | 'zusSocial' | 'zusHealth' | 'zusHealthIncome' | 'pitLinear' | 'pitScale'
export type TaxEvery = 'month' | 'quarter' | 'year'
// nbp: invoice month, NBP mid rate of the last working day before the invoice (zł taxes)
// invoice: invoice month, the app's rate of the invoice day · paid: the month the money arrives, the rate of that day
export type TaxRule = 'nbp' | 'invoice' | 'paid'
export interface TaxLine {
  id: ID
  name: string
  kind: TaxKind
  amount?: number // fixed: per period
  pct?: number // % of revenue (14 = 14%)
  less?: ID // pctLess: the other line
  lessPct?: number // pctLess: this % of the other line is taken off the revenue first
  less2?: ID // pctLess: a second line taken off too (ryczałt: social 100% + health 50%)
  less2Pct?: number
  every: TaxEvery // its period
  lag?: number // paid this many months after the period ends: 0 = the same month, 1 (default) = the month after, 2
  payDay: number // the day I pay (the budget puts it here)
  dueDay: number // official deadline
  group?: string // lines with the same group are paid together (one tile, one Paid button)
}
export interface TransferRow { id: ID; label: string; text: string }
// official numbers of a year (zł): forecast average wage (full ZUS base = 60%), minimum wage (preferential base = 30%),
// average wage in Q4 of the year before incl. profit bonuses (ryczałt health base = 60 / 100 / 180%)
// hmin: minimum health contribution of liniowy / skala for the contribution year starting that February (9% of the minimum wage unless set)
// hcap: liniowy — health contributions paid that can be taken off the income in that year
export interface ZusYear { avg: number; min: number; health: number; hmin?: number; hcap?: number }
export interface ZusSettings {
  start?: string // business start date (YYYY-MM-DD)
  ulga?: boolean // Ulga na start: first 6 months only health
  pref?: boolean // preferential ZUS for 24 months (default on)
  sick?: boolean // voluntary sickness insurance
  accident?: number // accident insurance rate, % (default 1.67)
  years?: Record<string, Partial<ZusYear>> // own numbers for a year the app doesn't know (or got wrong)
}

// keyed by month (YYYY-MM); quarterly/yearly lines keep their state in the last month of their period
export interface TaxMonth {
  revenueOverride?: number
  lines?: Record<ID, { paid?: boolean; amount?: number }> // amount = own number for that period
  // before v10
  draOverride?: number
  rcaOverride?: number
  pitOverride?: number
  paid?: boolean
  zusPaid?: boolean
  pitPaid?: boolean
}

export interface Supply {
  id: ID
  cat: SupplyCat
  name: string
  pricePerUnit: number
  buyQty: number // units bought each time
  lastsDays: number // how long one buy lasts
  enoughUntil: string // YYYY-MM-DD
  unit?: string // "pack" by default
  details?: string // dosage, pack size, amount, flavour…
  once?: boolean // one-time purchase: on the list until bought, then it's gone
  projectId?: ID // came from a project's "need to buy" (kept in sync with it)
  paused?: boolean // kept, but off the shopping lists, Today and the budget until resumed
}

export interface CleanTask {
  id: ID
  name: string
  mode: CleanMode // which list it belongs to (each list is complete on its own)
  minutes?: number
}

export type CleanRepeat = 'off' | 'week' | '2weeks' | '3weeks' | '4weeks' | 'month' | 'season' // season: planned by hand, once a season
export interface CleanSchedule {
  every: CleanRepeat
  day: number // weekday, 0 = Sunday
  from: string // the first one (sets which weeks for every 2–4 weeks, and which week of the month for monthly)
}

export interface CleanPlan {
  sched?: Partial<Record<CleanMode, CleanSchedule>> // when each list comes round (set by the person)
  once?: Partial<Record<CleanMode, string[]>> // cleans planned by hand on a date (once-a-season lists)
  moves: Record<string, string> // scheduled date -> date it was moved to
  skips: string[] // scheduled dates that were skipped
  times?: Record<string, { start: string; end?: string }> // a clean's time, by its key (the scheduled date, or x-<date> for one planned by hand)
  start: string // nothing before this date counts (when cleaning was set up)
  extras: string[] // old: Extra dates, now in once[3]
  anchor?: string // old: the Sunday Light/Regular alternated from
  anchorMode?: 1 | 2
}

export interface CleanDone {
  mode: CleanMode
  date: string
  done: ID[]
  finished?: boolean
}

export interface ProjectStep {
  id: ID
  text: string
  done?: boolean
}

export interface Project {
  id: ID
  name: string
  kind: 'diy' | 'outsource' // can I do it myself or not
  steps: ProjectStep[]
  toBuy?: string // comma-separated; each item lands on the Home shopping list separately
  cost?: number
  done?: boolean
}

export type ClosetCat = 'base' | 'mid' | 'bottom' | 'outer' | 'shoes' | 'dress' | 'bag' | 'underwear' | 'jewelry' | 'other'

export interface ClosetItem {
  id: ID
  name: string
  cat: ClosetCat
  photo?: string // data URL
  size?: string
  worn: number
  lastWorn?: string
  added?: string
  pairs: ID[]
  offSeason?: boolean // put away for now: not offered in the outfit constructor
}

export interface Need {
  id: ID
  name: string
  size?: string // e.g. M, 38, 27/32
  note?: string
  maxPrice?: number
  urgent?: boolean
}

export interface Saved {
  id: ID
  name: string
  size?: string
  price: number
  currency?: Currency // default PLN; shown with today's rate in zł too
  link?: string
  savedAt: string
  photo?: string
  cat: ClosetCat
}

export interface Outfit {
  id: ID
  name: string
  itemIds: ID[]
  tempMin?: number // comfortable from … °C
  tempMax?: number // … to °C
}

// Travel (Closet): packing lists made of wardrobe things, Supplies › Care things and anything typed in
export interface PackItem {
  id: ID
  src: 'closet' | 'care' | 'own' | 'under' // under = the starter underwear lines (name stored in English)
  refId?: ID // the wardrobe thing / supply it points to
  name: string // its name when added (kept if the thing is later deleted)
  qty?: number // how many to take (1 if not set)
  packed?: boolean // ticked (for a Travel outfit thing: ready to wear)
  wear?: boolean // wardrobe thing worn on the way (Travel outfit) — not packed, not in the packed count
}
export interface Trip {
  id: ID
  name: string
  start?: string // YYYY-MM-DD
  end?: string
  items: PackItem[]
  under?: boolean // the starter underwear lines were added (once; deleting them keeps them gone)
}

export interface CreditExtra {
  id: ID
  date: string
  amount: number
}

export interface Subscription {
  id: ID
  name: string
  amount: number
  currency: Currency
  day: number // day of the month it's charged (monthly)
  every?: 'month' | 'year' // unset = monthly
  date?: string // yearly: renewal date (only its month and day count)
  paused?: boolean
}

// Selfcare: things done regularly for yourself (manicure, massage, gym, a hobby…)
export interface SelfCare {
  id: ID
  name: string
  price: number // per time, in `currency`
  currency?: Currency // default PLN
  everyDays: number // days between two times
  next: string // YYYY-MM-DD, next planned time
  time?: string // HH:MM of the next time (set it when it's booked)
  endTime?: string
  lastDone?: string // the visits themselves are budget items (careVisits)
  details?: string // place, master, what exactly
  paused?: boolean
}

// Recipes (Home → Recipes). Ingredients are plain lines ("200 g chicken breast");
// they're matched to Groceries by name to show what's at home and what to buy.
// one step in a cooking block (Stove or Aerogrill): min = how long the step takes until the next one.
// Both are shown as a countdown: one timer for the whole block, each step at the minutes left.
export interface CookStep { text: string; min?: number }
export interface Nutri { food: string; protein: number; fiber: number; id?: number } // per 100 g
export interface Recipe {
  id: ID
  name: string
  minutes?: number
  ingredients: string[]
  stove?: CookStep[]
  air?: CookStep[]
  airTemp?: number // °C
  airDur?: boolean // aerogrill steps hold how long each step takes (older ones held "minutes left"; converted on load)
  sauce?: string[] // glaze / sauce: just what to mix, with amounts
  steps?: string[] // old format, moved into `stove` on load
  notes?: string
  lastCooked?: string
  cooked?: number // how many times
  portions?: number // how many portions the recipe makes (default 1)
  photo?: string // a photo of the meal (small JPEG data URL)
  grams?: Record<string, number> // per ingredient line: grams you set by hand (otherwise guessed from the line)
}

// Shipment log (Today): parcels on their way, so they don't have to be kept in your head
export interface Shipment {
  id: ID
  name: string
  courier: string // InPost, DHL, DPD, Allegro or anything else
  eta?: string // YYYY-MM-DD expected delivery
  deliveredAt?: string // ticked off on this day (stays visible until the day ends)
  supplyId?: ID // came from marking a supply bought
  remind?: false // no notification for this one (unset = reminded on its day)
}

export interface Credit {
  id: ID
  name: string // lender / what it's for
  currency?: Currency // default PLN
  takenOn: string
  borrowed?: number // amount received (optional, for reference)
  installment: number // monthly payment
  count: number // number of monthly payments in the contract
  firstPayment: string // date of the 1st payment; the rest follow monthly on the same day
  lastAmount?: number // if the final payment differs
  extras: CreditExtra[] // extra payments — the bank takes them off the END of the schedule
  closedOn?: string // paid off early on this date
  note?: string // contract number, account, anything to remember
}

// Classes (Money › Classes): a price per class in one currency, possibly paid in another
// (USD price sent as pesos at the dólar blue rate), plus a transfer fee in any currency.
// How the price turns into what's paid: 'app' = the app's own rates (zł/€/$/₴), 'blue' / 'oficial' =
// the dólar rates for pesos, 'manual' = typed in when paying.
export type ClassRate = 'app' | 'blue' | 'oficial' | 'manual'
export interface Course {
  id: ID
  name: string
  price: number // per class
  currency: Currency
  payIn?: PayCur // default: the price currency
  rate?: ClassRate // only when payIn differs (default: app, or blue for pesos)
  fee?: number // transfer fee added to every payment
  feeCurrency?: Currency // default PLN
  days: number[] // weekdays of the classes (0 Sun … 6 Sat)
  time?: string // e.g. 17:00
  endTime?: string // default: an hour after the start
  times?: Record<string, { start: string; end?: string }> // one class at a different time, by its date
  moved?: Record<string, string> // one class moved: new date -> its own date (that one is in skips, the new one in extra)
  payEvery?: 'class' | 'month' // default month (batch paid on payDay); per class = a regular planned expense in the halves the classes fall in, no payments logged
  payDay?: number // monthly: day of the month you pay (default: when the second fortnight starts)
  since: string // first class that isn't paid yet when this was set up
  extra: string[] // one-off extra classes
  skips: string[] // cancelled classes
  pays: CoursePay[]
}
export interface CoursePay {
  id: ID
  date: string
  dates: string[] // classes it covers
  price: number // per class, in the price currency then
  currency: Currency
  rate?: number // 1 price currency = this much of payIn (when they differ)
  paid: number // what was sent, in payIn
  payIn: PayCur
  pln: number // what it cost, fee included, in `plnCur` (goes to the budget)
  plnCur?: Currency // the main currency when it was paid (before v9: PLN)
  itemId: ID // the budget entry
}
// v1 Spanish classes (moved into Course on load)
export interface Lessons {
  usd: number; days: number[]; time?: string; payDay?: number; fee?: number; since: string; extra: string[]; skips: string[]
  pays: { id: ID; date: string; dates: string[]; usd: number; blue: number; ars: number; pln: number; itemId: ID }[]
}

export interface Task {
  id: ID
  text: string
  color: string // one of TASK_COLORS
  doneAt?: string // YYYY-MM-DD it was ticked
  doneTs?: number // when it was ticked (ms) — gone from the list an hour later (old ticks without it: after that midnight)
  date?: string // on the calendar that day (optional)
  time?: string
  end?: string
}

export interface Note {
  id: ID
  title?: string
  text: string
  at: string // last edited (ISO)
}

// Money › Savings: an account in its own currency; its total = the sum of its moves
export interface SavingsMove {
  id: ID
  date: string
  amount: number // in the account's currency; negative = taken out
  budget?: number // taken from (positive) or given back to (negative) that fortnight's budget, in budgetCur
  budgetCur?: Currency // the main currency at the time
  note?: string
  link?: { acc: ID; move: ID } // a move between two accounts: the matching move in the other account
}
export interface SavingsAccount {
  id: ID
  name: string
  currency: Currency
  goal?: number // optional target, in the account's currency
  note?: string
  moves: SavingsMove[]
}

export interface State {
  version: number
  settings: Settings
  periods: Record<string, Period>
  spends: Spend[]
  energy?: { date: string; level: Energy }
  clients: Client[]
  sessions: Session[]
  timer: Timer | null
  taxMonths: Record<string, TaxMonth>
  credits: Credit[]
  creditsPaid?: { date: string; amount: number; currency: Currency }[] // payments of cleared paid-off credits, so past budgets keep them
  savings?: SavingsAccount[]
  savingsGone?: SavingsAccount[] // deleted accounts with only their budget moves, so the fortnights keep them
  subscriptions: Subscription[]
  selfcare?: SelfCare[]
  recipes?: Recipe[]
  // nutrition per 100 g looked up online (USDA FoodData Central), by ingredient name; null = not found
  nutrition?: Record<string, Nutri | null>
  nutritionV?: number // how lookups were done (2 = basic foods, then survey, then branded)
  lessons?: Lessons // old, moved into classes
  classes?: Course[]
  tasks?: Task[]
  shipments?: Shipment[]
  notes?: Note[]
  supplies: Supply[]
  cleanTasks: CleanTask[]
  cleanPlan: CleanPlan
  cleanDone: Record<string, CleanDone> // key = occurrence id
  cleanLog?: unknown // v1 leftover
  projects: Project[]
  closet: ClosetItem[]
  needs: Need[]
  saved: Saved[]
  outfits: Outfit[]
  planned: { date: string; itemIds: ID[] } | null
  trips?: Trip[]
  events?: CalEvent[] // own appointments in the calendar
  birthdays?: Birthday[] // in the calendar every year
  periodStarts?: string[] // first days of periods (logged / confirmed), sorted; the next ones are predicted from the latest + cycle length
  shopPlans?: Record<string, { date: string; time?: string; end?: string }> // calendar-only: a shopping run moved / timed for planning the day (key: planned date|category)
  dismissed: { date: string; ids: string[] }
}
