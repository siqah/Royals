import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useCart } from '../cart';
import { asset, ksh } from '../format';

const genders = [
  ['', 'All'],
  ['men', 'Men'],
  ['women', 'Women'],
  ['children', 'Children'],
  ['unisex', 'Unisex'],
  ['casual', 'Casual'],
  ['formal', 'Formal'],
  ['sports', 'Sports'],
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<{ id: number; name: string; slug: string; priceKsh: number; image: string | null }[]>([]);
  const [theme, setTheme] = useState(() => localStorage.getItem('royals.theme') || 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('royals.theme', theme);
  }, [theme]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api<{ suggestions: typeof suggestions }>(`/api/products/suggestions?q=${encodeURIComponent(term)}`)
        .then((result) => setSuggestions(result.suggestions))
        .catch(() => setSuggestions([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setSuggestions([]);
    navigate(`/?search=${encodeURIComponent(query.trim())}`);
  }

  return (
    <div className="site">
      <a className="skip" href="#content">Skip to content</a>
      <header className="header">
        <div className="header-inner">
          <button type="button" className="icon-btn ham" aria-expanded={open} aria-label="Open menu" onClick={() => setOpen((value) => !value)}>
            <span /><span /><span />
          </button>
          <Link to="/" className="logo" aria-label="Royals home">
            <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l3.2 7.2H27l-6 4.6 2.3 7.2L16 18.2 8.7 22l2.3-7.2-6-4.6h7.8z" /></svg>
            ROYALS
          </Link>
          <form className="search" role="search" onSubmit={onSearch}>
            <label className="sr" htmlFor="search">Search sneakers</label>
            <input id="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Nike, Jordan, Samba…" autoComplete="off" />
            {suggestions.length > 0 && (
              <ul className="suggestions">
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <Link to={`/product/${item.slug}`} onClick={() => setSuggestions([])}>
                      {item.image ? <img src={asset(item.image)} alt="" /> : <span className="art tiny" />}
                      <span>{item.name}</span>
                      <strong>{ksh(item.priceKsh)}</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </form>
          <nav className="header-links" aria-label="Account">
            <Link to="/cart" className="icon-link" aria-label={`Cart, ${cart.count} items`}>
              Cart <span className="count">{cart.count}</span>
            </Link>
            {user ? <button type="button" className="btn btn-ghost" onClick={() => void logout()}>Logout</button> : <Link className="btn btn-ghost" to="/login">Login</Link>}
            <button type="button" className="icon-btn" aria-label="Toggle colour theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </nav>
        </div>
      </header>
      {open && (
        <div className="drawer" role="dialog" aria-label="Menu" onClick={() => setOpen(false)}>
          <nav onClick={(event) => event.stopPropagation()}>
            <Link to="/" onClick={() => setOpen(false)}>Home</Link>
            <Link to="/cart" onClick={() => setOpen(false)}>Cart</Link>
            <Link to="/orders" onClick={() => setOpen(false)}>My orders</Link>
            <Link to="/about" onClick={() => setOpen(false)}>About us</Link>
            <Link to="/services" onClick={() => setOpen(false)}>Services</Link>
            <Link to="/wishlist" onClick={() => setOpen(false)}>Wishlist</Link>
            {user?.role === 'admin' && <Link to="/admin" onClick={() => setOpen(false)}>Admin</Link>}
            {user ? <button type="button" onClick={() => { setOpen(false); void logout(); }}>Logout</button> : <Link to="/login" onClick={() => setOpen(false)}>Login</Link>}
          </nav>
        </div>
      )}
      <div className="gender-bar" aria-label="Shop by category">
        {genders.map(([value, label]) => (
          <Link key={label} to={value ? `/?gender=${value}` : '/'} className="chip">{label}</Link>
        ))}
      </div>
      <main id="content">{children}</main>
      <footer className="footer">
        <div>
          <h2>About Royals</h2>
          <p>Your premier destination for quality sneakers in Kenya. Latest styles from top brands, priced in KES.</p>
        </div>
        <div>
          <h2>Quick links</h2>
          <NavLink to="/">Home</NavLink>
          <NavLink to="/?section=new">New arrivals</NavLink>
          <NavLink to="/about">About us</NavLink>
          <NavLink to="/contact">Contact</NavLink>
        </div>
        <div>
          <h2>Customer service</h2>
          <NavLink to="/faq">FAQs</NavLink>
          <NavLink to="/shipping">Shipping</NavLink>
          <NavLink to="/returns">Returns</NavLink>
          <NavLink to="/privacy">Privacy</NavLink>
        </div>
        <div>
          <h2>Contact</h2>
          <a href="tel:+254795786918">+254 795 786 918</a>
          <a href="mailto:info@royals.co.ke">info@royals.co.ke</a>
          <p className="social">
            <a href="https://www.instagram.com/top_brand_x">Instagram</a>
            <a href="https://wa.me/254795786918">WhatsApp</a>
            <a href="https://facebook.com/brandxkenya">Facebook</a>
          </p>
        </div>
        <p className="legal">© 2024–2026 Royals Online Store. The BrandX sneaker shop.</p>
      </footer>
    </div>
  );
}
