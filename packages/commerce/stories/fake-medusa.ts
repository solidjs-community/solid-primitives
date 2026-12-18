/**
 * A fake Medusa v2 Store API for stories and docs examples.
 *
 * `makeFakeMedusaFetch()` returns a `fetch` that answers the Store API routes
 * the medusa adapter calls with dummy data after a short delay. Pass it as
 * `medusaAdapter({ baseUrl: FAKE_MEDUSA_URL, publishableKey: "pk_demo", fetch })`.
 *
 * Carts live in memory for the lifetime of the returned function (reload the
 * page to reset). Amounts are major units, like real Medusa v2. One customer is
 * seeded: `demo@example.com` / `password`.
 */

export const FAKE_MEDUSA_URL = "https://medusa.example";

export interface FakeMedusaOptions {
  /** Response delay in ms. Default 400. */
  latency?: number;
  /** Promotion codes that apply, mapped to a percent off. Default `{ WELCOME10: 10 }`. */
  promotions?: Record<string, number>;
}

const customer = {
  id: "cus_demo",
  email: "demo@example.com",
  first_name: "Demo",
  last_name: "Shopper",
};
const PASSWORD = "password";

const regions = [
  {
    id: "reg_us",
    name: "United States",
    currency_code: "usd",
    countries: [{ iso_2: "us", display_name: "United States" }],
  },
  {
    id: "reg_eu",
    name: "Europe",
    currency_code: "eur",
    countries: [
      { iso_2: "de", display_name: "Germany" },
      { iso_2: "fr", display_name: "France" },
    ],
  },
];

const collections = [
  { id: "pcol_tops", title: "Tops", handle: "tops" },
  { id: "pcol_bottoms", title: "Bottoms", handle: "bottoms" },
];

const categories = [
  { id: "pcat_shirts", name: "Shirts", handle: "shirts" },
  { id: "pcat_pants", name: "Pants", handle: "pants" },
  { id: "pcat_outer", name: "Outerwear", handle: "outerwear" },
];

/** Prices in cents per currency. */
type Seed = {
  handle: string;
  title: string;
  collection: string;
  category: string;
  price: { usd: number; eur: number };
  colors: string[];
  sizes: string[];
  /** `"Color/Size"` combos that are out of stock. */
  soldOut?: string[];
};

const seeds: Seed[] = [
  {
    handle: "classic-tee",
    title: "Classic Tee",
    collection: "pcol_tops",
    category: "pcat_shirts",
    price: { usd: 2500, eur: 2300 },
    colors: ["Black", "White"],
    sizes: ["S", "M", "L"],
    soldOut: ["White/S"],
  },
  {
    handle: "oxford-shirt",
    title: "Oxford Shirt",
    collection: "pcol_tops",
    category: "pcat_shirts",
    price: { usd: 6800, eur: 6400 },
    colors: ["Blue", "White"],
    sizes: ["M", "L"],
  },
  {
    handle: "chino-pants",
    title: "Chino Pants",
    collection: "pcol_bottoms",
    category: "pcat_pants",
    price: { usd: 7900, eur: 7400 },
    colors: ["Khaki", "Navy"],
    sizes: ["30", "32", "34"],
    soldOut: ["Navy/34"],
  },
  {
    handle: "rain-jacket",
    title: "Rain Jacket",
    collection: "pcol_tops",
    category: "pcat_outer",
    price: { usd: 14900, eur: 13900 },
    colors: ["Yellow"],
    sizes: ["M", "L"],
  },
  {
    handle: "wool-beanie",
    title: "Wool Beanie",
    collection: "pcol_tops",
    category: "pcat_outer",
    price: { usd: 1999, eur: 1899 },
    colors: ["Grey", "Black"],
    sizes: ["One Size"],
  },
  {
    handle: "denim-shorts",
    title: "Denim Shorts",
    collection: "pcol_bottoms",
    category: "pcat_pants",
    price: { usd: 4500, eur: 4200 },
    colors: ["Blue"],
    sizes: ["30", "32"],
    soldOut: ["Blue/30", "Blue/32"],
  },
];

const image = (handle: string, color: string) =>
  `https://placehold.co/600x600/png?text=${encodeURIComponent(`${handle} ${color}`)}`;

