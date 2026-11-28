BEGIN;

REVOKE INSERT, UPDATE ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (full_name, phone) ON TABLE public.profiles TO authenticated;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;

REVOKE INSERT ON TABLE public.orders FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "orders_insert_own" ON public.orders;

CREATE OR REPLACE FUNCTION public.place_order(
  p_lines jsonb,
  p_shipping_address jsonb,
  p_customer_email text,
  p_customer_name text,
  p_customer_phone text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_requested_count bigint;
  v_matched_count bigint;
  v_subtotal numeric(10, 2);
  v_shipping_cost numeric(10, 2);
  v_order public.orders;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before placing an order.' USING ERRCODE = '28000';
  END IF;

  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'Order items must be provided as a list.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'An order must contain between 1 and 50 items.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    WHERE item.product_id IS NULL OR item.quantity IS NULL OR item.quantity NOT BETWEEN 1 AND 99
  ) OR EXISTS (
    SELECT item.product_id
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    GROUP BY item.product_id
    HAVING SUM(item.quantity) > 99
  ) THEN
    RAISE EXCEPTION 'Order quantities must be between 1 and 99 per product.' USING ERRCODE = '22023';
  END IF;

  IF p_shipping_address IS NULL OR jsonb_typeof(p_shipping_address) <> 'object' THEN
    RAISE EXCEPTION 'A shipping address is required.' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(BTRIM(p_shipping_address ->> 'address'), '') IS NULL
    OR NULLIF(BTRIM(p_shipping_address ->> 'city'), '') IS NULL
    OR NULLIF(BTRIM(p_shipping_address ->> 'state'), '') IS NULL
    OR NULLIF(BTRIM(p_shipping_address ->> 'pincode'), '') IS NULL
    OR NULLIF(BTRIM(p_customer_name), '') IS NULL
    OR POSITION('@' IN COALESCE(p_customer_email, '')) < 2
    OR NULLIF(BTRIM(p_customer_phone), '') IS NULL
  THEN
    RAISE EXCEPTION 'Complete and valid customer and shipping details are required.' USING ERRCODE = '22023';
  END IF;

  PERFORM product.id
  FROM public.products AS product
  JOIN (
    SELECT item.product_id
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    GROUP BY item.product_id
  ) AS requested ON requested.product_id = product.id
  WHERE product.hidden = false
  ORDER BY product.id
  FOR SHARE OF product;

  SELECT COUNT(*)
  INTO v_requested_count
  FROM (
    SELECT item.product_id
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    GROUP BY item.product_id
  ) AS requested;

  WITH requested AS (
    SELECT item.product_id, SUM(item.quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    GROUP BY item.product_id
  )
  SELECT COUNT(*), COALESCE(SUM(product.price * requested.quantity), 0)
  INTO v_matched_count, v_subtotal
  FROM requested
  JOIN public.products AS product
    ON product.id = requested.product_id
    AND product.hidden = false;

  IF v_matched_count <> v_requested_count THEN
    RAISE EXCEPTION 'One or more products are unavailable.' USING ERRCODE = '22023';
  END IF;

  v_shipping_cost := CASE WHEN v_subtotal >= 50000 THEN 0 ELSE 500 END;

  INSERT INTO public.orders (
    user_id,
    order_number,
    subtotal,
    shipping_cost,
    total,
    currency,
    shipping_address,
    customer_email,
    customer_name,
    customer_phone,
    notes
  )
  VALUES (
    v_user_id,
    'YH-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 12)),
    v_subtotal,
    v_shipping_cost,
    v_subtotal + v_shipping_cost,
    'INR',
    p_shipping_address,
    BTRIM(p_customer_email),
    BTRIM(p_customer_name),
    BTRIM(p_customer_phone),
    NULLIF(BTRIM(p_notes), '')
  )
  RETURNING * INTO v_order;

  INSERT INTO public.order_items (
    order_id,
    product_id,
    product_name,
    product_image,
    price,
    quantity
  )
  SELECT
    v_order.id,
    product.id,
    product.name,
    image.image_url,
    product.price,
    requested.quantity
  FROM (
    SELECT item.product_id, SUM(item.quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_lines) AS item(product_id uuid, quantity integer)
    GROUP BY item.product_id
  ) AS requested
  JOIN public.products AS product ON product.id = requested.product_id
  LEFT JOIN LATERAL (
    SELECT product_image.image_url
    FROM public.product_images AS product_image
    WHERE product_image.product_id = product.id
    ORDER BY product_image.sort_order
    LIMIT 1
  ) AS image ON true;

  DELETE FROM public.cart_items WHERE user_id = v_user_id;

  RETURN TO_JSONB(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.place_order(jsonb, jsonb, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(jsonb, jsonb, text, text, text, text) TO authenticated;

COMMIT;
