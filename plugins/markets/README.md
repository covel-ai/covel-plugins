# Mistport Markets

**English** · [简体中文](README.zh-CN.md)

Trade commodity cargo across Mistport districts with live supply and demand, tide-shift demand peaks, and offscreen caravans. Spot trades and caravans make **zero model calls**.

## What it adds

- **Authoritative local supply & demand**: Every district stall tracks bounded stock (`0..cap`) that shifts on every purchase, sale, and caravan delivery, then recovers deterministically toward equilibrium over clock shifts—bounded even across large time jumps.
- **No free infinite round trips**: Marginal buy/sell pricing evaluates post-trade stock with a spread so buying and immediately reselling at the same stall always loses marks, and finite stall stock/capacity caps prevent zero-time arbitrage loops.
- **Real cargo, no duplicate inventory**: Purchased crates go straight into `items@1`, and sales or caravan dispatches deduct real carried cargo. Trade funds (`harbor-marks`) live on `sheet@1` when configured, falling back to bounded internal funds on worlds without a sheet currency.
- **Consequential caravan choices**: Dispatch carried crates along outgoing routes using one of three charters—each projecting arrival shift, tide window, fee, patrol risk, payout, and faction/stress impact upfront:
  - **Guild Escort**: Higher fee and `+1` shift slower, immune to patrol confiscation; grants `+1` Guild Attitude when easing a shortage.
  - **Salt-Fangs Runner**: Cheapest fee, fast arrival, and `+1` mark/crate bonus; grants `+1` Salt Fangs Attitude on a clear shortage run, **but** arriving during a route's patrol tide loses 1 crate, `-1` Council Attitude, and `+1` Stress.
  - **Relief Charter**: Moderate fee, fast and safe; pays a lower civic stipend instead of full profit, adds extra stabilization stock, and grants `+1` Council Attitude and `-1` Stress when easing a shortage.

## Try it in the CLI

From a Covel checkout, install and review the plugin before granting trust:

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/markets
node cli/pack.ts trust covel.markets
```

Play Mistport with Markets (and optionally combine with Atlas for tide travel):

```sh
node cli/play.ts --demo --new --world mistport --with markets --language en
node cli/play.ts --demo --new --world mistport --with atlas --with markets --language en
```

## Contracts & limitations

After re-enabling a market, any overdue delivery appears as a pending balance. The next narration, trade or clock advance settles it once. Funds and faction changes go to the sheets that own the corresponding values.

- **Declared `uses`**: `scene@1`, `time@1`, `items@1`, `activity@1`, `sheet@1`, `values@1`. Uses no model or narration contracts.
- **Player actions (`markets@1`)**: `markets@1/buy`, `markets@1/sell`, and `markets@1/dispatch`. Every call validates current place, elapsed clock, `activity@1` locks, and exact quoted price/fee/arrival shift, rejecting stale or conflicting quotes with `conflict`.
- **Scope**: Trades only configured commodities through `markets@1`; does not alter `official.items` shop prices or currency rules.
- **Limitations**: Caravan projections account for stock recovery, earlier in-transit caravans in dispatch order, destination stall capacity, and wallet ceiling, but assume no intervening manual trades before arrival; if another trade changes destination stock or wallet room first, actual settlement uses live arrival values and explicitly reports any overflow or cap clipping.

## Verification

From `covel-plugins`:

```sh
COVEL_DIR=/path/to/covel node --test scripts/markets-quickjs.mjs
```
