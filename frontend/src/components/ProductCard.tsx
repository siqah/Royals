import { Link } from 'react-router-dom';
import { asset, ksh } from '../format';
import type { Product } from '../types';

export function ProductCard({ product, onQuickView }: { product: Product; onQuickView?: (product: Product) => void }) {
  const soldOut = product.stockStatus === 'out_of_stock';

  return (
    <article className="card">
      <Link to={`/product/${product.slug}`} className="card-media">
        {product.image ? <img src={asset(product.image)} alt={product.name} /> : <span className="art">{product.category?.name || 'Grenel Boutique'}</span>}
        {soldOut && <span className="flag">Sold out</span>}
        {product.stockStatus === 'low_stock' && <span className="flag">Low stock</span>}
      </Link>
      <div className="card-body">
        <h3><Link to={`/product/${product.slug}`}>{product.name}</Link></h3>
        <p className="price-line">{ksh(product.priceKsh)}</p>
        {onQuickView ? (
          <button type="button" className="choose" disabled={soldOut} onClick={() => onQuickView(product)}>
            {soldOut ? 'Sold out' : 'Choose options'}
          </button>
        ) : (
          <Link className="choose" to={`/product/${product.slug}`}>Choose options</Link>
        )}
      </div>
    </article>
  );
}
