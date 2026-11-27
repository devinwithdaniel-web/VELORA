# VELORA: fashion e-commerce (frontend + payment function)

Single-file storefront (`index.html`, vanilla HTML/CSS/JS) plus one serverless function for payments.

## What is real and what is demo
| Area | Status |
|---|---|
| Catalogue, filters, cart, wishlist, checkout form | Working frontend (LocalStorage) |
| Payments | **Demo** until `CFG.api` is set. Then: hosted Paystack/Flutterwave checkout, server-side price calculation and verification |
| Accounts, orders, tracking, coupons | **Demo** (browser only). Production needs a database + secure authentication |
| Reviews, stock, delivery fees | Illustrative |

## Why a backend is required for payments
Secret keys must never be in browser code, and a "success" message from the browser can be faked.
`netlify/functions/pay.js` (1) recalculates the total from its own price list, (2) creates the provider checkout,
(3) verifies the transaction with the provider (status, amount, currency) before the order is treated as paid.

## Run locally
1. `npm i -g netlify-cli`
2. Create `.env` (never commit it): `PAYSTACK_SECRET_KEY=sk_test_...`, `FLW_SECRET_KEY=FLWSECK_TEST-...`, `ORDER_SECRET=<long random>`, `SITE_URL=http://localhost:8888`
3. In `index.html` set `api:'/.netlify/functions/pay'`
4. `netlify dev`, then pay with provider **test** cards only.

## Git and deploy
```
git init && git add . && git commit -m "VELORA store"
git branch -M main && git remote add origin https://github.com/YOU/velora-store.git && git push -u origin main
```
Netlify → Add new site → Import from GitHub. Add the four environment variables (Site settings → Environment variables), set `SITE_URL` to your live URL, redeploy, then test a full payment in test mode.

## Before going live
- Replace the price map in `pay.js` with a database; save orders server-side; add Paystack/Flutterwave **webhooks** so paid orders are confirmed even if the customer closes the tab.
- Switch to live keys only after test-mode checks; replace placeholder policies, WhatsApp number and social links (`CFG`).
- Photography is from Unsplash (free licence); swap in the brand's own product photos.