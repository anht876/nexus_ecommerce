#!/usr/bin/env node
/**
 * Seed 30 sản phẩm test cho Catalog Service.
 * Flow: login admin qua Identity → reconcile Catalog → nhập tồn Fulfillment → activate 30 sản phẩm.
 * Chạy 1 lần: node tools/seed-catalog-30-products.cjs
 * Chạy lại an toàn: sản phẩm, SKU và ảnh demo được resolve theo tên/URL.
 * Ảnh demo lấy từ Unsplash, mỗi sản phẩm dùng một URL ổn định.
 */
const path = require('node:path');
const { Pool } = require('pg');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const IDENTITY_URL = (
  process.env.IDENTITY_API_BASE_URL ||
  `http://localhost:${process.env.IDENTITY_PORT || 3101}/api/v1`
).replace(/\/$/, '');
const commercePort = Number(process.env.COMMERCE_PORT || 3102);
const catalogPort = Number(
  process.env.CATALOG_PORT || (commercePort === 3102 ? 3103 : 3102),
);
const CATALOG_URL = (
  process.env.CATALOG_API_BASE_URL || `http://localhost:${catalogPort}/api/v1`
).replace(/\/$/, '');
const FULFILLMENT_URL = (
  process.env.FULFILLMENT_API_BASE_URL ||
  `http://localhost:${process.env.FULFILLMENT_PORT || 3105}/api/v1`
).replace(/\/$/, '');
const configuredDefaultStock = Number(process.env.SEED_DEFAULT_STOCK || 10);
const DEFAULT_STOCK =
  Number.isInteger(configuredDefaultStock) && configuredDefaultStock > 0
    ? configuredDefaultStock
    : 10;
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@nexus.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';
const IMAGE_WIDTH = 1200;
const IMAGE_QUALITY = 85;
const CATALOG_DATABASE_URL = process.env.CATALOG_DATABASE_URL;

const CATEGORIES = {
  electronics: '11111111-1111-4111-8111-111111111111',
  smartphones: '11111111-1111-4111-8111-111111111112',
  laptops: '11111111-1111-4111-8111-111111111113',
  fashion: '11111111-1111-4111-8111-111111111114',
  home: '11111111-1111-4111-8111-111111111115',
};

