/**
 * Hand-written Storefront API documents (verified against the 2026-10 schema by
 * introspection). Every operation is named so recorded fixtures can be replayed
 * by operation name, and every query/mutation that supports it carries
 * `@inContext(country, language)`.
 */

const CONTEXT_VARS = "$country: CountryCode, $language: LanguageCode";
const IN_CONTEXT = "@inContext(country: $country, language: $language)";

const MONEY = "amount currencyCode";
const IMAGE = "url altText width height";

export const PRODUCT_CARD_FRAGMENT: string = /* GraphQL */ `
fragment ProductCard on Product {
  id
  handle
  title
  availableForSale
  featuredImage { ${IMAGE} }
  priceRange { minVariantPrice { ${MONEY} } maxVariantPrice { ${MONEY} } }
  compareAtPriceRange { minVariantPrice { ${MONEY} } maxVariantPrice { ${MONEY} } }
}`;

const VARIANT_FIELDS = (inventory: boolean) => /* GraphQL */ `
fragment VariantFields on ProductVariant {
  id
  sku
  title
  availableForSale
  currentlyNotInStock${inventory ? "\n  quantityAvailable" : ""}
  selectedOptions { name value }
  price { ${MONEY} }
  compareAtPrice { ${MONEY} }
  unitPrice { ${MONEY} }
  image { ${IMAGE} }
  quantityRule { minimum maximum increment }
}`;

const PRODUCT_FRAGMENT = /* GraphQL */ `
fragment ProductFields on Product {
  ...ProductCard
  descriptionHtml
  images(first: 20) { nodes { ${IMAGE} } }
  options {
    id
    name
    optionValues {
      id
      name
      swatch { color image { previewImage { ${IMAGE} } } }
      firstSelectableVariant { product { handle } }
    }
  }
  encodedVariantExistence
  encodedVariantAvailability
  variants(first: $variantsFirst) {
    nodes { ...VariantFields }
    pageInfo { hasNextPage }
  }
}`;

/** `product(handle:)` and `product(id:)` share one document. */
export const productQuery = (by: "handle" | "id", inventory: boolean): string => /* GraphQL */ `
query ${by === "handle" ? "ProductByHandle" : "ProductById"}(${by === "handle" ? "$handle: String!" : "$id: ID!"}, $variantsFirst: Int!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  product(${by === "handle" ? "handle: $handle" : "id: $id"}) { ...ProductFields }
}
${PRODUCT_FRAGMENT}
${PRODUCT_CARD_FRAGMENT}
${VARIANT_FIELDS(inventory)}`;

export const variantBySelectedOptionsQuery = (inventory: boolean): string => /* GraphQL */ `
query VariantBySelectedOptions($id: ID!, $selectedOptions: [SelectedOptionInput!]!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  product(id: $id) {
    variantBySelectedOptions(selectedOptions: $selectedOptions) { ...VariantFields }
  }
}
${VARIANT_FIELDS(inventory)}`;

const FILTER_FIELDS = /* GraphQL */ `
fragment FilterFields on Filter {
  id
  label
  type
  values {
    id
    label
    count
    input
    swatch { color image { previewImage { ${IMAGE} } } }
  }
}`;

const PAGE_INFO = "pageInfo { hasNextPage hasPreviousPage startCursor endCursor }";

export const COLLECTION_PRODUCTS_QUERY: string = /* GraphQL */ `
query CollectionProducts($handle: String!, $first: Int!, $after: String, $filters: [ProductFilter!], $sortKey: ProductCollectionSortKeys, $reverse: Boolean, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  collection(handle: $handle) {
    id
    products(first: $first, after: $after, filters: $filters, sortKey: $sortKey, reverse: $reverse) {
      filters { ...FilterFields }
      nodes { ...ProductCard }
      ${PAGE_INFO}
    }
  }
}
${FILTER_FIELDS}
${PRODUCT_CARD_FRAGMENT}`;

export const SEARCH_PRODUCTS_QUERY: string = /* GraphQL */ `
query SearchProducts($query: String!, $first: Int!, $after: String, $productFilters: [ProductFilter!], $sortKey: SearchSortKeys, $reverse: Boolean, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  search(query: $query, first: $first, after: $after, types: [PRODUCT], productFilters: $productFilters, sortKey: $sortKey, reverse: $reverse) {
    totalCount
    productFilters { ...FilterFields }
    nodes { ... on Product { ...ProductCard } }
    ${PAGE_INFO}
  }
}
${FILTER_FIELDS}
${PRODUCT_CARD_FRAGMENT}`;

/** Root listing (no collection, term, or filters). Has no facets and no total. */
export const ALL_PRODUCTS_QUERY: string = /* GraphQL */ `
query AllProducts($first: Int!, $after: String, $sortKey: ProductSortKeys, $reverse: Boolean, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  products(first: $first, after: $after, sortKey: $sortKey, reverse: $reverse) {
    nodes { ...ProductCard }
    ${PAGE_INFO}
  }
}
${PRODUCT_CARD_FRAGMENT}`;

