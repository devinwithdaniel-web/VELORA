/* VELORA payments function (Netlify, Node 18+).
   POST  -> recompute the price on the SERVER, create a hosted checkout, return the redirect URL
   GET   -> verify the payment with the provider before anything is marked as paid
   Secrets come from environment variables, never from the browser:
   PAYSTACK_SECRET_KEY, FLW_SECRET_KEY, ORDER_SECRET (any long random string), SITE_URL (e.g. https://velora.netlify.app) */
const crypto = require('crypto');

// Server-side price list. In production this comes from your database, never from the client.
const PRICES = {
    'noir-wool-coat': 185000, 'sable-trench': 165000, 'cacao-wrap-coat': 148000, 'aria-floral-dress': 98000,
    'atelier-straight-jean': 72000, 'tailored-oxford-shirt': 58000, 'studio-hoodie': 64000,
    'court-sneaker': 89000, 'leather-tote': 125000, 'mini-puffer': 42000
};
const FEE = { std: [2500, 4500], exp: [6500, 9000], pick: [0, 0] };
const COUPONS = { VELORA10: { t: 'pct', v: 10 }, WELCOME5000: { t: 'amt', v: 5000, min: 30000 }, FREESHIP: { t: 'ship' } };
const FREE_SHIP_FROM = 150000;

const json = (code, body) => ({ statusCode: code, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const sign = (ref, amount) => `${amount}.${crypto.createHmac('sha256', process.env.ORDER_SECRET).update(`${ref}:${amount}`).digest('hex')}`;
const openSig = (ref, sig = '') => {                     // returns the trusted amount, or null if tampered
    const [amount] = sig.split('.');
    const ok = amount && sig.length === sign(ref, amount).length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(ref, amount)));
    return ok ? Number(amount) : null;
};

exports.handler = async (event) => {
    try {
        if (event.httpMethod === 'POST') {
            const b = JSON.parse(event.body || '{}');
            if (!['paystack', 'flutterwave'].includes(b.provider)) return json(400, { error: 'Unknown payment provider' });
            if (!/^\S+@\S+\.\S+$/.test(b.customer?.email || '') || !b.customer?.name) return json(400, { error: 'Invalid customer details' });
            if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) return json(400, { error: 'Empty order' });

            let sub = 0;
            for (const i of b.items) {
                const price = PRICES[i.id], qty = Math.floor(i.qty);
                if (!price || !(qty > 0 && qty <= 10)) return json(400, { error: 'Invalid item' });
                sub += price * qty;
            }
            const c = COUPONS[String(b.coupon || '').toUpperCase()];
            let disc = 0, freeShip = false;
            if (c) { if (c.t === 'pct') disc = Math.round(sub * c.v / 100); if (c.t === 'amt' && sub >= c.min) disc = c.v; if (c.t === 'ship') freeShip = true; }
            const m = FEE[b.method] ? b.method : 'std';
            const free = m === 'std' && (sub - disc >= FREE_SHIP_FROM || freeShip);
            const fee = free ? 0 : FEE[m][b.state === 'Lagos' ? 0 : 1];
            const amount = sub - disc + fee;                     // NAIRA, computed on the server

            const ref = 'VEL-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase();
            const site = process.env.SITE_URL;
            let url;
            if (b.provider === 'paystack') {
                const r = await fetch('https://api.paystack.co/transaction/initialize', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, 'content-type': 'application/json' },
                    body: JSON.stringify({ email: b.customer.email, amount: amount * 100, currency: 'NGN', reference: ref, callback_url: `${site}/?provider=paystack` })
                });
                const d = await r.json(); url = d?.data?.authorization_url;
            } else {
                const r = await fetch('https://api.flutterwave.com/v3/payments', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}`, 'content-type': 'application/json' },
                    body: JSON.stringify({
                        tx_ref: ref, amount, currency: 'NGN', redirect_url: `${site}/?provider=flutterwave`,
                        customer: { email: b.customer.email, name: b.customer.name, phonenumber: b.customer.phone }, customizations: { title: 'VELORA' }
                    })
                });
                const d = await r.json(); url = d?.data?.link;
            }
            if (!url) return json(502, { error: 'Payment provider unavailable. Please try again.' });
            // PRODUCTION: save the pending order (ref, items, amount, customer) in your database here.
            return json(200, { reference: ref, url, amount, sig: sign(ref, amount) });
        }

        if (event.httpMethod === 'GET') {
            const { provider, reference, transaction_id, sig } = event.queryStringParameters || {};
            const expected = openSig(reference, sig);            // trusted amount from our own signature
            if (!expected) return json(200, { status: 'failed' });
            if (provider === 'paystack') {
                const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } });
                const d = (await r.json()).data || {};
                if (d.status === 'success' && d.currency === 'NGN' && d.amount === expected * 100) return json(200, { status: 'paid', reference });
                return json(200, { status: d.status === 'abandoned' ? 'cancelled' : 'failed', reference });
            }
            if (provider === 'flutterwave' && transaction_id) {
                const r = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transaction_id)}/verify`, { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` } });
                const d = (await r.json()).data || {};
                if (d.status === 'successful' && d.tx_ref === reference && d.currency === 'NGN' && Number(d.amount) >= expected) return json(200, { status: 'paid', reference });
                return json(200, { status: 'failed', reference });
            }
            return json(200, { status: 'failed' });
        }
        return json(405, { error: 'Method not allowed' });
    } catch (e) {
        return json(500, { error: 'Server error' });         // never leak internals or keys
    }
};