const PRODUCTS = [
  {
    name: 'iPhone 15 Pro Max 512GB',
    brand: 'Apple',
    categoryId: CATEGORIES.smartphones,
    description: 'Titanium design, A17 Pro chip, Pro camera system.',
    skus: [
      {
        skuCode: 'SEED-IP15PM-512-NAT',
        price: 34990000,
        attributes: { color: 'Natural Titanium', storage: '512GB' },
      },
    ],
  },
  {
    name: 'iPhone 15 128GB',
    brand: 'Apple',
    categoryId: CATEGORIES.smartphones,
    description: 'Dynamic Island, 48MP main camera, USB-C.',
    skus: [
      {
        skuCode: 'SEED-IP15-128-BLU',
        price: 21990000,
        attributes: { color: 'Blue', storage: '128GB' },
      },
    ],
  },
  {
    name: 'Samsung Galaxy S24 Ultra 512GB',
    brand: 'Samsung',
    categoryId: CATEGORIES.smartphones,
    description: 'Galaxy AI, titanium frame, S Pen included.',
    skus: [
      {
        skuCode: 'SEED-S24U-512-BLK',
        price: 33990000,
        attributes: { color: 'Titanium Black', storage: '512GB' },
      },
    ],
  },
  {
    name: 'Samsung Galaxy S24 Plus',
    brand: 'Samsung',
    categoryId: CATEGORIES.smartphones,
    description: 'Bright AMOLED display and all-day battery.',
    skus: [
      {
        skuCode: 'SEED-S24P-256-VIO',
        price: 23990000,
        attributes: { color: 'Cobalt Violet', storage: '256GB' },
      },
    ],
  },
  {
    name: 'Xiaomi 14 Ultra',
    brand: 'Xiaomi',
    categoryId: CATEGORIES.smartphones,
    description: 'Leica optics and Snapdragon flagship performance.',
    skus: [
      {
        skuCode: 'SEED-XIAOMI14U-512-BLK',
        price: 24990000,
        attributes: { color: 'Black', storage: '512GB' },
      },
    ],
  },
  {
    name: 'Oppo Find X7 Ultra',
    brand: 'Oppo',
    categoryId: CATEGORIES.smartphones,
    description: 'Dual periscope camera system with Hasselblad tuning.',
    skus: [
      {
        skuCode: 'SEED-OPP-FX7U-256-BRN',
        price: 21990000,
        attributes: { color: 'Brown Leather', storage: '256GB' },
      },
    ],
  },
  {
    name: 'MacBook Air 15 M3',
    brand: 'Apple',
    categoryId: CATEGORIES.laptops,
    description: 'Thin, silent laptop with Apple M3 performance.',
    skus: [
      {
        skuCode: 'SEED-APPLE-MBA15-M3-16-512-MDN',
        price: 32990000,
        attributes: { color: 'Midnight', ram: '16GB', storage: '512GB SSD' },
      },
    ],
  },
  {
    name: 'Dell XPS 15 9530',
    brand: 'Dell',
    categoryId: CATEGORIES.laptops,
    description: 'Intel Core i7, RTX graphics, OLED display.',
    skus: [
      {
        skuCode: 'SEED-DELL-XPS15-9530',
        price: 42990000,
        attributes: { cpu: 'i7-13700H', gpu: 'RTX 4050' },
      },
    ],
  },
  {
    name: 'Lenovo ThinkPad X1 Carbon Gen 12',
    brand: 'Lenovo',
    categoryId: CATEGORIES.laptops,
    description: 'Business ultrabook with carbon fiber chassis.',
    skus: [
      {
        skuCode: 'SEED-LENOVO-X1C-G12',
        price: 39990000,
        attributes: { cpu: 'Core Ultra 7', ram: '32GB' },
      },
    ],
  },
  {
    name: 'Asus ROG Zephyrus G14',
    brand: 'Asus',
    categoryId: CATEGORIES.laptops,
    description: 'Compact gaming laptop with RTX graphics.',
    skus: [
      {
        skuCode: 'SEED-ASUS-ROG-G14',
        price: 45990000,
        attributes: { cpu: 'Ryzen 9', gpu: 'RTX 4070' },
      },
    ],
  },
  {
    name: 'HP Spectre x360 14',
    brand: 'HP',
    categoryId: CATEGORIES.laptops,
    description: 'Convertible OLED laptop with premium aluminum body.',
    skus: [
      {
        skuCode: 'SEED-HP-SPECTRE-X360',
        price: 36990000,
        attributes: { cpu: 'Core Ultra 7', storage: '1TB SSD' },
      },
    ],
  },
  {
    name: 'Acer Swift Edge 16',
    brand: 'Acer',
    categoryId: CATEGORIES.laptops,
    description: 'Lightweight 16-inch laptop with OLED display.',
    skus: [
      {
        skuCode: 'SEED-ACER-SWIFTEDGE16',
        price: 24990000,
        attributes: { cpu: 'Ryzen 7 7840U' },
      },
    ],
  },
  {
    name: 'Sony WH-1000XM5 Wireless Headphones',
    brand: 'Sony',
    categoryId: CATEGORIES.electronics,
    description: 'Industry-leading noise cancellation and 30-hour battery.',
    skus: [
      {
        skuCode: 'SEED-SONY-WH1000XM5-BLK',
        price: 7990000,
        attributes: { color: 'Black' },
      },
    ],
  },
  {
    name: 'Apple AirPods Pro 2 USB-C',
    brand: 'Apple',
    categoryId: CATEGORIES.electronics,
    description: 'Adaptive audio and USB-C MagSafe case.',
    skus: [
      {
        skuCode: 'SEED-APPLE-APP2-USBC',
        price: 6490000,
        attributes: { connector: 'USB-C' },
      },
    ],
  },
  {
    name: 'Sony Alpha A7 IV Camera',
    brand: 'Sony',
    categoryId: CATEGORIES.electronics,
    description: 'Full-frame 33MP mirrorless camera with 4K video.',
    skus: [
      {
        skuCode: 'SEED-SONY-A7IV-BODY',
        price: 62990000,
        attributes: { type: 'Body only' },
      },
    ],
  },
  {
    name: 'Logitech MX Master 3S',
    brand: 'Logitech',
    categoryId: CATEGORIES.electronics,
    description: 'Quiet ergonomic wireless mouse for workstations.',
    skus: [
      {
        skuCode: 'SEED-LOGI-MX3S-GRAPH',
        price: 1890000,
        attributes: { color: 'Graphite' },
      },
    ],
  },
  {
    name: 'Apple iPad Pro 12.9 M2',
    brand: 'Apple',
    categoryId: CATEGORIES.electronics,
    description: 'Liquid Retina XDR display with M2 chip.',
    skus: [
      {
        skuCode: 'SEED-IPADPRO129-M2-256',
        price: 27990000,
        attributes: { storage: '256GB', connectivity: 'Wi-Fi' },
      },
    ],
  },
  {
    name: 'Amazon Kindle Paperwhite 11',
    brand: 'Amazon',
    categoryId: CATEGORIES.electronics,
    description: 'Waterproof e-reader with warm light display.',
    skus: [
      {
        skuCode: 'SEED-KINDLE-PW11-16',
        price: 3990000,
        attributes: { storage: '16GB' },
      },
    ],
  },
  {
    name: 'Nike Air Max 90',
    brand: 'Nike',
    categoryId: CATEGORIES.fashion,
    description: 'Classic everyday sneaker with visible Air cushioning.',
    skus: [
      {
        skuCode: 'SEED-NIKE-AM90-WHT-42',
        price: 3290000,
        attributes: { color: 'White', size: '42' },
      },
    ],
  },
  {
    name: 'Adidas Ultraboost Light',
    brand: 'Adidas',
    categoryId: CATEGORIES.fashion,
    description: 'Responsive running shoe with lightweight cushioning.',
    skus: [
      {
        skuCode: 'SEED-ADIDAS-UBL-BLK-42',
        price: 3790000,
        attributes: { color: 'Black', size: '42' },
      },
    ],
  },
  {
    name: 'Uniqlo U Crew Neck T-Shirt',
    brand: 'Uniqlo',
    categoryId: CATEGORIES.fashion,
    description: 'Heavyweight cotton crew neck t-shirt.',
    skus: [
      {
        skuCode: 'SEED-UNIQLO-UTEE-WHT-M',
        price: 390000,
        attributes: { color: 'White', size: 'M' },
      },
    ],
  },
  {
    name: 'Zara Wool Blend Coat',
    brand: 'Zara',
    categoryId: CATEGORIES.fashion,
    description: 'Longline wool blend overcoat for cooler days.',
    skus: [
      {
        skuCode: 'SEED-ZARA-WOOLCOAT-CAM-M',
        price: 2990000,
        attributes: { color: 'Camel', size: 'M' },
      },
    ],
  },
  {
    name: 'H&M Slim Fit Jeans',
    brand: 'H&M',
    categoryId: CATEGORIES.fashion,
    description: 'Stretch denim jeans with a slim silhouette.',
    skus: [
      {
        skuCode: 'SEED-HM-JEANS-BLU-32',
        price: 799000,
        attributes: { color: 'Blue', size: '32' },
      },
    ],
  },
  {
    name: 'IKEA MALM Bed Frame Queen',
    brand: 'IKEA',
    categoryId: CATEGORIES.home,
    description: 'Queen-size bed frame with clean veneer finish.',
    skus: [
      {
        skuCode: 'SEED-IKEA-MALM-QUEEN',
        price: 6990000,
        attributes: { size: 'Queen', finish: 'White' },
      },
    ],
  },
  {
    name: 'Philips Hue Starter Kit',
    brand: 'Philips',
    categoryId: CATEGORIES.home,
    description: 'Three color bulbs with Hue Bridge.',
    skus: [
      {
        skuCode: 'SEED-PHILIPS-HUE-STARTER',
        price: 3490000,
        attributes: { bulbs: '3', hub: 'Included' },
      },
    ],
  },
  {
    name: 'Dyson V15 Detect Cordless Vacuum',
    brand: 'Dyson',
    categoryId: CATEGORIES.home,
    description: 'Laser dust detection with HEPA filtration.',
    skus: [
      {
        skuCode: 'SEED-DYSON-V15DETECT',
        price: 16990000,
        attributes: { type: 'Cordless' },
      },
    ],
  },
  {
    name: 'Nespresso Vertuo Next',
    brand: 'Nespresso',
    categoryId: CATEGORIES.home,
    description: 'Coffee machine with five cup sizes.',
    skus: [
      {
        skuCode: 'SEED-NESPRESSO-VERTUO-NEXT',
        price: 4990000,
        attributes: { color: 'Chrome' },
      },
    ],
  },
  {
    name: 'Le Creuset Dutch Oven 5.5QT',
    brand: 'Le Creuset',
    categoryId: CATEGORIES.home,
    description: 'Enameled cast iron Dutch oven.',
    skus: [
      {
        skuCode: 'SEED-LECREUSET-DO-55-RED',
        price: 8990000,
        attributes: { color: 'Cherry Red', size: '5.5 QT' },
      },
    ],
  },
  {
    name: 'Casper Original Mattress Queen',
    brand: 'Casper',
    categoryId: CATEGORIES.home,
    description: 'Zoned support hybrid foam mattress.',
    skus: [
      {
        skuCode: 'SEED-CASPER-ORIG-QUEEN',
        price: 14990000,
        attributes: { size: 'Queen' },
      },
    ],
  },
];

