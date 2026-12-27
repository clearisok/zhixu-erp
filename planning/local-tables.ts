export const allow = {
  sales_orders: ["id", "creation_source", "lifecycle_state"],
  sales_order_source_links: [
    "sales_order_id",
    "external_id",
    "sales_contract_no",
    "source_system",
    "source_entity_type",
  ],
  ainuoke_sales_order_contract_mirrors: [
    "sales_order_id",
    "source_id",
    "sales_contract_no",
    "inside_order_no",
    "contract_delivery_date",
    "style_no",
    "brand_name_snapshot",
    "quantity",
  ],
  ainuoke_sales_order_color_mirrors: [
    "sales_order_id",
    "color_name",
    "quantity",
    "delivery_date",
  ],
  ainuoke_catalog_entries: [
    "source_id",
    "sales_contract_no",
    "visible",
    "source_lifecycle_state",
  ],
  ainuoke_material_order_heads: ["sales_order_id", "last_error_code", "run_id"],
  production_calendars: ["enabled", "working_weekdays"],
} as const;
export type Table = keyof typeof allow;
export type DataRows = {
  [K in Table]: Array<Record<(typeof allow)[K][number], string | null>>;
};