function buildProduct(seed: Seed, i: number) {
  const id = `prod_${seed.handle.replace(/-/g, "_")}`;
  const colorOpt = `opt_${id}_color`;
  const sizeOpt = `opt_${id}_size`;
  const variants = seed.colors.flatMap(color =>
    seed.sizes.map(size => ({
      id: `variant_${id}_${color}_${size}`.toLowerCase().replace(/\s+/g, "_"),
      title: `${color} / ${size}`,
      sku: `${seed.handle}-${color}-${size}`.toUpperCase().replace(/\s+/g, ""),
      manage_inventory: true,
      allow_backorder: false,
      inventory_quantity: seed.soldOut?.includes(`${color}/${size}`) ? 0 : 12,
      options: [
        { id: `optval_${colorOpt}_${color}`, value: color, option_id: colorOpt },
        { id: `optval_${sizeOpt}_${size}`, value: size, option_id: sizeOpt },
      ],
      thumbnail: image(seed.handle, color),
    })),
  );
  return {
    id,
    title: seed.title,
    handle: seed.handle,
    subtitle: null,
    // Medusa descriptions are plain text.
    description: `The ${seed.title.toLowerCase()}, demo product #${i + 1}.`,
    thumbnail: image(seed.handle, seed.colors[0]!),
    images: seed.colors.map((c, n) => ({
      id: `img_${id}_${n}`,
      url: image(seed.handle, c),
      rank: n,
    })),
    collection_id: seed.collection,
    collection: collections.find(c => c.id === seed.collection) ?? null,
    categories: categories.filter(c => c.id === seed.category),
    created_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
    options: [
      {
        id: colorOpt,
        title: "Color",
        values: seed.colors.map(v => ({ id: `optval_${colorOpt}_${v}`, value: v })),
      },
      {
        id: sizeOpt,
        title: "Size",
        values: seed.sizes.map(v => ({ id: `optval_${sizeOpt}_${v}`, value: v })),
      },
    ],
    variants,
    _seed: seed,
  };
}

const products = seeds.map(buildProduct);
type FakeProduct = (typeof products)[number];

const variantIndex = new Map(
  products.flatMap(p => p.variants.map(v => [v.id, { product: p, variant: v }] as const)),
);

/** Cents → major-unit number (what Medusa v2 returns). */
const major = (cents: number) => cents / 100;

const currencyOf = (regionId: string) =>
  (regions.find(r => r.id === regionId) ?? regions[0]!).currency_code as "usd" | "eur";

function priced(p: FakeProduct, regionId: string | null) {
  const { _seed, ...rest } = p;
  if (!regionId) return rest; // like Medusa: no calculated_price without a region
  const cur = currencyOf(regionId);
  const amount = major(_seed.price[cur]);
  return {
    ...rest,
    variants: rest.variants.map(v => ({
      ...v,
      calculated_price: {
        id: `price_${v.id}_${cur}`,
        calculated_amount: amount,
        original_amount: amount,
        currency_code: cur,
      },
    })),
  };
}

interface FakeLine {
  id: string;
  variant_id: string;
  quantity: number;
}
interface FakeCart {
  id: string;
  region_id: string;
  items: FakeLine[];
  promo_codes: string[];
  customer_id: string | null;
}

