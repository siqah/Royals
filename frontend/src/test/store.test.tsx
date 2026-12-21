import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { CartProvider } from '../cart';
import type { Product } from '../types';

const product: Product = {
  id: 1,
  name: 'Ivory Silk Midi Dress',
  slug: 'ivory-silk-midi-dress',
  description: 'A fluid silk midi dress',
  priceKsh: 8900,
  unitsAvailable: 5,
  stockStatus: 'in_stock',
  genderCategory: 'women',
  rating: 4.8,
  soldCount: 8,
  videoPath: null,
  image: null,
  images: [],
  sizes: ['M'],
  colors: ['Ivory'],
  variants: [{ size: 'M', color: 'Ivory', units: 5 }],
  category: { id: 1, name: 'Dresses', slug: 'dresses' },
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

describe('Grenel Boutique storefront', () => {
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
          subtotal: 8900,
          shippingCost: 200,
          total: 9100,
          zone: { id: 'nairobi-e', name: 'Nairobi Zone E', areas: 'Kilimani', cost: 200 },
        });
      }
      return json({});
    }));
  });

  it('shows featured clothes and adds one to the cart', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Ivory Silk Midi Dress' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Grenel Boutique home' }).querySelector('img')).toHaveAttribute('src', '/grenel-mark.png');
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose options' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add to cart' }));
    expect(screen.getByRole('link', { name: /Cart, 1 items/ })).toBeInTheDocument();
  });

  it('walks checkout from contact details to Nairobi shipping', async () => {
    localStorage.setItem('royals.cart', JSON.stringify([{
      productId: 1, slug: 'ivory-silk-midi-dress', name: 'Ivory Silk Midi Dress', image: null, priceKsh: 8900,
      size: 'M', color: 'Ivory', quantity: 1, unitsAvailable: 5,
    }]));
    renderAt('/checkout');
    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Amina Kariuki' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'amina@example.com' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '0712345678' } });
    fireEvent.change(screen.getByLabelText('Delivery address'), { target: { value: 'Kilimani, Nairobi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to shipping' }));
    expect(await screen.findByText('Nairobi Zone E')).toBeInTheDocument();
    expect(screen.getByText('KSh9,100.00')).toBeInTheDocument();
  });

  it('blocks the admin dashboard for a customer', async () => {
    renderAt('/admin');
    expect(await screen.findByRole('alert')).toHaveTextContent('Admin access required');
  });

  it('previews the store inside the admin shell without a footer', async () => {
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo) => {
      const url = String(input);
      if (url.includes('/api/auth/me')) {
        return json({
          user: { id: 1, name: 'Admin', email: 'admin@royals.test', phone: null, address: null, role: 'admin', createdAt: '' },
        });
      }
      if (url.includes('/api/admin/stats')) {
        return json({ products: 0, orders: 0, customers: 0, featured: 0, revenueKsh: 0, unreadMessages: 0 });
      }
      if (url.includes('/api/admin/orders')) {
        return json({ orders: [], total: 0 });
      }
      if (url.includes('/api/home')) {
        return json({ featured: [], newest: [], recommended: [], categories: [], ads: [] });
      }
      if (url.includes('/api/settings')) {
        return json({ shopName: 'Grenel Boutique', shopAddress: 'Nairobi', shopPhone: '', shopKraPin: '', vatRegistered: true });
      }
      return json({});
    }));
    const view = renderAt('/admin');
    const panel = within(view.container);
    expect(await panel.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Grenel Boutique admin' }).querySelector('img')).toHaveAttribute('src', '/grenel-mark.png');
    expect(panel.queryByRole('contentinfo')).not.toBeInTheDocument();

    const viewStore = panel.getAllByRole('link', { name: 'View store' })[0];
    expect(viewStore).toHaveAttribute('href', '/admin/view-store');
    fireEvent.click(viewStore);

    expect(await panel.findByRole('heading', { name: 'For The Elegant Woman' })).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Activity' })).toBeInTheDocument();
    expect(panel.queryByRole('contentinfo')).not.toBeInTheDocument();
  });
});