const UNSPLASH_IMAGE_IDS = [
  'photo-1510557880182-3d4d3cba35a5',
  'photo-1592750475338-74b7b21085ab',
  'photo-1565849904461-04a58ad377e0',
  'photo-1546435770-a3e426bf472b',
  'photo-1516035069371-29a1b244cc32',
  'photo-1526170375885-4d8ecf77b99f',
  'photo-1601784551446-20c9e07cdbdb',
  'photo-1505740420928-5e560c06d30e',
  'photo-1572119865084-43c285814d63',
  'photo-1521572163474-6864f9cf17ab',
  'photo-1542291026-7eec264c27ff',
  'photo-1552346154-21d32810aba3',
  'photo-1553062407-98eeb64c6a62',
  'photo-1524805444758-089113d48a6d',
  'photo-1574944985070-8f3ebc6b79d2',
  'photo-1507473885765-e6ed057f782c',
  'photo-1612196808214-b8e1d6145a8c',
  'photo-1587829741301-dc798b83add3',
  'photo-1600121848594-d8644e57abab',
  'photo-1556656793-08538906a9f8',
  'photo-1511707171634-5f897ff02aa9',
  'photo-1539185441755-769473a23570',
  'photo-1508057198894-247b23fe5ade',
  'photo-1461360228754-6e81c478b882',
  'photo-1549490349-8643362247b5',
  'photo-1523779917675-b6ed3a42a561',
  'photo-1512496015851-a90fb38ba796',
  'photo-1556228578-8c89e6adf883',
  'photo-1484101403633-562f891dc89a',
  'photo-1523275335684-37898b6baf30',
];
const DEMO_IMAGE_IDS = new Set([
  ...UNSPLASH_IMAGE_IDS,
  'photo-1695048133142-1a20484d2569',
  'photo-1517336714739-489689fd1ca8',
]);
const LEGACY_DEMO_PRODUCTS = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'iPhone 15 Pro Max 256GB',
  },
  {
    id: '22222222-2222-4222-8222-222222222223',
    name: 'Samsung Galaxy S24 Ultra',
  },
  {
    id: '22222222-2222-4222-8222-222222222224',
    name: 'MacBook Pro 14" M3 Pro',
  },
];

