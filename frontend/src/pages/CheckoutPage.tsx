import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useCart } from '../cart';
import { ksh } from '../format';
import type { Order, Quote, ShippingZone } from '../types';

type Customer = { name: string; email: string; phone: string; address: string };

export function CheckoutPage() {
  const cart = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [zones, setZones] = useState<ShippingZone[]>([]);
  const [zoneId, setZoneId] = useState('nairobi-e');
  const [mock, setMock] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [customer, setCustomer] = useState<Customer>({ name: '', email: '', phone: '', address: '' });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setCustomer((current) => ({
        ...current,
        name: current.name || user.name,
        email: current.email || user.email,
        phone: current.phone || user.phone || '',
        address: current.address || user.address || '',
      }));
    }
  }, [user]);

  useEffect(() => {
    api<{ shippingZones: ShippingZone[]; mockPayments: boolean; paystackPublicKey: string | null }>('/api/config')
      .then((config) => {
        setZones(config.shippingZones);
        setMock(config.mockPayments);
        setCardReady(config.mockPayments || Boolean(config.paystackPublicKey));
        if (config.shippingZones[0]) setZoneId(config.shippingZones[0].id);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (!cart.items.length) return;
    let cancel = false;
    api<Quote>('/api/checkout/quote', {
      method: 'POST',
      body: JSON.stringify({
        shippingZoneId: zoneId,
        items: cart.items.map((item) => ({ productId: item.productId, size: item.size, color: item.color, quantity: item.quantity })),
      }),
    }).then((next) => {
      if (!cancel) {
        setQuote(next);
        setError('');
      }
    }).catch((reason: Error) => {
      if (!cancel) setError(reason.message);
    });
    return () => {
      cancel = true;
    };
  }, [cart.items, zoneId]);

  if (!cart.items.length) {
    return <div className="wrap empty-state"><h1>Your cart is empty</h1><Link className="btn" to="/">Back to the shop</Link></div>;
  }

  function update<K extends keyof Customer>(key: K, value: Customer[K]) {
    setCustomer((current) => ({ ...current, [key]: value }));
  }

  function nextFromInfo() {
    if (!customer.name.trim() || !customer.email.trim() || !customer.phone.trim() || !customer.address.trim()) {
      setError('Add your name, email, phone, and delivery address.');
      return;
    }
    setError('');
    setStep(2);
  }

  async function place(method: 'paystack' | 'cod') {
    setBusy(true);
    setError('');
    const payload = {
      shippingZoneId: zoneId,
      customer,
      items: cart.items.map((item) => ({ productId: item.productId, size: item.size, color: item.color, quantity: item.quantity })),
    };
    try {
      if (method === 'cod') {
        const result = await api<{ order: Order }>('/api/checkout/cod', { method: 'POST', body: JSON.stringify(payload) });
        cart.clear();
        navigate(`/checkout/success/${result.order.publicToken}`);
        return;
      }
      const started = await api<{ reference: string; amount: number; publicKey: string | null; mock: boolean; accessCode: string | null }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (started.mock || mock) {
        const verified = await api<{ order: Order }>('/api/payments/paystack/verify', {
          method: 'POST',
          body: JSON.stringify({ reference: started.reference }),
        });
        cart.clear();
        navigate(`/checkout/success/${verified.order.publicToken}`);
        return;
      }
      await loadPaystack();
      if (!window.PaystackPop || !started.publicKey) {
        setError('Paystack is not available in this browser.');
        return;
      }
      const handler = window.PaystackPop.setup({
        key: started.publicKey,
        email: customer.email,
        amount: Math.round(started.amount * 100),
        currency: 'KES',
        ref: started.reference,
        channels: ['card', 'mobile_money'],
        callback: (response: { reference: string }) => {
          void api<{ order: Order }>('/api/payments/paystack/verify', {
            method: 'POST',
            body: JSON.stringify({ reference: response.reference }),
          }).then((verified) => {
            cart.clear();
            navigate(`/checkout/success/${verified.order.publicToken}`);
          }).catch((reason: Error) => setError(reason.message));
        },
        onClose: () => setError('Payment window closed before confirmation.'),
      });
      handler.openIframe();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap checkout">
      <h1>Checkout</h1>
      <ol className="stepper" aria-label="Checkout progress">
        {['Information', 'Shipping', 'Review', 'Payment'].map((label, index) => (
          <li key={label} className={step === index + 1 ? 'on' : ''} aria-current={step === index + 1 ? 'step' : undefined}>{label}</li>
        ))}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="checkout-grid">
        <div>
          {step === 1 && (
            <form className="stack" onSubmit={(event) => { event.preventDefault(); nextFromInfo(); }}>
              <label>Full name<input value={customer.name} onChange={(event) => update('name', event.target.value)} required /></label>
              <label>Email<input type="email" value={customer.email} onChange={(event) => update('email', event.target.value)} required /></label>
              <label>Phone<input value={customer.phone} onChange={(event) => update('phone', event.target.value)} required placeholder="07xx" /></label>
              <label>Delivery address<textarea value={customer.address} onChange={(event) => update('address', event.target.value)} required rows={3} /></label>
              <button className="btn" type="submit">Continue to shipping</button>
            </form>
          )}
          {step === 2 && (
            <fieldset className="stack">
              <legend>Shipping method</legend>
              {zones.map((zone) => (
                <label key={zone.id} className="ship">
                  <input type="radio" name="zone" value={zone.id} checked={zoneId === zone.id} onChange={() => setZoneId(zone.id)} />
                  <span><strong>{zone.name}</strong><small>{zone.areas}</small></span>
                  <b>{ksh(zone.cost)}</b>
                </label>
              ))}
              <div className="hero-actions">
                <button type="button" className="btn" onClick={() => setStep(3)}>Continue to review</button>
                <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>Back</button>
              </div>
            </fieldset>
          )}
          {step === 3 && (
            <div className="stack">
              <h2>Review your order</h2>
              <ul className="lines compact">
                {cart.items.map((item) => (
                  <li key={`${item.productId}-${item.size}`}>
                    <span>{item.name}</span>
                    <span className="muted">Qty {item.quantity}</span>
                    <strong>{ksh(item.priceKsh * item.quantity)}</strong>
                  </li>
                ))}
              </ul>
              <div className="hero-actions">
                <button type="button" className="btn" onClick={() => setStep(4)}>Continue to payment</button>
                <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>Back</button>
              </div>
            </div>
          )}
          {step === 4 && (
            <div className="stack">
              <h2>Payment</h2>
              <p><strong>Ship to:</strong> {customer.address}</p>
              <p className="muted">{cardReady ? 'Card and M-PESA are confirmed with Paystack before the order is marked paid. Pay on delivery stays pending until you receive the order.' : 'Card and M-PESA checkout is not available yet. You can pay on delivery.'}</p>
              <div className="hero-actions">
                {cardReady && (
                  <button type="button" className="btn" disabled={busy || !quote} onClick={() => void place('paystack')}>
                    {busy ? 'Please wait…' : mock ? 'Pay now (test mode)' : 'Pay with card or M-PESA'}
                  </button>
                )}
                <button type="button" className="btn btn-ghost" disabled={busy || !quote} onClick={() => void place('cod')}>Pay on delivery</button>
                <button type="button" className="btn btn-ghost" onClick={() => setStep(3)}>Back</button>
              </div>
            </div>
          )}
        </div>
        <aside className="summary">
          <h2>Total</h2>
          <p>Subtotal <strong>{ksh(quote?.subtotal ?? cart.subtotal)}</strong></p>
          <p>Shipping <strong>{quote ? ksh(quote.shippingCost) : '—'}</strong></p>
          <p className="due">Due <strong>{quote ? ksh(quote.total) : '—'}</strong></p>
          {quote?.shippingCost === 0 && <p className="muted">Free shipping applied.</p>}
        </aside>
      </div>
    </div>
  );
}

function loadPaystack() {
  if (window.PaystackPop) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v1/inline.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Paystack'));
    document.body.appendChild(script);
  });
}
