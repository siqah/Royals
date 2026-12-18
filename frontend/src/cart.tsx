import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CartItem } from './types';

const KEY = 'royals.cart';

type CartContextValue = {
  items: CartItem[];
  count: number;
  subtotal: number;
  add: (item: CartItem) => void;
  update: (productId: number, size: string, color: string, quantity: number) => void;
  remove: (productId: number, size: string, color: string) => void;
  replace: (items: CartItem[]) => void;
  clear: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

function same(a: CartItem, b: Pick<CartItem, 'productId' | 'size' | 'color'>) {
  return a.productId === b.productId && a.size === b.size && a.color === b.color;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) as CartItem[] : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(items));
  }, [items]);

  const value = useMemo<CartContextValue>(() => ({
    items,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: items.reduce((sum, item) => sum + item.priceKsh * item.quantity, 0),
    add: (item) => {
      setItems((current) => {
        const existing = current.find((entry) => same(entry, item));
        if (!existing) return [...current, { ...item, quantity: Math.min(item.quantity, 20, item.unitsAvailable) }];
        return current.map((entry) => same(entry, item)
          ? { ...entry, quantity: Math.min(entry.quantity + item.quantity, 20, item.unitsAvailable), priceKsh: item.priceKsh, unitsAvailable: item.unitsAvailable }
          : entry);
      });
    },
    update: (productId, size, color, quantity) => {
      setItems((current) => current.flatMap((entry) => {
        if (!same(entry, { productId, size, color })) return [entry];
        if (quantity <= 0) return [];
        return [{ ...entry, quantity: Math.min(quantity, 20, entry.unitsAvailable) }];
      }));
    },
    remove: (productId, size, color) => {
      setItems((current) => current.filter((entry) => !same(entry, { productId, size, color })));
    },
    replace: (next) => setItems(next),
    clear: () => setItems([]),
  }), [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error('CartProvider is missing');
  return value;
}
