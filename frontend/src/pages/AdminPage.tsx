import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { asset, ksh } from '../format';
import type { AdminUser, Category, MediaItem, Order, Product, ShopSettings } from '../types';

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Something went wrong';
}

function query(values: Record<string, string | number>) {
  const search = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (String(value)) search.set(key, String(value));
  });
  return search.toString();
}

function useAdminFetch<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(url));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) {
      setData(null);
      setError('');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    api<T>(url)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((reason: unknown) => { if (!cancelled) setError(errorMessage(reason)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [url, version]);

  return { data, error, loading, refresh: () => setVersion((value) => value + 1) };
}

function Pager({ page, total, limit, onChange }: { page: number; total: number; limit: number; onChange: (page: number) => void }) {
  if (total <= limit && page === 1) return null;
  return (
    <div className="view-all">
      <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
      <span className="muted">Page {page} of {Math.max(1, Math.ceil(total / limit))}</span>
      <button type="button" className="btn btn-ghost" disabled={page * limit >= total} onClick={() => onChange(page + 1)}>Next</button>
    </div>
  );
}

export function AdminGate({ children }: { children: ReactNode }) {
  const { user, ready, logout } = useAuth();
  if (!ready) return <p className="wrap" role="status">Loading…</p>;
  if (!user) return <div className="wrap"><p>Login required.</p><Link className="btn" to="/login">Login</Link></div>;
  if (user.role !== 'admin') return <p className="wrap error" role="alert">Admin access required.</p>;
  return (
    <div className="admin">
      <aside>
        <Link to="/admin" className="admin-brand" aria-label="Grenel Boutique admin">
          <img src="/grenel-mark.png" alt="" />
          <span>
            <strong>Grenel Boutique</strong>
            <small>Admin</small>
          </span>
        </Link>
        <NavLink to="/admin" end>Dashboard</NavLink>
        <NavLink to="/pos">Till</NavLink>
        <NavLink to="/admin/products">Clothes</NavLink>
        <NavLink to="/admin/orders">Orders</NavLink>
        <NavLink to="/admin/customers">Customers</NavLink>
        <NavLink to="/admin/media">Ads and video</NavLink>
        <NavLink to="/admin/messages">Inbox</NavLink>
        <NavLink to="/admin/contacts">Contacts</NavLink>
        <NavLink to="/admin/staff">Staff</NavLink>
        <NavLink to="/admin/settings">Settings</NavLink>
        <NavLink to="/admin/activity">Activity</NavLink>
        <NavLink to="/admin/view-store">View store</NavLink>
        <a href="/" target="_blank" rel="noreferrer">Open storefront ↗</a>
        <button type="button" className="admin-logout" onClick={() => void logout()}>Logout</button>
      </aside>
      <div>{children}</div>
    </div>
  );
}

export function AdminHome() {
  const { data, error, loading } = useAdminFetch<{
    products: number; orders: number; customers: number; featured: number; revenueKsh: number; unreadMessages: number;
  }>('/api/admin/stats');
  const recent = useAdminFetch<{ orders: Order[] }>('/api/admin/orders?limit=5');
  if (loading) return <p role="status">Loading dashboard…</p>;
  if (error || !data) return <p className="error" role="alert">{error || 'Could not load the dashboard'}</p>;
  return (
    <section>
      <h1>Welcome back</h1>
      <div className="stats">
        <Link to="/admin/products"><article><h2>Products</h2><p>{data.products}</p></article></Link>
        <Link to="/admin/orders"><article><h2>Orders</h2><p>{data.orders}</p></article></Link>
        <Link to="/admin/customers"><article><h2>Customers</h2><p>{data.customers}</p></article></Link>
        <Link to="/admin/products"><article><h2>Featured</h2><p>{data.featured}</p></article></Link>
        <Link to="/admin/orders"><article><h2>Revenue</h2><p>{ksh(data.revenueKsh)}</p></article></Link>
        <Link to="/admin/messages"><article><h2>Unread</h2><p>{data.unreadMessages}</p></article></Link>
      </div>
      <div className="admin-actions">
        <Link className="btn" to="/admin/products/new">Add a piece</Link>
        <Link className="btn btn-ghost" to="/admin/orders">Review orders</Link>
        <Link className="btn btn-ghost" to="/admin/media">Homepage ads</Link>
        <Link className="btn btn-ghost" to="/admin/view-store">View store</Link>
      </div>
      <h2>Recent orders</h2>
      {recent.loading && <p role="status">Loading orders…</p>}
      {recent.error && <p className="error" role="alert">{recent.error}</p>}
      {!recent.loading && !recent.error && ((recent.data?.orders.length || 0) === 0 ? (
        <p className="empty">No orders yet.</p>
      ) : (
        <ul className="order-list">
          {(recent.data?.orders || []).map((order) => (
            <li key={order.id}>
              <div>
                <Link to={`/admin/orders/${order.id}`}>Order {order.id} — {order.customerName || 'Customer'}</Link>
                <p className="muted">{new Date(order.createdAt || '').toLocaleString()} · {ksh(order.total)}</p>
              </div>
              <span className="flag">{order.status}</span>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

export function AdminProducts() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const url = `/api/admin/products?${query({ search, page, limit })}`;
  const { data, error, loading, refresh } = useAdminFetch<{ products: Product[]; total: number }>(url);
  useEffect(() => setPage(1), [search]);

  async function remove(product: Product) {
    if (!window.confirm(`Delete ${product.name}? This cannot be undone.`)) return;
    try {
      await api(`/api/admin/products/${product.id}`, { method: 'DELETE' });
      refresh();
    } catch (reason) {
      window.alert(errorMessage(reason));
    }
  }

  return (
    <section>
      <div className="section-head"><h1>Clothes</h1><Link className="btn" to="/admin/products/new">Add a piece</Link></div>
      <label>Search pieces<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or description" /></label>
      {loading && <p role="status">Loading clothes…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && (
        <>
          <table>
            <thead><tr><th>Name</th><th>Price</th><th>Stock</th><th></th></tr></thead>
            <tbody>
              {(data?.products || []).map((product) => (
                <tr key={product.id}>
                  <td><Link to={`/admin/products/${product.id}`}>{product.name}</Link></td>
                  <td>{ksh(product.priceKsh)}</td>
                  <td>{product.unitsAvailable}</td>
                  <td className="row-actions">
                    <Link className="btn btn-ghost" to={`/admin/products/${product.id}`}>Edit</Link>
                    <button type="button" className="btn btn-ghost" onClick={() => void remove(product)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.products.length === 0 && <p className="empty">No pieces match that search.</p>}
          <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
        </>
      )}
    </section>
  );
}

type VariantRow = { size: string; color: string; units: number };

export function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id && id !== 'new');
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [form, setForm] = useState({
    name: '', description: '', priceKsh: 4500, unitsAvailable: 10, categorySlug: 'dresses',
    genderCategory: 'women', sizes: 'XS,S,M,L,XL,XXL', colors: 'Ivory', featured: false, rating: 0,
  });
  const media = useAdminFetch<{ images: { id: number; path: string; sortOrder: number; isPrimary: boolean }[]; video: { path: string } | null }>(
    editing ? `/api/admin/products/${id}/media` : null,
  );

  useEffect(() => {
    api<{ categories: Category[] }>('/api/categories').then((result) => setCategories(result.categories)).catch(() => setCategories([]));
    if (!editing) return;
    api<{ product: Product }>(`/api/products/${id}`).then(({ product }) => {
      setForm({
        name: product.name,
        description: product.description,
        priceKsh: product.priceKsh,
        unitsAvailable: product.unitsAvailable,
        categorySlug: product.category?.slug || 'dresses',
        genderCategory: product.genderCategory || 'women',
        sizes: product.sizes.join(','),
        colors: product.colors.join(','),
        featured: product.featured,
        rating: product.rating || 0,
      });
      setVariants(product.variants?.length
        ? product.variants
        : (product.sizes || []).flatMap((size) => (product.colors || []).map((color) => ({ size, color, units: product.unitsAvailable }))));
    }).catch((reason: Error) => setError(reason.message));
  }, [editing, id]);

  const sizeList = form.sizes.split(',').map((value) => value.trim()).filter(Boolean);
  const colorList = form.colors.split(',').map((value) => value.trim()).filter(Boolean);
  function grid() {
    const units = new Map(variants.map((variant) => [`${variant.size}\u0000${variant.color}`, variant.units]));
    return sizeList.flatMap((size) => colorList.map((color) => ({
      size, color, units: units.get(`${size}\u0000${color}`) ?? 0,
    })));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    const payload = {
      ...form,
      priceKsh: Number(form.priceKsh),
      unitsAvailable: Number(form.unitsAvailable),
      rating: Number(form.rating) || null,
      sizes: sizeList,
      colors: colorList,
      variants: grid(),
    };
    try {
      const path = editing ? `/api/admin/products/${id}` : '/api/admin/products';
      const saved = await api<{ product: Product }>(path, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      setVariants(saved.product.variants || []);
      setNotice('Piece saved.');
      if (!editing) navigate(`/admin/products/${saved.product.id}`);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function upload(kind: 'image' | 'video', file: File | undefined) {
    if (!file || !editing) return;
    setError('');
    const body = new FormData();
    body.append('file', file);
    try {
      await api(`/api/admin/products/${id}/${kind === 'image' ? 'images' : 'video'}`, { method: 'POST', body });
      media.refresh();
      setNotice(`${kind === 'image' ? 'Photo' : 'Video'} uploaded.`);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function removeImage(imageId: number) {
    if (!window.confirm('Remove this photo?')) return;
    try {
      await api(`/api/admin/products/${id}/images/${imageId}`, { method: 'DELETE' });
      media.refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function makePrimary(imageId: number) {
    try {
      await api(`/api/admin/products/${id}/images/${imageId}`, {
        method: 'PATCH', body: JSON.stringify({ isPrimary: true }),
      });
      media.refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <section>
      <h1>{editing ? 'Edit piece' : 'Add a new piece'}</h1>
      <p className="muted">Sizes and colours are comma separated. Stock below is per size and colour; the product total is calculated from it.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <form className="stack" onSubmit={onSubmit}>
        <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        <label>Description<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required rows={5} /></label>
        <label>Price (KSh)<input type="number" min={1} value={form.priceKsh} onChange={(event) => setForm({ ...form, priceKsh: Number(event.target.value) })} /></label>
        <label>Category
          <select value={form.categorySlug} onChange={(event) => setForm({ ...form, categorySlug: event.target.value })}>
            {categories.map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}
            {categories.length === 0 && <option value={form.categorySlug}>{form.categorySlug}</option>}
          </select>
        </label>
        <label>Audience
          <select value={form.genderCategory} onChange={(event) => setForm({ ...form, genderCategory: event.target.value })}>
            {['women', 'men', 'all', 'unisex', 'casual', 'formal', 'sports', 'children'].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>Sizes<input value={form.sizes} onChange={(event) => setForm({ ...form, sizes: event.target.value })} /></label>
        <label>Colours<input value={form.colors} onChange={(event) => setForm({ ...form, colors: event.target.value })} /></label>
        <label>Default units for new size/colour combinations<input type="number" min={0} value={form.unitsAvailable} onChange={(event) => setForm({ ...form, unitsAvailable: Number(event.target.value) })} /></label>
        <label className="check"><input type="checkbox" checked={form.featured} onChange={(event) => setForm({ ...form, featured: event.target.checked })} /> Featured</label>
        <button className="btn" type="submit">{editing ? 'Save piece and stock' : 'Save and add photos'}</button>
      </form>

      {editing && (
        <div className="stack">
          <h2>Stock by size and colour</h2>
          <table>
            <thead><tr><th>Size</th><th>Colour</th><th>Units</th></tr></thead>
            <tbody>
              {grid().map((variant) => (
                <tr key={`${variant.size}-${variant.color}`}>
                  <td>{variant.size || 'One size'}</td>
                  <td>{variant.color || 'Default'}</td>
                  <td>
                    <input
                      type="number" min={0} value={variant.units}
                      onChange={(event) => setVariants((current) => {
                        const next = current.filter((row) => !(row.size === variant.size && row.color === variant.color));
                        return [...next, { ...variant, units: Number(event.target.value) }];
                      })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Save the piece to apply the stock changes.</p>

          <h2>Photos and video</h2>
          {media.loading && <p role="status">Loading media…</p>}
          {media.error && <p className="error" role="alert">{media.error}</p>}
          <div className="admin-media">
            {(media.data?.images || []).map((image) => (
              <div key={image.id}>
                <img src={asset(image.path)} alt="Product" width={90} height={110} />
                <p className="muted">{image.isPrimary ? 'Primary' : `Order ${image.sortOrder}`}</p>
                <button type="button" className="btn btn-ghost" disabled={image.isPrimary} onClick={() => void makePrimary(image.id)}>Make primary</button>
                <button type="button" className="btn btn-ghost" onClick={() => void removeImage(image.id)}>Remove</button>
              </div>
            ))}
          </div>
          {media.data?.video && <p>Video: <a href={asset(media.data.video.path)} target="_blank" rel="noreferrer">Open</a></p>}
          <label>Product image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void upload('image', event.target.files?.[0])} /></label>
          <label>Product video<input type="file" accept="video/mp4,video/webm" onChange={(event) => void upload('video', event.target.files?.[0])} /></label>
        </div>
      )}
    </section>
  );
}

export function AdminOrders() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const url = `/api/admin/orders?${query({ search, status, page, limit })}`;
  const { data, error, loading } = useAdminFetch<{ orders: Order[]; total: number }>(url);
  useEffect(() => setPage(1), [search, status]);
  return (
    <section>
      <h1>Orders</h1>
      <div className="admin-filters">
        <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or order number" /></label>
        <label>Status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>
      {loading && <p role="status">Loading orders…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && (
        <>
          <ul className="order-list">
            {(data?.orders || []).map((order) => (
              <li key={order.id}>
                <div>
                  <Link to={`/admin/orders/${order.id}`}>Order {order.id} — {order.customerName || 'Customer'}</Link>
                  <p className="muted">{new Date(order.createdAt || '').toLocaleString()} · {order.paymentMethod} · {ksh(order.total)}</p>
                </div>
                <span className="flag">{order.status}</span>
              </li>
            ))}
          </ul>
          {data?.orders.length === 0 && <p className="empty">No orders match these filters.</p>}
          <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
        </>
      )}
    </section>
  );
}

export function AdminOrderDetail() {
  const { id } = useParams();
  const { data, error, loading, refresh } = useAdminFetch<{ order: Order }>(`/api/admin/orders/${id}`);
  const [statusError, setStatusError] = useState('');
  const order = data?.order;

  async function changeStatus(status: string) {
    if (status === 'cancelled' && !window.confirm('Cancel this order? A paid order will be refunded.')) {
      refresh();
      return;
    }
    setStatusError('');
    try {
      await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      refresh();
    } catch (reason) {
      setStatusError(errorMessage(reason));
    }
  }

  if (loading) return <p role="status">Loading order…</p>;
  if (error || !order) return <p className="error" role="alert">{error || 'Order not found'}</p>;
  return (
    <section>
      <p><Link to="/admin/orders">← All orders</Link></p>
      <div className="section-head"><h1>Order {order.id}</h1><span className="flag">{order.status}</span></div>
      <p className="muted">Placed {new Date(order.createdAt || '').toLocaleString()} · Token {order.publicToken}</p>
      {statusError && <p className="error" role="alert">{statusError}</p>}
      <label>Status
        <select value={order.status} onChange={(event) => void changeStatus(event.target.value)}>
          {['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <div className="admin-detail">
        <div>
          <h2>Customer</h2>
          <p>{order.customerName}<br />{order.customerEmail}<br />{order.customerPhone}</p>
          <p>{order.shippingAddress}<br />{order.shippingZone}</p>
        </div>
        <div>
          <h2>Totals</h2>
          <p>Subtotal {ksh(order.subtotal || 0)}<br />Delivery {ksh(order.shippingCost || 0)}</p>
          <p><strong>Total {ksh(order.total)}</strong></p>
          <p className="muted">Paid by {order.paymentMethod}</p>
        </div>
      </div>
      <h2>Items</h2>
      <table>
        <thead><tr><th>Piece</th><th>Variant</th><th>Qty</th><th>Unit price</th></tr></thead>
        <tbody>
          {(order.items || []).map((item, index) => (
            <tr key={`${item.productName}-${index}`}>
              <td>{item.productName}</td>
              <td>{[item.size, item.color].filter(Boolean).join(' / ') || '—'}</td>
              <td>{item.quantity}</td>
              <td>{ksh(item.unitPrice)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Payments</h2>
      {(order.payments || []).length === 0 ? <p className="empty">No payment records.</p> : (
        <table>
          <thead><tr><th>Provider</th><th>Reference</th><th>Amount</th><th>Status</th><th>When</th></tr></thead>
          <tbody>
            {(order.payments || []).map((payment) => (
              <tr key={payment.id}>
                <td>{payment.provider}</td>
                <td>{payment.reference}{payment.refundReference ? <><br /><span className="muted">Refund {payment.refundReference}</span></> : null}</td>
                <td>{ksh(payment.amountKsh)}</td>
                <td>{payment.status}</td>
                <td>{new Date(payment.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AdminCustomers() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const url = `/api/admin/customers?${query({ search, page, limit })}`;
  const { data, error, loading, refresh } = useAdminFetch<{ customers: { id: number; name: string; email: string; phone: string | null; orders: number }[]; total: number }>(url);
  useEffect(() => setPage(1), [search]);
  async function remove(id: number, name: string) {
    if (!window.confirm(`Remove customer ${name}?`)) return;
    try {
      await api(`/api/admin/customers/${id}`, { method: 'DELETE' });
      refresh();
    } catch (reason) {
      window.alert(errorMessage(reason));
    }
  }
  return (
    <section>
      <h1>Customers</h1>
      <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or phone" /></label>
      {loading && <p role="status">Loading customers…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && (
        <>
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Orders</th><th></th></tr></thead>
            <tbody>
              {(data?.customers || []).map((customer) => (
                <tr key={customer.id}>
                  <td><Link to={`/admin/customers/${customer.id}`}>{customer.name}</Link></td>
                  <td>{customer.email}</td>
                  <td>{customer.phone || '—'}</td>
                  <td>{customer.orders}</td>
                  <td className="row-actions">
                    <Link className="btn btn-ghost" to={`/admin/customers/${customer.id}`}>View</Link>
                    <button type="button" className="btn btn-ghost" onClick={() => void remove(customer.id, customer.name)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.customers.length === 0 && <p className="empty">No customers match that search.</p>}
          <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
        </>
      )}
    </section>
  );
}

type CustomerDetail = {
  customer: { id: number; name: string; email: string; phone: string | null; address: string | null; createdAt: string };
  lifetimeValueKsh: number;
  orders: { id: number; total: number; status: string; paymentMethod: string; createdAt: string }[];
};

export function AdminCustomerDetail() {
  const { id } = useParams();
  const { data, error, loading } = useAdminFetch<CustomerDetail>(`/api/admin/customers/${id}`);
  if (loading) return <p role="status">Loading customer…</p>;
  if (error || !data) return <p className="error" role="alert">{error || 'Customer not found'}</p>;
  return (
    <section>
      <p><Link to="/admin/customers">← All customers</Link></p>
      <h1>{data.customer.name}</h1>
      <p>{data.customer.email}<br />{data.customer.phone || 'No phone'}<br />{data.customer.address || 'No address'}</p>
      <p className="muted">Joined {new Date(data.customer.createdAt).toLocaleDateString()} · Lifetime value {ksh(data.lifetimeValueKsh)}</p>
      <h2>Orders</h2>
      {data.orders.length === 0 ? <p className="empty">No orders yet.</p> : (
        <table>
          <thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Status</th></tr></thead>
          <tbody>
            {data.orders.map((order) => (
              <tr key={order.id}>
                <td><Link to={`/admin/orders/${order.id}`}>Order {order.id}</Link></td>
                <td>{new Date(order.createdAt).toLocaleDateString()}</td>
                <td>{ksh(order.total)}</td>
                <td>{order.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AdminMedia() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const limit = 20;
  const url = `/api/admin/media?${query({ search, page, limit })}`;
  const { data, loading, refresh } = useAdminFetch<{ media: MediaItem[]; total: number }>(url);
  useEffect(() => setPage(1), [search]);

  async function upload(kind: 'ad' | 'video', file: File | undefined) {
    if (!file) return;
    setError('');
    const body = new FormData();
    body.append('file', file);
    body.append('kind', kind);
    try {
      await api('/api/admin/media', { method: 'POST', body });
      setNotice(`${kind === 'ad' ? 'Homepage ad' : 'Video'} uploaded.`);
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function toggle(item: MediaItem) {
    try {
      await api(`/api/admin/media/${item.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !item.isActive }) });
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function remove(item: MediaItem) {
    if (!window.confirm(`Delete ${item.originalName}?`)) return;
    try {
      await api(`/api/admin/media/${item.id}`, { method: 'DELETE' });
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <section className="stack">
      <h1>Ads and video</h1>
      <p className="muted">Active homepage ads appear on the storefront. The newest active ads are shown first.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <label>Homepage ad<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void upload('ad', event.target.files?.[0])} /></label>
      <label>Video<input type="file" accept="video/mp4,video/webm" onChange={(event) => void upload('video', event.target.files?.[0])} /></label>
      <label>Search media<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="File name" /></label>
      {loading && <p role="status">Loading media…</p>}
      <table>
        <thead><tr><th>Preview</th><th>File</th><th>Kind</th><th>Active</th><th></th></tr></thead>
        <tbody>
          {(data?.media || []).map((item) => (
            <tr key={item.id}>
              <td>{item.kind === 'video' ? '▶' : <img src={asset(item.path)} alt="" width={56} />}</td>
              <td>{item.originalName}</td>
              <td>{item.kind}</td>
              <td>{item.isActive ? 'Yes' : 'No'}</td>
              <td className="row-actions">
                <button type="button" className="btn btn-ghost" onClick={() => void toggle(item)}>{item.isActive ? 'Hide' : 'Activate'}</button>
                <button type="button" className="btn btn-ghost" onClick={() => void remove(item)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
    </section>
  );
}

export function AdminInbox() {
  const [conversations, setConversations] = useState<{ id: number; name: string; email: string; lastBody: string | null; unread: number }[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [messages, setMessages] = useState<{ id: number; body: string; sender: string }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api<{ conversations: typeof conversations }>('/api/admin/conversations')
      .then((result) => setConversations(result.conversations))
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [active]);

  useEffect(() => {
    if (!active) return;
    api<{ messages: typeof messages }>(`/api/admin/conversations/${active}`)
      .then((result) => setMessages(result.messages))
      .catch((reason: Error) => setError(reason.message));
  }, [active]);

  return (
    <section>
      <h1>Inbox</h1>
      {loading && <p role="status">Loading conversations…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="inbox">
        <ul>{conversations.map((conversation) => (
          <li key={conversation.id}>
            <button type="button" onClick={() => setActive(conversation.id)}>
              <strong>{conversation.name}</strong>{conversation.unread > 0 ? ` (${conversation.unread})` : ''}
              <span className="muted">{conversation.lastBody?.slice(0, 60) || 'No messages yet'}</span>
            </button>
          </li>
        ))}</ul>
        <div>
          <ul className="thread">{messages.map((message) => <li key={message.id} className={message.sender}>{message.body}</li>)}</ul>
          {active && (
            <form onSubmit={(event) => {
              event.preventDefault();
              const textarea = event.currentTarget.elements.namedItem('reply') as HTMLTextAreaElement;
              void api<{ message: { id: number; body: string; sender: string } }>(`/api/admin/conversations/${active}`, {
                method: 'POST', body: JSON.stringify({ body: textarea.value }),
              }).then((result) => {
                setMessages((current) => [...current, result.message]);
                textarea.value = '';
              }).catch((reason: Error) => setError(reason.message));
            }}>
              <label>Reply<textarea name="reply" required /></label>
              <button className="btn" type="submit">Send</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

export function AdminContacts() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const url = `/api/admin/contacts?${query({ search, page, limit })}`;
  const { data, error, loading, refresh } = useAdminFetch<{ contacts: { id: number; name: string; email: string; message: string; createdAt: string }[]; total: number }>(url);
  useEffect(() => setPage(1), [search]);
  async function remove(id: number) {
    if (!window.confirm('Delete this contact message?')) return;
    try {
      await api(`/api/admin/contacts/${id}`, { method: 'DELETE' });
      refresh();
    } catch (reason) {
      window.alert(errorMessage(reason));
    }
  }
  return (
    <section>
      <h1>Contact messages</h1>
      <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or message" /></label>
      {loading && <p role="status">Loading messages…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && (data?.contacts.length === 0 ? <p className="empty">No contact messages yet.</p> : (
        <>
          <table>
            <thead><tr><th>When</th><th>From</th><th>Message</th><th></th></tr></thead>
            <tbody>{(data?.contacts || []).map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.createdAt).toLocaleString()}</td>
                <td>{row.name}<br />{row.email}</td>
                <td>{row.message}</td>
                <td><button type="button" className="btn btn-ghost" onClick={() => void remove(row.id)}>Delete</button></td>
              </tr>
            ))}</tbody>
          </table>
          <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
        </>
      ))}
    </section>
  );
}

export function AdminStaff() {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'admin' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [page, setPage] = useState(1);
  const limit = 20;
  const { data, error: listError, loading, refresh } = useAdminFetch<{ users: AdminUser[]; total: number }>(
    `/api/admin/users?${query({ page, limit })}`,
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(''); setNotice('');
    try {
      const result = await api<{ user: { email: string; role: string } }>('/api/admin/users', {
        method: 'POST', body: JSON.stringify(form),
      });
      setNotice(`Created ${result.user.role} ${result.user.email}`);
      setForm({ name: '', email: '', password: '', role: 'admin' });
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function update(user: AdminUser, changes: Partial<AdminUser> & { password?: string }) {
    setError('');
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(changes) });
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function remove(user: AdminUser) {
    if (!window.confirm(`Delete ${user.email}?`)) return;
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setError(''); setNotice('');
    try {
      await api('/api/auth/password', { method: 'POST', body: JSON.stringify(passwordForm) });
      setNotice('Your password was changed.');
      setPasswordForm({ currentPassword: '', newPassword: '' });
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <section className="stack">
      <h1>Staff</h1>
      <p className="muted">Create an admin, a cashier for the till, or a customer account. Existing accounts can have their role and password changed below.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {listError && <p className="error" role="alert">{listError}</p>}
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

      <h2>Accounts</h2>
      {loading && <p role="status">Loading accounts…</p>}
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
        <tbody>{(data?.users || []).map((user) => (
          <tr key={user.id}>
            <td>{user.name}</td>
            <td>{user.email}</td>
            <td>
              <select value={user.role} onChange={(event) => { void update(user, { role: event.target.value as AdminUser['role'] }); }}>
                <option value="admin">Admin</option>
                <option value="cashier">Cashier</option>
                <option value="customer">Customer</option>
              </select>
            </td>
            <td className="row-actions">
              <button type="button" className="btn btn-ghost" onClick={() => {
                const password = window.prompt(`New password for ${user.email}`);
                if (password) void update(user, { password });
              }}>Reset password</button>
              <button type="button" className="btn btn-ghost" onClick={() => void remove(user)}>Delete</button>
            </td>
          </tr>
        ))}</tbody>
      </table>
      <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />

      <h2>Change my password</h2>
      <form className="stack" onSubmit={changePassword}>
        <label>Current password<input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} required /></label>
        <label>New password<input type="password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} required minLength={8} /></label>
        <button className="btn" type="submit">Change password</button>
      </form>
    </section>
  );
}

export function AdminSettings() {
  const { data, error, loading, refresh } = useAdminFetch<ShopSettings>('/api/admin/settings');
  const [form, setForm] = useState<ShopSettings | null>(null);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  useEffect(() => { if (data) setForm(data); }, [data]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaveError(''); setNotice('');
    try {
      await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(form) });
      setNotice('Shop details saved.');
      refresh();
    } catch (reason) {
      setSaveError(errorMessage(reason));
    }
  }

  if (loading || !form) return <p role="status">{error || 'Loading settings…'}</p>;
  return (
    <section className="stack">
      <h1>Settings</h1>
      <p className="muted">These details appear on the storefront. Payment keys, SMTP and other deploy settings still come from the server environment.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {saveError && <p className="error" role="alert">{saveError}</p>}
      {notice && <p role="status">{notice}</p>}
      <form className="stack" onSubmit={save}>
        <label>Shop name<input value={form.shopName} onChange={(event) => setForm({ ...form, shopName: event.target.value })} required /></label>
        <label>Address<textarea value={form.shopAddress} onChange={(event) => setForm({ ...form, shopAddress: event.target.value })} required rows={2} /></label>
        <label>Phone<input value={form.shopPhone} onChange={(event) => setForm({ ...form, shopPhone: event.target.value })} /></label>
        <label>KRA PIN<input value={form.shopKraPin} onChange={(event) => setForm({ ...form, shopKraPin: event.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.vatRegistered} onChange={(event) => setForm({ ...form, vatRegistered: event.target.checked })} /> VAT registered</label>
        <button className="btn" type="submit">Save settings</button>
      </form>
    </section>
  );
}

export function AdminActivity() {
  const [page, setPage] = useState(1);
  const limit = 20;
  const url = `/api/admin/activity?${query({ page, limit })}`;
  const { data, error, loading } = useAdminFetch<{ activity: { id: number; action: string; description: string; email: string | null; createdAt: string }[]; total: number }>(url);
  return (
    <section>
      <h1>Activity</h1>
      {loading && <p role="status">Loading activity…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && (
        <>
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
            <tbody>{(data?.activity || []).map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.createdAt).toLocaleString()}</td>
                <td>{row.email || 'guest'}</td>
                <td>{row.action}</td>
                <td>{row.description}</td>
              </tr>
            ))}</tbody>
          </table>
          <Pager page={page} total={data?.total || 0} limit={limit} onChange={setPage} />
        </>
      )}
    </section>
  );
}
