import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ksh } from '../format';
import type { Order } from '../types';

export function SuccessPage() {
  const { token = '' } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ order: Order }>(`/api/orders/by-token/${token}`)
      .then((result) => setOrder(result.order))
      .catch((reason: Error) => setError(reason.message));
  }, [token]);

  if (error) return <p className="error wrap" role="alert">{error}</p>;
  if (!order) return <p className="wrap" role="status">Loading your receipt…</p>;
  return (
    <div className="wrap narrow">
      <p className="eyebrow">Order {order.id}</p>
      <h1>You’re set, {order.customerName?.split(' ')[0] || 'there'}.</h1>
      <p>Payment: {order.paymentMethod === 'paystack' ? 'Paystack (card / M-PESA)' : 'Pay on delivery'} · Status: {order.status}</p>
      <p className="price">{ksh(order.total)}</p>
      <p>{order.shippingZone}</p>
      <p>{order.shippingAddress}</p>
      <ul className="lines compact">
        {order.items?.map((item) => (
          <li key={`${item.productName}-${item.size}`}>
            <span>{item.productName}</span>
            <span className="muted">Qty {item.quantity}</span>
            <strong>{ksh(item.unitPrice * item.quantity)}</strong>
          </li>
        ))}
      </ul>
      <Link className="btn" to="/orders">View my orders</Link>
    </div>
  );
}
