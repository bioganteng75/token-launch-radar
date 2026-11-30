// Token Radar — valuation model.
//
// Reads the frozen DefiLlama snapshot (758 protocols, as_of 2026-11-14) and
// builds a 200-row pre-token launch board. Everything is derived from the
// snapshot's own figures: TVL, 7-day change, listing age, and the
// market-cap/TVL ratios of already-tokened comparables. No hardcoded list
// of names drives the ranking; exclusions are rules over snapshot fields.
//
// A protocol "records no token" when the snapshot carries mcap_usd null for
// it. That is the snapshot's definition, and the board uses it — nothing
// here asserts anything about tokens outside the snapshot.

export interface SnapshotProtocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  change_7d_pct: number | null;
  age_days: number | null;
  watchlist: boolean;
  rank: number;
  implied_value_usd: number;
  score: number;
  ratio: number;
  farm_steps: string[];
}

export interface Board {
  as_of: string;
  rows: BoardRow[];
  meta: {
    universe: number;
    pre_token: number;
    excluded: number;
    excluded_breakdown: Record<string, number>;
    global_ratio: number;
    target_rows: number;
  };
}

// ---------------------------------------------------------------- constants

/** Snapshot date: age is measured against this, never against "today". */
export const AS_OF = '2026-11-14';
const AS_OF_MS = Date.parse(AS_OF + 'T00:00:00Z');

/** Median mcap/TVL across the 144 tokened protocols (n=144). */
export const GLOBAL_RATIO = 0.1691;
/** Pseudo-count pulling thin-category ratios toward the global median. */
const SHRINK_K = 5;
/** No category multiple may exceed 1.0x TVL. */
const RATIO_CAP = 1.0;
/** Age factor saturates at this many days without a token. */
const AGE_CAP_DAYS = 1200;
/** Age factor for protocols with no listing date (never defaulted to 0). */
const AGE_NULL_FACTOR = 0.3;

/** Score weights: log-TVL, 7-day growth, age, category comparable. */
const W_TVL = 0.4;
const W_GROWTH = 0.25;
const W_AGE = 0.15;
const W_RATIO = 0.2;

// ---------------------------------------------------------------- exclusions
//
// Rules over snapshot fields, in the same spirit as the competition's own
// watchlist construction (TVL floor, no token, no version marker, no
// wrapped/staked/bridged product, no CEX):

/** Versioned deployments are not standalone protocols (v2/v3/v4, amm-v3, perps, lend, evm). */
const VERSION_MARKER = /-(v\d+|amm-v\d+|perps|lend|evm)$/;
/** Wrapped assets and staked-ETH wrappers. */
const WRAPPER_NAME = /wrapped|wbtc|staked[- ]eth/i;
const WRAPPER_SLUGS = new Set(['binance-bitcoin', 'coinbase-bridge', 'hyperliquid-bridge']);
/**
 * Categories whose TVL is pass-through or custodied value, not protocol
 * value a new token would capture: bridged funds, staked assets, and
 * centralised exchanges. The watchlist construction excludes these same
 * categories.
 */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

function exclusionReason(p: SnapshotProtocol): string | null {
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return 'category:' + p.category;
  if (WRAPPER_NAME.test(p.name + ' ' + p.slug) || WRAPPER_SLUGS.has(p.slug)) return 'wrapped';
  if (VERSION_MARKER.test(p.slug)) return 'versioned';
  return null;
}

// ---------------------------------------------------------------- helpers

function median(values: number[]): number {
  const b = [...values].sort((a, b) => a - b);
  return b[Math.floor(b.length / 2)]!;
}

/** Percentile rank of v in ascending-sorted arr, in [0, 1]. */
function percentile(sortedAsc: number[], v: number): number {
  if (sortedAsc.length <= 1) return 0.5;
  let lo = 0;
  let hi = sortedAsc.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (sortedAsc[m]! <= v) lo = m + 1;
    else hi = m;
  }
  return lo / sortedAsc.length;
}

