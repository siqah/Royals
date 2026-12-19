import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { CartProvider } from '../cart';
import type { Product } from '../types';

const product: Product = {
  id: 1,
  name: 'Nike Portal',
  slug: 'nike-portal',
  description: 'Layered street runner',
  priceKsh: 3200,
  unitsAvailable: 5,
  stockStatus: 'in_stock',
  genderCategory: 'men',
  rating: 4.6,
  soldCount: 8,
  videoPath: null,
  image: null,
  images: [],
  sizes: ['40'],
  colors: ['Black'],
  variants: [{ size: '40', color: 'Black', units: 5 }],
  category: { id: 1, name: 'Nike', slug: 'nike' },
  featured: true,
};

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }));
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Royals storefront', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo) => {
      const url = String(input);
      if (url.includes('/api/auth/refresh')) return json({ error: 'Authentication required' }, 401);
      if (url.includes('/api/auth/me')) {
        return json({
          user: { id: 2, name: 'Amina', email: 'amina@example.com', phone: null, address: null, role: 'customer', createdAt: '' },
        });
      }
      if (url.includes('/api/products/')) {
        return json({ product, related: [] });
      }
      if (url.includes('/api/home')) {
        return json({ featured: [product], newest: [], recommended: [], categories: [product.category], ads: [] });
      }
      if (url.includes('/api/config')) {
        return json({
          currency: 'KES',
          paystackPublicKey: null,
          mockPayments: true,
          freeShippingThreshold: 20000,
          shippingZones: [{ id: 'nairobi-e', name: 'Nairobi Zone E', areas: 'Kilimani', cost: 200 }],
        });
      }
      if (url.includes('/api/checkout/quote')) {
        return json({
          lines: [],
          subtotal: 3200,
          shippingCost: 200,
          total: 3400,
          zone: { id: 'nairobi-e', name: 'Nairobi Zone E', areas: 'Kilimani', cost: 200 },
        });
      }
      return json({});
    }));
  });

  it('shows featured sneakers and adds one to the cart', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Nike Portal' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose options' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add to cart' }));
    expect(screen.getByRole('link', { name: /Cart, 1 items/ })).toBeInTheDocument();
  });

  it('walks checkout from contact details to Nairobi shipping', async () => {
    localStorage.setItem('royals.cart', JSON.stringify([{
      productId: 1, slug: 'nike-portal', name: 'Nike Portal', image: null, priceKsh: 3200,
      size: '40', color: 'Black', quantity: 1, unitsAvailable: 5,
    }]));
    renderAt('/checkout');
    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Amina Kariuki' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'amina@example.com' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '0712345678' } });
    fireEvent.change(screen.getByLabelText('Delivery address'), { target: { value: 'Kilimani, Nairobi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to shipping' }));
    expect(await screen.findByText('Nairobi Zone E')).toBeInTheDocument();
    expect(screen.getByText('KSh3,400.00')).toBeInTheDocument();
  });

  it('blocks the admin dashboard for a customer', async () => {
    renderAt('/admin');
    expect(await screen.findByRole('alert')).toHaveTextContent('Admin access required');
  });
});
