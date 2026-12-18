import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ksh } from '../format';
import type { Order } from '../types';

export function OrdersPage() {
  const { user, ready } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    api<{ orders: Order[] }>('/api/orders').then((result) => setOrders(result.orders)).catch((reason: Error) => setError(reason.message));
  }, [user]);

  if (!ready) return <p className="wrap" role="status">Loading…</p>;
  if (!user) return <div className="wrap"><p>Login to see your orders.</p><Link className="btn" to="/login">Login</Link></div>;
  return (
    <div className="wrap">
      <h1>My orders</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {orders.length === 0 && <p className="empty">No orders yet.</p>}
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id}>
            <div>
              <strong>Order {order.id}</strong>
              <p className="muted">{order.status} · {order.paymentMethod === 'paystack' ? 'Paystack' : 'Pay on delivery'}</p>
            </div>
            <strong>{ksh(order.total)}</strong>
            <Link to={`/checkout/success/${order.publicToken}`}>Receipt</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
