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
  customerName?: string;
  customerEmail?: string;
  shippingAddress?: string;
  shippingZone?: string;
  shippingCost?: number;
  subtotal?: number;
  total: number;
  paymentMethod: string;
  status: string;
  createdAt?: string;
  items?: {
    productName: string;
    quantity: number;
    unitPrice: number;
    size?: string;
    color?: string;
    image?: string | null;
  }[];
};
