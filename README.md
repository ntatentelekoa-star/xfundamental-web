# X Fundamental – Web (license-gated gold bias)

## Run locally
    npm install
    ADMIN_PASSWORD="choose-a-strong-password" npm start
- Users:  http://localhost:3000/        (enter key → Analyse)
- You:    http://localhost:3000/admin.html  (generate unlimited keys, publish events)

## Deploy
Any Node host works (Render, Railway, Fly.io, a VPS). Set env var `ADMIN_PASSWORD`.
Keys are saved in `data.json` – attach a persistent disk/volume and set `DATA_FILE=/path/on/disk/data.json`, otherwise keys vanish on redeploy. Serve over HTTPS.

## Weekly routine
In Admin → "Publish upcoming event", add the next NFP/CPI/PPI/FOMC with its forecast and previous values.
Users with a valid key then click Analyse to see the bias (same rule as the EA: forecast > previous = USD bullish = Gold SELL).