function imageUrl(index) {
  const imageId = UNSPLASH_IMAGE_IDS[index];
  if (!imageId)
    throw new Error(`Missing demo image manifest entry ${index + 1}.`);
  return `https://images.unsplash.com/${imageId}?auto=format&fit=crop&w=${IMAGE_WIDTH}&q=${IMAGE_QUALITY}`;
}

async function uploadDemoImage(product, index) {
  return { storageKey: null, url: imageUrl(index) };
}

async function apiCall(method, url, body, token) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, data: json?.data };
}

async function findExistingProduct(product, token) {
  const result = await apiCall(
    'GET',
    `${CATALOG_URL}/products?search=${encodeURIComponent(product.name)}&limit=100`,
    undefined,
    token,
  );
  const items = Array.isArray(result.data?.items) ? result.data.items : [];
  return items.find((item) => item.name === product.name) ?? null;
}

function findOrphanedDemoProducts() {
  return LEGACY_DEMO_PRODUCTS.filter(
    (product) =>
      !PRODUCTS.some((seedProduct) => seedProduct.name === product.name),
  );
}

async function releaseLegacyActiveReferences() {
  if (!CATALOG_DATABASE_URL) {
    throw new Error(
      'CATALOG_DATABASE_URL is required to release legacy demo references.',
    );
  }
  const pool = new Pool({ connectionString: CATALOG_DATABASE_URL, max: 1 });
  try {
    const ids = LEGACY_DEMO_PRODUCTS.map((product) => product.id);
    const result = await pool.query(
      `UPDATE catalog.product_active_references
       SET is_active = FALSE, released_at = NOW(), reason = $2, updated_at = NOW()
       WHERE product_id = ANY($1::uuid[]) AND is_active = TRUE
       RETURNING product_id, reference_type, reference_id`,
      [ids, 'Legacy demo cleanup approved by operator'],
    );
    for (const row of result.rows) {
      console.log(
        `      ✓ Đóng reference ${row.reference_type}/${row.reference_id} của sản phẩm legacy ${row.product_id}`,
      );
    }
  } finally {
    await pool.end();
  }
}

