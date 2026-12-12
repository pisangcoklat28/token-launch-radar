// Token launch radar — the model.
//
// One sealed DefiLlama snapshot goes in; a ranked board of pre-token protocols comes out, each row
// carrying the value the market would plausibly put on its token at launch, the record of its peers,
// a farm plan with real costs, and a straight verdict on whether the farm is worth a wallet's time.
//
// How the value is derived (fitted from the snapshot itself, at run time, nothing carried in):
//   1. The snapshot's priced protocols — the ones whose token already trades with a market cap —
//      are the only evidence available, so the launch curve is fitted to them: an ordinary least
//      squares line of log10(market cap) on log10(TVL).
//   2. A row's own category then nudges the curve's answer: the median market-cap-to-TVL ratio of
//      the priced protocols in that category implies a second value, and the two are blended in
//      log space. The nudge's weight grows with the peer count — a quarter at most, and only a
//      twentieth of the way when a category has a single priced peer — so one outlandish peer
//      cannot drag a row away from the curve. The peers behind the nudge are printed on the row,
//      so the derivation can be checked, not just trusted.
//   3. The uncertainty band is the fitted model's own leave-one-out residual spread on the priced
//      set: the middle half of the errors it actually made when each priced protocol was hidden
//      from it in turn. The same leave-one-out run produces the honest accuracy figure the
//      dashboard's method panel reports.
// Extra candidate terms (growth, age, chain count) were tested against the same leave-one-out
// rule during development and made the held-out error worse, so they are not in the value. Growth
// and age still appear on the page as facts about the row; they just do not move its price.
//
// Launch odds are a record, not a prophecy: for a row's category-and-age cell of the snapshot, the
// share of protocols that already hold a token today, shrunk toward the category's share and then
// the universe's share so thin cells cannot shout. The cell's own counts travel with the row.
//
// The farm verdict is arithmetic a reader can redo: expected capture (launch value x odds x a
// stated per-wallet capture share) minus the plan's cash costs, divided by the plan's hours.

/** One protocol exactly as the sealed snapshot carries it: ten fields, no more. */
export interface ProtocolRecord {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The sealed snapshot document. */
export interface SnapshotDoc {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: ProtocolRecord[];
  watchlist: string[];
}

/** Raised when the input is not a snapshot this program can read. */
export class SnapshotShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotShapeError';
  }
}

const MS_PER_DAY = 86_400_000;

/** Whole days between the snapshot's date and a protocol's listing date; null when unknown. */
export function daysListed(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / MS_PER_DAY));
}

/** True when the record shows no token at all: no cap, no CoinGecko id, no ticker. */
export function hasNoToken(p: ProtocolRecord): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** True when a token is recorded, whether or not a market cap comes with it. */
export function hasTokenRecord(p: ProtocolRecord): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

// ---------------------------------------------------------------------------
// Lanes. Every protocol in the snapshot lands in exactly one lane, and the
// lanes are the radar's coverage ledger: nothing is silently dropped.

/** Categories whose products are claims on another asset, not a launch of their own. */
const WRAPPER_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A release marker at the end of a name: the row is a newer pool of someone else's protocol. */
const RELEASE_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whole words that mark a wrapped or staked product of another asset. */
const WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchanges whose name at the front of a product's name marks it as the exchange's own product. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export type Lane =
  | 'priced' // a token trades and carries a market cap: the evidence set
  | 'token-unpriced' // a token is recorded but no cap is: set aside, counted in the odds record
  | 'ranked' // no token, and a launch of its own is a coherent idea
  | 'held-wrapper' // no token, but the product wraps/stakes/bridges another asset
  | 'held-version' // no token, but the name marks it as a versioned pool of another protocol
  | 'held-exchange'; // no token, but it is an exchange or an exchange's own product

