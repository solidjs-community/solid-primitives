import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  CommerceProvider,
  memoryCartRefStorage,
  type CommerceAdapter,
  type Market,
} from "@solid-primitives/commerce";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "@solid-primitives/commerce/testing";
import { colors, font, radii } from "../../../../.storybook/ui/index.js";

export const US: Market = { country: "US", language: "en", currencyCode: "USD" };

/**
 * An in-memory engine with enough latency to see optimistic and pending states.
 * Every story builds its own, so carts never leak between stories.
 */
export const demoAdapter = (o: MemoryAdapterOptions = {}): CommerceAdapter =>
  makeMemoryAdapter({ latency: 450, ...o });

/**
 * A provider wired for Storybook: cart refs and the market stay in memory
 * (no cookies), so reloading the story starts with an empty cart.
 */
export function DemoStore(props: {
  adapter: CommerceAdapter;
  market?: Market;
  children: JSX.Element;
}): JSX.Element {
  return (
    <CommerceProvider
      adapter={props.adapter}
      market={props.market ?? US}
      cartRefStorage={memoryCartRefStorage()}
      marketCookie={false}
    >
      {props.children}
    </CommerceProvider>
  );
}

/** A row of selectable option values (size, color, facet values). */
export function Chips(props: {
  items: { key: string; label: string; selected: boolean; disabled?: boolean }[];
  onSelect: (key: string) => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", "flex-wrap": "wrap", gap: "0.4rem" }}>
      <For each={props.items}>
        {item => (
          <button
            type="button"
            aria-pressed={item.selected ? "true" : "false"}
            disabled={item.disabled}
            onClick={() => props.onSelect(item.key)}
            style={{
              "font-family": font.system,
              "font-size": font.sizeSm,
              padding: "0.3rem 0.65rem",
              "border-radius": radii.full,
              border: `1px solid ${item.selected ? colors.primary : colors.borderStrong}`,
              background: item.selected ? colors.primary : "white",
              color: item.selected ? colors.primaryFg : colors.secondaryFg,
              opacity: item.disabled ? 0.4 : 1,
              "text-decoration": item.disabled ? "line-through" : "none",
              cursor: item.disabled ? "not-allowed" : "pointer",
            }}
          >
            {item.label}
          </button>
        )}
      </For>
    </div>
  );
}

/** A dimmed wrapper for values that are being recomputed by the server. */
export function Pending(props: { when: boolean; children: JSX.Element }): JSX.Element {
  return (
    <span style={{ opacity: props.when ? 0.45 : 1, transition: "opacity 120ms" }}>
      {props.children}
    </span>
  );
}

/** Small product tile used by the listing examples. */
export function ProductTile(props: {
  title: string;
  image?: string;
  price: string;
  soldOut?: boolean;
  action?: JSX.Element;
}): JSX.Element {
  return (
    <div
      style={{
        border: `1px solid ${colors.border}`,
        "border-radius": radii.lg,
        padding: "0.6rem",
        display: "flex",
        "flex-direction": "column",
        gap: "0.35rem",
        "font-size": font.sizeSm,
      }}
    >
      <Show when={props.image}>
        <img
          src={props.image}
          alt=""
          style={{
            width: "100%",
            "aspect-ratio": "1",
            "object-fit": "cover",
            "border-radius": radii.md,
          }}
        />
      </Show>
      <strong>{props.title}</strong>
      <span style={{ color: props.soldOut ? colors.muted : colors.secondaryFg }}>
        {props.soldOut ? "Sold out" : props.price}
      </span>
      {props.action}
    </div>
  );
}

export const grid = {
  display: "grid",
  "grid-template-columns": "repeat(auto-fill, minmax(140px, 1fr))",
  gap: "0.75rem",
} as const;