async function getProductDetail(productId, token) {
  const result = await apiCall(
    'GET',
    `${CATALOG_URL}/products/${productId}`,
    undefined,
    token,
  );
  if (result.status !== 200 || !result.data?.id) {
    throw new Error(`Product detail failed (HTTP ${result.status}).`);
  }
  return result.data;
}

async function resolveDefaultWarehouse(token) {
  const result = await apiCall(
    'GET',
    `${FULFILLMENT_URL}/inventory/warehouses`,
    undefined,
    token,
  );
  const warehouses = Array.isArray(result.data)
    ? result.data
    : Array.isArray(result.data?.items)
      ? result.data.items
      : [];
  const warehouse = warehouses.find(
    (item) => item.isDefault === true || item.is_default === true,
  );
  const warehouseId = warehouse?.warehouseId || warehouse?.id;
  if (!warehouseId) throw new Error('Default warehouse was not found.');
  return { warehouseId, code: warehouse.code };
}

async function ensureSkuInventory(skuId, warehouseId, token) {
  const balance = await apiCall(
    'GET',
    `${FULFILLMENT_URL}/inventory/balances?skuId=${encodeURIComponent(skuId)}&warehouseId=${encodeURIComponent(warehouseId)}`,
    undefined,
    token,
  );
  const row = Array.isArray(balance.data?.items) ? balance.data.items[0] : null;
  const available = Number(row?.availableQty || 0);
  const missing = Math.max(0, DEFAULT_STOCK - available);
  if (missing === 0) return false;
  const referenceId = `DEMO-CATALOG-STOCK-${skuId}`;
  const adjustment = await apiCall(
    'POST',
    `${FULFILLMENT_URL}/admin/inventory/adjustments`,
    {
      skuId,
      warehouseId,
      operation: 'INTAKE',
      quantity: missing,
      reason: 'Demo catalog seed inventory intake',
      referenceType: 'MANUAL',
      referenceId,
    },
    token,
  );
  if (adjustment.status !== 201 && adjustment.status !== 200) {
    throw new Error(`Inventory intake failed (HTTP ${adjustment.status}).`);
  }
  return true;
}

