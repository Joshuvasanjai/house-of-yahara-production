import { supabase } from '@/lib/supabase';
import type { Order, OrderItem, Product } from '@/types';

type CartLine = { product: Product; quantity: number };

export async function createOrder(params: {
  lines: CartLine[];
  shippingAddress: Record<string, string>;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  notes?: string;
}): Promise<{ order: Order | null; error: string | null }> {
  const { data, error } = await supabase.rpc('place_order', {
    p_lines: params.lines.map((line) => ({
      product_id: line.product.id,
      quantity: line.quantity,
    })),
    p_shipping_address: params.shippingAddress,
    p_customer_email: params.customerEmail,
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_notes: params.notes ?? null,
  });

  if (error) {
    return { order: null, error: error.message };
  }

  if (
    typeof data !== 'object' ||
    data === null ||
    Array.isArray(data) ||
    typeof data.id !== 'string' ||
    typeof data.order_number !== 'string'
  ) {
    return {
      order: null,
      error: 'The order was created, but its confirmation could not be loaded.',
    };
  }

  return { order: data as Order, error: null };
}

export async function fetchUserOrders(userId: string): Promise<Order[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as unknown as Order[];
}

export async function fetchAllOrders(): Promise<Order[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as unknown as Order[];
}

export async function updateOrderStatus(orderId: string, status: Order['status']): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ status })
    .eq('id', orderId);
  return { error: error?.message ?? null };
}

export type { OrderItem };
