import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ProductCard } from '../components/ProductCard';
import { QuickView } from '../components/QuickView';
import { asset } from '../format';
import type { Category, Product, ShopSettings } from '../types';

const collections = [
  { slug: 'dresses', name: 'Dresses' },
  { slug: 'tops', name: 'Tops & Blouses' },
  { slug: 'skirts', name: 'Skirts' },
  { slug: 'trousers', name: 'Trousers' },
  { slug: 'coords', name: 'Co-ords & Jumpsuits' },
  { slug: 'occasion', name: 'Occasion' },
  { slug: 'outerwear', name: 'Outerwear' },
  { slug: 'accessories', name: 'Accessories' },
];

export function HomePage() {
  const [params] = useSearchParams();
  const search = params.get('search') || '';
  const brand = params.get('brand') || '';
  const section = params.get('section') || '';
  const filtered = Boolean(search || brand || section);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [newest, setNewest] = useState<Product[]>([]);
  const [recommended, setRecommended] = useState<Product[]>([]);
  const [results, setResults] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [quickId, setQuickId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [ads, setAds] = useState<{ id: number; name: string; path: string }[]>([]);
  const [adIndex, setAdIndex] = useState(0);
  const [settings, setSettings] = useState<ShopSettings | null>(null);

  useEffect(() => {
    setPage(1);
  }, [search, brand, section]);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setError('');
    const request = filtered
      ? api<{ products: Product[]; total: number }>(`/api/products?${new URLSearchParams({
        ...(search ? { search } : {}),
        ...(brand ? { brand } : {}),
        ...(section ? { section } : {}),
        page: String(page),
        limit: '24',
      }).toString()}`).then((data) => {
        if (!cancel) {
          setResults(Array.isArray(data.products) ? data.products : []);
          setTotal(Number(data.total) || 0);
        }
      })
      : api<{ featured: Product[]; newest: Product[]; recommended: Product[]; categories: Category[]; ads: { id: number; name: string; path: string }[] }>('/api/home').then((data) => {
        if (cancel) return;
        setFeatured(Array.isArray(data.featured) ? data.featured : []);
        setNewest(Array.isArray(data.newest) ? data.newest : []);
        setRecommended(Array.isArray(data.recommended) ? data.recommended : []);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
        setAds(Array.isArray(data.ads) ? data.ads : []);
      });
    if (!filtered) {
      api<ShopSettings>('/api/settings').then((data) => { if (!cancel) setSettings(data); }).catch(() => undefined);
    }
    request.catch((reason: Error) => {
      if (!cancel) setError(reason.message);
    }).finally(() => {
      if (!cancel) setLoading(false);
    });
    return () => {
      cancel = true;
    };
  }, [search, brand, section, filtered, page]);

  const pool = [...featured, ...newest, ...recommended];
  const tiles = collections.filter((collection) => (
    categories.length === 0 || categories.some((category) => category.slug === collection.slug)
  ));

  return (
    <>
      {!filtered && (
        <section className="hero">
          {ads.length > 0 && (
            <>
              <img className="hero-ad" src={asset(ads[adIndex % ads.length].path)} alt={ads[adIndex % ads.length].name} />
              <span className="hero-shade" aria-hidden="true" />
            </>
          )}
          <div className="hero-copy">
            <p className="eyebrow">{settings?.shopName || 'Grenel Boutique'}</p>
            <h1>For The Elegant Woman</h1>
            <p>Dresses, workwear, and occasion pieces from {settings?.shopAddress || 'Digital Shopping Mall, Nairobi'}.</p>
            <Link className="btn btn-ghost" to="/?section=new">Shop new arrivals</Link>
            {ads.length > 1 && (
              <div className="hero-ad-nav">
                <button type="button" aria-label="Previous ad" onClick={() => setAdIndex((value) => (value - 1 + ads.length) % ads.length)}>‹</button>
                <button type="button" aria-label="Next ad" onClick={() => setAdIndex((value) => (value + 1) % ads.length)}>›</button>
              </div>
            )}
          </div>
        </section>
      )}
      <div className="wrap">
        {loading && <p role="status">Loading the collection…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {filtered && !loading && (
          <section>
            <div className="section-head">
              <h2>{search ? `Results for “${search}”` : brand ? collectionName(brand, categories) : section === 'new' ? 'New arrivals' : section === 'featured' ? 'Best selling' : 'Recommended'}</h2>
              <p className="muted">{total} pieces</p>
            </div>
            {results.length === 0 ? <p className="empty">No pieces match that search.</p> : (
              <div className="grid">{results.map((product) => <ProductCard key={product.id} product={product} onQuickView={(item) => setQuickId(item.id)} />)}</div>
            )}
            {total > 24 && (
              <div className="view-all">
                <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
                <button type="button" className="btn" disabled={page * 24 >= total} onClick={() => setPage((value) => value + 1)}>Next</button>
              </div>
            )}
          </section>
        )}
        {!filtered && !loading && (
          <>
            <Section title="Best selling" href="/?section=featured" products={featured} onQuick={(id) => setQuickId(id)} />
            <Section title="New arrivals" href="/?section=new" products={newest} onQuick={(id) => setQuickId(id)} />
          </>
        )}
      </div>
      {!filtered && !loading && (
        <section className="lifestyle">
          <div>
            <h2>Evening, work, and weekend</h2>
            <p>Nairobi delivery from KSh200.00</p>
            <Link className="btn btn-ghost" to="/?section=recommended">Shop the edit</Link>
          </div>
        </section>
      )}
      <div className="wrap">
        {!filtered && !loading && (
          <>
            <section id="collections">
              <div className="section-head"><h2>Shop by collection</h2></div>
              <div className="brand-grid">
                {tiles.map((collection) => {
                  const match = pool.find((product) => product.category?.slug === collection.slug);
                  return (
                    <Link key={collection.slug} to={`/?brand=${collection.slug}`} className="brand-tile">
                      <span className="tile-photo">
                        {match?.image ? <img src={asset(match.image)} alt="" /> : <span className="art">{collection.name}</span>}
                      </span>
                      <span>{collection.name}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
            <Section title="Recommended" href="/?section=recommended" products={recommended} onQuick={(id) => setQuickId(id)} />
          </>
        )}
        <QuickView productId={quickId} onClose={() => setQuickId(null)} />
      </div>
    </>
  );
}

function Section({ title, href, products, onQuick }: { title: string; href: string; products: Product[]; onQuick: (id: number) => void }) {
  if (!products?.length) return null;
  return (
    <section>
      <div className="section-head">
        <h2>{title}</h2>
      </div>
      <div className="grid">{products.map((product) => <ProductCard key={product.id} product={product} onQuickView={(item) => onQuick(item.id)} />)}</div>
      <div className="view-all"><Link className="btn" to={href}>View all</Link></div>
    </section>
  );
}

function collectionName(slug: string, categories: Category[]) {
  return categories.find((category) => category.slug === slug)?.name
    || collections.find((collection) => collection.slug === slug)?.name
    || 'Collection';
}
