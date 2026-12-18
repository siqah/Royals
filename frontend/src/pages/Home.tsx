import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ProductCard } from '../components/ProductCard';
import { QuickView } from '../components/QuickView';
import { asset } from '../format';
import type { Category, Product } from '../types';

const brands = ['nike', 'adidas', 'jordan', 'puma', 'newbalance', 'vans', 'clarks', 'fila', 'converse', 'timberland', 'gucci', 'lv'];

export function HomePage() {
  const [params] = useSearchParams();
  const search = params.get('search') || '';
  const brand = params.get('brand') || '';
  const gender = params.get('gender') || '';
  const section = params.get('section') || '';
  const filtered = Boolean(search || brand || gender || section);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [newest, setNewest] = useState<Product[]>([]);
  const [recommended, setRecommended] = useState<Product[]>([]);
  const [results, setResults] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [ads, setAds] = useState<{ id: number; path: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [quickId, setQuickId] = useState<number | null>(null);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setError('');
    const request = filtered
      ? api<{ products: Product[] }>(`/api/products?${new URLSearchParams({
        ...(search ? { search } : {}),
        ...(brand ? { brand } : {}),
        ...(gender ? { gender } : {}),
        ...(section ? { section } : {}),
        limit: '24',
      }).toString()}`).then((data) => {
        if (!cancel) setResults(data.products);
      })
      : api<{ featured: Product[]; newest: Product[]; recommended: Product[]; categories: Category[]; ads: { id: number; path: string; name: string }[] }>('/api/home').then((data) => {
        if (cancel) return;
        setFeatured(data.featured);
        setNewest(data.newest);
        setRecommended(data.recommended);
        setCategories(data.categories);
        setAds(data.ads);
      });
    request.catch((reason: Error) => {
      if (!cancel) setError(reason.message);
    }).finally(() => {
      if (!cancel) setLoading(false);
    });
    return () => {
      cancel = true;
    };
  }, [search, brand, gender, section, filtered]);

  return (
    <div className="wrap">
      <section className="hero">
        <p className="eyebrow">Nairobi · pay with card or M-PESA</p>
        <h1>Quality sneakers, chosen for the city.</h1>
        <p>Royals is the BrandX store. Nike, Jordan, Adidas, New Balance and the rest of the wall, with Nairobi delivery from KES 200.</p>
        <div className="hero-actions">
          <Link className="btn" to="/?section=new">Shop new arrivals</Link>
          <Link className="btn btn-ghost" to="/?section=featured">Featured pairs</Link>
        </div>
      </section>
      {ads[0] && <img className="banner" src={asset(ads[0].path)} alt={ads[0].name} />}
      {loading && <p role="status">Loading the wall…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {filtered && !loading && (
        <section>
          <h2>{search ? `Results for “${search}”` : brand ? brandsLabel(brand) : gender ? gender : section}</h2>
          {results.length === 0 ? <p className="empty">Nothing matches that filter yet.</p> : (
            <div className="grid">{results.map((product) => <ProductCard key={product.id} product={product} onQuickView={(item) => setQuickId(item.id)} />)}</div>
          )}
        </section>
      )}
      {!filtered && !loading && (
        <>
          <Section title="Featured" href="/?section=featured" products={featured} onQuick={(id) => setQuickId(id)} />
          <Section title="New arrivals" href="/?section=new" products={newest} onQuick={(id) => setQuickId(id)} />
          <section>
            <h2>Top brands</h2>
            <div className="brands">
              {(categories.length ? categories.map((category) => category.slug) : brands).map((slug) => (
                <Link key={slug} to={`/?brand=${slug}`} className="brand">{label(slug)}</Link>
              ))}
            </div>
          </section>
          <Section title="Recommended" href="/?section=recommended" products={recommended} onQuick={(id) => setQuickId(id)} />
        </>
      )}
      <QuickView productId={quickId} onClose={() => setQuickId(null)} />
    </div>
  );
}

function Section({ title, href, products, onQuick }: { title: string; href: string; products: Product[]; onQuick: (id: number) => void }) {
  if (!products.length) return null;
  return (
    <section>
      <div className="section-head">
        <h2>{title}</h2>
        <Link to={href}>View all</Link>
      </div>
      <div className="grid">{products.map((product) => <ProductCard key={product.id} product={product} onQuickView={(item) => onQuick(item.id)} />)}</div>
    </section>
  );
}

function label(slug: string) {
  if (slug === 'newbalance') return 'New Balance';
  if (slug === 'lv') return 'LV';
  return slug.charAt(0).toUpperCase() + slug.slice(1);
}

function brandsLabel(slug: string) {
  return label(slug);
}
