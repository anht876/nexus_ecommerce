import { useEffect, useRef, useState } from "react";
import { getAdminUser } from "../api/adminApi";

export function useSupportBuyerNames(buyerIds: string[]) {
  const [names, setNames] = useState<Record<string, string>>({});
  const requestedIds = useRef(new Set<string>());
  const idsKey = Array.from(new Set(buyerIds.filter(Boolean))).join("|");

  useEffect(() => {
    let active = true;
    const ids = Array.from(new Set(idsKey.split("|").filter(Boolean)));
    ids
      .filter((id) => !requestedIds.current.has(id))
      .forEach((id) => {
        requestedIds.current.add(id);
        getAdminUser(id)
          .then((user) => {
            if (active) {
              setNames((current) => ({ ...current, [id]: user.fullName }));
            }
          })
          .catch(() => {
            if (active) {
              setNames((current) => ({
                ...current,
                [id]: "Chưa có thông tin",
              }));
            }
          });
      });

    return () => {
      active = false;
    };
  }, [idsKey, names]);

  return names;
}
