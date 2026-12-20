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
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [quickId, setQuickId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [search, brand, gender, section]);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setError('');
    const request = filtered
      ? api<{ products: Product[]; total: number }>(`/api/products?${new URLSearchParams({
        ...(search ? { search } : {}),
        ...(brand ? { brand } : {}),
        ...(gender ? { gender } : {}),
        ...(section ? { section } : {}),
        page: String(page),
        limit: '24',
      }).toString()}`).then((data) => {
        if (!cancel) {
          setResults(Array.isArray(data.products) ? data.products : []);
          setTotal(Number(data.total) || 0);
        }
      })
      : api<{ featured: Product[]; newest: Product[]; recommended: Product[]; categories: Category[] }>('/api/home').then((data) => {
        if (cancel) return;
        setFeatured(Array.isArray(data.featured) ? data.featured : []);
        setNewest(Array.isArray(data.newest) ? data.newest : []);
        setRecommended(Array.isArray(data.recommended) ? data.recommended : []);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
      });
    request.catch((reason: Error) => {
      if (!cancel) setError(reason.message);
    }).finally(() => {
      if (!cancel) setLoading(false);
    });
    return () => {
      cancel = true;
    };
  }, [search, brand, gender, section, filtered, page]);

  const pool = [...featured, ...newest, ...recommended];
  const brandTiles = ['nike', 'adidas', 'newbalance', 'jordan', 'puma', 'vans'].filter((slug) => (
    categories.length === 0 || categories.some((category) => category.slug === slug) || brands.includes(slug)
  ));

  return (
    <>
      {!filtered && (
        <section className="hero">
          <div>
            <h1>New arrivals</h1>
            <p>Shop our latest collection</p>
            <Link className="btn btn-ghost" to="/?section=new">Shop now</Link>
          </div>
        </section>
      )}
      <div className="wrap">
        {loading && <p role="status">Loading the wall…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {filtered && !loading && (
          <section>
            <div className="section-head">
              <h2>{search ? `Results for “${search}”` : brand ? brandsLabel(brand) : gender ? gender[0].toUpperCase() + gender.slice(1) : section === 'new' ? 'New arrivals' : section}</h2>
            </div>
            {results.length === 0 ? <p className="empty">Nothing matches that filter yet.</p> : (
              <div className="grid">{results.map((product) => <ProductCard key={product.id} product={product} onQuickView={(item) => setQuickId(item.id)} />)}</div>
            )}
            {total > 24 && (
              <div className="view-all">
                <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
                <span className="muted">Page {page} of {Math.ceil(total / 24)}</span>
                <button type="button" className="btn btn-ghost" disabled={page >= Math.ceil(total / 24)} onClick={() => setPage((value) => value + 1)}>Next</button>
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
            <h2>Time to step out</h2>
            <p>Nairobi delivery from KSh200.00</p>
            <Link className="btn btn-ghost" to="/?section=recommended">Shop now</Link>
          </div>
        </section>
      )}
      <div className="wrap">
        {!filtered && !loading && (
          <>
            <section id="brands">
              <div className="section-head"><h2>Shop by brand</h2></div>
              <div className="brand-grid">
                {brandTiles.map((slug) => {
                  const match = pool.find((product) => product.category?.slug === slug);
                  return (
                    <Link key={slug} to={`/?brand=${slug}`} className="brand-tile">
                      <span className="tile-photo">
                        {match?.image ? <img src={asset(match.image)} alt="" /> : <span className="art">{label(slug)}</span>}
                      </span>
                      <span>{label(slug)} →</span>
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

function label(slug: string) {
  if (slug === 'newbalance') return 'New Balance';
  if (slug === 'lv') return 'LV';
  return slug.charAt(0).toUpperCase() + slug.slice(1);
}

function brandsLabel(slug: string) {
  return label(slug);
}
