import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useCart } from '../cart';
import { asset, ksh, stars } from '../format';
import type { Product } from '../types';

export function QuickView({ productId, onClose }: { productId: number | null; onClose: () => void }) {
  const cart = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');

  useEffect(() => {
    if (!productId) return;
    let cancel = false;
    setProduct(null);
    setError('');
    api<{ product: Product }>(`/api/products/${productId}`)
      .then((result) => {
        if (cancel) return;
        setProduct(result.product);
        setSize(result.product.sizes[0] || '');
        setColor(result.product.colors[0] || '');
      })
      .catch((reason: Error) => {
        if (!cancel) setError(reason.message);
      });
    return () => {
      cancel = true;
    };
  }, [productId]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    if (productId) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [productId, onClose]);

  if (!productId) return null;

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Quick view" onClick={onClose}>
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-btn close" onClick={onClose} aria-label="Close quick view">×</button>
        {error && <p className="error" role="alert">{error}</p>}
        {!product && !error && <p role="status">Loading product…</p>}
        {product && (
          <div className="quick">
            <div className="card-media tall">
              {product.image ? <img src={asset(product.image)} alt="" /> : <span className="art">{product.category?.name}</span>}
            </div>
            <div>
              <p className="eyebrow">{product.category?.name}</p>
              <h2>{product.name}</h2>
              <p className="price">{ksh(product.priceKsh)}</p>
              <p className="muted">{stars(product.rating)} · {product.variants?.find((variant) => variant.size === size && variant.color === color)?.units ?? product.unitsAvailable} in stock</p>
              <p>{product.description}</p>
              {product.sizes.length > 0 && (
                <div className="choice">
                  <span>Size</span>
                  <div className="chips">{product.sizes.map((option) => (
                    <button type="button" key={option} className={option === size ? 'chip on' : 'chip'} aria-pressed={option === size} onClick={() => setSize(option)}>{option}</button>
                  ))}</div>
                </div>
              )}
              {product.colors.length > 0 && (
                <div className="choice">
                  <span>Colour</span>
                  <div className="chips">{product.colors.map((option) => (
                    <button type="button" key={option} className={option === color ? 'chip on' : 'chip'} aria-pressed={option === color} onClick={() => setColor(option)}>{option}</button>
                  ))}</div>
                </div>
              )}
              <div className="card-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={product.stockStatus === 'out_of_stock' || (product.variants?.find((variant) => variant.size === size && variant.color === color)?.units ?? product.unitsAvailable) <= 0}
                  onClick={() => {
                    cart.add({
                      productId: product.id,
                      slug: product.slug,
                      name: product.name,
                      image: product.image,
                      priceKsh: product.priceKsh,
                      size,
                      color,
                      quantity: 1,
                      unitsAvailable: product.variants?.find((variant) => variant.size === size && variant.color === color)?.units ?? product.unitsAvailable,
                    });
                    onClose();
                  }}
                >Add to cart</button>
                <Link className="btn btn-ghost" to={`/product/${product.slug}`} onClick={onClose}>Full details</Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
