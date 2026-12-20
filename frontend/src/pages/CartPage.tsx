import { Link } from 'react-router-dom';
import { useCart } from '../cart';
import { asset, ksh } from '../format';

export function CartPage() {
  const cart = useCart();
  if (!cart.items.length) {
    return (
      <div className="wrap empty-state">
        <h1>Your cart is empty</h1>
        <p>The collection is ready. Start with new arrivals.</p>
        <Link className="btn" to="/?section=new">Browse clothes</Link>
      </div>
    );
  }
  return (
    <div className="wrap">
      <h1>Cart</h1>
      <ul className="lines">
        {cart.items.map((item) => (
          <li key={`${item.productId}-${item.size}-${item.color}`}>
            {item.image ? <img src={asset(item.image)} alt="" /> : <span className="art tiny" />}
            <div>
              <Link to={`/product/${item.slug}`}>{item.name}</Link>
              <p className="muted">{[item.color, item.size].filter(Boolean).join(' · ')}</p>
            </div>
            <label>Qty
              <input
                type="number"
                min={1}
                max={Math.min(20, item.unitsAvailable)}
                value={item.quantity}
                onChange={(event) => cart.update(item.productId, item.size, item.color, Number(event.target.value))}
              />
            </label>
            <strong>{ksh(item.priceKsh * item.quantity)}</strong>
            <button type="button" className="btn btn-ghost" onClick={() => cart.remove(item.productId, item.size, item.color)}>Remove</button>
          </li>
        ))}
      </ul>
      <div className="summary">
        <p>Subtotal <strong>{ksh(cart.subtotal)}</strong></p>
        <p className="muted">Shipping is confirmed at checkout. Orders of KSh20,000.00 and above ship free.</p>
        <Link className="btn" to="/checkout">Checkout</Link>
      </div>
    </div>
  );
}
