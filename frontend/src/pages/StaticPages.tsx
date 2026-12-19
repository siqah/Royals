import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ksh } from '../format';
import type { ShippingZone } from '../types';

export function AboutPage() {
  return (
    <div className="wrap prose">
      <p className="eyebrow">Our story</p>
      <h1>From a Nairobi boutique to Royals.</h1>
      <p>Founded in 2015, BrandX started as a small boutique in Nairobi with a simple mission: to bring high-quality, stylish footwear to the Kenyan market. Founder Jane Muthoni saw a gap for premium footwear that combined international trends with local sensibilities.</p>
      <p>What began as a single shop is now a multi-channel store. Royals is that storefront online, serving customers across East Africa.</p>
      <div className="cards-3">
        <article><h2>Mission</h2><p>Curate footwear and accessories and make the shopping experience feel personal.</p></article>
        <article><h2>Vision</h2><p>Be East Africa’s most trusted name for premium sneakers, known for quality and service.</p></article>
        <article><h2>Promise</h2><p>Every pair on Royals is listed with its real price in KSh, real sizes, and real stock.</p></article>
      </div>
    </div>
  );
}

export function ServicesPage() {
  const services = [
    ['Nairobi delivery', 'Zone pricing from KSh200.00, and free shipping once an order reaches KSh20,000.00.'],
    ['Card and M-PESA', 'Paystack confirms the payment on the server before an order is marked paid.'],
    ['Pay on delivery', 'Still available. The order stays pending until it is handed over.'],
    ['Easy returns', 'Contact the shop within 7 days if a pair is unworn and you need a return.'],
    ['Shop messages', 'Signed-in customers can write to the admin inbox.'],
    ['Same-day areas', 'Selected Nairobi zones can be turned around the same day when stock is in the shop.'],
  ];
  return (
    <div className="wrap">
      <h1>Services</h1>
      <p>We go beyond the listing. Delivery, payment, and aftercare are part of the Royals order.</p>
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
      <p><a href="tel:+254795786918">+254 795 786 918</a> · <a href="mailto:info@royals.co.ke">info@royals.co.ke</a></p>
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
      <p>Delivery fees follow the same Nairobi zones the old checkout used. Orders of KSh20,000.00 and above ship free.</p>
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
      <p>Unworn pairs can be discussed for return within 7 days of delivery. Write to info@royals.co.ke or WhatsApp +254 795 786 918 with your order number.</p>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="wrap prose">
      <h1>Privacy</h1>
      <p>Royals stores your name, email, phone, and delivery address so the shop can fulfil an order. Passwords are hashed. Sign-in uses HttpOnly cookies. Card and M-PESA details are handled by Paystack and are not stored here.</p>
    </div>
  );
}

export function SizeChartPage() {
  return (
    <div className="wrap prose">
      <h1>Size chart</h1>
      <p>Royals lists EU sizes. If you are between sizes, choose the larger size.</p>
      <table>
        <thead>
          <tr><th>EU</th><th>UK</th><th>US men</th><th>US women</th><th>Foot length</th></tr>
        </thead>
        <tbody>
          {[
            ['36', '3.5', '4', '5.5', '22.5 cm'],
            ['37', '4', '4.5', '6', '23.5 cm'],
            ['38', '5', '5.5', '7', '24 cm'],
            ['39', '6', '6.5', '8', '24.5 cm'],
            ['40', '6.5', '7', '8.5', '25 cm'],
            ['41', '7.5', '8', '9.5', '26 cm'],
            ['42', '8', '8.5', '10', '26.5 cm'],
            ['43', '9', '9.5', '11', '27.5 cm'],
            ['44', '9.5', '10', '11.5', '28 cm'],
            ['45', '10.5', '11', '12', '29 cm'],
          ].map((row) => (
            <tr key={row[0]}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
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
