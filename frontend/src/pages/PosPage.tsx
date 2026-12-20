import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { kshExact, localPhone } from '../format';
import type { Product } from '../types';

type Line = { productId: number; name: string; size: string; color: string; quantity: number; unitPrice: number; available: number };
type Shift = { id: number; openingFloat: number; status: string };
type Receipt = {
  receiptNo: string;
  status: string;
  createdAt: string;
  cashierName: string;
  customerName: string | null;
  customerPhone: string | null;
  customerKraPin: string | null;
  subtotal: number;
  discount: number;
  taxableAmount: number;
  vatAmount: number;
  total: number;
  etimsStatus: string;
  shop: { name: string; address: string; phone: string; kraPin: string | null; vatRegistered: boolean };
  items: { id: number; productName: string; size: string; color: string; quantity: number; returnedQty: number; unitPrice: number; lineTotal: number }[];
  payments: { method: string; amount: number; tendered: number | null; changeDue: number; mpesaCode: string | null }[];
};
type Report = { sales: number; gross: number; discounts: number; vat: number; returns: number; payments: { cash: number; mpesa: number; card: number; bank: number } };

function nairobiTime(value: string) {
  return new Date(value).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
}

export function PosPage() {
  const { user, ready, logout } = useAuth();
  const [shift, setShift] = useState<Shift | null>(null);
  const [floatAmount, setFloatAmount] = useState(2000);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [picked, setPicked] = useState<Product | null>(null);
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [kraPin, setKraPin] = useState('');
  const [discount, setDiscount] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const [cashAmount, setCashAmount] = useState(0);
  const [tendered, setTendered] = useState(0);
  const [mpesaAmount, setMpesaAmount] = useState(0);
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaCode, setMpesaCode] = useState('');
  const [cardAmount, setCardAmount] = useState(0);
  const [cardRef, setCardRef] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [lookup, setLookup] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [held, setHeld] = useState<{ id: number; label: string; payload: { lines: Line[] } }[]>([]);
  const [closingCash, setClosingCash] = useState(0);
  const [returnQty, setReturnQty] = useState<Record<number, number>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mpesaMock, setMpesaMock] = useState(false);

  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0), [lines]);
  const total = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const taxable = Math.round((total / 1.16) * 100) / 100;
  const vat = Math.round((total - taxable) * 100) / 100;

  async function refreshTill() {
    const current = await api<{ shift: Shift | null }>('/api/pos/shift');
    setShift(current.shift);
    const saved = await api<{ held: typeof held }>('/api/pos/held');
    setHeld(saved.held);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
    const summary = await api<{ report: Report }>(`/api/pos/report?day=${today}`);
    setReport(summary.report);
  }

  useEffect(() => {
    if (!user || (user.role !== 'admin' && user.role !== 'cashier')) return;
    api<{ mpesaMock: boolean }>('/api/pos/config').then((config) => setMpesaMock(config.mpesaMock)).catch(() => undefined);
    refreshTill().catch((reason: Error) => setError(reason.message));
  }, [user]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api<{ products: Product[] }>(`/api/products?search=${encodeURIComponent(term)}&limit=12`)
        .then((result) => setResults(result.products))
        .catch(() => setResults([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  if (!ready) return <p className="wrap" role="status">Loading till…</p>;
  if (!user) return <div className="wrap"><p>Login required for the till.</p><Link className="btn" to="/login">Login</Link></div>;
  if (user.role !== 'admin' && user.role !== 'cashier') return <p className="wrap error" role="alert">Till access required.</p>;

  function choose(product: Product) {
    setPicked(product);
    setSize(product.sizes[0] || '');
    setColor(product.colors[0] || '');
  }

  function addLine() {
    if (!picked) return;
    const available = picked.variants?.find((variant) => variant.size === size && variant.color === color)?.units ?? picked.unitsAvailable;
    setLines((current) => {
      const existing = current.find((line) => line.productId === picked.id && line.size === size && line.color === color);
      if (existing) {
        return current.map((line) => line === existing ? { ...line, quantity: Math.min(line.quantity + 1, available, 20) } : line);
      }
      return [...current, { productId: picked.id, name: picked.name, size, color, quantity: 1, unitPrice: picked.priceKsh, available }];
    });
    setPicked(null);
    setQuery('');
    setResults([]);
  }

  async function openTill(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await api<{ shift: Shift }>('/api/pos/shift/open', { method: 'POST', body: JSON.stringify({ openingFloat: floatAmount }) });
      setShift(result.shift);
      setNotice('Till opened');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open the till');
    }
  }

  async function findCustomer() {
    setError('');
    try {
      const result = await api<{ customer: { name: string | null; phone: string; kraPin: string | null } }>(`/api/pos/customers?phone=${encodeURIComponent(customerPhone)}`);
      if (result.customer.name) setCustomerName(result.customer.name);
      if (result.customer.kraPin) setKraPin(result.customer.kraPin);
      setMpesaPhone(customerPhone);
      setNotice(result.customer.name ? `Customer ${result.customer.name}` : 'No saved customer for that phone. You can still sell as a walk-in.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Customer not found');
    }
  }

  async function sendStk() {
    setError('');
    try {
      const started = await api<{ status: string; mpesaCode: string | null; checkoutRequestId: string }>('/api/pos/mpesa/stk', {
        method: 'POST',
        body: JSON.stringify({ phone: mpesaPhone || customerPhone, amount: mpesaAmount }),
      });
      if (started.mpesaCode) {
        setMpesaCode(started.mpesaCode);
        setNotice(mpesaMock ? `Mock M-PESA confirmed: ${started.mpesaCode}` : `M-PESA confirmed: ${started.mpesaCode}`);
        return;
      }
      setNotice('STK sent. Ask the customer to enter their M-PESA PIN.');
      for (let attempt = 0; attempt < 12; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        const status = await api<{ status: string; mpesaCode: string | null }>(`/api/pos/mpesa/stk/${started.checkoutRequestId}`);
        if (status.status === 'success' && status.mpesaCode) {
          setMpesaCode(status.mpesaCode);
          setNotice(`M-PESA confirmed: ${status.mpesaCode}`);
          return;
        }
        if (status.status === 'failed') throw new Error('M-PESA payment failed');
      }
      setNotice('STK is still pending. Enter the M-PESA code from the customer SMS if it arrives.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not send STK');
    }
  }

  async function pay(event: FormEvent) {
    event.preventDefault();
    setError('');
    const payments = [
      cashAmount > 0 ? { method: 'cash' as const, amount: cashAmount, tendered: tendered || cashAmount } : null,
      mpesaAmount > 0 ? { method: 'mpesa' as const, amount: mpesaAmount, mpesaPhone: mpesaPhone || customerPhone, mpesaCode } : null,
      cardAmount > 0 ? { method: 'card' as const, amount: cardAmount, reference: cardRef } : null,
    ].filter((payment) => payment !== null);
    try {
      const result = await api<{ receipt: Receipt }>('/api/pos/sales', {
        method: 'POST',
        body: JSON.stringify({
          items: lines.map((line) => ({ productId: line.productId, size: line.size, color: line.color, quantity: line.quantity })),
          payments,
          discount,
          discountReason,
          customerName,
          customerPhone: customerPhone || undefined,
          customerKraPin: kraPin || undefined,
        }),
      });
      setReceipt(result.receipt);
      setNotice(`Sale completed. Receipt ${result.receipt.receiptNo}`);
      window.setTimeout(() => document.getElementById('till-notice')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
      setLines([]);
      setDiscount(0);
      setDiscountReason('');
      setCashAmount(0);
      setTendered(0);
      setMpesaAmount(0);
      setMpesaCode('');
      setCardAmount(0);
      await refreshTill();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not complete the sale');
    }
  }

  async function holdSale() {
    if (!lines.length) return;
    await api('/api/pos/held', { method: 'POST', body: JSON.stringify({ label: customerName || customerPhone || 'Walk-in', payload: { lines, customerName, customerPhone, kraPin } }) });
    setLines([]);
    await refreshTill();
    setNotice('Sale held');
  }

  async function resume(id: number, payload: { lines?: Line[]; customerName?: string; customerPhone?: string; kraPin?: string }) {
    setLines(payload.lines || []);
    setCustomerName(payload.customerName || '');
    setCustomerPhone(payload.customerPhone || '');
    setKraPin(payload.kraPin || '');
    await api(`/api/pos/held/${id}`, { method: 'DELETE' });
    await refreshTill();
  }

  async function findReceipt(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await api<{ receipt: Receipt }>(`/api/pos/sales/${encodeURIComponent(lookup.trim().toUpperCase())}`);
      setReceipt(result.receipt);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Receipt not found');
    }
  }

  async function submitReturn() {
    if (!receipt) return;
    const items = receipt.items
      .map((item) => ({ saleItemId: item.id, quantity: returnQty[item.id] || 0 }))
      .filter((item) => item.quantity > 0);
    try {
      const result = await api<{ amount: number }>(`/api/pos/sales/${receipt.receiptNo}/returns`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Customer return', refundMethod: 'cash', items }),
      });
      setNotice(`Returned ${kshExact(result.amount)}`);
      window.setTimeout(() => document.getElementById('till-notice')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
      const refreshed = await api<{ receipt: Receipt }>(`/api/pos/sales/${receipt.receiptNo}`);
      setReceipt(refreshed.receipt);
      await refreshTill();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not return the sale');
    }
  }

  async function closeTill(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await api<{ shift: { expectedCash: number; closingCash: number } }>('/api/pos/shift/close', {
        method: 'POST',
        body: JSON.stringify({ closingCash }),
      });
      setShift(null);
      setNotice(`Till closed. Expected cash ${kshExact(result.shift.expectedCash)}, counted ${kshExact(result.shift.closingCash)}`);
      await refreshTill();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not close the till');
    }
  }

  return (
    <div className="pos">
      <header className="pos-bar">
        <div>
          <p className="eyebrow">Grenel Boutique till</p>
          <h1>Grenel Boutique</h1>
        </div>
        <p>{user.name} · {user.role}</p>
        <div className="pos-bar-actions">
          {user.role === 'admin' && <Link to="/admin">Admin</Link>}
          <Link to="/">Store</Link>
          <button type="button" className="btn btn-ghost" onClick={() => void logout()}>Logout</button>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {!shift ? (
        <form className="stack pos-open" onSubmit={openTill}>
          <h2>Open till</h2>
          <p className="muted">Count the cash float in the drawer before the first sale. Amounts are in KSh.</p>
          <label>Opening float<input type="number" min={0} value={floatAmount} onChange={(event) => setFloatAmount(Number(event.target.value))} /></label>
          <button className="btn" type="submit">Open till</button>
        </form>
      ) : (
        <div className="pos-grid">
          <section>
            <label>Find a piece<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Dress, blouse, coat…" /></label>
            <ul className="pos-results">
              {results.map((product) => (
                <li key={product.id}>
                  <button type="button" onClick={() => choose(product)}>
                    <strong>{product.name}</strong>
                    <span>{kshExact(product.priceKsh)} · {product.unitsAvailable} in stock</span>
                  </button>
                </li>
              ))}
            </ul>
            {picked && (
              <div className="stack">
                <h2>{picked.name}</h2>
                {picked.sizes.length > 0 && (
                  <label>Size
                    <select value={size} onChange={(event) => setSize(event.target.value)}>
                      {picked.sizes.map((option) => {
                        const units = picked.variants?.filter((variant) => variant.size === option && (!color || variant.color === color)).reduce((sum, variant) => sum + variant.units, 0);
                        return <option key={option} value={option}>{units === undefined ? option : `${option} (${units} left)`}</option>;
                      })}
                    </select>
                  </label>
                )}
                {picked.colors.length > 0 && (
                  <label>Colour
                    <select value={color} onChange={(event) => setColor(event.target.value)}>
                      {picked.colors.map((option) => {
                        const units = picked.variants?.find((variant) => variant.color === option && (!size || variant.size === size))?.units;
                        return <option key={option} value={option}>{units === undefined ? option : `${option} (${units} left)`}</option>;
                      })}
                    </select>
                  </label>
                )}
                <button type="button" className="btn" onClick={addLine}>Add to sale</button>
              </div>
            )}
            {held.length > 0 && (
              <div>
                <h2>Held sales</h2>
                <ul>{held.map((item) => (
                  <li key={item.id}><button type="button" className="btn btn-ghost" onClick={() => void resume(item.id, item.payload)}>{item.label}</button></li>
                ))}</ul>
              </div>
            )}
          </section>

          <section>
            <h2>Sale</h2>
            {lines.length === 0 ? <p className="empty">No pieces on this sale.</p> : (
              <ul className="pos-lines">
                {lines.map((line) => (
                  <li key={`${line.productId}-${line.size}-${line.color}`}>
                    <span>{line.name} · {line.size} · {line.color}</span>
                    <input type="number" min={1} max={Math.min(20, line.available)} value={line.quantity} onChange={(event) => {
                      const quantity = Number(event.target.value);
                      setLines((current) => current.map((entry) => entry === line ? { ...entry, quantity } : entry));
                    }} />
                    <strong>{kshExact(line.unitPrice * line.quantity)}</strong>
                    <button type="button" className="btn btn-ghost" onClick={() => setLines((current) => current.filter((entry) => entry !== line))}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
            <p>Subtotal {kshExact(subtotal)}</p>
            <p>VAT 16% included {kshExact(vat)}</p>
            <p className="price">Total {kshExact(total)}</p>
            <form className="stack" onSubmit={pay}>
              <label>Customer name<input value={customerName} onChange={(event) => setCustomerName(event.target.value)} /></label>
              <label>Phone<input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="07xx xxx xxx" /></label>
              <button type="button" className="btn btn-ghost" onClick={() => void findCustomer()}>Look up customer</button>
              <label>Customer KRA PIN<input value={kraPin} onChange={(event) => setKraPin(event.target.value)} placeholder="Optional, for a tax invoice" /></label>
              <label>Discount (KSh)<input type="number" min={0} value={discount} onChange={(event) => setDiscount(Number(event.target.value))} /></label>
              <label>Discount reason<input value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} /></label>
              <label>Cash amount<input type="number" min={0} value={cashAmount} onChange={(event) => setCashAmount(Number(event.target.value))} /></label>
              <label>Cash tendered<input type="number" min={0} value={tendered} onChange={(event) => setTendered(Number(event.target.value))} /></label>
              {tendered > cashAmount && cashAmount > 0 && <p>Change {kshExact(tendered - cashAmount)}</p>}
              <label>M-PESA amount<input type="number" min={0} value={mpesaAmount} onChange={(event) => setMpesaAmount(Number(event.target.value))} /></label>
              <label>M-PESA phone<input value={mpesaPhone} onChange={(event) => setMpesaPhone(event.target.value)} placeholder="07xx xxx xxx" /></label>
              <button type="button" className="btn btn-ghost" onClick={() => void sendStk()} disabled={mpesaAmount <= 0}>Send STK push</button>
              <label>M-PESA code<input value={mpesaCode} onChange={(event) => setMpesaCode(event.target.value.toUpperCase())} placeholder="e.g. QGH7XXXXXX" /></label>
              <label>Card amount<input type="number" min={0} value={cardAmount} onChange={(event) => setCardAmount(Number(event.target.value))} /></label>
              <label>Card reference<input value={cardRef} onChange={(event) => setCardRef(event.target.value)} /></label>
              <button className="btn" type="submit" disabled={!lines.length}>Complete sale</button>
              <button className="btn btn-ghost" type="button" onClick={() => void holdSale()}>Hold sale</button>
            </form>
          </section>
        </div>
      )}

      <section className="pos-side">
        {notice && <p id="till-notice" role="status">{notice}</p>}
        <form className="stack" onSubmit={findReceipt}>
          <h2>Receipt</h2>
          <label>Receipt number<input value={lookup} onChange={(event) => setLookup(event.target.value)} placeholder="RYL-…" /></label>
          <button className="btn btn-ghost" type="submit">Find receipt</button>
        </form>
        {receipt && (
          <article className="receipt" id="receipt">
            <h2>{receipt.shop.name}</h2>
            <p>{receipt.shop.address}</p>
            <p>{receipt.shop.phone}</p>
            {receipt.shop.kraPin && <p>KRA PIN {receipt.shop.kraPin}</p>}
            <p>{receipt.shop.vatRegistered ? 'VAT registered · prices include 16% VAT' : 'VAT breakdown'}</p>
            <p>Receipt {receipt.receiptNo}</p>
            <p>{nairobiTime(receipt.createdAt)}</p>
            <p>Cashier {receipt.cashierName}</p>
            {receipt.customerName && <p>{receipt.customerName}</p>}
            {receipt.customerPhone && <p>{localPhone(receipt.customerPhone)}</p>}
            {receipt.customerKraPin && <p>Customer PIN {receipt.customerKraPin}</p>}
            <ul>
              {receipt.items.map((item) => (
                <li key={item.id}>
                  <span>{item.productName} {item.size} {item.color} × {item.quantity} · {kshExact(item.lineTotal)}{item.returnedQty > 0 ? ` · returned ${item.returnedQty}` : ''}</span>
                  {item.quantity > item.returnedQty && (
                    <label className="no-print">Return qty
                      <input type="number" min={0} max={item.quantity - item.returnedQty} value={returnQty[item.id] || 0} onChange={(event) => setReturnQty({ ...returnQty, [item.id]: Number(event.target.value) })} />
                    </label>
                  )}
                </li>
              ))}
            </ul>
            <p>Subtotal {kshExact(receipt.subtotal)}</p>
            {receipt.discount > 0 && <p>Discount {kshExact(receipt.discount)}</p>}
            <p>Taxable {kshExact(receipt.taxableAmount)}</p>
            <p>VAT 16% {kshExact(receipt.vatAmount)}</p>
            <p><strong>Total {kshExact(receipt.total)}</strong></p>
            {receipt.payments.map((payment) => (
              <p key={`${payment.method}-${payment.amount}`}>{payment.method === 'mpesa' ? 'M-PESA' : payment.method[0].toUpperCase() + payment.method.slice(1)} {kshExact(payment.amount)}{payment.mpesaCode ? ` · ${payment.mpesaCode}` : ''}{payment.changeDue ? ` · change ${kshExact(payment.changeDue)}` : ''}</p>
            ))}
            <p className="muted">eTIMS: {receipt.etimsStatus === 'not_submitted' ? 'not submitted to KRA' : receipt.etimsStatus}</p>
            <p>Status {receipt.status}</p>
            <div className="pos-bar-actions no-print">
              <button type="button" className="btn" onClick={() => window.print()}>Print receipt</button>
              <button type="button" className="btn btn-ghost" onClick={() => void submitReturn()}>Return selected</button>
              {user.role === 'admin' && receipt.status === 'completed' && (
                <button type="button" className="btn btn-ghost" onClick={() => {
                  void api<{ receipt: Receipt }>(`/api/pos/sales/${receipt.receiptNo}/void`, { method: 'POST' })
                    .then((result) => setReceipt(result.receipt))
                    .catch((reason: Error) => setError(reason.message));
                }}>Void sale</button>
              )}
            </div>
          </article>
        )}
        {report && (
          <div>
            <h2>Today in Nairobi</h2>
            <p>Gross {report.sales} {report.sales === 1 ? 'sale' : 'sales'} · {kshExact(report.gross)}</p>
            <p>Cash {kshExact(report.payments.cash)} · M-PESA {kshExact(report.payments.mpesa)} · Card {kshExact(report.payments.card)}</p>
            <p>VAT {kshExact(report.vat)} · Returns {kshExact(report.returns)}</p>
          </div>
        )}
        {shift && (
          <form className="stack" onSubmit={closeTill}>
            <h2>Close till</h2>
            <label>Counted cash<input type="number" min={0} value={closingCash} onChange={(event) => setClosingCash(Number(event.target.value))} /></label>
            <button className="btn btn-ghost" type="submit">Close till</button>
          </form>
        )}
      </section>
    </div>
  );
}