async function ensureProductImage(product, index, productId, token) {
  const image = await uploadDemoImage(product, index);
  const detail = await getProductDetail(productId, token);
  const images = Array.isArray(detail.images) ? detail.images : [];
  const existing = images.find((item) => item.url === image.url);
  const staleDemoImages = images.filter(
    (item) =>
      Array.from(DEMO_IMAGE_IDS).some((imageId) =>
        (item.url || '').includes(imageId),
      ) || /^demo\/products\/\d{2}\.svg$/.test(item.storage_key || ''),
  );
  for (const staleImage of staleDemoImages) {
    if (staleImage.url === image.url) continue;
    await apiCall(
      'DELETE',
      `${CATALOG_URL}/products/${productId}/images/${staleImage.id}`,
      undefined,
      token,
    );
  }
  if (existing) return;
  const hasUnrelatedPrimary = images.some(
    (item) =>
      item.is_primary === true &&
      !staleDemoImages.some((staleImage) => staleImage.id === item.id),
  );
  const imageResult = await apiCall(
    'POST',
    `${CATALOG_URL}/products/${productId}/images`,
    {
      url: image.url,
      isPrimary: !hasUnrelatedPrimary,
      altText: product.name,
    },
    token,
  );
  if (imageResult.status >= 300) {
    throw new Error(
      `Image attach failed (HTTP ${imageResult.status}) for ${product.name}.`,
    );
  }
}