/** The lane one protocol belongs to, and why, in the radar's own accounting. */
export function laneOf(p: ProtocolRecord): Lane {
  if (p.mcap_usd !== null && p.mcap_usd > 0) return 'priced';
  if (!hasNoToken(p)) return 'token-unpriced';
  if (p.category === 'CEX' || EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return 'held-exchange';
  if ((p.category !== null && WRAPPER_CATEGORIES.has(p.category)) || WRAPPER_WORD.test(p.name)) return 'held-wrapper';
  if (RELEASE_SUFFIX.test(p.name)) return 'held-version';
  return 'ranked';
}

// ---------------------------------------------------------------------------
// The launch curve: log-log least squares over the priced set, plus the
// category peer nudge, plus leave-one-out honesty figures.

export interface PricedPeer {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface LaunchCurve {
  /** OLS intercept and slope of log10(mcap) on log10(TVL), fitted on the priced set. */
  intercept: number;
  slope: number;
  /** How many priced protocols the fit stands on. */
  fitted_on: number;
  /** Leave-one-out mean absolute error, in natural-log units: the model's honest miss size. */
  loo_mae_ln: number;
  /** Leave-one-out median absolute error (ln): the typical miss, unskewed by the worst cases. */
  loo_median_abs_ln: number;
  /** Share of leave-one-out predictions landing within a factor of 2 / 5 / 10 of the real cap. */
  loo_within_2x: number;
  loo_within_5x: number;
  loo_within_10x: number;
  /** Leave-one-out residual quartiles (ln), the band every row's range is drawn from. */
  band_lo_ln: number;
  band_hi_ln: number;
  /** Median mcap/TVL per category over the priced set, with the peers behind each median. */
  peer_ratio_by_category: Map<string, { median_ratio: number; peers: PricedPeer[] }>;
}

/** The most weight the category peers can get against the curve: a nudge, never the driver. */
const PEER_WEIGHT_CAP = 0.25;

/** The nudge's actual weight for a category with `peers` priced members: shrunk by thin evidence. */
function peerWeight(peers: number): number {
  return PEER_WEIGHT_CAP * (peers / (peers + 4));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const at = Math.min(sortedAsc.length - 1, Math.max(0, Math.floor(q * sortedAsc.length)));
  return sortedAsc[at]!;
}

/** Ordinary least squares of y on x. The priced set is large enough that this never degenerates. */
function leastSquares(xs: number[], ys: number[]): { intercept: number; slope: number } {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return { intercept: my - slope * mx, slope };
}

/** The curve's log10 value for one TVL, before any peer nudge. */
function curveLogValue(curve: { intercept: number; slope: number }, tvlUsd: number): number {
  return curve.intercept + curve.slope * Math.log10(Math.max(1, tvlUsd));
}

/**
 * One protocol's blended log10 launch value under a given fit: the curve's answer, moved part of
 * the way toward the category peers' median-ratio answer — a quarter at most, less when the
 * category's priced evidence is thin. Returns the peers and the weight used, so the row can show
 * both.
 */
function blendedLogValue(
  fit: { intercept: number; slope: number },
  peerRatioByCategory: Map<string, { median_ratio: number; peers: PricedPeer[] }>,
  p: ProtocolRecord,
): { logValue: number; peers: PricedPeer[]; peerMedianRatio: number | null; peerWeight: number } {
  const base = curveLogValue(fit, p.tvl_usd);
  const entry = p.category === null ? undefined : peerRatioByCategory.get(p.category);
  if (entry === undefined || entry.peers.length === 0) {
    return { logValue: base, peers: [], peerMedianRatio: null, peerWeight: 0 };
  }
  const weight = peerWeight(entry.peers.length);
  const peerLog = Math.log10(entry.median_ratio * p.tvl_usd);
  return {
    logValue: base + weight * (peerLog - base),
    peers: entry.peers,
    peerMedianRatio: entry.median_ratio,
    peerWeight: weight,
  };
}

function peerTable(priced: ProtocolRecord[]): Map<string, { median_ratio: number; peers: PricedPeer[] }> {
  const byCategory = new Map<string, PricedPeer[]>();
  for (const p of priced) {
    if (p.category === null) continue;
    const peer: PricedPeer = {
      slug: p.slug,
      name: p.name,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: p.mcap_usd! / p.tvl_usd,
    };
    const list = byCategory.get(p.category);
    if (list === undefined) byCategory.set(p.category, [peer]);
    else list.push(peer);
  }
  const table = new Map<string, { median_ratio: number; peers: PricedPeer[] }>();
  for (const [category, peers] of byCategory) {
    const sorted = [...peers].sort((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
    table.set(category, { median_ratio: median(sorted.map((x) => x.ratio)), peers: sorted });
  }
  return table;
}

/**
 * Fit the launch curve on the priced set and grade it by leave-one-out: every priced protocol is
 * predicted by a model that never saw it, and the spread of those misses becomes both the reported
 * accuracy and every row's uncertainty band.
 */
export function fitLaunchCurve(priced: ProtocolRecord[]): LaunchCurve {
  const xs = priced.map((p) => Math.log10(p.tvl_usd));
  const ys = priced.map((p) => Math.log10(p.mcap_usd!));
  const fit = leastSquares(xs, ys);
  const peers = peerTable(priced);

  const residualsLn: number[] = [];
  for (let i = 0; i < priced.length; i++) {
    const rest = priced.filter((_, j) => j !== i);
    const refit = leastSquares(
      rest.map((p) => Math.log10(p.tvl_usd)),
      rest.map((p) => Math.log10(p.mcap_usd!)),
    );
    const restPeers = peerTable(rest);
    const predicted = blendedLogValue(refit, restPeers, priced[i]!).logValue;
    residualsLn.push((ys[i]! - predicted) * Math.LN10);
  }
  const sortedResiduals = [...residualsLn].sort((a, b) => a - b);
  const mae = residualsLn.reduce((s, v) => s + Math.abs(v), 0) / residualsLn.length;
  const within = (factor: number): number =>
    residualsLn.filter((v) => Math.abs(v) <= Math.log(factor)).length / residualsLn.length;
  return {
    intercept: fit.intercept,
    slope: fit.slope,
    fitted_on: priced.length,
    loo_mae_ln: mae,
    loo_median_abs_ln: median(residualsLn.map((v) => Math.abs(v))),
    loo_within_2x: within(2),
    loo_within_5x: within(5),
    loo_within_10x: within(10),
    band_lo_ln: quantile(sortedResiduals, 0.25),
    band_hi_ln: quantile(sortedResiduals, 0.75),
    peer_ratio_by_category: peers,
  };
}

// ---------------------------------------------------------------------------
// The launch record: how often protocols like this one already hold a token.

export type AgeBand = 'under-1y' | '1-2y' | '2-3y' | '3y-plus' | 'unknown';

export function ageBandOf(ageDays: number | null): AgeBand {
  if (ageDays === null) return 'unknown';
  if (ageDays < 365) return 'under-1y';
  if (ageDays < 730) return '1-2y';
  if (ageDays < 1095) return '2-3y';
  return '3y-plus';
}

export interface LaunchRecord {
  /** Share of the whole universe that already holds a token. */
  universe_share: number;
  /** Per-category token share, shrunk toward the universe share. */
  category_share: Map<string, number>;
  /** Per category-and-age cell: the raw counts and the shrunk share. */
  cells: Map<string, { with_token: number; total: number; share: number }>;
}

/** Pseudo-counts that keep thin cells honest: a cell borrows this much of its category's share. */
const CELL_BORROW = 24;
/** And a category borrows this much of the universe's share. */
const CATEGORY_BORROW = 48;

function cellKey(category: string | null, band: AgeBand): string {
  return `${category ?? '(none)'}|${band}`;
}

/** Build the launch record over every protocol in the snapshot, token or not. */
export function buildLaunchRecord(snapshot: SnapshotDoc): LaunchRecord {
  const all = snapshot.protocols;
  const universeShare = all.filter(hasTokenRecord).length / all.length;

  const catCounts = new Map<string, { with_token: number; total: number }>();
  const cellCounts = new Map<string, { with_token: number; total: number }>();
  for (const p of all) {
    const tok = hasTokenRecord(p) ? 1 : 0;
    const cat = p.category ?? '(none)';
    const c = catCounts.get(cat) ?? { with_token: 0, total: 0 };
    c.with_token += tok;
    c.total += 1;
    catCounts.set(cat, c);
    const key = cellKey(p.category, ageBandOf(daysListed(snapshot.as_of, p.listed_at)));
    const cell = cellCounts.get(key) ?? { with_token: 0, total: 0 };
    cell.with_token += tok;
    cell.total += 1;
    cellCounts.set(key, cell);
  }

  const categoryShare = new Map<string, number>();
  for (const [cat, c] of catCounts) {
    categoryShare.set(cat, (c.with_token + CATEGORY_BORROW * universeShare) / (c.total + CATEGORY_BORROW));
  }
  const cells = new Map<string, { with_token: number; total: number; share: number }>();
  for (const [key, c] of cellCounts) {
    const cat = key.slice(0, key.lastIndexOf('|'));
    const share = categoryShare.get(cat) ?? universeShare;
    cells.set(key, {
      with_token: c.with_token,
      total: c.total,
      share: (c.with_token + CELL_BORROW * share) / (c.total + CELL_BORROW),
    });
  }
  return { universe_share: universeShare, category_share: categoryShare, cells };
}

/** One protocol's launch odds from the record, with the cell counts that produced them. */
export function launchOdds(
  record: LaunchRecord,
  p: ProtocolRecord,
  ageDays: number | null,
): { odds: number; cell_with_token: number; cell_total: number; band: AgeBand } {
  const band = ageBandOf(ageDays);
  if (band === 'unknown') {
    const share = record.category_share.get(p.category ?? '(none)') ?? record.universe_share;
    return { odds: share, cell_with_token: 0, cell_total: 0, band };
  }
  const cell = record.cells.get(cellKey(p.category, band));
  if (cell === undefined) {
    const share = record.category_share.get(p.category ?? '(none)') ?? record.universe_share;
    return { odds: share, cell_with_token: 0, cell_total: 0, band };
  }
  return { odds: cell.share, cell_with_token: cell.with_token, cell_total: cell.total, band };
}

// ---------------------------------------------------------------------------
// Farm plans. Six moves per protocol, written from its category family, its
// main chain's gas reality, a capital size matched to its TVL, and a program
// length matched to its age. Every move states its cash cost and its time.

export interface PlanMove {
  move: string;
  cost_usd: number;
  hours: number;
}

export interface FarmPlan {
  archetype: string;
  capital_usd: number;
  weeks: number;
  moves: PlanMove[];
  cash_cost_usd: number;
  total_hours: number;
}

type Archetype = 'lend' | 'trade' | 'vault' | 'stake' | 'infra';

const ARCHETYPE_BY_CATEGORY: Record<string, Archetype> = {
  'Lending': 'lend',
  'CDP': 'lend',
  'Collateral Management': 'lend',
  'Dexs': 'trade',
  'Derivatives': 'trade',
  'Options': 'trade',
  'Prediction Market': 'trade',
  'NFT Marketplace': 'trade',
  'Yield': 'vault',
  'Yield Aggregator': 'vault',
  'Risk Curators': 'vault',
  'Onchain Capital Allocator': 'vault',
  'Liquidity Manager': 'vault',
  'Leveraged Farming': 'vault',
  'Basis Trading': 'vault',
  'Indexes': 'vault',
  'RWA': 'vault',
  'Staking Pool': 'stake',
  'Restaking': 'stake',
  'Chain': 'infra',
  'Launchpad': 'infra',
  'Payments': 'infra',
  'Privacy': 'infra',
  'Token Locker': 'infra',
};

/** Roughly what one on-chain action costs in gas on a chain, in dollars, as a planning figure. */
function gasPerAction(chain: string): number {
  switch (chain) {
    case 'Ethereum':
      return 9;
    case 'Bitcoin':
      return 3;
    case 'Solana':
      return 0.5;
    case 'Binance':
    case 'BNB Chain':
      return 0.6;
    default:
      return 1.2;
  }
}

/** The working capital a single wallet puts into a farm, sized to the protocol's own TVL. */
function capitalTier(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 1000;
  if (tvlUsd >= 250_000_000) return 500;
  if (tvlUsd >= 50_000_000) return 250;
  if (tvlUsd >= 10_000_000) return 100;
  return 50;
}

/** How many weeks the qualifying program runs, from the protocol's age: older, shorter. */
function programWeeks(ageDays: number | null): number {
  if (ageDays === null) return 12;
  if (ageDays < 365) return 12;
  if (ageDays < 730) return 10;
  if (ageDays < 1095) return 8;
  return 6;
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

/** The core qualifying action and its follow-through, in the words of each archetype. */
function coreMoves(archetype: Archetype, name: string, chain: string, capital: number, gas: number): [PlanMove, PlanMove] {
  switch (archetype) {
    case 'lend':
      return [
        {
          move: `Supply ${money(capital)} of a major stablecoin as collateral in ${name} on ${chain}, then take one small borrow against it and repay it, so the wallet shows both sides of the market.`,
          cost_usd: 3 * gas,
          hours: 0.5,
        },
        {
          move: `Leave the supplied position open in ${name} and let it accrue; a position that survives weekly snapshots is the record a points program rewards.`,
          cost_usd: 0,
          hours: 0.1,
        },
      ];
    case 'trade':
      return [
        {
          move: `Fund the wallet on ${chain} and make two real trades through ${name} — one swap in, one swap out — at sizes near ${money(Math.max(25, Math.round(capital / 4)))}, so the wallet reads as a user, not a passer-by.`,
          cost_usd: 2 * gas,
          hours: 0.5,
        },
        {
          move: `Add ${money(capital)} of liquidity to an active ${name} pool or vault and keep the position open; remove it only after the program window closes.`,
          cost_usd: 2 * gas,
          hours: 0.3,
        },
      ];
    case 'vault':
      return [
        {
          move: `Deposit ${money(capital)} into the ${name} vault or strategy on ${chain} that fits the wallet's size, and hold the receipt shares untouched.`,
          cost_usd: 2 * gas,
          hours: 0.4,
        },
        {
          move: `Once a month, add a small top-up of ${money(Math.max(10, Math.round(capital / 10)))} to the same ${name} position, so the wallet's history shows a saver building, not a tourist passing.`,
          cost_usd: gas,
          hours: 0.15,
        },
      ];
    case 'stake':
      return [
        {
          move: `Stake ${money(capital)} of the chain's native asset through ${name} on ${chain} and keep the staking receipt in the same wallet for the whole window.`,
          cost_usd: 2 * gas,
          hours: 0.4,
        },
        {
          move: `Claim and re-stake whatever rewards ${name} pays out during the window instead of selling them; a compounding record is the behaviour staking programs say they reward.`,
          cost_usd: gas,
          hours: 0.2,
        },
      ];
    case 'infra':
      return [
        {
          move: `Use ${name} for its actual job on ${chain} — a real transfer, lock, payment or deployment worth about ${money(Math.max(25, Math.round(capital / 4)))} — not a dust transaction made only to be seen.`,
          cost_usd: 2 * gas,
          hours: 0.5,
        },
        {
          move: `Repeat the same real use of ${name} in a second week with a second counterparty or asset, so the wallet's record is a pattern of use, not a single touch.`,
          cost_usd: 2 * gas,
          hours: 0.3,
        },
      ];
  }
}

/** A protocol's whole farm plan: setup, the archetype's core moves, the weekly cadence, the record-keeping. */
export function farmPlan(p: ProtocolRecord, ageDays: number | null): FarmPlan {
  const archetype: Archetype = ARCHETYPE_BY_CATEGORY[p.category ?? ''] ?? 'vault';
  const chain = p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
  const gas = gasPerAction(chain);
  const capital = capitalTier(p.tvl_usd);
  const weeks = programWeeks(ageDays);
  const [core1, core2] = coreMoves(archetype, p.name, chain, capital, gas);
  const moves: PlanMove[] = [
    {
      move: `Set up one fresh wallet for this farm alone, fund it with ${money(capital)} plus gas money on ${chain}, and write the seed phrase on paper kept offline.`,
      cost_usd: gas,
      hours: 0.25,
    },
    core1,
    core2,
    {
      move: `Show up once a week for ${weeks} weeks: one small qualifying action in ${p.name} each week, about fifteen minutes, so the wallet never looks abandoned between snapshots.`,
      cost_usd: gas * weeks,
      hours: 0.25 * weeks,
    },
    {
      move: `Keep the position in ${p.name} open for the full ${weeks} weeks; withdrawing early to chase the next farm is how wallets fall out of qualifying snapshots.`,
      cost_usd: 0,
      hours: 0.1,
    },
    {
      move: `Log every transaction hash, date and balance in a farm diary, and check ${p.name}'s own announcements monthly; if a claim ever opens, use only the link the protocol itself publishes.`,
      cost_usd: 0,
      hours: 0.5,
    },
  ];
  return {
    archetype,
    capital_usd: capital,
    weeks,
    moves,
    cash_cost_usd: moves.reduce((s, m) => s + m.cost_usd, 0),
    total_hours: moves.reduce((s, m) => s + m.hours, 0),
  };
}

/** One plan move as a single board string, its cost and time inside the sentence. */
export function moveText(m: PlanMove): string {
  const cost = m.cost_usd <= 0 ? 'Costs nothing in cash' : `Costs about ${money(m.cost_usd)} in fees and gas`;
  const hours = m.hours < 1 ? `${Math.round(m.hours * 60)} minutes` : `${m.hours.toFixed(1)} hours`;
  return `${m.move} ${cost}; takes about ${hours}.`;
}

// ---------------------------------------------------------------------------
// The verdict: expected capture minus cash costs, per hour of a farmer's life.

/**
 * The share of a launch's value one diligent qualifying wallet is planned to capture. A stated,
 * deliberately conservative planning constant — one wallet in a hundred thousand of the value,
 * because real allocations are spread over tens of thousands of qualifying wallets and the
 * snapshot cannot say how many. Printed on the dashboard with a sensitivity table (a quarter
 * and two-and-a-half times this share) and each row's break-even share, so any reader can redo
 * the arithmetic with a different share if they disagree. At a generous share almost every row
 * looks like work; at this one the verdict has teeth.
 */
export const CAPTURE_SHARE = 0.00001;

export type Verdict = 'work' | 'watch' | 'leave';

export interface Economics {
  expected_capture_usd: number;
  net_usd: number;
  net_per_hour: number;
  verdict: Verdict;
}

/** Net dollars per hour decide the verdict: at $20 an hour the farm pays for its attention. */
const WORK_AT_PER_HOUR = 20;
const WATCH_AT_PER_HOUR = 4;

export function economics(impliedValueUsd: number, odds: number, plan: FarmPlan): Economics {
  const expected = impliedValueUsd * odds * CAPTURE_SHARE;
  const net = expected - plan.cash_cost_usd;
  const perHour = net / plan.total_hours;
  const verdict: Verdict = perHour >= WORK_AT_PER_HOUR ? 'work' : perHour >= WATCH_AT_PER_HOUR ? 'watch' : 'leave';
  return { expected_capture_usd: expected, net_usd: net, net_per_hour: perHour, verdict };
}

// ---------------------------------------------------------------------------
// The board and the dashboard's data.

export interface Derivation {
  curve_value_usd: number;
  peer_median_ratio: number | null;
  peer_names: string[];
  peer_count: number;
  peer_weight: number;
  band_lo_usd: number;
  band_hi_usd: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  derivation: Derivation;
  odds: number;
  odds_cell: { with_token: number; total: number; band: AgeBand };
  plan: FarmPlan;
  econ: Economics;
  farm_steps: string[];
}

export interface LaneCount {
  lane: Lane;
  count: number;
}

export interface RadarOutput {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  board: BoardRow[];
  lanes: LaneCount[];
  curve: {
    intercept: number;
    slope: number;
    fitted_on: number;
    loo_mae_ln: number;
    loo_median_abs_ln: number;
    loo_within_2x: number;
    loo_within_5x: number;
    loo_within_10x: number;
    band_lo_ln: number;
    band_hi_ln: number;
    peer_weight_cap: number;
    capture_share: number;
  };
  priced: Array<{
    slug: string;
    name: string;
    category: string | null;
    tvl_usd: number;
    mcap_usd: number;
    ratio: number;
  }>;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10000) / 10000;

/** Build the whole radar from a parsed snapshot: lanes, curve, record, board. */
export function buildRadar(snapshot: SnapshotDoc): RadarOutput {
  const laneBySlug = new Map<string, Lane>();
  const laneCounts = new Map<Lane, number>();
  for (const p of snapshot.protocols) {
    const lane = laneOf(p);
    laneBySlug.set(p.slug, lane);
    laneCounts.set(lane, (laneCounts.get(lane) ?? 0) + 1);
  }

  const priced = snapshot.protocols.filter((p) => laneBySlug.get(p.slug) === 'priced');
  const curve = fitLaunchCurve(priced);
  const record = buildLaunchRecord(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const fit = { intercept: curve.intercept, slope: curve.slope };

  const rows: BoardRow[] = [];
  for (const p of snapshot.protocols) {
    if (laneBySlug.get(p.slug) !== 'ranked') continue;
    const age = daysListed(snapshot.as_of, p.listed_at);
    const blended = blendedLogValue(fit, curve.peer_ratio_by_category, p);
    const value = Math.max(1, Math.round(Math.pow(10, blended.logValue)));
    const curveValue = Math.max(1, Math.round(Math.pow(10, curveLogValue(fit, p.tvl_usd))));
    const oddsInfo = launchOdds(record, p, age);
    const plan = farmPlan(p, age);
    const econ = economics(value, oddsInfo.odds, plan);
    rows.push({
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: age,
      on_watchlist: watchlist.has(p.slug),
      implied_value_usd: value,
      derivation: {
        curve_value_usd: curveValue,
        peer_median_ratio: blended.peerMedianRatio,
        peer_names: blended.peers.map((x) => x.name),
        peer_count: blended.peers.length,
        peer_weight: round4(blended.peerWeight),
        band_lo_usd: Math.max(1, Math.round(value * Math.exp(curve.band_lo_ln))),
        band_hi_usd: Math.max(1, Math.round(value * Math.exp(curve.band_hi_ln))),
      },
      odds: round4(oddsInfo.odds),
      odds_cell: { with_token: oddsInfo.cell_with_token, total: oddsInfo.cell_total, band: oddsInfo.band },
      plan,
      econ: {
        expected_capture_usd: round2(econ.expected_capture_usd),
        net_usd: round2(econ.net_usd),
        net_per_hour: round2(econ.net_per_hour),
        verdict: econ.verdict,
      },
      farm_steps: plan.moves.map(moveText),
    });
  }

  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });

  const laneOrder: Lane[] = ['priced', 'token-unpriced', 'ranked', 'held-wrapper', 'held-version', 'held-exchange'];
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board: rows,
    lanes: laneOrder.map((lane) => ({ lane, count: laneCounts.get(lane) ?? 0 })),
    curve: {
      intercept: round4(curve.intercept),
      slope: round4(curve.slope),
      fitted_on: curve.fitted_on,
      loo_mae_ln: round4(curve.loo_mae_ln),
      loo_median_abs_ln: round4(curve.loo_median_abs_ln),
      loo_within_2x: round4(curve.loo_within_2x),
      loo_within_5x: round4(curve.loo_within_5x),
      loo_within_10x: round4(curve.loo_within_10x),
      band_lo_ln: round4(curve.band_lo_ln),
      band_hi_ln: round4(curve.band_hi_ln),
      peer_weight_cap: PEER_WEIGHT_CAP,
      capture_share: CAPTURE_SHARE,
    },
    priced: priced
      .map((p) => ({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        ratio: round4(p.mcap_usd! / p.tvl_usd),
      }))
      .sort((a, b) => b.mcap_usd - a.mcap_usd),
  };
}

/** The lean board.json row: what the gate reads, nothing it does not need. */
export function boardRow(row: BoardRow): Record<string, unknown> {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    tvl_usd: row.tvl_usd,
    implied_value_usd: row.implied_value_usd,
    farm_steps: row.farm_steps,
  };
}

// ---------------------------------------------------------------------------
// Reading the snapshot, and checking the board against the gate's shape.

/** Parse and shape-check the sealed snapshot's text. */
export function parseSnapshot(text: string): SnapshotDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotShapeError('the snapshot is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotShapeError('the snapshot is not a JSON object');
  }
  const doc = raw as Record<string, unknown>;
  if (typeof doc.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.as_of)) {
    throw new SnapshotShapeError('the snapshot carries no as_of date');
  }
  if (typeof doc.source !== 'string' || doc.source.length === 0) {
    throw new SnapshotShapeError('the snapshot carries no source');
  }
  if (typeof doc.floor_usd !== 'number' || !Number.isSafeInteger(doc.floor_usd) || doc.floor_usd <= 0) {
    throw new SnapshotShapeError('the snapshot carries no usable floor_usd');
  }
  if (!Array.isArray(doc.protocols)) throw new SnapshotShapeError('the snapshot carries no protocols array');
  if (!Array.isArray(doc.watchlist) || doc.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotShapeError('the snapshot carries no watchlist of slugs');
  }
  const protocols: ProtocolRecord[] = doc.protocols.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new SnapshotShapeError(`protocol ${i} is not an object`);
    }
    const p = entry as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string') {
      throw new SnapshotShapeError(`protocol ${i} lacks a slug or a name`);
    }
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd) || p.tvl_usd <= 0) {
      throw new SnapshotShapeError(`protocol ${i} lacks a usable TVL`);
    }
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return {
    as_of: doc.as_of,
    source: doc.source,
    floor_usd: doc.floor_usd,
    protocols,
    watchlist: doc.watchlist as string[],
  };
}

/**
 * The gate's shape, checked before anything is written: full watchlist coverage, 100–4,000 rows,
 * ranks 1..n in order, value never rising as rank ascends, not all values equal, whole positive
 * values, and every farm plan 3–12 strings of 20–600 characters.
 */
export function boardProblem(rows: BoardRow[], snapshot: SnapshotDoc): string | null {
  if (rows.length < 100 || rows.length > 4000) return `the board holds ${rows.length} rows, outside 100..4000`;
  const slugs = new Set(rows.map((r) => r.slug));
  if (slugs.size !== rows.length) return 'the board ranks one protocol twice';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.rank !== i + 1) return `row ${i + 1} carries rank ${r.rank}`;
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} carries implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
  }
  if (rows.length >= 2 && rows[0]!.implied_value_usd === rows[rows.length - 1]!.implied_value_usd) {
    return 'every row carries the same implied value: the board ranks nothing';
  }
  return null;
}
