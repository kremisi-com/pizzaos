"use client";

import type { CustomerClassificationApi, CustomerClassificationWorkspace, CustomerDirectoryEntry, CustomerMarketingApi, PromotionCoupon, PromotionsApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerDirectory } from "./customer-directory";
import { CustomerTagsPanel } from "./classification-editor";
import { failureMessage } from "./draft";
import styles from "./customer-marketing.module.css";

export function CustomersPanel({ api, classification, promotionsApi, storeId, refreshVersion }: {
  api: CustomerMarketingApi; classification: CustomerClassificationApi; promotionsApi: PromotionsApi; storeId: string; refreshVersion: number;
}) {
  const [customers, setCustomers] = useState<CustomerDirectoryEntry[] | null>(null);
  const [workspace, setWorkspace] = useState<CustomerClassificationWorkspace | null>(null);
  const [coupons, setCoupons] = useState<PromotionCoupon[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const mounted = useRef(false);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    const results = await Promise.allSettled([api.customers(storeId), classification.classification(storeId), promotionsApi.configuration(storeId)] as const);
    if (!mounted.current || request !== generation.current) return;
    const [directory, roles, promotions] = results;
    if (directory.status === "fulfilled") setCustomers(directory.value);
    if (roles.status === "fulfilled") setWorkspace(roles.value);
    if (promotions.status === "fulfilled") setCoupons(promotions.value.coupons.filter(coupon => !coupon.customerIds?.length));
    setErrors(results.flatMap(result => result.status === "rejected" ? [failureMessage(result.reason)] : []));
    setLoading(false);
  }, [api, classification, promotionsApi, storeId]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { void reload(); }, [reload, refreshVersion]);
  useEffect(() => {
    const refresh = () => { void reload(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);
  function apply(update: (value: CustomerClassificationWorkspace) => CustomerClassificationWorkspace) {
    if (!mounted.current) return;
    generation.current++;
    setLoading(false);
    setWorkspace(current => current ? update(current) : current);
  }
  return <>
    <div className={styles.actions}><button type="button" className={styles.secondary} disabled={loading} onClick={() => void reload()}>Aggiorna clienti</button>
      {loading && <span role="status">Caricamento clienti…</span>}</div>
    {errors.length > 0 && <p role="alert" className={styles.error}>{errors.join(" ")}</p>}
    {customers && <CustomerDirectory api={api} storeId={storeId} customers={customers} coupons={coupons}
      classification={classification} workspace={workspace ?? undefined}
      onUpdated={value => {
        generation.current++;
        setLoading(false);
        setCustomers(current => current?.map(customer => customer.id === value.id ? value : customer) ?? null);
      }}
      onClassified={(id, value) => apply(current => ({ ...current, customers: { ...current.customers, [id]: value } }))} />}
    {workspace && <CustomerTagsPanel api={classification} storeId={storeId} workspace={workspace} onSaved={(id, next) => apply(current => {
      const tag = next.tags.find(item => item.id === id);
      const tags = current.tags.filter(item => item.id !== id);
      if (tag) {
        const index = current.tags.findIndex(item => item.id === id);
        tags.splice(index < 0 ? tags.length : index, 0, tag);
        return { ...current, tags };
      }
      const customers = Object.fromEntries(Object.entries(current.customers).map(([customerId, value]) => [
        customerId, { ...value, tagIds: value.tagIds.filter(tagId => tagId !== id) }
      ]));
      return { tags, customers };
    })} />}
  </>;
}
