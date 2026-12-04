"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IndividualLine, StorePromotionContext, StorePromotionsClientApi } from "@pizzaos/domain";
import { MenuProductConfigurator } from "../menu";
import { promotionPreviewCatalog, promotionUnitPrice } from "./promotion-model";
import styles from "./store-promotions.module.css";

/** Context is keyed by activation, not product: two offers for the same product retain different terms. */
export function usePromotionLineContexts(api: StorePromotionsClientApi | undefined, storeId: string, lines: IndividualLine[], refreshVersion = 0) {
  const key = [...new Set(lines.flatMap(line => line.promotionActivationId ? [line.promotionActivationId] : []))].sort().join("\n");
  const [result, setResult] = useState<{ storeId: string; entries: Record<string, StorePromotionContext> }>({ storeId: "", entries: {} });
  useEffect(() => {
    let active = true;
    if (!api || !key) { setResult({ storeId, entries: {} }); return; }
    void Promise.all(key.split("\n").map(async id => {
      try { return [id, await api.activationContext(storeId, id)] as const; } catch { return null; }
    })).then(values => { if (active) setResult({ storeId, entries: Object.fromEntries(values.filter(value => value !== null)) }); });
    return () => { active = false; };
  }, [api, storeId, key, refreshVersion]);
  return useMemo(() => result.storeId === storeId ? result.entries : {}, [result, storeId]);
}

export function PromotionLineEditor({ api, storeId, line, disabled, avoid = [], onSave }: {
  api: StorePromotionsClientApi; storeId: string; line: IndividualLine; disabled?: boolean; avoid?: string[]; onSave: (line: IndividualLine) => void;
}) {
  const [result, setContext] = useState<{ storeId: string; activationId: string; request: number; value: StorePromotionContext } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  useEffect(() => {
    setContext(null); setLoading(false); setError("");
    return invalidate;
  }, [storeId, line.promotionActivationId, invalidate]);
  async function open() {
    if (!line.promotionActivationId || loading || disabled) return;
    const expected = ++generation.current; setLoading(true); setError("");
    try { const value = await api.activationContext(storeId, line.promotionActivationId); if (generation.current === expected) setContext({ storeId, activationId: line.promotionActivationId, request: expected, value }); }
    catch (failure) { if (generation.current === expected) setError(failure instanceof Error ? failure.message : "Non è stato possibile recuperare la promozione."); }
    finally { if (generation.current === expected) setLoading(false); }
  }
  const context = result?.storeId === storeId && result.activationId === line.promotionActivationId ? result : null;
  const catalog = context && promotionPreviewCatalog(context.value.catalog, context.value.promotion);
  const product = catalog?.products.find(item => item.id === line.productId);
  return <><button type="button" className={styles.edit} disabled={disabled || loading} onClick={() => void open()}>{loading ? "Caricamento…" : "Modifica promozione"}</button>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {context && catalog && product && <MenuProductConfigurator store={catalog} product={product} line={line} quantityLimit={1} disabled={Boolean(disabled)} avoid={avoid}
      unitPrice={original => promotionUnitPrice(context.value.catalog, context.value.promotion, original)}
      onClose={() => setContext(null)} onSave={updated => { if (generation.current === context.request && context.activationId === line.promotionActivationId) onSave({ ...updated, quantity: 1, promotionActivationId: context.activationId }); }} edit />}
  </>;
}