export const PREDICTIVE_SEARCH_QUERY: string = /* GraphQL */ `
query PredictiveSearch($query: String!, $limit: Int!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  predictiveSearch(query: $query, limit: $limit, types: [PRODUCT, QUERY]) {
    products { ...ProductCard }
    queries { text }
  }
}
${PRODUCT_CARD_FRAGMENT}`;

/** No `@inContext`: the list of markets does not depend on the current one. */
export const LOCALIZATION_QUERY: string = /* GraphQL */ `
  query Localization {
    localization {
      availableCountries {
        isoCode
        name
        currency {
          isoCode
          symbol
        }
        availableLanguages {
          isoCode
        }
      }
    }
  }
`;

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

const LINE_FIELDS = /* GraphQL */ `
  id
  quantity
  attributes { key value }
  cost {
    amountPerQuantity { ${MONEY} }
    compareAtAmountPerQuantity { ${MONEY} }
    subtotalAmount { ${MONEY} }
    totalAmount { ${MONEY} }
  }
  merchandise {
    ... on ProductVariant {
      id
      title
      selectedOptions { name value }
      image { ${IMAGE} }
      quantityRule { minimum maximum increment }
      product { id handle title }
    }
  }`;

/**
 * Cart lines are paged by `$linesFirst` (each line costs ~27 complexity points;
 * tokenless access is capped at 1000 per query).
 *
 * `checkoutUrl` is deliberately NOT selected here: it embeds the cart key. It
 * is fetched only by {@link CART_CHECKOUT_QUERY} at click time.
 */
export const CART_FRAGMENT: string = /* GraphQL */ `
fragment CartFields on Cart {
  id
  totalQuantity
  note
  discountCodes { code applicable }
  appliedGiftCards { id lastCharacters amountUsed { ${MONEY} } balance { ${MONEY} } }
  buyerIdentity { countryCode email customer { id } }
  cost {
    subtotalAmount { ${MONEY} }
    subtotalAmountEstimated
    totalAmount { ${MONEY} }
    totalAmountEstimated
    taxesIncluded
  }
  lines(first: $linesFirst) {
    pageInfo { hasNextPage }
    nodes {
      __typename
      ${LINE_FIELDS}
      ... on CartLine { parentRelationship { parent { id } } }
      ... on ComponentizableCartLine { lineComponents { ${LINE_FIELDS} } }
    }
  }
}`;

const PAYLOAD =
  "cart { ...CartFields } userErrors { code field message } warnings { code message target }";

const cartMutation = (name: string, args: string, call: string) => /* GraphQL */ `
mutation ${name}(${args}, $linesFirst: Int!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  ${call} { ${PAYLOAD} }
}
${CART_FRAGMENT}`;

export const CART_QUERY: string = /* GraphQL */ `
query Cart($id: ID!, $linesFirst: Int!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  cart(id: $id) { ...CartFields }
}
${CART_FRAGMENT}`;

export const CART_CHECKOUT_QUERY: string = /* GraphQL */ `
query CartCheckoutUrl($id: ID!, ${CONTEXT_VARS}) ${IN_CONTEXT} {
  cart(id: $id) { checkoutUrl }
}`;

export const CART_CREATE: string = cartMutation(
  "CartCreate",
  "$input: CartInput!",
  "cartCreate(input: $input)",
);
export const CART_LINES_ADD: string = cartMutation(
  "CartLinesAdd",
  "$cartId: ID!, $lines: [CartLineInput!]!",
  "cartLinesAdd(cartId: $cartId, lines: $lines)",
);
export const CART_LINES_UPDATE: string = cartMutation(
  "CartLinesUpdate",
  "$cartId: ID!, $lines: [CartLineUpdateInput!]!",
  "cartLinesUpdate(cartId: $cartId, lines: $lines)",
);
export const CART_LINES_REMOVE: string = cartMutation(
  "CartLinesRemove",
  "$cartId: ID!, $lineIds: [ID!]!",
  "cartLinesRemove(cartId: $cartId, lineIds: $lineIds)",
);
export const CART_DISCOUNT_CODES_UPDATE: string = cartMutation(
  "CartDiscountCodesUpdate",
  "$cartId: ID!, $discountCodes: [String!]!",
  "cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $discountCodes)",
);
export const CART_GIFT_CARD_CODES_ADD: string = cartMutation(
  "CartGiftCardCodesAdd",
  "$cartId: ID!, $giftCardCodes: [String!]!",
  "cartGiftCardCodesAdd(cartId: $cartId, giftCardCodes: $giftCardCodes)",
);
export const CART_GIFT_CARD_CODES_REMOVE: string = cartMutation(
  "CartGiftCardCodesRemove",
  "$cartId: ID!, $appliedGiftCardIds: [ID!]!",
  "cartGiftCardCodesRemove(cartId: $cartId, appliedGiftCardIds: $appliedGiftCardIds)",
);
export const CART_BUYER_IDENTITY_UPDATE: string = cartMutation(
  "CartBuyerIdentityUpdate",
  "$cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!",
  "cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity)",
);

/** The operation name of a document (used by fixture replay and tests). */
export const operationName = (doc: string): string | undefined =>
  /\b(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(doc)?.[1];
