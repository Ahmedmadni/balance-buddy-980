import { useEffect, useState } from "react";
import {
  readInstallmentStorage, LEGACY_INSTALLMENTS_KEY, WEB_INSTALLMENTS_UPDATED, writeInstallmentStorage,
} from "@/lib/offline/web-installment-storage";
import type { LocalInstallmentRecord } from "@/lib/offline/purchase-installment-records";

const FAILED = "تعذر قراءة خطط الأقساط المحلية. لم تُستبدل البيانات.";
function read(key: string | null) {
  if (!key) return { key, records: [], error: "", unreadable: 0 };
  try {
    return { key, ...readInstallmentStorage(localStorage.getItem(key), key === LEGACY_INSTALLMENTS_KEY), error: "" };
  }
  catch { return { key, records: [], error: FAILED, unreadable: 0 }; }
}

export function useWebInstallments(key: string | null) {
  const [state, setState] = useState(() => read(key));
  useEffect(() => {
    const refresh = () => setState(read(key));
    const fromTab = (event: StorageEvent) => { if (event.key === key || event.key === null) refresh(); };
    refresh();
    window.addEventListener("storage", fromTab);
    window.addEventListener(WEB_INSTALLMENTS_UPDATED, refresh);
    return () => {
      window.removeEventListener("storage", fromTab);
      window.removeEventListener(WEB_INSTALLMENTS_UPDATED, refresh);
    };
  }, [key]);
  return {
    ...(state.key === key ? state : read(key)),
    save: async (change: (records: readonly LocalInstallmentRecord[]) => LocalInstallmentRecord[]) => {
      if (!key) throw new Error(FAILED);
      const commit = () => writeInstallmentStorage(localStorage, key, change);
      if (navigator.locks) await navigator.locks.request(key, commit);
      else commit();
      window.dispatchEvent(new Event(WEB_INSTALLMENTS_UPDATED));
    },
  };
}
