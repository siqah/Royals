import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import type { User } from '../types';

type Activity = { id: number; action: string; description: string; createdAt: string };

export function AccountPage() {
  const { user, ready, setUser } = useAuth();
  const [activity, setActivity] = useState<Activity[]>([]);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!user) return;
    api<{ activity: Activity[] }>('/api/account/activity').then((result) => setActivity(result.activity)).catch(() => setActivity([]));
  }, [user]);

  if (!ready) return <p className="wrap">Loading…</p>;
  if (!user) return <div className="wrap"><Link className="btn" to="/login">Login</Link></div>;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = await api<{ user: User }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({
        name: String(data.get('name') || ''),
        phone: String(data.get('phone') || ''),
        address: String(data.get('address') || ''),
      }),
    });
    setUser(result.user);
    setNotice('Profile saved');
  }

  return (
    <div className="wrap account">
      <h1>Account</h1>
      {notice && <p role="status">{notice}</p>}
      <form className="stack" onSubmit={save}>
        <label>Name<input name="name" defaultValue={user.name} required /></label>
        <label>Phone<input name="phone" defaultValue={user.phone || ''} /></label>
        <label>Address<textarea name="address" defaultValue={user.address || ''} rows={3} /></label>
        <button className="btn" type="submit">Save</button>
      </form>
      <h2>Activity</h2>
      {activity.length === 0 ? <p className="empty">No activity yet.</p> : (
        <ul className="activity">{activity.map((item) => <li key={item.id}><strong>{item.action}</strong> {item.description}<time>{new Date(item.createdAt).toLocaleString()}</time></li>)}</ul>
      )}
    </div>
  );
}

export function WishlistPage() {
  const { user, ready } = useAuth();
  const [products, setProducts] = useState<{ id: number; name: string; slug: string }[]>([]);
  useEffect(() => {
    if (!user) return;
    api<{ products: { id: number; name: string; slug: string }[] }>('/api/wishlist').then((result) => setProducts(result.products)).catch(() => setProducts([]));
  }, [user]);
  if (!ready) return <p className="wrap">Loading…</p>;
  if (!user) return <div className="wrap"><Link to="/login">Login to see your wishlist</Link></div>;
  return (
    <div className="wrap">
      <h1>Wishlist</h1>
      {products.length === 0 ? <p className="empty">Nothing saved yet.</p> : (
        <ul>{products.map((product) => <li key={product.id}><Link to={`/product/${product.slug}`}>{product.name}</Link></li>)}</ul>
      )}
    </div>
  );
}

export function MessagesPage() {
  const { user, ready } = useAuth();
  const [messages, setMessages] = useState<{ id: number; body: string; sender: string }[]>([]);
  const [body, setBody] = useState('');
  useEffect(() => {
    if (!user) return;
    api<{ messages: { id: number; body: string; sender: string }[] }>('/api/messages').then((result) => setMessages(result.messages)).catch(() => setMessages([]));
  }, [user]);
  if (!ready) return <p className="wrap">Loading…</p>;
  if (!user) return <div className="wrap"><Link to="/login">Login to message the shop</Link></div>;
  return (
    <div className="wrap narrow">
      <h1>Messages</h1>
      <ul className="thread">
        {messages.map((message) => <li key={message.id} className={message.sender}>{message.body}</li>)}
      </ul>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void api<{ message: { id: number; body: string; sender: string } }>('/api/messages', { method: 'POST', body: JSON.stringify({ body }) }).then((result) => {
          setMessages((current) => [...current, result.message]);
          setBody('');
        });
      }}>
        <label>Message<textarea value={body} onChange={(event) => setBody(event.target.value)} required rows={3} /></label>
        <button className="btn" type="submit">Send</button>
      </form>
    </div>
  );
}
