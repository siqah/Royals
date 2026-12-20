import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useCart } from '../cart';
import { ProductCard } from '../components/ProductCard';
import { asset, ksh, stars } from '../format';
import type { Product } from '../types';

export function ProductPage() {
  const { slug = '' } = useParams();
  const cart = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Product | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [error, setError] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancel = false;
    setError('');
    api<{ product: Product; related: Product[] }>(`/api/products/${slug}`)
      .then((result) => {
        if (cancel) return;
        setProduct(result.product);
        setRelated(result.related);
        setSize(result.product.sizes[0] || '');
        setColor(result.product.colors[0] || '');
        setQuantity(1);
      })
      .catch((reason: Error) => {
        if (!cancel) setError(reason.message);
      });
    return () => {
      cancel = true;
    };
  }, [slug]);

  if (error) return <p className="error wrap" role="alert">{error}</p>;
  if (!product) return <p className="wrap" role="status">Loading product…</p>;
  const variantUnits = product.variants?.find((variant) => variant.size === size && variant.color === color)?.units;
  const available = variantUnits ?? product.unitsAvailable;
  const soldOut = product.stockStatus === 'out_of_stock' || available <= 0;

  return (
    <div className="wrap">
      <article className="pdp">
        <div className="gallery">
          {product.images.length ? product.images.map((image) => (
            <img key={image.path} src={asset(image.path)} alt={product.name} />
          )) : <div className="art tall">{product.category?.name || 'Grenel Boutique'}</div>}
          {product.videoPath && <video controls src={asset(product.videoPath)} />}
        </div>
        <div>
          <p className="eyebrow">{product.category ? <Link to={`/?brand=${product.category.slug}`}>{product.category.name}</Link> : 'Grenel Boutique'}</p>
          <h1>{product.name}</h1>
          <p className="price">{ksh(product.priceKsh)}</p>
          <p className="muted">{stars(product.rating)} · {product.soldCount} sold</p>
          <p className={`stock ${product.stockStatus}`}>
            {soldOut ? 'Out of stock' : available <= 5 ? `Low stock: ${available} left` : 'In stock'}
          </p>
          <p>{product.description}</p>
          {product.sizes.length > 0 && <Choice label="Size" options={product.sizes} value={size} onChange={setSize} />}
          <p><Link to="/size-chart">Size chart</Link></p>
          {product.colors.length > 0 && <Choice label="Colour" options={product.colors} value={color} onChange={setColor} />}
          <label className="qty">Quantity
            <input type="number" min={1} max={Math.min(20, available || 1)} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} />
          </label>
          <div className="hero-actions">
            <button
              type="button"
              className="btn"
              disabled={soldOut}
              onClick={() => {
                cart.add({
                  productId: product.id, slug: product.slug, name: product.name, image: product.image,
                  priceKsh: product.priceKsh, size, color, quantity, unitsAvailable: available,
                });
                setNotice('Added to cart');
              }}
            >Add to cart</button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (!user) {
                  navigate('/login');
                  return;
                }
                void api('/api/wishlist', { method: 'POST', body: JSON.stringify({ productId: product.id }) }).then(() => setSaved(true));
              }}
            >{saved ? 'Saved' : 'Save'}</button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </div>
      </article>
      {related.length > 0 && (
        <section>
          <h2>More from this collection</h2>
          <div className="grid">{related.map((item) => <ProductCard key={item.id} product={item} />)}</div>
        </section>
      )}
    </div>
  );
}

function Choice({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (value: string) => void }) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="chips">
        {options.map((option) => (
          <button type="button" key={option} className={option === value ? 'chip on' : 'chip'} aria-pressed={option === value} onClick={() => onChange(option)}>{option}</button>
        ))}
      </div>
    </fieldset>
  );
}