async function main() {
  console.log(`Identity:    ${IDENTITY_URL}`);
  console.log(`Catalog:     ${CATALOG_URL}`);
  console.log(`Fulfillment: ${FULFILLMENT_URL}\n`);

  console.log('[1/4] Login admin...');
  const login = await apiCall('POST', `${IDENTITY_URL}/auth/login`, {
    username: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    deviceInfo: 'catalog-seed-30-products',
  });
  if (login.status !== 200 || !login.data?.accessToken) {
    throw new Error(`Login failed (HTTP ${login.status}).`);
  }
  const token = login.data.accessToken;
  console.log(`      ✓ ${ADMIN_EMAIL} đã đăng nhập\n`);

  const warehouse = await resolveDefaultWarehouse(token);
  console.log(
    `      ✓ Warehouse: ${warehouse.code} (${warehouse.warehouseId})\n`,
  );

  console.log(
    `[2/4] Tạo ${PRODUCTS.length} products qua POST /api/v1/products...`,
  );
  let created = 0;
  let reconciled = 0;
  let failed = 0;
  const productIds = [];
  for (let i = 0; i < PRODUCTS.length; i++) {
    const product = PRODUCTS[i];
    const result = await apiCall(
      'POST',
      `${CATALOG_URL}/products`,
      {
        name: product.name,
        description: product.description,
        categoryId: product.categoryId,
        brand: product.brand,
        skus: product.skus,
      },
      token,
    );
    const tag = String(i + 1).padStart(2, '0');
    let resolved = result.data;
    if (result.status === 201 || result.status === 200) created++;
    else if (result.status === 409) {
      resolved = await findExistingProduct(product, token);
      if (!resolved?.id) {
        failed++;
        console.error(
          `      [${tag}/30] ✗ ${product.name} → existing product could not be resolved`,
        );
        continue;
      }
      reconciled++;
    } else {
      failed++;
      console.error(
        `      [${tag}/30] ✗ ${product.name} → HTTP ${result.status}`,
      );
      continue;
    }
    productIds.push({ id: resolved.id, name: product.name });
    try {
      await ensureProductImage(product, i, resolved.id, token);
    } catch (error) {
      failed++;
      console.error(`      [${tag}/30] image failed: ${error.message}`);
    }
    console.log(`      [${tag}/30] ✓ ${product.name} → ${resolved.id}`);
  }

  console.log('\n[3/4] Đảm bảo tồn kho demo cho tất cả SKU...');
  let stocked = 0;
  for (let i = 0; i < productIds.length; i++) {
    const { id, name } = productIds[i];
    try {
      const detail = await getProductDetail(id, token);
      const skus = Array.isArray(detail.skus)
        ? detail.skus.filter((sku) => sku.is_active !== false)
        : [];
      if (skus.length === 0) throw new Error('Không tìm thấy SKU hoạt động');
      let productStocked = 0;
      for (const sku of skus) {
        if (!sku.id)
          throw new Error(`SKU ${sku.sku_code || 'unknown'} thiếu id`);
        if (await ensureSkuInventory(sku.id, warehouse.warehouseId, token))
          productStocked++;
      }
      stocked += productStocked;
      console.log(
        `      ✓ [${i + 1}/30] ${name} → ${skus.length} SKU sẵn sàng (${productStocked} SKU vừa nhập)`,
      );
    } catch (error) {
      failed++;
      console.error(
        `      ✗ [${i + 1}/30] ${name} → inventory: ${error.message}`,
      );
    }
  }

  console.log('\n[4/4] Activate products...');
  let activated = 0;
  for (const product of productIds) {
    const detail = await getProductDetail(product.id, token);
    if (detail.status === 'ACTIVE') {
      activated++;
      continue;
    }

    const result = await apiCall(
      'POST',
      `${CATALOG_URL}/products/${product.id}/status`,
      {
        newStatus: 'ACTIVE',
        reason: 'Demo catalog seed activation',
      },
      token,
    );
    if (result.status === 200 || result.status === 201) activated++;
    else {
      failed++;
      const code = result.data?.error?.code || result.json?.error?.code;
      console.error(
        `      ✗ ${product.name} → HTTP ${result.status}${code ? ` (${code})` : ''}`,
      );
    }
  }

  const orphanedDemoProducts = findOrphanedDemoProducts();
  await releaseLegacyActiveReferences();
  for (const orphaned of orphanedDemoProducts) {
    const result = await apiCall(
      'GET',
      `${CATALOG_URL}/products/${orphaned.id}`,
      undefined,
      token,
    );
    if (result.status === 404) continue;
    if (result.status !== 200 || result.data?.name !== orphaned.name) {
      failed++;
      console.error(
        `      ✗ Không xác minh được sản phẩm demo cũ ${orphaned.name} (${orphaned.id}) → HTTP ${result.status}`,
      );
      continue;
    }
    if (result.data.status === 'ARCHIVED') {
      console.log(`      ✓ ${orphaned.name} đã ARCHIVED, bỏ qua`);
      continue;
    }
    const archived = await apiCall(
      'POST',
      `${CATALOG_URL}/products/${orphaned.id}/status`,
      {
        newStatus: 'ARCHIVED',
        reason: 'Remove legacy demo product without image',
      },
      token,
    );
    if (archived.status !== 200 && archived.status !== 201) {
      failed++;
      console.error(
        `      ✗ Ẩn sản phẩm demo cũ ${orphaned.name} → HTTP ${archived.status}`,
      );
    }
  }

  console.log(`\n=== HOÀN TẤT ===`);
  console.log(`  Products tạo mới:  ${created}/30`);
  console.log(`  Products đã có:    ${reconciled}/30`);
  console.log(`  SKU vừa nhập kho:  ${stocked}`);
  console.log(`  Đã activate:       ${activated}/${productIds.length}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('\n[seed-catalog] LỖI:', error.message || error);
  process.exit(1);
});
