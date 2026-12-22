import { type Accessor, createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { INTERNAL_OPTIONS, tryOnCleanup } from "@solid-primitives/utils";
import { type Network } from "./networks.ts";

export type SharePopupOptions = {
  height?: number;
  width?: number;
  popupLeft?: number;
  popupTop?: number;
};

/**
 * A primitive for sharing on social media and beyond.
 *
 * @param options A list of options to configure your sharing functionality.
 * @param {network} Network Network that the share should occur on
 * @param {url} string The URL to be shared
 * @param {title} string Title of the content that is being shared
 * @param {description} string description of the content that is being shared
 * @param {quote} string If applicable, the quote to share
 * @param {hashtags} string Optional hashtags to share
 * @param {twitterUser} string Name of the twitter user
 * @param {media} string Associated media
 * @param {tag} string A tag to associate with the share
 * @param {popup} SharePopupOptions An object representing the pop-up window controls
 * @param {controller} Window Controller to bind the share to
 * @return An object with `share`, `close`, and `isSharing`.
 */

export type SocialShareResult = {
  /** Open the share popup for the given network (falls back to `options().network`). */
  share: (network?: Network) => void;
  /** Close the share popup. */
  close: () => void;
  /** True while the share popup window is open. */
  isSharing: Accessor<boolean>;
};

export const createSocialShare = (
  options: Accessor<{
    network?: Network;
    url: string;
    title: string;
    description: string;
    quote?: string;
    hashtags?: string;
    twitterUser?: string;
    media?: string;
    tag?: string;
    popup?: SharePopupOptions;
  }> = () => ({
    url: "",
    title: "",
    description: "",
  }),
  controller: Window = isServer ? (globalThis as any) : window,
): SocialShareResult => {
  if (isServer) {
    return {
      share: () => {
        /*noop*/
      },
      close: () => {
        /*noop*/
      },
      isSharing: () => false,
    };
  }
  const [isSharing, setIsSharing] = createSignal(false, INTERNAL_OPTIONS);
  let popupInterval: null | ReturnType<typeof setTimeout> = null;
  let popupWindow: null | Window;
  let popup = {
    height: 636,
    width: 436,
    popupLeft: 0,
    popupRight: 0,
    popupTop: 0,
  };
  if (options().popup) {
    popup = { ...popup, ...options().popup };
  }
  const rawLink = (network: Network) => {
    const ua = navigator.userAgent.toLowerCase();
    /**
     * On IOS, SMS sharing link need a special formatting
     * Source: https://weblog.west-wind.com/posts/2013/Oct/09/Prefilling-an-SMS-on-Mobile-Devices-with-the-sms-Uri-Scheme#Body-only
     */
    if (network.startsWith("sms:?") && (ua.includes("iphone") || ua.includes("ipad"))) {
      return network.replace(":?", ":&");
    }
    return network;
  };
  const encodedHashtags = (network: Network) => {
    const hashtags = options().hashtags;
    if (!hashtags) return "";
    // Facebook's sharer takes a single `#`-prefixed `hashtag` parameter rather than comma-separated `hashtags`.
    if (network.includes("hashtag=@h")) {
      return encodeURIComponent("#" + hashtags.split(",")[0]!.replace(/^#/, ""));
    }
    return encodeURIComponent(hashtags);
  };
  const shareLink = (network: Network) => {
    let link = rawLink(network);
    /**
     * Twitter/X sharing shouldn't include empty parameters
     * Source: https://github.com/nicolasbeauvais/vue-social-sharing/issues/143
     */
    if (!options().hashtags) link = link.replace("&hashtags=@h", "");
    if (!options().twitterUser) link = link.replace("@tu", "");
    return link
      .replace(/@tu/g, "&via=" + encodeURIComponent(options().twitterUser || ""))
      .replace(/@u/g, encodeURIComponent(options().url))
      .replace(/@t/g, encodeURIComponent(options().title))
      .replace(/@d/g, encodeURIComponent(options().description))
      .replace(/@q/g, encodeURIComponent(options().quote || ""))
      .replace(/@h/g, encodedHashtags(network))
      .replace(/@m/g, encodeURIComponent(options().media || ""));
  };
  const resizePopup = () => {
    const width =
      controller.innerWidth || document.documentElement.clientWidth || controller.screenX;
    const height =
      controller.innerHeight || document.documentElement.clientHeight || controller.screenY;
    const systemZoom = width / controller.screen.availWidth;
    popup.popupLeft = (width - popup.width) / 2 / systemZoom + controller.screenLeft;
    popup.popupTop = (height - popup.height) / 2 / systemZoom + controller.screenTop;
  };
  const close = () => {
    if (popupInterval !== null) {
      clearInterval(popupInterval);
      popupInterval = null;
    }
    popupWindow?.close();
    popupWindow = null;
    setIsSharing(false);
  };
  tryOnCleanup(close);
  const share = (network?: Network) => {
    network = network || options().network || "";
    resizePopup();
    // If a popup window already exist, we close it (needed for Facebook).
    close();
    popupWindow = controller.open(
      shareLink(network),
      "sharer-" + network,
      ",height=" +
        popup.height +
        ",width=" +
        popup.width +
        ",left=" +
        popup.popupLeft +
        ",top=" +
        popup.popupTop +
        ",screenX=" +
        popup.popupLeft +
        ",screenY=" +
        popup.popupTop,
    );
    // If popup are prevented (AdBlocker, Mobile App context..), popup.window stays undefined and we can't display it
    if (!popupWindow) return;
    popupWindow.focus();
    popupInterval = setInterval(() => {
      if (!popupWindow || popupWindow.closed) {
        close();
      }
    }, 500);
    setIsSharing(true);
  };
  return { share, close, isSharing };
};
