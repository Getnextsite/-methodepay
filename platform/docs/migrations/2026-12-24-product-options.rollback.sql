-- Undoes 2026-12-24-product-options.sql. Put the previous code back first.
-- Deletes every product option. Orders keep what was bought in their own record.
DROP TABLE "product_variants";
ALTER TABLE "products" DROP COLUMN "maxQuantity", DROP COLUMN "variantLabel";
