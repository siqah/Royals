import { useEffect, useRef } from 'react';
import { Route, Routes } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { useCart } from './cart';
import type { CartItem } from './types';
import { Layout } from './components/Layout';
import { AccountPage, MessagesPage, WishlistPage } from './pages/AccountPage';
import {
  AdminActivity, AdminContacts, AdminCustomerDetail, AdminCustomers, AdminGate, AdminHome,
  AdminInbox, AdminMedia, AdminOrderDetail, AdminOrders, AdminProducts, AdminSettings, AdminStaff, ProductForm,
} from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { ForgotPage, ResetPage } from './pages/ResetPages';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { HomePage } from './pages/Home';
import { OrdersPage } from './pages/OrdersPage';
import { ProductPage } from './pages/ProductPage';
import { AboutPage, ContactPage, FaqPage, NotFoundPage, PrivacyPage, ReturnsPage, ServicesPage, ShippingPage, SizeChartPage } from './pages/StaticPages';
import { PosPage } from './pages/PosPage';
import { SuccessPage } from './pages/SuccessPage';

function CartSync() {
  const { user, ready } = useAuth();
  const cart = useCart();
  const synced = useRef(false);

  useEffect(() => {
    if (!ready || !user || synced.current) return;
    synced.current = true;
    const lines = cart.items.map((item) => ({
      productId: item.productId,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
    }));
    if (lines.length) {
      void api('/api/cart', { method: 'PUT', body: JSON.stringify({ items: lines }) }).catch(() => undefined);
      return;
    }
    void api<{ items: Array<CartItem & { id: number }> }>('/api/cart')
      .then((result) => {
        if (result.items?.length) cart.replace(result.items);
      })
      .catch(() => undefined);
  }, [ready, user]);

  return null;
}

export function App() {
  return (
    <Layout>
      <CartSync />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/product/:slug" element={<ProductPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/checkout/success/:token" element={<SuccessPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/reset" element={<ResetPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/wishlist" element={<WishlistPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/shipping" element={<ShippingPage />} />
        <Route path="/returns" element={<ReturnsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/size-chart" element={<SizeChartPage />} />
        <Route path="/pos" element={<PosPage />} />
        <Route path="/admin" element={<AdminGate><AdminHome /></AdminGate>} />
        <Route path="/admin/view-store" element={<AdminGate><HomePage /></AdminGate>} />
        <Route path="/admin/products" element={<AdminGate><AdminProducts /></AdminGate>} />
        <Route path="/admin/products/new" element={<AdminGate><ProductForm /></AdminGate>} />
        <Route path="/admin/products/:id" element={<AdminGate><ProductForm /></AdminGate>} />
        <Route path="/admin/orders" element={<AdminGate><AdminOrders /></AdminGate>} />
        <Route path="/admin/orders/:id" element={<AdminGate><AdminOrderDetail /></AdminGate>} />
        <Route path="/admin/customers" element={<AdminGate><AdminCustomers /></AdminGate>} />
        <Route path="/admin/customers/:id" element={<AdminGate><AdminCustomerDetail /></AdminGate>} />
        <Route path="/admin/media" element={<AdminGate><AdminMedia /></AdminGate>} />
        <Route path="/admin/messages" element={<AdminGate><AdminInbox /></AdminGate>} />
        <Route path="/admin/activity" element={<AdminGate><AdminActivity /></AdminGate>} />
        <Route path="/admin/contacts" element={<AdminGate><AdminContacts /></AdminGate>} />
        <Route path="/admin/staff" element={<AdminGate><AdminStaff /></AdminGate>} />
        <Route path="/admin/settings" element={<AdminGate><AdminSettings /></AdminGate>} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