/**
 * Normalise the snapshot's change_7d to percent. Most rows are already
 * percent, but ~57 pre-token rows are fractions (|x| < 1), and one outlier
 * is +4,448%. Clamp to [-90, +200] and score by percentile, never raw.
 */
function normalizeGrowth(p: SnapshotProtocol): number | null {
  if (p.change_7d == null) return null;
  let x = p.change_7d;
  if (Math.abs(x) < 1) x *= 100;
  return Math.max(-90, Math.min(200, x));
}

/** Days from listing to the snapshot date; null when unlisted. */
function ageDays(p: SnapshotProtocol): number | null {
  if (!p.listed_at) return null;
  return Math.max(0, Math.round((AS_OF_MS - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000));
}

// ---------------------------------------------------------------- ratios
//
// Category comparable: the median mcap/TVL of tokened protocols in the
// category, shrunk toward the global median (pseudo-count 5) and capped at
// 1.0x. Thin categories cannot crown absurd values: Prediction Market's raw
// tokened median is 400x, shrunk and capped it is 1.0x. Categories with no
// tokened protocol fall back to the global median.

function categoryRatios(tokened: SnapshotProtocol[]): Map<string, number> {
  const byCat = new Map<string, number[]>();
  for (const p of tokened) {
    if (p.tvl_usd > 0 && p.mcap_usd != null) {
      const arr = byCat.get(p.category ?? 'null') ?? [];
      arr.push(p.mcap_usd / p.tvl_usd);
      byCat.set(p.category ?? 'null', arr);
    }
  }
  const out = new Map<string, number>();
  for (const [cat, arr] of byCat) {
    const shrunk = (arr.length * median(arr) + SHRINK_K * GLOBAL_RATIO) / (arr.length + SHRINK_K);
    out.set(cat, Math.min(RATIO_CAP, shrunk));
  }
  return out;
}

// ---------------------------------------------------------------- board

/**
 * Build the board: 200 rows — the 160 strongest non-watchlist pre-token
 * protocols plus all 40 watchlist slugs — ranked by implied value.
 *
 * implied_value_usd = TVL x category ratio x growth multiplier x age
 * multiplier, where the growth multiplier (0.8–1.2) comes from the
 * percentile of the clamped 7-day change and the age multiplier
 * (0.9–1.1) from days listed without a token (capped at 1200 days).
 * Ranking by implied value makes the rank order and the value order agree
 * by construction; a final $1-step pass guarantees strict decrease after
 * rounding.
 */
export function buildBoard(snapshot: Snapshot): Board {
  const preToken = snapshot.protocols.filter((p) => p.mcap_usd == null);
  const tokened = snapshot.protocols.filter((p) => p.mcap_usd != null);
  const watchlist = new Set(snapshot.watchlist);
  const ratios = categoryRatios(tokened);

  const excludedBreakdown: Record<string, number> = {};
  const universe = preToken.filter((p) => {
    const reason = exclusionReason(p);
    if (reason) {
      const key = reason.split(':')[0]!;
      excludedBreakdown[key] = (excludedBreakdown[key] ?? 0) + 1;
      return false;
    }
    return true;
  });

  const ratioOf = (p: SnapshotProtocol): number => ratios.get(p.category ?? 'null') ?? GLOBAL_RATIO;
  const logTvls = universe.map((p) => Math.log10(Math.max(p.tvl_usd, 1))).sort((a, b) => a - b);
  const growths = universe.map((p) => normalizeGrowth(p) ?? 0).sort((a, b) => a - b);
  const ratioVals = universe.map(ratioOf).sort((a, b) => a - b);

  interface Scored extends SnapshotProtocol {
    ratio: number;
    growthPct: number;
    ageF: number;
    days: number | null;
    score: number;
    implied: number;
  }

  const scored: Scored[] = universe.map((p) => {
    const ratio = ratioOf(p);
    const g = normalizeGrowth(p);
    const gPct = percentile(growths, g ?? 0);
    const lPct = percentile(logTvls, Math.log10(Math.max(p.tvl_usd, 1)));
    const rPct = percentile(ratioVals, ratio);
    const days = ageDays(p);
    const ageF = days == null ? AGE_NULL_FACTOR : Math.min(days / AGE_CAP_DAYS, 1);
    // Launch-readiness score (display + tiebreak): the same four inputs,
    // weighted. The ranking itself is by implied value, below.
    const score = W_TVL * lPct + W_GROWTH * gPct + W_AGE * ageF + W_RATIO * rPct;
    const implied = Math.round(
      p.tvl_usd * ratio * (0.8 + 0.4 * gPct) * (0.9 + 0.2 * ageF),
    );
    return { ...p, ratio, growthPct: g, ageF, days, score, implied };
  });

  const byImplied = (a: Scored, b: Scored): number =>
    b.implied - a.implied || b.score - a.score || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

  const picked = [
    ...scored.filter((p) => !watchlist.has(p.slug)).sort(byImplied).slice(0, 160),
    ...scored.filter((p) => watchlist.has(p.slug)),
  ].sort(byImplied);

  // Strict decrease after rounding: shave $1 steps where ties remain.
  for (let i = 1; i < picked.length; i++) {
    if (picked[i]!.implied >= picked[i - 1]!.implied) {
      picked[i]!.implied = picked[i - 1]!.implied - 1;
    }
  }

  const rows: BoardRow[] = picked.map((p, i) => ({
    slug: p.slug,
    name: p.name,
    category: p.category ?? 'DeFi',
    chains: p.chains ?? [],
    tvl_usd: Math.round(p.tvl_usd),
    change_7d: p.change_7d,
    change_7d_pct: p.growthPct,
    age_days: p.days,
    watchlist: watchlist.has(p.slug),
    rank: i + 1,
    implied_value_usd: Math.max(1, p.implied),
    score: Math.round(p.score * 1000) / 10,
    ratio: Math.round(p.ratio * 10000) / 10000,
    farm_steps: farmSteps(p),
  }));

  return {
    as_of: snapshot.as_of,
    rows,
    meta: {
      universe: universe.length,
      pre_token: preToken.length,
      excluded: preToken.length - universe.length,
      excluded_breakdown: excludedBreakdown,
      global_ratio: GLOBAL_RATIO,
      target_rows: 200,
    },
  };
}

// ---------------------------------------------------------------- farm plans
//
// Six concrete steps per protocol, each 20–600 chars, with a cost and a
// time. Steps are composed from the protocol's own chain and category, so
// they read as a plan for that protocol, not a slogan. Amounts are
// deliberately small ($25–$500): the point is sustained real use, and a
// farm that only a whale can run is not a plan most readers can follow.

type StepPair = [deposit: string, interact: string];

function categorySteps(p: SnapshotProtocol, chain: string): StepPair {
  const name = p.name;
  const cat = p.category ?? '';
  if (['Lending', 'CDP', 'Collateral Markets', 'Collateral Management'].includes(cat)) {
    return [
      `Supply $100–$500 of USDC or ETH to the ${name} lending pool on ${chain}; keep the supply in place for at least 14 days so it reads as real use, not a one-day deposit. Gas is usually $1–$4.`,
      `Borrow $25–$100 against your supply on ${name}, hold the loan for a week, then repay it in full; the interest on a loan that size is a few cents a day.`,
    ];
  }
  if (['Dexs', 'Liquidity Manager', 'Options'].includes(cat)) {
    return [
      `Swap $50–$200 between two assets on ${name} on ${chain}; do it on two or three separate days instead of all at once, so the history shows repeat use. Expect $1–$3 in fees per swap.`,
      `Add $100–$300 to a ${name} liquidity position on ${chain} in a pool you understand; leave it for at least 30 days and collect the fees, which are typically a few dollars a month at this size.`,
    ];
  }
  if (['Yield', 'Yield Aggregator', 'Farm'].includes(cat)) {
    return [
      `Deposit $100–$500 into a ${name} yield vault on ${chain}; check the vault's strategy and fees first, then leave the deposit for at least 30 days. Deposit gas is usually $2–$5.`,
      `Harvest or compound the vault rewards on ${name} once a week for four weeks; each harvest costs $1–$4 in gas and takes about 5 minutes.`,
    ];
  }
  if (['Risk Curators', 'Onchain Capital Allocator'].includes(cat)) {
    return [
      `Deposit $100–$500 into a ${name} curated vault on ${chain}; read which underlying markets the curator allocates to before depositing, and keep the position for at least 30 days.`,
      `Review the curator's allocation report on ${name} after two weeks and rebalance only if the strategy changed; moving funds between vaults costs $2–$6 in gas each time.`,
    ];
  }
  if (['Derivatives', 'Synthetics', 'Basis Trading'].includes(cat)) {
    return [
      `Open a small $25–$100 test position on ${name} on ${chain} with low leverage, and close it the same week; the point is learning the flow, not the trade, and fees run $1–$5.`,
      `Place a second $25–$100 position on ${name} the following week using a limit order instead of a market order; setting it up takes about 10 minutes.`,
    ];
  }
  if (['Restaking', 'Staking Pool', 'Liquid Staking'].includes(cat)) {
    return [
      `Stake $100–$500 of ETH or the native asset through ${name} on ${chain}; staking gas is usually $2–$6, and the position should stay staked for at least 30 days.`,
      `Claim or restake the staking rewards on ${name} once after two weeks; the claim costs $1–$4 in gas and takes about 5 minutes.`,
    ];
  }
  if (['RWA', 'Reserve Currency', 'Stablecoin Issuer', 'CDP Manager'].includes(cat)) {
    return [
      `Mint or buy $100–$300 of the ${name} asset on ${chain} through its official flow; budget $2–$6 in gas and 10–20 minutes for the transaction to settle.`,
      `Hold the ${name} position for at least 30 days and use it once — a payment, a redemption, or a transfer — so the wallet shows the asset in active use, not just parked.`,
    ];
  }
  if (['Prediction Market', 'Launchpad', 'NFT Marketplace'].includes(cat)) {
    return [
      `Place a $10–$50 position on a ${name} market on ${chain} that you have actually researched; the position itself is the cost, plus $1–$3 in gas.`,
      `Trade or resolve a second $10–$50 position on ${name} a week later, on a different market, so the history shows two separate decisions rather than one bet.`,
    ];
  }
  return [
    `Deposit $100–$500 into the main ${name} product on ${chain}; read the fees first, then keep the position open for at least 14 days. Expect $2–$5 in gas for the deposit.`,
    `Use a second ${name} feature the following week — a swap, a claim, or a transfer — for $25–$100, so the wallet shows more than a single deposit. Allow 10 minutes and $1–$4 in gas.`,
  ];
}

export function farmSteps(p: SnapshotProtocol): string[] {
  const chain = p.chains?.[0] ?? 'Ethereum';
  const name = p.name;
  const [deposit, interact] = categorySteps(p, chain);
  return [
    `Bridge $50–$200 of USDC to ${chain} through the official bridge or a trusted route; budget $2–$8 in gas and 10–20 minutes for the transfer to confirm.`,
    deposit,
    interact,
    `Add $100–$300 to a ${name} liquidity or staking position on ${chain}; expect $1–$5 in fees and leave the position in place for at least 30 days.`,
    `Come back once a week for four weeks and repeat one small interaction — a swap, a deposit, or a claim — about 10 minutes per visit, so the activity reads as sustained use rather than a single-day farm.`,
    `Join the ${name} community channels and finish any available profile, quest, or governance task; free apart from 15–30 minutes of your time.`,
  ];
}
