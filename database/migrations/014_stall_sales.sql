BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;
CREATE INDEX paid_by_time ON payments(coalesce(verified_at,created_at),order_id) WHERE status='paid';

-- Cashier UPI and gateway receipts both count as online. Use payment time, not pickup time.
CREATE FUNCTION ordering.stall_sales(stall uuid, first_day date)
RETURNS TABLE(day text, currency text, sales_count integer, cash_minor numeric,
              upi_minor numeric, gateway_minor numeric, online_minor numeric, total_minor numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
    SELECT to_char(coalesce(p.verified_at,p.created_at) AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD'),
           o.currency,count(*)::integer,
           coalesce(sum(p.amount_minor) FILTER(WHERE p.counter_method='cash'),0),
           coalesce(sum(p.amount_minor) FILTER(WHERE p.counter_method='upi'),0),
           coalesce(sum(p.amount_minor) FILTER(WHERE p.counter_method IS NULL),0),
           coalesce(sum(p.amount_minor) FILTER(WHERE p.counter_method IS DISTINCT FROM 'cash'),0),
           sum(p.amount_minor)
    FROM payments p JOIN stall_orders o ON o.id=p.order_id
    WHERE o.stall_id=stall AND o.stall_id IN (SELECT ordering.my_stalls())
      AND p.status='paid'
      AND coalesce(p.verified_at,p.created_at)>=first_day::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND coalesce(p.verified_at,p.created_at)<(first_day+interval '1 month') AT TIME ZONE 'Asia/Kolkata'
    GROUP BY 1,2 ORDER BY 1 DESC,2
$$;
REVOKE EXECUTE ON FUNCTION ordering.stall_sales(uuid,date) FROM PUBLIC;
COMMIT;