class HttpError extends Error {
  readonly status: number;
  readonly type: string;
  constructor(status: number, type: string, message: string) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

export function makeFakeMedusaFetch(options: FakeMedusaOptions = {}): typeof fetch {
  const latency = options.latency ?? 400;
  const promotions = options.promotions ?? { WELCOME10: 10 };
  const carts = new Map<string, FakeCart>();
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${(++seq).toString(36).padStart(6, "0")}`;

  const getCart = (id: string) => {
    const cart = carts.get(id);
    if (!cart) throw new HttpError(404, "not_found", `Cart id not found: ${id}`);
    return cart;
  };

  function serializeCart(cart: FakeCart) {
    const cur = currencyOf(cart.region_id);
    const region = regions.find(r => r.id === cart.region_id)!;
    let subtotalCents = 0;
    const items = cart.items.map(line => {
      const hit = variantIndex.get(line.variant_id)!;
      const unit = hit.product._seed.price[cur];
      const lineCents = unit * line.quantity;
      subtotalCents += lineCents;
      const titles = new Map(hit.product.options.map(o => [o.id, o.title]));
      return {
        id: line.id,
        title: hit.product.title,
        subtitle: hit.variant.title,
        product_title: hit.product.title,
        variant_title: hit.variant.title,
        thumbnail: hit.variant.thumbnail,
        quantity: line.quantity,
        variant_id: line.variant_id,
        product_id: hit.product.id,
        product_handle: hit.product.handle,
        variant_sku: hit.variant.sku,
        variant: {
          id: hit.variant.id,
          title: hit.variant.title,
          options: hit.variant.options.map(ov => ({
            ...ov,
            option: { id: ov.option_id, title: titles.get(ov.option_id)! },
          })),
        },
        is_tax_inclusive: false,
        unit_price: major(unit),
        subtotal: major(lineCents),
        total: major(lineCents),
      };
    });
    const percent = cart.promo_codes.reduce((sum, code) => sum + (promotions[code] ?? 0), 0);
    const discountCents = Math.round((subtotalCents * Math.min(percent, 100)) / 100);
    const totalCents = subtotalCents - discountCents;
    return {
      id: cart.id,
      region_id: cart.region_id,
      region: { id: region.id, name: region.name, currency_code: cur },
      currency_code: cur,
      completed_at: null,
      email: cart.customer_id ? customer.email : null,
      customer_id: cart.customer_id,
      items,
      promotions: cart.promo_codes.map(code => ({
        id: `promo_${code}`,
        code,
        is_automatic: false,
      })),
      item_subtotal: major(subtotalCents),
      subtotal: major(subtotalCents),
      discount_total: major(discountCents),
      shipping_total: 0,
      tax_total: 0,
      total: major(totalCents),
    };
  }

  function listProducts(q: URLSearchParams) {
    const regionId = q.get("region_id");
    let list = products.slice();
    const handle = q.get("handle");
    if (handle) list = list.filter(p => p.handle === handle);
    const term = q.get("q")?.toLowerCase();
    if (term) list = list.filter(p => p.title.toLowerCase().includes(term));
    const cols = [...q.getAll("collection_id"), ...q.getAll("collection_id[]")];
    if (cols.length) list = list.filter(p => cols.includes(p.collection_id));
    const cats = [...q.getAll("category_id"), ...q.getAll("category_id[]")];
    if (cats.length) list = list.filter(p => p.categories.some(c => cats.includes(c.id)));
    const ids = [...q.getAll("id"), ...q.getAll("id[]")];
    if (ids.length) list = list.filter(p => ids.includes(p.id));
    const order = q.get("order");
    if (order) {
      const desc = order.startsWith("-");
      const key = (desc ? order.slice(1) : order) as "title" | "created_at";
      list.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (desc ? -1 : 1));
    }
    const limit = Number(q.get("limit") ?? 50);
    const offset = Number(q.get("offset") ?? 0);
    return {
      products: list.slice(offset, offset + limit).map(p => priced(p, regionId)),
      count: list.length,
      offset,
      limit,
    };
  }

  /** `?handle=` / `?id=` filters on a list route. */
  const filterList = <T extends { id: string; handle: string }>(list: T[], q: URLSearchParams) => {
    const handles = [...q.getAll("handle"), ...q.getAll("handle[]")];
    const ids = [...q.getAll("id"), ...q.getAll("id[]")];
    return list.filter(
      x => (!handles.length || handles.includes(x.handle)) && (!ids.length || ids.includes(x.id)),
    );
  };
  const page = <T>(key: string, list: T[]) => ({
    [key]: list,
    count: list.length,
    offset: 0,
    limit: 100,
  });

  /** Customer behind a `Bearer` token, or a 401. */
  const tokens = new Set<string>();
  const authed = (auth: string | null) => {
    const token = auth?.replace(/^Bearer\s+/i, "");
    if (!token || !tokens.has(token)) throw new HttpError(401, "unauthorized", "Unauthorized");
    return customer;
  };

  function route(
    method: string,
    path: string,
    q: URLSearchParams,
    body: any,
    auth: string | null,
  ): unknown {
    const parts = path.replace(/^\/+|\/+$/g, "").split("/");

    if (method === "POST" && path === "/auth/customer/emailpass") {
      if (body?.email !== customer.email || body?.password !== PASSWORD)
        throw new HttpError(401, "unauthorized", "Invalid email or password");
      const token = `jwt_${nextId("tok")}`;
      tokens.add(token);
      return { token };
    }
    if (parts[0] !== "store") throw new HttpError(404, "not_found", `Unknown route ${path}`);
    const [, resource, id, sub, subId] = parts;

    if (method === "GET" && resource === "regions") return page("regions", regions);
    if (method === "GET" && resource === "collections")
      return page("collections", filterList(collections, q));
    if (method === "GET" && resource === "product-categories")
      return page("product_categories", filterList(categories, q));
    if (method === "GET" && resource === "customers" && id === "me")
      return { customer: authed(auth) };

    if (method === "GET" && resource === "products") {
      if (!id) return listProducts(q);
      const p = products.find(p => p.id === id);
      if (!p) throw new HttpError(404, "not_found", `Product with id: ${id} was not found`);
      return { product: priced(p, q.get("region_id")) };
    }

    if (resource === "carts") {
      if (method === "POST" && !id) {
        const cart: FakeCart = {
          id: nextId("cart"),
          region_id: body?.region_id ?? regions[0]!.id,
          items: [],
          promo_codes: [],
          customer_id: null,
        };
        for (const item of body?.items ?? []) addLine(cart, item.variant_id, item.quantity);
        carts.set(cart.id, cart);
        return { cart: serializeCart(cart) };
      }
      const cart = getCart(id!);
      if (method === "GET" && !sub) return { cart: serializeCart(cart) };
      if (method === "POST" && !sub) {
        if (body?.region_id) {
          if (!regions.some(r => r.id === body.region_id))
            throw new HttpError(400, "invalid_data", `Region ${body.region_id} not found`);
          cart.region_id = body.region_id;
        }
        return { cart: serializeCart(cart) };
      }
      if (sub === "line-items") {
        if (method === "POST" && !subId) {
          addLine(cart, body?.variant_id, body?.quantity ?? 1);
          return { cart: serializeCart(cart) };
        }
        const line = cart.items.find(l => l.id === subId);
        if (!line) throw new HttpError(404, "not_found", `Line item ${subId} not found`);
        if (method === "POST") {
          setQuantity(line, body?.quantity);
          return { cart: serializeCart(cart) };
        }
        if (method === "DELETE") {
          cart.items = cart.items.filter(l => l !== line);
          return { id: line.id, object: "line-item", deleted: true, parent: serializeCart(cart) };
        }
      }
      if (sub === "customer" && method === "POST") {
        cart.customer_id = authed(auth).id;
        return { cart: serializeCart(cart) };
      }
      if (sub === "promotions") {
        const codes: string[] = body?.promo_codes ?? [];
        if (method === "POST") {
          // Like Medusa: unknown codes are silently not applied.
          for (const code of codes)
            if (code in promotions && !cart.promo_codes.includes(code)) cart.promo_codes.push(code);
          return { cart: serializeCart(cart) };
        }
        if (method === "DELETE") {
          cart.promo_codes = cart.promo_codes.filter(c => !codes.includes(c));
          return { cart: serializeCart(cart) };
        }
      }
    }
    throw new HttpError(404, "not_found", `Unknown route ${method} ${path}`);
  }

  function addLine(cart: FakeCart, variantId: string, quantity: number) {
    const hit = variantIndex.get(variantId);
    if (!hit) throw new HttpError(400, "invalid_data", `Variant ${variantId} not found`);
    const existing = cart.items.find(l => l.variant_id === variantId);
    if (existing) setQuantity(existing, existing.quantity + quantity);
    else {
      const line = { id: nextId("cali"), variant_id: variantId, quantity: 0 };
      setQuantity(line, quantity);
      cart.items.push(line);
    }
  }

  function setQuantity(line: FakeLine, quantity: unknown) {
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1)
      throw new HttpError(400, "invalid_data", "quantity must be a positive integer");
    const stock = variantIndex.get(line.variant_id)!.variant.inventory_quantity;
    if (quantity > stock)
      throw new HttpError(400, "not_allowed", `Variant does not have the required inventory`);
    line.quantity = quantity;
  }

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const signal = init?.signal ?? undefined;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, latency);
      signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      });
    });

    const json = (status: number, data: unknown) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json" },
      });

    if (!request.headers.get("x-publishable-api-key"))
      return json(400, {
        type: "not_allowed",
        message: "Publishable API key required in the request header: x-publishable-api-key.",
      });

    try {
      const text = await request.text();
      const body = text ? JSON.parse(text) : undefined;
      return json(
        200,
        route(
          request.method,
          url.pathname,
          url.searchParams,
          body,
          request.headers.get("authorization"),
        ),
      );
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { type: e.type, message: e.message });
      return json(500, { type: "unknown_error", message: "An unknown error occurred." });
    }
  };
}
