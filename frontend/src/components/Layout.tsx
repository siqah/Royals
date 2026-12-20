import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useCart } from '../cart';
import { asset, ksh } from '../format';

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<{ id: number; name: string; slug: string; priceKsh: number; image: string | null }[]>([]);
  const [theme, setTheme] = useState(() => localStorage.getItem('royals.theme') || 'light');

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

  if (location.pathname.startsWith('/pos')) {
    return <div className="site">{children}</div>;
  }

  return (
    <div className="site">
      <a className="skip" href="#content">Skip to content</a>
      <header className="header">
        <div className="header-inner">
          <button type="button" className="icon-btn ham" aria-expanded={open} aria-label="Open menu" onClick={() => setOpen((value) => !value)}>
            <span /><span /><span />
          </button>
          <Link to="/" className="logo" aria-label="Grenel Boutique home">
            <img src="/grenel-boutique-logo.jpg" alt="" />
            <span>Grenel Boutique</span>
          </Link>
          <nav className="nav-links" aria-label="Shop">
            <Link to="/">Home</Link>
            <Link to="/?section=new">New arrivals</Link>
            <Link to="/?gender=men">Men</Link>
            <Link to="/?gender=women">Women</Link>
            <Link to="/?gender=children">Children</Link>
            <Link to="/?gender=unisex">Unisex</Link>
            <Link to="/?gender=casual">Casual</Link>
            <Link to="/?gender=formal">Formal</Link>
            <Link to="/?gender=sports">Sports</Link>
            <a href="/#brands">Shop by brand</a>
            <Link to="/contact">Contact</Link>
          </nav>
          <form className="search" role="search" onSubmit={onSearch}>
            <label className="sr" htmlFor="search">Search the shop</label>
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
            {(user?.role === 'admin' || user?.role === 'cashier') && <Link className="icon-link" to="/pos">Till</Link>}
            <Link to="/cart" className="icon-link" aria-label={`Cart, ${cart.count} items`}>
              Cart ({cart.count})
            </Link>
            {user ? <button type="button" className="icon-link" onClick={() => void logout()}>Logout</button> : <Link className="icon-link" to="/login">Login</Link>}
            <button type="button" className="icon-link" aria-label="Toggle colour theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </nav>
        </div>
      </header>
      {open && (
        <div className="drawer" role="dialog" aria-label="Menu" onClick={() => setOpen(false)}>
          <nav onClick={(event) => event.stopPropagation()}>
            <form className="search drawer-search" role="search" onSubmit={(event) => { onSearch(event); setOpen(false); }}>
              <label className="sr" htmlFor="search-mobile">Search sneakers</label>
              <input id="search-mobile" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Nike, Jordan, Samba…" autoComplete="off" />
            </form>
            <Link to="/" onClick={() => setOpen(false)}>Home</Link>
            <Link to="/?section=new" onClick={() => setOpen(false)}>New arrivals</Link>
            <Link to="/?gender=men" onClick={() => setOpen(false)}>Men</Link>
            <Link to="/?gender=women" onClick={() => setOpen(false)}>Women</Link>
            <Link to="/?gender=children" onClick={() => setOpen(false)}>Children</Link>
            <Link to="/?gender=unisex" onClick={() => setOpen(false)}>Unisex</Link>
            <Link to="/?gender=casual" onClick={() => setOpen(false)}>Casual</Link>
            <Link to="/?gender=formal" onClick={() => setOpen(false)}>Formal</Link>
            <Link to="/?gender=sports" onClick={() => setOpen(false)}>Sports</Link>
            <Link to="/size-chart" onClick={() => setOpen(false)}>Size chart</Link>
            <a href="/#brands" onClick={() => setOpen(false)}>Shop by brand</a>
            <Link to="/contact" onClick={() => setOpen(false)}>Contact</Link>
            <Link to="/cart" onClick={() => setOpen(false)}>Cart</Link>
            <Link to="/orders" onClick={() => setOpen(false)}>My orders</Link>
            <Link to="/about" onClick={() => setOpen(false)}>About us</Link>
            <Link to="/services" onClick={() => setOpen(false)}>Services</Link>
            <Link to="/wishlist" onClick={() => setOpen(false)}>Wishlist</Link>
            {user?.role === 'admin' && <Link to="/admin" onClick={() => setOpen(false)}>Admin</Link>}
            {(user?.role === 'admin' || user?.role === 'cashier') && <Link to="/pos" onClick={() => setOpen(false)}>Till</Link>}
            {user ? <button type="button" onClick={() => { setOpen(false); void logout(); }}>Logout</button> : <Link to="/login" onClick={() => setOpen(false)}>Login</Link>}
          </nav>
        </div>
      )}
      <main id="content">{children}</main>
      <footer className="footer">
        <div className="footer-inner">
          <div>
            <h2>Quick links</h2>
            <NavLink to="/">Home</NavLink>
            <NavLink to="/?section=new">New arrivals</NavLink>
            <NavLink to="/shipping">Shipping</NavLink>
            <NavLink to="/returns">Returns</NavLink>
            <NavLink to="/faq">FAQs</NavLink>
            <NavLink to="/size-chart">Size chart</NavLink>
            <NavLink to="/privacy">Privacy</NavLink>
            <NavLink to="/contact">Contact</NavLink>
          </div>
          <div>
            <h2>Grenel Boutique</h2>
            <p className="about">For The Elegant Woman. Digital Shopping Mall, Moi Avenue - Shop G32, Nairobi. Latest styles from Nike, Jordan, Adidas, New Balance and more, priced in KSh and delivered across Nairobi.</p>
            <p className="social">
              <a href="tel:+254724797975">+254 724 797975</a>
              <a href="tel:+254769079067">+254 769 079067</a>
            </p>
          </div>
        </div>
        <p className="legal">© 2024–2026 Grenel Boutique. For The Elegant Woman.</p>
      </footer>
      <a className="wa" href="https://wa.me/254724797975" aria-label="Chat on WhatsApp">WA</a>
    </div>
  );
}
