export type Category = { id: number; name: string; slug: string };

export type Product = {
  id: number;
  name: string;
  slug: string;
  description: string;
  priceKsh: number;
  unitsAvailable: number;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  genderCategory: string;
  rating: number | null;
  soldCount: number;
  videoPath: string | null;
  image: string | null;
  images: { path: string; isPrimary: boolean }[];
  sizes: string[];
  colors: string[];
  variants: { size: string; color: string; units: number }[];
  category: Category | null;
  featured: boolean;
};

export type User = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  role: 'customer' | 'admin' | 'cashier';
  createdAt: string;
};

export type CartItem = {
  productId: number;
  slug: string;
  name: string;
  image: string | null;
  priceKsh: number;
  size: string;
  color: string;
  quantity: number;
  unitsAvailable: number;
};

export type ShippingZone = { id: string; name: string; areas: string; cost: number };

export type Quote = {
  lines: {
    productId: number;
    productName: string;
    image: string | null;
    color: string;
    size: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  subtotal: number;
  shippingCost: number;
  total: number;
  zone: ShippingZone;
};

export type Order = {
  id: number;
  publicToken: string;
  userId?: number | null;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  shippingAddress?: string;
  shippingZone?: string;
  shippingCost?: number;
  subtotal?: number;
  total: number;
  paymentMethod: string;
  status: string;
  adminViewed?: boolean;
  createdAt?: string;
  items?: {
    productName: string;
    quantity: number;
    unitPrice: number;
    size?: string;
    color?: string;
    image?: string | null;
  }[];
  payments?: {
    id: number;
    provider: string;
    reference: string;
    amountKsh: number;
    status: string;
    channel: string | null;
    refundReference: string | null;
    createdAt: string;
  }[];
};

export type AdminUser = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: 'admin' | 'cashier' | 'customer';
  createdAt: string;
  updatedAt: string;
};

export type MediaItem = {
  id: number;
  kind: 'image' | 'video' | 'ad';
  originalName: string;
  path: string;
  isActive: boolean;
  createdAt: string;
};

export type ShopSettings = {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopKraPin: string;
  vatRegistered: boolean;
};
