import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ksh } from '../format';
import type { Category, Order, Product } from '../types';

export function AdminGate({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  if (!ready) return <p className="wrap" role="status">Loading…</p>;
  if (!user) return <div className="wrap"><p>Login required.</p><Link className="btn" to="/login">Login</Link></div>;
  if (user.role !== 'admin') return <p className="wrap error" role="alert">Admin access required.</p>;
  return (
    <div className="admin">
      <aside>
        <p className="eyebrow">Admin</p>
        <NavLink to="/admin" end>Dashboard</NavLink>
        <NavLink to="/pos">Till</NavLink>
        <NavLink to="/admin/products">Clothes</NavLink>
        <NavLink to="/admin/orders">Orders</NavLink>
        <NavLink to="/admin/customers">Customers</NavLink>
        <NavLink to="/admin/media">Ads and video</NavLink>
        <NavLink to="/admin/messages">Inbox</NavLink>
        <NavLink to="/admin/contacts">Contacts</NavLink>
        <NavLink to="/admin/staff">Staff</NavLink>
        <NavLink to="/admin/activity">Activity</NavLink>
        <NavLink to="/">View store</NavLink>
      </aside>
      <div>{children}</div>
    </div>
  );
}

export function AdminHome() {
  const [stats, setStats] = useState<{ products: number; orders: number; customers: number; featured: number; revenueKsh: number; unreadMessages: number } | null>(null);
  useEffect(() => {
    api<NonNullable<typeof stats>>('/api/admin/stats').then(setStats).catch(() => setStats(null));
  }, []);
  if (!stats) return <p role="status">Loading dashboard…</p>;
  return (
    <section>
      <h1>Welcome back</h1>
      <div className="stats">
        <article><h2>Products</h2><p>{stats.products}</p></article>
        <article><h2>Orders</h2><p>{stats.orders}</p></article>
        <article><h2>Customers</h2><p>{stats.customers}</p></article>
        <article><h2>Featured</h2><p>{stats.featured}</p></article>
        <article><h2>Revenue</h2><p>{ksh(stats.revenueKsh)}</p></article>
        <article><h2>Unread</h2><p>{stats.unreadMessages}</p></article>
      </div>
    </section>
  );
}

export function AdminProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');
  function load() {
    api<{ products: Product[] }>('/api/admin/products').then((result) => setProducts(result.products)).catch((reason: Error) => setError(reason.message));
  }
  useEffect(load, []);
  return (
    <section>
      <div className="section-head"><h1>Clothes</h1><Link className="btn" to="/admin/products/new">Add a piece</Link></div>
      {error && <p className="error" role="alert">{error}</p>}
      <table>
        <thead><tr><th>Name</th><th>Price</th><th>Stock</th><th></th></tr></thead>
        <tbody>
          {products.map((product) => (
            <tr key={product.id}>
              <td><Link to={`/admin/products/${product.id}`}>{product.name}</Link></td>
              <td>{ksh(product.priceKsh)}</td>
              <td>{product.unitsAvailable}</td>
              <td><button type="button" className="btn btn-ghost" onClick={() => { void api(`/api/admin/products/${product.id}`, { method: 'DELETE' }).then(load); }}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id && id !== 'new');
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '', description: '', priceKsh: 4500, unitsAvailable: 10, categorySlug: 'dresses',
    genderCategory: 'women', sizes: 'XS,S,M,L,XL,XXL', colors: 'Ivory', featured: false, rating: 0,
  });

  useEffect(() => {
    api<{ categories: Category[] }>('/api/categories').then((result) => setCategories(result.categories)).catch(() => setCategories([]));
    if (!editing) return;
    api<{ product: Product }>(`/api/products/${id}`).then((result) => {
      const product = result.product;
      setForm({
        name: product.name,
        description: product.description,
        priceKsh: product.priceKsh,
        unitsAvailable: product.variants?.[0]?.units ?? product.unitsAvailable,
        categorySlug: product.category?.slug || 'dresses',
        genderCategory: 'women',
        sizes: product.sizes.join(','),
        colors: product.colors.join(','),
        featured: product.featured,
        rating: product.rating || 0,
      });
    }).catch((reason: Error) => setError(reason.message));
  }, [editing, id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const payload = {
      ...form,
      genderCategory: 'women',
      priceKsh: Number(form.priceKsh),
      unitsAvailable: Number(form.unitsAvailable),
      rating: Number(form.rating) || null,
      sizes: form.sizes.split(',').map((value) => value.trim()).filter(Boolean),
      colors: form.colors.split(',').map((value) => value.trim()).filter(Boolean),
    };
    try {
      const path = editing ? `/api/admin/products/${id}` : '/api/admin/products';
      const saved = await api<{ product: Product }>(path, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      navigate(editing ? '/admin/products' : `/admin/products/${saved.product.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save');
    }
  }

  async function upload(kind: 'image' | 'video', file: File | undefined) {
    if (!file || !editing) return;
    const body = new FormData();
    body.append('file', file);
    await api(`/api/admin/products/${id}/${kind === 'image' ? 'images' : 'video'}`, { method: 'POST', body });
  }

  return (
    <section>
      <h1>{editing ? 'Edit piece' : 'Add a new piece'}</h1>
      <p className="muted">Save the piece first, then upload photos. Sizes and colours are separated by commas. Use XS, S, M, L, XL, XXL for clothes, or One size for accessories.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="stack" onSubmit={onSubmit}>
        <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        <label>Description<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required rows={5} /></label>
        <label>Price (KSh)<input type="number" min={1} value={form.priceKsh} onChange={(event) => setForm({ ...form, priceKsh: Number(event.target.value) })} /></label>
        <label>Units per size and colour<input type="number" min={0} value={form.unitsAvailable} onChange={(event) => setForm({ ...form, unitsAvailable: Number(event.target.value) })} /></label>
        <label>Collection
          <select value={form.categorySlug} onChange={(event) => setForm({ ...form, categorySlug: event.target.value })}>
            {categories.map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}
            {categories.length === 0 && <option value={form.categorySlug}>{form.categorySlug}</option>}
          </select>
        </label>
        <label>Sizes<input value={form.sizes} onChange={(event) => setForm({ ...form, sizes: event.target.value })} /></label>
        <label>Colours<input value={form.colors} onChange={(event) => setForm({ ...form, colors: event.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.featured} onChange={(event) => setForm({ ...form, featured: event.target.checked })} /> Featured</label>
        <button className="btn" type="submit">{editing ? 'Save piece' : 'Save and add photos'}</button>
      </form>
      {editing && (
        <div className="stack">
          <label>Product image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void upload('image', event.target.files?.[0])} /></label>
          <label>Product video<input type="file" accept="video/mp4,video/webm" onChange={(event) => void upload('video', event.target.files?.[0])} /></label>
        </div>
      )}
    </section>
  );
}

export function AdminOrders() {
  const [orders, setOrders] = useState<Order[]>([]);
  function load() {
    api<{ orders: Order[] }>('/api/admin/orders').then((result) => setOrders(result.orders)).catch(() => setOrders([]));
  }
  useEffect(load, []);
  return (
    <section>
      <h1>Orders</h1>
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id}>
            <div>
              <strong>{order.customerName || `Order ${order.id}`}</strong>
              <p className="muted">{order.paymentMethod} · {ksh(order.total)}</p>
            </div>
            <label className="sr" htmlFor={`status-${order.id}`}>Status</label>
            <select id={`status-${order.id}`} value={order.status} onChange={(event) => {
              void api(`/api/admin/orders/${order.id}`, { method: 'PATCH', body: JSON.stringify({ status: event.target.value }) }).then(load);
            }}>
              {['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminCustomers() {
  const [customers, setCustomers] = useState<{ id: number; name: string; email: string; phone: string | null; orders: number }[]>([]);
  function load() {
    api<{ customers: typeof customers }>('/api/admin/customers').then((result) => setCustomers(result.customers)).catch(() => setCustomers([]));
  }
  useEffect(load, []);
  return (
    <section>
      <h1>Customers</h1>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Orders</th><th></th></tr></thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.id}>
              <td>{customer.name}</td>
              <td>{customer.email}</td>
              <td>{customer.orders}</td>
              <td><button type="button" className="btn btn-ghost" onClick={() => { void api(`/api/admin/customers/${customer.id}`, { method: 'DELETE' }).then(load); }}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function AdminMedia() {
  const [notice, setNotice] = useState('');
  async function upload(kind: 'ad' | 'video', file: File | undefined) {
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    body.append('kind', kind);
    await api('/api/admin/media', { method: 'POST', body });
    setNotice(`${kind} uploaded`);
  }
  return (
    <section className="stack">
      <h1>Ads and video</h1>
      <p className="muted">Images for the homepage banner, or a product video. Files are checked by content, renamed, and size-capped.</p>
      {notice && <p role="status">{notice}</p>}
      <label>Homepage ad<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void upload('ad', event.target.files?.[0])} /></label>
      <label>Video<input type="file" accept="video/mp4,video/webm" onChange={(event) => void upload('video', event.target.files?.[0])} /></label>
    </section>
  );
}

export function AdminInbox() {
  const [conversations, setConversations] = useState<{ id: number; name: string; email: string; lastBody: string | null; unread: number }[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [messages, setMessages] = useState<{ id: number; body: string; sender: string }[]>([]);
  const [body, setBody] = useState('');
  useEffect(() => {
    api<{ conversations: typeof conversations }>('/api/admin/conversations').then((result) => setConversations(result.conversations)).catch(() => setConversations([]));
  }, []);
  useEffect(() => {
    if (!active) return;
    api<{ messages: typeof messages }>(`/api/admin/conversations/${active}`).then((result) => setMessages(result.messages)).catch(() => setMessages([]));
  }, [active]);
  return (
    <section>
      <h1>Inbox</h1>
      <div className="inbox">
        <ul>{conversations.map((conversation) => (
          <li key={conversation.id}><button type="button" onClick={() => setActive(conversation.id)}>{conversation.name} {conversation.unread > 0 ? `(${conversation.unread})` : ''}</button></li>
        ))}</ul>
        <div>
          <ul className="thread">{messages.map((message) => <li key={message.id} className={message.sender}>{message.body}</li>)}</ul>
          {active && (
            <form onSubmit={(event) => {
              event.preventDefault();
              void api<{ message: { id: number; body: string; sender: string } }>(`/api/admin/conversations/${active}`, { method: 'POST', body: JSON.stringify({ body }) }).then((result) => {
                setMessages((current) => [...current, result.message]);
                setBody('');
              });
            }}>
              <label>Reply<textarea value={body} onChange={(event) => setBody(event.target.value)} required /></label>
              <button className="btn" type="submit">Send</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

export function AdminContacts() {
  const [rows, setRows] = useState<{ id: number; name: string; email: string; message: string; createdAt: string }[]>([]);
  useEffect(() => {
    api<{ contacts: typeof rows }>('/api/admin/contacts').then((result) => setRows(result.contacts)).catch(() => setRows([]));
  }, []);
  return (
    <section>
      <h1>Contact messages</h1>
      {rows.length === 0 ? <p className="empty">No contact messages yet.</p> : (
        <table>
          <thead><tr><th>When</th><th>From</th><th>Message</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}>
              <td>{new Date(row.createdAt).toLocaleString()}</td>
              <td>{row.name}<br />{row.email}</td>
              <td>{row.message}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}

export function AdminStaff() {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'admin' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const result = await api<{ user: { email: string; role: string } }>('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setNotice(`Created ${result.user.role} ${result.user.email}`);
      setForm({ name: '', email: '', password: '', role: 'admin' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the account');
    }
  }

  return (
    <section>
      <h1>Staff</h1>
      <p className="muted">Create an admin, a cashier for the till, or a customer account. There is no public admin signup.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <form className="stack" onSubmit={onSubmit}>
        <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        <label>Email<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label>
        <label>Password<input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required minLength={8} /></label>
        <label>Role
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            <option value="admin">Admin</option>
            <option value="cashier">Cashier</option>
            <option value="customer">Customer</option>
          </select>
        </label>
        <button className="btn" type="submit">Create account</button>
      </form>
    </section>
  );
}

export function AdminActivity() {
  const [rows, setRows] = useState<{ id: number; action: string; description: string; email: string | null; createdAt: string }[]>([]);
  useEffect(() => {
    api<{ activity: typeof rows }>('/api/admin/activity').then((result) => setRows(result.activity)).catch(() => setRows([]));
  }, []);
  return (
    <section>
      <h1>Activity</h1>
      <table>
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id}><td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.email || 'guest'}</td><td>{row.action}</td><td>{row.description}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}
