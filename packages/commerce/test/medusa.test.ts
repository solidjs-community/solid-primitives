import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MEDUSA_CART_FIELDS,
  MEDUSA_PRODUCT_FIELDS,
  MEDUSA_TOKEN_KEY,
  medusaAdapter,
  type MedusaAdapterOptions,
} from "../src/adapters/medusa/index.ts";
import { publicCartId } from "../src/adapters/medusa/map.ts";
import type { OpContext, SessionStore } from "../src/adapter.ts";
import { isCommerceError } from "../src/errors.ts";
import { moneyProblems, runAdapterConformance } from "../src/testing/index.ts";
import type { CartRef } from "../src/types.ts";

/*
 * Medusa v2 Store API tests. Response bodies come from the recorded/hand-built
 * fixtures in test/fixtures/medusa (shapes from the official Store API
 * reference, v2.24.2). Two replay modes:
 *  - `staticReplay`: fixed responses keyed by "METHOD /path" (mapping tests);
 *  - `makeFakeMedusa`: a fixture-backed stateful fake (carts/auth need state for
 *    the conformance suite), matched by REST method + path.
 */

const FIXTURES = (import.meta as any).glob("./fixtures/medusa/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;
/** A fresh deep copy of a fixture (the fake server mutates nothing it does not own). */
const fx = (name: string): any => {
  const f = FIXTURES[`./fixtures/medusa/${name}.json`];
  if (f === undefined) throw new Error(`missing fixture ${name}`);
  return structuredClone(f);
};

const BASE = "https://medusa.test";
const KEY = "pk_01JC8XTESTPUBLISHABLEKEY";
const US = "reg_01JC8XN2D5ZK1Y8M3QH7P4T6NA";
const EU = "reg_01JC8XN2F0B3RW2V9K5E1M8QZD";
const TEE = "prod_01JC8XR0TSHIRT00000000000";
const S_BLACK = "variant_01JC8XR1TSHIRTSBLK000000001";
const M_BLACK = "variant_01JC8XR1TSHIRTMBLK000000002";
const SWEAT_S = "variant_01JC8XR2SWEATSHIRTS00000005";
const SHIRTS = "pcat_01JC8XP0A7M2Q4K9T1V5W3Y6ZB";
const SUMMER = "pcol_01JC8XQ3H2J4K6L8M0N2P4Q6RS";

interface Recorded {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: any;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const error = (name: string, message?: string) => {
  const e = fx("errors")[name];
  return json(message ? { ...e.body, message } : e.body, e.status);
};

function record(input: RequestInfo | URL, init?: RequestInit): Recorded {
  const url = new URL(String(input));
  return {
    method: init?.method ?? "GET",
    path: url.pathname,
    query: url.searchParams,
    headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}

/** Fixed responses keyed by `METHOD /path`. Unmatched requests fail the test. */
function staticReplay(routes: Record<string, () => Response>) {
  const requests: Recorded[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = record(input, init);
    requests.push(r);
    const handler = routes[`${r.method} ${r.path}`];
    if (!handler) throw new Error(`unexpected request ${r.method} ${r.path}`);
    return handler();
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface FakeItem {
  id: string;
  variant_id: string;
  quantity: number;
  metadata: Record<string, unknown> | null;
}
interface FakeCart {
  id: string;
  region_id: string;
  items: FakeItem[];
  promos: string[];
  customer_id: string | null;
  email: string | null;
}

/** Fixture-backed stateful Medusa Store API fake. */
function makeFakeMedusa(o: { promoMode?: "reject" | "ignore" } = {}) {
  const regions = fx("regions").regions as any[];
  const products = fx("products").products as any[];
  const prices = fx("prices");
  const promotions = fx("promotions").promotions as any[];
  const template = fx("cart").cart;
  const loginToken = fx("auth-token").token as string;
  const registerToken = fx("register-token").token as string;
  const customerFixture = fx("customer").customer;

  const carts = new Map<string, FakeCart>();
  const identities = new Map<string, { password: string; customerId?: string }>([
    ["jane@example.com", { password: "secret", customerId: customerFixture.id }],
    ["verify@example.com", { password: "secret" }],
    ["admin@example.com", { password: "secret" }],
  ]);
  const tokens = new Map<string, string>([[loginToken, "jane@example.com"]]);
  const customers = new Map<string, any>([[customerFixture.id, customerFixture]]);
  let seq = 0;
  const requests: Recorded[] = [];

  const variants = new Map<string, { product: any; variant: any }>();
  for (const p of products)
    for (const v of p.variants) variants.set(v.id, { product: p, variant: v });
  const regionOf = (id: string) => regions.find(r => r.id === id)!;

  const priceFor = (variantId: string, currency: string) => prices[variantId]?.[currency];

  const renderProduct = (p: any, regionId: string | null, fields: string) => {
    const region = regionId ? regionOf(regionId) : undefined;
    return {
      ...p,
      variants: p.variants.map((v: any) => {
        const out = { ...v };
        if (!fields.includes("+variants.inventory_quantity")) delete out.inventory_quantity;
        if (!region || !fields.includes("*variants.calculated_price")) delete out.calculated_price;
        else {
          const pr = priceFor(v.id, region.currency_code);
          out.calculated_price = {
            ...v.calculated_price,
            calculated_amount: pr.calculated,
            original_amount: pr.original,
            currency_code: region.currency_code,
          };
        }
        return out;
      }),
    };
  };

  const renderCart = (c: FakeCart) => {
    const region = regionOf(c.region_id);
    const cur = region.currency_code;
    const discountRate = c.promos.includes("SUMMER10") ? 0.1 : 0;
    const items = c.items.map(i => {
      const { product, variant } = variants.get(i.variant_id)!;
      const pr = priceFor(i.variant_id, cur);
      const subtotal = round2(pr.calculated * i.quantity);
      const discount = round2(subtotal * discountRate);
      return {
        ...template.items[0],
        id: i.id,
        cart_id: c.id,
        title: variant.title,
        subtitle: product.title,
        thumbnail: product.thumbnail,
        quantity: i.quantity,
        variant_id: variant.id,
        product_id: product.id,
        product_title: product.title,
        product_handle: product.handle,
        variant_sku: variant.sku,
        variant_title: variant.title,
        unit_price: pr.calculated,
        compare_at_unit_price: pr.original > pr.calculated ? pr.original : null,
        metadata: i.metadata,
        adjustments: discount
          ? [{ id: `caliadj_${i.id}`, code: "SUMMER10", amount: discount }]
          : [],
        subtotal,
        item_subtotal: subtotal,
        discount_total: discount,
        total: round2(subtotal - discount),
        item_total: round2(subtotal - discount),
        product: { id: product.id, handle: product.handle, title: product.title },
        variant: {
          id: variant.id,
          title: variant.title,
          sku: variant.sku,
          manage_inventory: variant.manage_inventory,
          allow_backorder: variant.allow_backorder,
          product_id: product.id,
        },
      };
    });
    const sub = round2(items.reduce((n, i) => n + i.subtotal, 0));
    const disc = round2(items.reduce((n, i) => n + i.discount_total, 0));
    return {
      ...template,
      id: c.id,
      currency_code: cur,
      region_id: region.id,
      region: {
        id: region.id,
        name: region.name,
        currency_code: cur,
        automatic_taxes: true,
        countries: region.countries,
      },
      email: c.email,
      customer_id: c.customer_id,
      customer: c.customer_id ? { id: c.customer_id, email: c.email, groups: [] } : null,
      items,
      promotions: [
        ...c.promos.map(code => promotions.find(p => p.code === code)),
        promotions.find(p => p.is_automatic),
      ],
      item_subtotal: sub,
      subtotal: sub,
      item_total: round2(sub - disc),
      discount_total: disc,
      tax_total: 0,
      shipping_total: 0,
      total: round2(sub - disc),
    };
  };

  const stockError = (variantId: string, qty: number) => {
    const v = variants.get(variantId)?.variant;
    if (!v) return json({ type: "invalid_data", message: `Variant ${variantId} not found` }, 400);
    if (v.manage_inventory && !v.allow_backorder && qty > v.inventory_quantity)
      return error(
        "insufficient_inventory",
        `Variant ${variantId} does not have the required inventory`,
      );
    return undefined;
  };

  const addItem = (c: FakeCart, body: any): Response | undefined => {
    const metadata = body.metadata ?? null;
    const same = c.items.find(
      i =>
        i.variant_id === body.variant_id && JSON.stringify(i.metadata) === JSON.stringify(metadata),
    );
    const err = stockError(body.variant_id, (same?.quantity ?? 0) + body.quantity);
    if (err) return err;
    if (same) same.quantity += body.quantity;
    else
      c.items.push({
        id: `cali_fake${++seq}`,
        variant_id: body.variant_id,
        quantity: body.quantity,
        metadata,
      });
    return undefined;
  };

  const bearer = (r: Recorded) => r.headers.authorization?.replace(/^Bearer /, "");

  const handle = (r: Recorded): Response => {
    if (r.headers["x-publishable-api-key"] !== KEY && r.path.startsWith("/store"))
      return json({ type: "not_allowed", message: "Publishable API key required" }, 400);
    const { method, path, query, body } = r;
    let m: RegExpMatchArray | null;

    if (method === "GET" && path === "/store/regions") return json(fx("regions"));
    if (method === "GET" && path === "/store/product-categories") {
      const all = fx("product-categories");
      const h = query.get("handle");
      const list = h
        ? all.product_categories.filter((c: any) => c.handle === h)
        : all.product_categories;
      return json({ ...all, product_categories: list, count: list.length });
    }
    if (method === "GET" && path === "/store/collections") {
      const all = fx("collections");
      const h = query.get("handle");
      const list = h ? all.collections.filter((c: any) => c.handle === h) : all.collections;
      return json({ ...all, collections: list, count: list.length });
    }
    if (method === "GET" && path === "/store/products") {
      let list = products.slice();
      const handleQ = query.get("handle");
      if (handleQ) list = list.filter(p => p.handle === handleQ);
      const cols = query.getAll("collection_id[]");
      if (cols.length) list = list.filter(p => cols.includes(p.collection_id));
      const cats = query.getAll("category_id[]");
      if (cats.length) list = list.filter(p => p.categories.some((c: any) => cats.includes(c.id)));
      const term = query.get("q");
      if (term) list = list.filter(p => p.title.toLowerCase().includes(term.toLowerCase()));
      const order = query.get("order");
      if (order) {
        const desc = order.startsWith("-");
        const key = order.replace(/^-/, "");
        if (!["created_at", "title"].includes(key))
          return json({ type: "invalid_data", message: `Order field ${key} is not valid` }, 400);
        list.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (desc ? -1 : 1));
      }
      const offset = Number(query.get("offset") ?? 0);
      const limit = Number(query.get("limit") ?? 50);
      const page = list.slice(offset, offset + limit);
      const fields = query.get("fields") ?? "";
      return json({
        products: page.map(p => renderProduct(p, query.get("region_id"), fields)),
        count: list.length,
        offset,
        limit,
      });
    }
    if (method === "GET" && (m = path.match(/^\/store\/products\/([^/]+)$/))) {
      const p = products.find(p => p.id === decodeURIComponent(m![1]!));
      if (!p) return error("product_not_found");
      return json({ product: renderProduct(p, query.get("region_id"), query.get("fields") ?? "") });
    }

    // ---- carts ----
    if (method === "POST" && path === "/store/carts") {
      const c: FakeCart = {
        id: `cart_fake${++seq}`,
        region_id: body.region_id ?? US,
        items: [],
        promos: [],
        customer_id: null,
        email: null,
      };
      for (const item of body.items ?? []) {
        const err = addItem(c, item);
        if (err) return err;
      }
      carts.set(c.id, c);
      return json({ cart: renderCart(c) });
    }
    if ((m = path.match(/^\/store\/carts\/([^/]+)(\/.*)?$/))) {
      const c = carts.get(decodeURIComponent(m[1]!));
      if (!c) return error("cart_not_found", `Cart id not found: ${m[1]}`);
      const sub = m[2] ?? "";
      if (sub === "" && method === "GET") return json({ cart: renderCart(c) });
      if (sub === "" && method === "POST") {
        if (body.region_id) c.region_id = body.region_id;
        return json({ cart: renderCart(c) });
      }
      if (sub === "/line-items" && method === "POST") {
        const err = addItem(c, body);
        return err ?? json({ cart: renderCart(c) });
      }
      const lm = sub.match(/^\/line-items\/([^/]+)$/);
      if (lm) {
        const item = c.items.find(i => i.id === decodeURIComponent(lm[1]!));
        if (!item) return json({ type: "not_found", message: `Line item ${lm[1]} not found` }, 404);
        if (method === "DELETE") {
          c.items = c.items.filter(i => i !== item);
          return json({ id: item.id, object: "line-item", deleted: true, parent: renderCart(c) });
        }
        const err = stockError(item.variant_id, body.quantity);
        if (err) return err;
        item.quantity = body.quantity;
        if (body.metadata) item.metadata = body.metadata;
        return json({ cart: renderCart(c) });
      }
      if (sub === "/promotions") {
        const codes: string[] = body.promo_codes;
        if (method === "POST") {
          for (const code of codes) {
            const promo = promotions.find(
              p => !p.is_automatic && p.code.toLowerCase() === code.toLowerCase(),
            );
            if (promo) {
              if (!c.promos.includes(promo.code)) c.promos.push(promo.code);
            } else if (o.promoMode !== "ignore")
              return error("promotion_invalid", `The promotion code ${code} is invalid`);
          }
        } else
          c.promos = c.promos.filter(p => !codes.some(x => x.toLowerCase() === p.toLowerCase()));
        return json({ cart: renderCart(c) });
      }
      if (sub === "/customer" && method === "POST") {
        const email = tokens.get(bearer(r) ?? "");
        const id = email && identities.get(email)?.customerId;
        if (!id) return error("unauthorized");
        c.customer_id = id;
        c.email = email;
        return json({ cart: renderCart(c) });
      }
    }

    // ---- auth / customers ----
    if (method === "POST" && path === "/auth/customer/emailpass") {
      const id = identities.get(body.email);
      if (!id || id.password !== body.password) return error("invalid_credentials");
      if (body.email === "verify@example.com") return json({ verification_required: true });
      const token = body.email === "jane@example.com" ? loginToken : `tok_${body.email}_${++seq}`;
      tokens.set(token, body.email);
      return json({ token });
    }
    if (method === "POST" && path === "/auth/customer/emailpass/register") {
      if (identities.has(body.email)) return error("identity_exists");
      identities.set(body.email, { password: body.password });
      const token = `${registerToken}.${++seq}`;
      tokens.set(token, body.email);
      return json({ token });
    }
    if (method === "POST" && path === "/store/customers") {
      const email = tokens.get(bearer(r) ?? "");
      if (!email || email !== body.email) return error("unauthorized");
      const id = `cus_fake${++seq}`;
      identities.get(email)!.customerId = id;
      const customer = {
        ...customerFixture,
        id,
        email,
        first_name: body.first_name ?? null,
        last_name: body.last_name ?? null,
      };
      customers.set(id, customer);
      return json({ customer });
    }
    if (method === "GET" && path === "/store/customers/me") {
      const email = tokens.get(bearer(r) ?? "");
      const id = email && identities.get(email)?.customerId;
      if (!id) return error("unauthorized");
      return json({ customer: customers.get(id) });
    }
    return json({ type: "not_found", message: `No route ${method} ${path}` }, 404);
  };

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = record(input, init);
    requests.push(r);
    return handle(r);
  }) as typeof globalThis.fetch;
  return { fetch, requests, carts };
}

const memorySession = (): SessionStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    get: k => map.get(k),
    set: (k, v) => void (v === undefined ? map.delete(k) : map.set(k, v)),
  };
};

