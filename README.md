# AccessLedger — NSE Market Tracker, Mutual Funds & User Directory

A login-first, beginner-friendly web portal hosted on GitHub Pages that combines:
1. **Login Gate & User Directory (`users.xlsx`)** — Salted SHA-256 hashed accounts stored in browser `localStorage`, with Excel export/import (`Users` and `LoginActivity` sheets).
2. **NSE Market Overview** — KPIs, Nifty 50 reference snapshot (**31 Dec 2026**), Top 5 Gainers & Losers, beginner glossary, and sector performance bars.
3. **All NSE Stocks Explorer** — Search, filter (sector, gainers/losers, size tier), sort, paginate, export to `nse_stocks.xlsx`, and **upload any official NSE CSV/Excel file** (e.g., from [nseindia.com/all-reports](https://www.nseindia.com/all-reports)) to track **all 2,000+ NSE-listed companies**.
4. **High Gainers & Top Losers** — Side-by-side comparison ranked by **% Change** or **Valuation / Index Impact**.
5. **Mutual Funds Explorer & Future Value Estimator** — 13 widely-tracked **AMFI Direct Plan – Growth** funds grouped by risk tier (`Low`, `Moderate`, `High`, `Very High`), with an optional **Refresh Live NAV** button (`api.mfapi.in`), Excel export (`mutual_funds.xlsx`), and an interactive **SIP / Lumpsum Calculator** showing Conservative, Expected, and Optimistic growth scenarios with a live SVG chart.

**Live URL:** https://vpandey1989.github.io/user-login-excel-portal/

## Important Disclaimers & Storage Notes
- **Market Data:** Because NSE India blocks direct browser API requests on static websites, the starter dataset shows the 50 Nifty 50 companies as of **31 Dec 2026**. Upload a fresh NSE CSV/Excel file inside the app anytime to load the full market.
- **Not Financial Advice:** Mutual fund lists and SIP/Lumpsum future valuation charts are **educational, illustrative estimates only** — not guaranteed returns or SEBI-registered investment advice.
- **Client-Side Storage:** Because GitHub Pages serves static files only, user accounts and uploaded datasets live in your browser's `localStorage` until exported to `.xlsx`.
