-- Independent UTC price cache. No changes to settlements or the research ledger.
CREATE TABLE liquidity670 (
  id INTEGER PRIMARY KEY CHECK (id=1),
  checked INTEGER NOT NULL,
  latest TEXT NOT NULL,
  bars TEXT NOT NULL CHECK (json_valid(bars))
);