const make = (
  fake: { fetch: typeof globalThis.fetch },
  extra: Partial<MedusaAdapterOptions> = {},
) => medusaAdapter({ baseUrl: `${BASE}/`, publishableKey: KEY, fetch: fake.fetch, ...extra });

const usCtx = (session?: SessionStore): OpContext => ({ market: { country: "US" }, session });

// ---------------------------------------------------------------------------
// Conformance
// ---------------------------------------------------------------------------

for (const promoMode of ["reject", "ignore"] as const)
  runAdapterConformance(
    `medusa (fixture replay, promotions ${promoMode} unknown codes)`,
    () => make(makeFakeMedusa({ promoMode })),
    {
      market: { country: "US" },
      merchandiseIds: [S_BLACK, SWEAT_S],
      product: { slug: "t-shirt", id: TEE },
      discountCodes: { valid: "SUMMER10", invalid: "EXPIRED" },
      collection: "summer",
      pageSize: 1,
    },
    { describe, it, expect },
  );

// ---------------------------------------------------------------------------
// Request shapes
// ---------------------------------------------------------------------------

describe("medusa request shapes", () => {
  it("sends the publishable key on every Store request and no bearer when logged out", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const ctx = usCtx(memorySession());
    const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
    await a.cart.get(res.ref, ctx);
    await a.product.get({ slug: "t-shirt" }, ctx);
    await a.catalog.query({}, ctx);
    expect(fake.requests.length).toBeGreaterThan(3);
    for (const r of fake.requests) {
      expect(r.headers["x-publishable-api-key"]).toBe(KEY);
      expect(r.headers.authorization).toBeUndefined();
      expect(`${BASE}${r.path}`.startsWith(`${BASE}/store/`)).toBe(true);
    }
  });

  it("creates carts with region_id + items and always sends the cart fields param", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const ctx = usCtx();
    const res = await a.cart.create!(
      [{ merchandiseId: S_BLACK, quantity: 2, attributes: { gift: "yes" } }],
      ctx,
    );
    await a.cart.addLines(res.ref!, [{ merchandiseId: SWEAT_S, quantity: 1 }], ctx);
    const createReq = fake.requests.find(r => r.method === "POST" && r.path === "/store/carts")!;
    expect(createReq.body).toEqual({
      region_id: US,
      items: [{ variant_id: S_BLACK, quantity: 2, metadata: { gift: "yes" } }],
    });
    const cartReqs = fake.requests.filter(r => r.path.startsWith("/store/carts"));
    expect(cartReqs.length).toBe(2);
    for (const r of cartReqs) expect(r.query.get("fields")).toBe(MEDUSA_CART_FIELDS);
    const add = cartReqs[1]!;
    expect(add.path).toBe(`/store/carts/${res.ref!.data}/line-items`);
    expect(add.body).toEqual({ variant_id: SWEAT_S, quantity: 1 });
  });

  it("product reads send fields + the market's region_id; regions are fetched once", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    await a.product.get({ slug: "t-shirt" }, usCtx());
    await a.product.get({ id: TEE }, usCtx());
    await a.product.get({ slug: "t-shirt" }, { market: { country: "DE" } });
    const productReqs = fake.requests.filter(r => r.path.startsWith("/store/products"));
    expect(productReqs.map(r => [r.path, r.query.get("region_id"), r.query.get("handle")])).toEqual(
      [
        ["/store/products", US, "t-shirt"],
        [`/store/products/${TEE}`, US, null],
        ["/store/products", EU, "t-shirt"],
      ],
    );
    for (const r of productReqs) expect(r.query.get("fields")).toBe(MEDUSA_PRODUCT_FIELDS);
    expect(fake.requests.filter(r => r.path === "/store/regions").length).toBe(1);
  });

  it("market.channel is used as the region id without a regions lookup", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    await a.product.get({ slug: "t-shirt" }, { market: { channel: EU } });
    expect(fake.requests.map(r => r.path)).toEqual(["/store/products"]);
    expect(fake.requests[0]!.query.get("region_id")).toBe(EU);
  });

  it("custom regionForMarket receives the region list", async () => {
    const fake = makeFakeMedusa();
    const pick = vi.fn((_m, regions: readonly { id: string }[]) => regions[1]!.id);
    const a = make(fake, { regionForMarket: pick });
    await a.product.get({ slug: "t-shirt" }, usCtx());
    expect(pick).toHaveBeenCalledOnce();
    expect(fake.requests.at(-1)!.query.get("region_id")).toBe(EU);
  });

  it("catalog: limit/offset cursor, order, q, and bracketed category/collection ids", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const page = await a.catalog.query(
      { term: "medusa", sort: "title-desc", filters: [`category:${SHIRTS}`], first: 1 },
      usCtx(),
    );
    const r = fake.requests.at(-1)!;
    expect(r.path).toBe("/store/products");
    expect(r.query.get("limit")).toBe("1");
    expect(r.query.get("offset")).toBe("0");
    expect(r.query.get("order")).toBe("-title");
    expect(r.query.get("q")).toBe("medusa");
    expect(r.query.getAll("category_id[]")).toEqual([SHIRTS]);
    expect(page.items.map(i => i.slug)).toEqual(["t-shirt"]);
    expect(page.pageInfo).toEqual({ total: 2, page: 1, next: "o:1" });
    const next = await a.catalog.query(
      {
        term: "medusa",
        sort: "title-desc",
        filters: [`category:${SHIRTS}`],
        first: 1,
        cursor: page.pageInfo.next,
      },
      usCtx(),
    );
    expect(fake.requests.at(-1)!.query.get("offset")).toBe("1");
    expect(next.items.map(i => i.slug)).toEqual(["sweatshirt"]);
    expect(next.pageInfo).toEqual({ total: 2, page: 2, prev: "o:0", end: "exhausted" });
  });

  it("catalog: a collection handle resolves to collection_id (cached); unknown handles are empty", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const page = await a.catalog.query({ collection: "summer" }, usCtx());
    await a.catalog.query({ collection: "summer", first: 1 }, usCtx());
    expect(fake.requests.filter(r => r.path === "/store/collections").length).toBe(1);
    expect(fake.requests.at(-1)!.query.getAll("collection_id[]")).toEqual([SUMMER]);
    expect(page.items.map(i => i.slug).sort()).toEqual(["shorts", "t-shirt"]);
    const cat = await a.catalog.query({ collection: "shirts" }, usCtx());
    expect(fake.requests.at(-1)!.query.getAll("category_id[]")).toEqual([SHIRTS]);
    expect(cat.items.length).toBe(2);
    const none = await a.catalog.query({ collection: "nope" }, usCtx());
    expect(none).toEqual({ items: [], facets: [], pageInfo: { total: 0, end: "exhausted" } });
  });

  it("catalog: unknown sorts, filter tokens and cursors are invalid-input", async () => {
    const a = make(makeFakeMedusa());
    for (const q of [{ sort: "price-asc" }, { filters: ["color:red"] }, { cursor: "abc" }]) {
      const err = await a.catalog.query(q, usCtx()).catch(e => e);
      expect(isCommerceError(err, "invalid-input")).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Mappings (static replay of recorded responses)
// ---------------------------------------------------------------------------

describe("medusa mappings", () => {
  const cartFixture = fx("cart");
  const ref: CartRef = { adapter: "medusa", v: 1, data: cartFixture.cart.id };

  it("maps a recorded cart: major-unit numbers -> decimal strings, item_subtotal, promotions", async () => {
    const replay = staticReplay({ [`GET /store/carts/${ref.data}`]: () => json(cartFixture) });
    const res = await make(replay).cart.get(ref, usCtx());
    const cart = res.cart!;
    expect(res.ref).toEqual(ref);
    expect(cart.publicId).toBe(publicCartId(ref.data));
    expect(cart.publicId.includes(ref.data)).toBe(false);
    expect(JSON.stringify(cart).includes(ref.data)).toBe(false);
    expect(cart.currencyCode).toBe("USD");
    expect(cart.totalQuantity).toBe(2);
    expect(cart.totals).toEqual({
      estimated: true,
      merchandiseSubtotal: { amount: "30", currencyCode: "USD" },
      discount: { amount: "3", currencyCode: "USD" },
      shipping: { amount: "0", currencyCode: "USD" },
      tax: { amount: "0", currencyCode: "USD" },
      total: { amount: "27", currencyCode: "USD" },
      taxIncluded: false,
    });
    // Automatic promotions are not shopper codes.
    expect(cart.discountCodes).toEqual([{ code: "SUMMER10", applicable: true }]);
    expect(cart.buyer).toEqual({ email: "jane@example.com", loggedIn: false });
    const line = cart.lines[0]!;
    expect(line).toMatchObject({
      id: "cali_01JC8XV1LINE00000000000001",
      merchandiseId: S_BLACK,
      productId: TEE,
      title: "Medusa T-Shirt",
      variantTitle: "S / Black",
      quantity: 2,
      // Non-string metadata values are not attributes.
      attributes: { gift_note: "Happy birthday" },
      cost: {
        unit: { amount: "15", currencyCode: "USD" },
        compareAtUnit: { amount: "20", currencyCode: "USD" },
        subtotal: { amount: "30", currencyCode: "USD" },
        total: { amount: "27", currencyCode: "USD" },
      },
    });
    expect(line.raw).toBeUndefined();
    expect(moneyProblems(cart)).toEqual([]);
  });

  it("includeRaw attaches engine payloads with cart id scrubbed", async () => {
    const replay = staticReplay({ [`GET /store/carts/${ref.data}`]: () => json(cartFixture) });
    const res = await make(replay, { includeRaw: true }).cart.get(ref, usCtx());
    expect((res.cart!.raw as any).id).toBe(res.cart!.publicId);
    expect((res.cart!.raw as any).id).not.toBe(ref.data);
    expect((res.cart!.lines[0]!.raw as any).id).toBe("cali_01JC8XV1LINE00000000000001");
  });

  it("a completed or unknown cart reads as null", async () => {
    const completed = { cart: { ...cartFixture.cart, completed_at: "2025-01-15T00:00:00.000Z" } };
    const replay = staticReplay({
      [`GET /store/carts/${ref.data}`]: () => json(completed),
      "GET /store/carts/cart_missing": () => error("cart_not_found"),
    });
    const a = make(replay);
    expect(await a.cart.get(ref, usCtx())).toEqual({ cart: null, ref: null, warnings: [] });
    expect(await a.cart.get({ ...ref, data: "cart_missing" }, usCtx())).toEqual({
      cart: null,
      ref: null,
      warnings: [],
    });
    expect(await a.cart.get(null, usCtx())).toEqual({ cart: null, ref: null, warnings: [] });
  });

  it("rejects refs from other adapters", async () => {
    const a = make(staticReplay({}));
    const err = await a.cart.get({ adapter: "shopify", v: 1, data: "x" }, usCtx()).catch(e => e);
    expect(isCommerceError(err, "invalid-input")).toBe(true);
  });

  it("maps products: option_id -> title selection, calculated/original price, availability rule", async () => {
    const a = make(makeFakeMedusa());
    const p = (await a.product.get({ slug: "t-shirt" }, usCtx()))!;
    expect(p.id).toBe(TEE);
    expect(p.slug).toBe("t-shirt");
    expect(p.description).toEqual({
      format: "text",
      value: expect.stringContaining("classic T-shirt"),
    });
    expect(p.options.map(o => [o.name, o.values.map(v => v.label)])).toEqual([
      ["Size", ["S", "M", "L"]],
      ["Color", ["Black", "White"]],
    ]);
    expect(p.variantsComplete).toBe(true);
    expect(p.images.length).toBe(2);
    const byId = Object.fromEntries(p.variants.map(v => [v.id, v]));
    const sBlack = byId[S_BLACK]!;
    expect(sBlack.selection).toEqual({ Size: "S", Color: "Black" });
    expect(sBlack.price).toEqual({ amount: "15", currencyCode: "USD" });
    expect(sBlack.compareAt).toEqual({ amount: "20", currencyCode: "USD" });
    expect(sBlack.availability).toEqual({
      forSale: true,
      backorder: false,
      quantity: 25,
      level: "in",
    });
    // managed, no stock, no backorder
    expect(byId[M_BLACK]!.availability).toEqual({
      forSale: false,
      backorder: false,
      quantity: 0,
      level: "out",
    });
    expect(byId[M_BLACK]!.compareAt).toBeUndefined();
    // backorder allowed
    expect(byId["variant_01JC8XR1TSHIRTLWHT000000003"]!.availability.forSale).toBe(true);
    // inventory not managed
    expect(byId["variant_01JC8XR1TSHIRTSWHT000000004"]!.availability).toEqual({
      forSale: true,
      backorder: false,
    });
    expect(p.price).toEqual({
      kind: "range",
      min: { amount: "15", currencyCode: "USD" },
      max: { amount: "17.99", currencyCode: "USD" },
      compareAtMin: { amount: "20", currencyCode: "USD" },
      compareAtMax: { amount: "20", currencyCode: "USD" },
    });
    expect(p.availableForSale).toBe(true);
    expect(moneyProblems(p)).toEqual([]);
  });

  it("prices follow the market's region; no region -> no price (never faked)", async () => {
    const a = make(makeFakeMedusa());
    const de = (await a.product.get({ slug: "shorts" }, { market: { country: "DE" } }))!;
    expect(de.variants[0]!.price).toEqual({ amount: "9.95", currencyCode: "EUR" });
    const us = (await a.product.get({ slug: "shorts" }, usCtx()))!;
    expect(us.variants[0]!.price).toEqual({ amount: "10.5", currencyCode: "USD" });
    const none = (await a.product.get({ slug: "shorts" }, { market: {} }))!;
    expect(none.variants[0]!.price).toBeUndefined();
    expect(none.price).toBeUndefined();
    expect(none.image).toBeUndefined();
  });

  it("unknown products are null (handle and id)", async () => {
    const a = make(makeFakeMedusa());
    expect(await a.product.get({ slug: "missing" }, usCtx())).toBeNull();
    expect(await a.product.get({ id: "prod_missing" }, usCtx())).toBeNull();
  });

  it("dimensions() emits category:/collection: tokens that catalog.query accepts", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const dims = await a.catalog.dimensions!(usCtx());
    expect(dims).toEqual([
      {
        id: "category",
        label: "Category",
        values: [
          { token: `category:${SHIRTS}`, label: "Shirts" },
          { token: "category:pcat_01JC8XP0B9N4S6M1X3Z5A7C9EF", label: "Pants" },
        ],
      },
      {
        id: "collection",
        label: "Collection",
        values: [{ token: `collection:${SUMMER}`, label: "Summer" }],
      },
    ]);
    const page = await a.catalog.query({ filters: [`collection:${SUMMER}`] }, usCtx());
    expect(page.items.map(i => i.slug).sort()).toEqual(["shorts", "t-shirt"]);
    expect(page.facets).toEqual([]);
  });

  it("markets.list: one option per region x country, channel = region id", async () => {
    const a = make(makeFakeMedusa());
    const list = await a.markets!.list({});
    expect(list.map(m => [m.id, m.label, m.market, m.currency])).toEqual([
      [
        `${US}:US`,
        "United States (USD)",
        { country: "US", currencyCode: "USD", channel: US },
        { code: "USD" },
      ],
      [
        `${US}:CA`,
        "Canada (USD)",
        { country: "CA", currencyCode: "USD", channel: US },
        { code: "USD" },
      ],
      [
        `${EU}:DE`,
        "Germany (EUR)",
        { country: "DE", currencyCode: "EUR", channel: EU },
        { code: "EUR" },
      ],
      [
        `${EU}:FR`,
        "France (EUR)",
        { country: "FR", currencyCode: "EUR", channel: EU },
        { code: "EUR" },
      ],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Cart behaviour
// ---------------------------------------------------------------------------

describe("medusa cart", () => {
  it("removeLines normalizes the DELETE `{ parent }` response without a refetch", async () => {
    const del = fx("delete-line-item");
    const replay = staticReplay({
      [`DELETE /store/carts/${del.parent.id}/line-items/${del.id}`]: () => json(del),
    });
    const res = await make(replay).cart.removeLines(
      { adapter: "medusa", v: 1, data: del.parent.id },
      [del.id],
      usCtx(),
    );
    expect(replay.requests.map(r => `${r.method} ${r.path}`)).toEqual([
      `DELETE /store/carts/${del.parent.id}/line-items/${del.id}`,
    ]);
    expect(replay.requests[0]!.query.get("fields")).toBe(MEDUSA_CART_FIELDS);
    expect(res.cart!.lines).toEqual([]);
    expect(res.cart!.totalQuantity).toBe(0);
    expect(res.cart!.totals.total).toEqual({ amount: "0", currencyCode: "USD" });
  });

  it("updateLines with quantity 0 deletes the line", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const ctx = usCtx();
    const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
    const line = res.cart!.lines[0]!;
    const after = await a.cart.updateLines(res.ref!, [{ id: line.id, quantity: 0 }], ctx);
    expect(after.cart!.lines).toEqual([]);
    expect(fake.requests.at(-1)!.method).toBe("DELETE");
  });

  it("maps a missing cart on mutation to cart-gone and stock errors to out-of-stock", async () => {
    const a = make(makeFakeMedusa());
    const ctx = usCtx();
    const gone = await a.cart
      .addLines(
        { adapter: "medusa", v: 1, data: "cart_nope" },
        [{ merchandiseId: S_BLACK, quantity: 1 }],
        ctx,
      )
      .catch(e => e);
    expect(isCommerceError(gone, "cart-gone")).toBe(true);
    const oos = await a.cart.create!([{ merchandiseId: M_BLACK, quantity: 1 }], ctx).catch(e => e);
    expect(isCommerceError(oos, "out-of-stock")).toBe(true);
  });

  it("a failure mid-way through a multi-line add carries the partial cart", async () => {
    const a = make(makeFakeMedusa());
    const ctx = usCtx();
    const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
    const err = await a.cart
      .addLines(
        res.ref!,
        [
          { merchandiseId: SWEAT_S, quantity: 1 },
          { merchandiseId: M_BLACK, quantity: 1 },
        ],
        ctx,
      )
      .catch(e => e);
    expect(isCommerceError(err, "out-of-stock")).toBe(true);
    expect(err.partial.cart.lines.map((l: any) => l.merchandiseId)).toEqual([S_BLACK, SWEAT_S]);
    expect(err.partial.ref).toEqual(res.ref);
  });

  describe("promotions (incremental, not-applicable detected by diff)", () => {
    it("valid code: POST { promo_codes } and no warning", async () => {
      const fake = makeFakeMedusa();
      const a = make(fake);
      const ctx = usCtx();
      const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 2 }], ctx);
      const out = await a.cart.addDiscountCode!(res.ref!, "summer10", ctx);
      const r = fake.requests.at(-1)!;
      expect([r.method, r.path, r.body]).toEqual([
        "POST",
        `/store/carts/${res.ref!.data}/promotions`,
        { promo_codes: ["summer10"] },
      ]);
      expect(out.warnings).toEqual([]);
      expect(out.cart!.discountCodes).toEqual([{ code: "SUMMER10", applicable: true }]);
      expect(out.cart!.totals.discount).toEqual({ amount: "3", currencyCode: "USD" });
      expect(out.cart!.totals.total).toEqual({ amount: "27", currencyCode: "USD" });
    });

    it("engine silently ignores an unknown code -> discount-not-applicable warning", async () => {
      const a = make(makeFakeMedusa({ promoMode: "ignore" }));
      const ctx = usCtx();
      const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
      const out = await a.cart.addDiscountCode!(res.ref!, "EXPIRED", ctx);
      expect(out.warnings).toEqual([
        {
          code: "discount-not-applicable",
          message: 'Discount code "EXPIRED" was not applied.',
          discountCode: "EXPIRED",
        },
      ]);
      expect(out.cart!.discountCodes).toEqual([]);
    });

    it("engine rejects an unknown code (400) -> refetch + warning, not a throw", async () => {
      const fake = makeFakeMedusa({ promoMode: "reject" });
      const a = make(fake);
      const ctx = usCtx();
      const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
      const out = await a.cart.addDiscountCode!(res.ref!, "EXPIRED", ctx);
      expect(out.warnings).toEqual([
        {
          code: "discount-not-applicable",
          message: "The promotion code EXPIRED is invalid",
          discountCode: "EXPIRED",
        },
      ]);
      expect(fake.requests.slice(-2).map(r => r.method)).toEqual(["POST", "GET"]);
      expect(out.cart).toBeTruthy();
    });

    it("removeDiscountCode sends DELETE with a { promo_codes } body", async () => {
      const fake = makeFakeMedusa();
      const a = make(fake);
      const ctx = usCtx();
      const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
      await a.cart.addDiscountCode!(res.ref!, "SUMMER10", ctx);
      const out = await a.cart.removeDiscountCode!(res.ref!, "SUMMER10", ctx);
      const r = fake.requests.at(-1)!;
      expect([r.method, r.path, r.body]).toEqual([
        "DELETE",
        `/store/carts/${res.ref!.data}/promotions`,
        { promo_codes: ["SUMMER10"] },
      ]);
      expect(out.cart!.discountCodes).toEqual([]);
    });
  });

  it("setMarket updates region_id in place; currency mismatch -> currency-fallback", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const ctx = usCtx();
    const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
    const moved = await a.cart.setMarket!(res.ref!, { country: "DE" }, ctx);
    const r = fake.requests.at(-1)!;
    expect([r.method, r.path, r.body]).toEqual([
      "POST",
      `/store/carts/${res.ref!.data}`,
      { region_id: EU },
    ]);
    expect(moved.ref).toEqual(res.ref);
    expect(moved.warnings).toEqual([]);
    expect(moved.cart!.currencyCode).toBe("EUR");
    expect(moved.cart!.lines[0]!.cost!.unit).toEqual({ amount: "13.5", currencyCode: "EUR" });
    const fallback = await a.cart.setMarket!(res.ref!, { country: "FR", currencyCode: "USD" }, ctx);
    expect(fallback.warnings.map(w => w.code)).toEqual(["currency-fallback"]);
    const err = await a.cart.setMarket!(res.ref!, { country: "JP" }, ctx).catch(e => e);
    expect(isCommerceError(err, "invalid-input")).toBe(true);
  });

  it("checkout is an app handoff", async () => {
    const a = make(makeFakeMedusa(), { checkoutPath: "/checkout" });
    expect(await a.cart.checkout({ adapter: "medusa", v: 1, data: "cart_x" }, usCtx())).toEqual({
      kind: "app",
      path: "/checkout",
    });
  });
});

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

describe("medusa customer", () => {
  afterEach(() => vi.unstubAllGlobals());
  const token = fx("auth-token").token as string;

  it("credential login stores the JWT in the session store only; get() sends the bearer", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const session = memorySession();
    const ctx = usCtx(session);
    const step = await a.customer!.login(
      { kind: "credentials", email: "jane@example.com", password: "secret" },
      ctx,
    );
    expect(step).toEqual({
      kind: "done",
      customer: {
        id: "cus_01JC8XS7EXAMPLE0000000000",
        email: "jane@example.com",
        firstName: "Jane",
        lastName: "Doe",
      },
    });
    expect(JSON.stringify(step).includes(token)).toBe(false);
    expect(session.map.get(MEDUSA_TOKEN_KEY)).toBe(token);
    const loginReq = fake.requests.find(r => r.path === "/auth/customer/emailpass")!;
    expect(loginReq.body).toEqual({ email: "jane@example.com", password: "secret" });
    expect(loginReq.headers.authorization).toBeUndefined();
    await a.customer!.get(ctx);
    expect(fake.requests.at(-1)!.headers.authorization).toBe(`Bearer ${token}`);
    // Another session is not logged in.
    expect(await a.customer!.get(usCtx(memorySession()))).toBeNull();
    // Cart requests carry the bearer too (customer-group prices).
    await a.product.get({ slug: "shorts" }, ctx);
    expect(fake.requests.at(-1)!.headers.authorization).toBe(`Bearer ${token}`);
  });

  it("attachCustomer = POST /store/carts/{id}/customer (JS SDK transferCart) with the bearer", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const ctx = usCtx(memorySession());
    const res = await a.cart.create!([{ merchandiseId: S_BLACK, quantity: 1 }], ctx);
    const anon = await a.cart.attachCustomer!(res.ref!, ctx).catch(e => e);
    expect(isCommerceError(anon, "unauthenticated")).toBe(true);
    await a.customer!.login(
      { kind: "credentials", email: "jane@example.com", password: "secret" },
      ctx,
    );
    const out = await a.cart.attachCustomer!(res.ref!, ctx);
    const r = fake.requests.at(-1)!;
    expect([r.method, r.path, r.headers.authorization]).toEqual([
      "POST",
      `/store/carts/${res.ref!.data}/customer`,
      `Bearer ${token}`,
    ]);
    expect(out.cart!.buyer).toEqual({ email: "jane@example.com", loggedIn: true });
  });

  it("wrong password -> unauthenticated; verification_required -> verification step", async () => {
    const a = make(makeFakeMedusa());
    const ctx = usCtx(memorySession());
    const bad = await a
      .customer!.login({ kind: "credentials", email: "jane@example.com", password: "nope" }, ctx)
      .catch(e => e);
    expect(isCommerceError(bad, "unauthenticated")).toBe(true);
    const v = await a.customer!.login(
      { kind: "credentials", email: "verify@example.com", password: "secret" },
      ctx,
    );
    expect(v.kind).toBe("verification-required");
    const redirect = await a
      .customer!.login({ kind: "redirect", returnTo: "/" }, ctx)
      .catch(e => e);
    expect(isCommerceError(redirect, "unsupported")).toBe(true);
  });

  it("register: /auth/.../register, then POST /store/customers with the registration token, then login", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const session = memorySession();
    const ctx = usCtx(session);
    const step = await a.customer!.register!(
      { email: "new@example.com", password: "pw", firstName: "New", lastName: "Person" },
      ctx,
    );
    expect(step).toMatchObject({
      kind: "done",
      customer: { email: "new@example.com", firstName: "New" },
    });
    const calls = fake.requests.map(r => `${r.method} ${r.path}`);
    expect(calls).toEqual([
      "POST /auth/customer/emailpass/register",
      "POST /store/customers",
      "POST /auth/customer/emailpass",
      "GET /store/customers/me",
    ]);
    const create = fake.requests[1]!;
    expect(create.headers.authorization).toMatch(/^Bearer eyJ/);
    expect(create.body).toEqual({
      email: "new@example.com",
      first_name: "New",
      last_name: "Person",
    });
    expect(session.map.get(MEDUSA_TOKEN_KEY)).toMatch(/^tok_new@example.com/);
  });

  it("register falls back to login when the auth identity already exists", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const step = await a.customer!.register!(
      { email: "admin@example.com", password: "secret" },
      usCtx(memorySession()),
    );
    expect(step.kind).toBe("done");
    expect(fake.requests.map(r => `${r.method} ${r.path}`)).toEqual([
      "POST /auth/customer/emailpass/register",
      "POST /auth/customer/emailpass",
      "POST /store/customers",
      "POST /auth/customer/emailpass",
      "GET /store/customers/me",
    ]);
  });

  it("logout clears the token without a network call", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const session = memorySession();
    const ctx = usCtx(session);
    await a.customer!.login(
      { kind: "credentials", email: "jane@example.com", password: "secret" },
      ctx,
    );
    const n = fake.requests.length;
    await a.customer!.logout(ctx);
    expect(fake.requests.length).toBe(n);
    expect(session.map.has(MEDUSA_TOKEN_KEY)).toBe(false);
    expect(await a.customer!.get(ctx)).toBeNull();
  });

  it("memory mode keeps the token in the adapter instance (browser direct mode)", async () => {
    const a = make(makeFakeMedusa(), { auth: "memory" });
    await a.customer!.login(
      { kind: "credentials", email: "jane@example.com", password: "secret" },
      usCtx(),
    );
    expect((await a.customer!.get(usCtx()))?.email).toBe("jane@example.com");
  });

  it("session-store mode refuses to log in without ctx.session", async () => {
    const a = make(makeFakeMedusa(), { auth: "session-store" });
    const err = await a
      .customer!.login(
        { kind: "credentials", email: "jane@example.com", password: "secret" },
        usCtx(),
      )
      .catch(e => e);
    expect(isCommerceError(err, "unsupported")).toBe(true);
  });

  it("default mode on the server without a session refuses shared-memory tokens", async () => {
    vi.stubGlobal("document", undefined);
    const a = make(makeFakeMedusa());
    const err = await a
      .customer!.login(
        { kind: "credentials", email: "jane@example.com", password: "secret" },
        usCtx(),
      )
      .catch(e => e);
    expect(isCommerceError(err, "unsupported")).toBe(true);
  });

  it("an expired token reads as logged out and is cleared", async () => {
    const a = make(makeFakeMedusa());
    const session = memorySession();
    session.set(MEDUSA_TOKEN_KEY, "expired");
    expect(await a.customer!.get(usCtx(session))).toBeNull();
    expect(session.map.has(MEDUSA_TOKEN_KEY)).toBe(false);
  });

  it("rejects plaintext http baseUrl unless allowInsecureLocalhost is set on loopback", () => {
    expect(() => medusaAdapter({ baseUrl: "http://api.example.com", publishableKey: KEY })).toThrow(
      /https/i,
    );
    expect(() => medusaAdapter({ baseUrl: "http://localhost:9000", publishableKey: KEY })).toThrow(
      /https/i,
    );
    expect(() =>
      medusaAdapter({
        baseUrl: "http://localhost:9000",
        publishableKey: KEY,
        allowInsecureLocalhost: true,
      }),
    ).not.toThrow();
  });

  it("distinguishes missing line (not-found) from missing cart (cart-gone)", async () => {
    const fake = makeFakeMedusa();
    const a = make(fake);
    const created = await a.cart.addLines(null, [{ merchandiseId: S_BLACK, quantity: 1 }], usCtx());
    const missingLineErr = await a.cart
      .updateLines(created.ref!, [{ id: "cali_nonexistent", quantity: 2 }], usCtx())
      .catch(e => e);
    expect(isCommerceError(missingLineErr, "not-found")).toBe(true);
    expect(missingLineErr.lineId).toBe("cali_nonexistent");
  });
});
