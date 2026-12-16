// Base-currency keys (run 13). The registry lists toman (alias irt) and irr
// (rial) but no adapter reports them — they ARE the internal unit, so nothing
// quotes "1 toman". Their values are definitional, not sourced:
//   toman/irt = 1 toman
//   irr       = 0.1 toman (1 rial)
// Injecting them as synthetic results lets `get` return them like any key and
// lets --unit convert them (get usd toman --unit usd -> toman ≈ 1/usd, i.e.
// calculated from the aggregated usd price). Single definitional value, so
// confidence 1.0 and empty sources[]; warnings state the derivation.

// Default timestamp: the freshest sourced reading in this run. The base values
// never change, but once converted (--unit usd) they are only as fresh as the
// rate they were divided by; stamping "now" made consumers re-read an
// unchanged price on every run.
function freshestAt(results) {
  const ats = Object.values(results).map((r) => r.updatedAt).filter(Boolean).sort();
  return ats.at(-1) || new Date().toISOString();
}

export function injectBaseCurrencies(results, { at = freshestAt(results) } = {}) {
  if (!results.toman) {
    results.toman = {
      price: 1,
      unit: 'toman',
      updatedAt: at,
      confidence: 1,
      market: 'free',
      sources: [],
      warnings: ['derived: 1 toman = base unit; no source reports it'],
    };
  }
  if (!results.irr) {
    results.irr = {
      price: 0.1,
      unit: 'toman',
      updatedAt: at,
      confidence: 1,
      market: 'free',
      sources: [],
      warnings: ['derived: 1 rial = 0.1 toman; no source reports it'],
    };
  }
  return results;
}
