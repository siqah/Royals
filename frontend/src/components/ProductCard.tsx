import { Link } from 'react-router-dom';
import { useCart } from '../cart';
import { asset, ksh, stars } from '../format';
import type { Product } from '../types';

export function ProductCard({ product, onQuickView }: { product: Product; onQuickView?: (product: Product) => void }) {
  const cart = useCart();
  const soldOut = product.stockStatus === 'out_of_stock';

  function add() {
    if (soldOut) return;
    cart.add({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: product.image,
      priceKsh: product.priceKsh,
      size: product.sizes[0] || '',
      color: product.colors[0] || '',
      quantity: 1,
      unitsAvailable: product.unitsAvailable,
    });
  }

  return (
    <article className="card">
      <Link to={`/product/${product.slug}`} className="card-media">
        {product.image ? <img src={asset(product.image)} alt="" /> : <span className="art">{product.category?.name || 'Royals'}</span>}
        {soldOut && <span className="flag">Sold out</span>}
        {product.stockStatus === 'low_stock' && <span className="flag warn">Low stock</span>}
      </Link>
      <div className="card-body">
        <p className="eyebrow">{product.category?.name || 'Royals'}</p>
        <h3><Link to={`/product/${product.slug}`}>{product.name}</Link></h3>
        <p className="muted">{stars(product.rating)} · {product.soldCount} sold</p>
        <div className="card-row">
          <strong>{ksh(product.priceKsh)}</strong>
          <div className="card-actions">
            {onQuickView && (
              <button type="button" className="btn btn-ghost" onClick={() => onQuickView(product)}>Quick view</button>
            )}
            <button type="button" className="btn" onClick={add} disabled={soldOut}>Add</button>
          </div>
        </div>
      </div>
    </article>
  );
}
