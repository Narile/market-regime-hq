# Working on Market Regime HQ

For anyone changing this repo, including AI coding agents. Read this first.

1. **Any screen, card, row, label or wording:** follow [docs/DESIGN.md](docs/DESIGN.md) and build from `hqParts` in `app/parts.js`. Do not invent a style for a new feature. A finished feature looks like it was always there.
2. **Authority, scope and release rules:** [EXECUTIVE-MANDATE.md](EXECUTIVE-MANDATE.md). The engine, allocation rules, ledger, schedules and data providers are out of bounds for design work.
3. **Before calling a UI change finished**, run:

```
npm run design:check    # no new class names, badge styles, shadows or fixed colors
npm run test:design     # opens every New Home page in four themes. Needs Playwright and Chromium
npm run test:home
npm run release:prepare # includes design:check
```

If the design check fails, change the feature, not the check. `--accept` records a new part and needs the owner's approval first.
