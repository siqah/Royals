import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ksh } from '../format';
import type { ShippingZone } from '../types';

export function AboutPage() {
  return (
    <div className="wrap prose">
      <p className="eyebrow">Our story</p>
      <h1>Grenel Boutique</h1>
      <p>For The Elegant Woman. Visit us at Digital Shopping Mall, Moi Avenue - Shop G32, Nairobi.</p>
      <p>Call or WhatsApp +254 724 797975 or +254 769 079067.</p>
      <div className="cards-3">
        <article><h2>Mission</h2><p>Dress the elegant woman with considered clothes and make shopping feel personal.</p></article>
        <article><h2>Vision</h2><p>Be Nairobi’s trusted boutique for women’s clothing, known for fit, quality, and service.</p></article>
        <article><h2>Promise</h2><p>Every piece at Grenel Boutique is listed with its real price in KSh, real sizes, and real stock.</p></article>
      </div>
    </div>
  );
}

export function ServicesPage() {
  const services = [
    ['Nairobi delivery', 'Zone pricing from KSh200.00, and free shipping once an order reaches KSh20,000.00.'],
    ['Card and M-PESA', 'Paystack confirms the payment on the server before an order is marked paid.'],
    ['Pay on delivery', 'Still available. The order stays pending until it is handed over.'],
    ['Easy returns', 'Contact the shop within 7 days if a piece is unworn and you need a return.'],
    ['Shop messages', 'Signed-in customers can write to the admin inbox.'],
    ['Same-day areas', 'Selected Nairobi zones can be turned around the same day when stock is in the shop.'],
  ];
  return (
    <div className="wrap">
      <h1>Services</h1>
      <p>We go beyond the listing. Delivery, payment, and aftercare are part of the Grenel Boutique order.</p>
      <div className="cards-3">{services.map(([title, copy]) => <article key={title}><h2>{title}</h2><p>{copy}</p></article>)}</div>
    </div>
  );
}

export function ContactPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await api('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name: data.get('name'), email: data.get('email'), message: data.get('message') }),
      });
      setSent(true);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not send');
    }
  }
  return (
    <div className="wrap narrow">
      <h1>Contact</h1>
      <p>Digital Shopping Mall, Moi Avenue - Shop G32, Nairobi</p>
      <p><a href="tel:+254724797975">+254 724 797975</a> · <a href="tel:+254769079067">+254 769 079067</a></p>
      {sent ? <p role="status">Message received. The shop will reply by email.</p> : (
        <form className="stack" onSubmit={onSubmit}>
          {error && <p className="error" role="alert">{error}</p>}
          <label>Name<input name="name" required /></label>
          <label>Email<input type="email" name="email" required /></label>
          <label>Message<textarea name="message" required rows={5} /></label>
          <button className="btn" type="submit">Send</button>
        </form>
      )}
    </div>
  );
}

export function ShippingPage() {
  const [zones, setZones] = useState<ShippingZone[]>([]);
  useEffect(() => {
    api<{ shippingZones: ShippingZone[]; freeShippingThreshold: number }>('/api/config').then((config) => setZones(config.shippingZones)).catch(() => setZones([]));
  }, []);
  return (
    <div className="wrap prose">
      <h1>Shipping</h1>
      <p>Delivery fees follow Nairobi zones. Orders of KSh20,000.00 and above ship free.</p>
      <ul>{zones.map((zone) => <li key={zone.id}><strong>{zone.name}</strong> — {ksh(zone.cost)}. {zone.areas}</li>)}</ul>
    </div>
  );
}

export function FaqPage() {
  return (
    <div className="wrap prose">
      <h1>FAQs</h1>
      <h2>How do I pay?</h2>
      <p>Card or M-PESA through Paystack, or pay on delivery. The charged amount is calculated on the server from the current price and the shipping zone.</p>
      <h2>Which sizes are available?</h2>
      <p>Each product lists its own sizes and colours. A size that is not on the product cannot be added.</p>
      <h2>Where is my order?</h2>
      <p>Open My orders after you sign in. Paystack receipts also keep a private link.</p>
      <p><Link to="/contact">Ask the shop</Link></p>
    </div>
  );
}

export function ReturnsPage() {
  return (
    <div className="wrap prose">
      <h1>Returns</h1>
      <p>Unworn pieces can be discussed for return within 7 days of delivery. Call or WhatsApp +254 724 797975 or +254 769 079067 with your order number.</p>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="wrap prose">
      <h1>Privacy</h1>
      <p>Grenel Boutique stores your name, email, phone, and delivery address so the shop can fulfil an order. Passwords are hashed. Sign-in uses HttpOnly cookies. Card and M-PESA details are handled by Paystack and are not stored here.</p>
    </div>
  );
}

export function SizeChartPage() {
  return (
    <div className="wrap prose">
      <h1>Size chart</h1>
      <p>Clothes are listed from XS to XXL. If you are between sizes, choose the larger size. Measurements are body measurements, not garment measurements.</p>
      <table>
        <thead>
          <tr><th>Size</th><th>UK</th><th>EU</th><th>US</th><th>Bust</th><th>Waist</th><th>Hips</th></tr>
        </thead>
        <tbody>
          {[
            ['XS', '6–8', '34–36', '2–4', '80–84 cm', '62–66 cm', '86–90 cm'],
            ['S', '8–10', '36–38', '4–6', '84–88 cm', '66–70 cm', '90–94 cm'],
            ['M', '10–12', '38–40', '6–8', '88–94 cm', '70–76 cm', '94–100 cm'],
            ['L', '12–14', '40–42', '8–10', '94–100 cm', '76–82 cm', '100–106 cm'],
            ['XL', '14–16', '42–44', '10–12', '100–108 cm', '82–90 cm', '106–114 cm'],
            ['XXL', '16–18', '44–46', '12–14', '108–116 cm', '90–98 cm', '114–122 cm'],
          ].map((row) => (
            <tr key={row[0]}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <p>Accessories such as scarves and clutches are listed as one size. Each product page shows the sizes actually in stock.</p>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="wrap empty-state">
      <h1>That page is not on the wall.</h1>
      <Link className="btn" to="/">Back home</Link>
    </div>
  );
}
