"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { CartPriceView, IndividualApi, IndividualCart, IndividualLine, IndividualStore } from "@pizzaos/domain";
import { useCartPriceExpiry, useVisibleCartRefresh } from "../cart";
import { CartContextChangedError, writeIndividualDraft } from "./draft";
import { errorText } from "./ordering-errors";

interface PricingContext {
  api: IndividualApi;
  cart: IndividualCart;
  liveStore: IndividualStore | null;
  loaded: boolean;
  inCart: boolean;
  contextReady: boolean;
  refreshVersion: number;
  catalogReload: number;
  cartRef: RefObject<IndividualCart>;
  unsavedCart: RefObject<boolean>;
  screenMounted: RefObject<boolean>;
  priceRequest: RefObject<number>;
  setCart: (cart: IndividualCart) => void;
  setError: (message: string) => void;
  currentCart: () => boolean;
  invalidateQuote: () => void;
}

/** Reads and writes share a generation. Reconcile an uncertain action before allowing a second one. */
export function useIndividualPrices({
  api, cart, liveStore, loaded, inCart, contextReady, refreshVersion, catalogReload,
  cartRef, unsavedCart, screenMounted, priceRequest, setCart, setError, currentCart, invalidateQuote
}: PricingContext) {
  const priceCommand = useRef(false);
  const [priceResult, setPriceResult] = useState<{ token: string; lines: IndividualLine[]; value: CartPriceView; requestedAt: number } | null>(null);
  const priceView = priceResult?.token === cart.priceToken && priceResult?.lines === cart.lines ? priceResult.value : null;
  const store = priceView?.catalog ?? (cart.priceToken && priceResult?.token === cart.priceToken ? priceResult.value.catalog : undefined) ?? liveStore;
  const [priceBusy, setPriceBusy] = useState(false);
  const [priceReadFailed, setPriceReadFailed] = useState(false);
  const [priceActionFailure, setPriceActionFailure] = useState<{ token: string; revision: string; message: string; reconciling: boolean } | null>(null);
  const actionFailure = priceActionFailure?.token === cart.priceToken ? priceActionFailure : null;
  const [priceVersion, setPriceVersion] = useState(0);
  const requestPricingRefresh = useCallback(() => setPriceVersion(version => version + 1), []);
  const priceExpired = useCartPriceExpiry(priceView?.expiresAt, requestPricingRefresh);
  const expiryReviewReady = Boolean(priceView?.expiresAt && priceResult && priceResult.requestedAt >= Date.parse(priceView.expiresAt));
  const pricesBlocked = Boolean(api.cartPrices && cart.lines.length && (!priceView || priceBusy || priceReadFailed || priceExpired || priceView.reviewRequired || actionFailure?.reconciling));
  useVisibleCartRefresh(Boolean(api.cartPrices && loaded && cart.lines.length), requestPricingRefresh);

  useEffect(() => {
    if (!api.cartPrices || !loaded || !contextReady || !cart.storeId || !cart.lines.length || priceCommand.current) return;
    if (!cart.priceToken) {
      const current = cartRef.current;
      if (cart.storeId !== current.storeId || cart.lines !== current.lines || current.priceToken) return;
      const restored = { ...current, priceToken: crypto.randomUUID() };
      try { writeIndividualDraft(localStorage, restored); unsavedCart.current = false; }
      catch (failure) { if (failure instanceof CartContextChangedError) return; unsavedCart.current = true; }
      cartRef.current = restored;
      setCart(restored);
      return;
    }
    const readPrices = api.cartPrices;
    const token = cart.priceToken;
    const request = ++priceRequest.current;
    let active = true;
    const timer = setTimeout(() => {
      const requestedAt = Date.now();
      void readPrices(cart.storeId, { token, action: "read", lines: cart.lines }).then(value => {
        if (!active || request !== priceRequest.current) return;
        setPriceReadFailed(false);
        setPriceResult({ token, lines: cart.lines, value, requestedAt });
        setPriceActionFailure(failure => failure?.token === token && failure.revision === value.revision
          ? { ...failure, reconciling: false } : null);
      }).catch(() => { if (active && request === priceRequest.current) setPriceReadFailed(true); });
    }, 140);
    return () => { active = false; clearTimeout(timer); };
  }, [api.cartPrices, cart.storeId, cart.priceToken, cart.lines, contextReady, loaded, priceBusy, priceVersion, refreshVersion, catalogReload, cartRef, unsavedCart, priceRequest, setCart]);

  async function changePrices(action: "start" | "extend" | "renew" | "review", lineIndex?: number, expectedUnitCents?: number) {
    const current = cartRef.current;
    const token = current.priceToken;
    if (!api.cartPrices || !token || !currentCart() || priceCommand.current) return;
    if (action !== "start" && (!priceView || priceReadFailed || (priceActionFailure?.token === token && priceActionFailure.reconciling))) return;
    if (action === "extend" && (!priceView?.canExtend || !priceView.expiresAt || Date.parse(priceView.expiresAt) <= Date.now())) return;
    priceCommand.current = true;
    const request = ++priceRequest.current;
    const requestedAt = Date.now();
    const isCurrent = () => request === priceRequest.current &&
      cartRef.current.priceToken === token && cartRef.current.lines === current.lines;
    setPriceBusy(true);
    setPriceReadFailed(false);
    setPriceActionFailure(null);
    try {
      const value = await api.cartPrices(current.storeId, { action, token, lines: current.lines,
        ...(action !== "start" && priceView ? { revision: priceView.revision } : {}),
        ...(lineIndex !== undefined ? { lineIndex } : {}),
        ...(expectedUnitCents !== undefined ? { expectedUnitCents } : {}) });
      if (!isCurrent()) return;
      setPriceResult({ token, lines: current.lines, value, requestedAt });
      invalidateQuote();
    } catch (failure) {
      if (isCurrent()) {
        if (inCart && action !== "start" && priceView) {
          setPriceActionFailure({ token, revision: priceView.revision, message: errorText(failure), reconciling: true });
        } else {
          setError(errorText(failure));
        }
        requestPricingRefresh();
      }
    } finally {
      priceCommand.current = false;
      if (screenMounted.current) {
        setPriceBusy(false);
        if (cartRef.current.lines !== current.lines) requestPricingRefresh();
      }
    }
  }

  return {
    store, priceView, priceBusy, priceReadFailed, priceExpired, expiryReviewReady, actionFailure,
    pricesBlocked, changePrices, requestPricingRefresh,
    awaitingPrices: !priceResult || priceResult.token !== cart.priceToken,
    isChangingPrices: () => priceCommand.current
  };
}
