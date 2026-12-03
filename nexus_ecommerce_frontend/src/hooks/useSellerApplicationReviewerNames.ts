import { useEffect, useMemo, useState } from "react";
import { getAdminUser } from "../api/adminApi";

export function useSellerApplicationReviewerNames(
  reviewerIds: Array<string | null | undefined>,
): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const ids = useMemo(
    () => Array.from(new Set(reviewerIds.filter(Boolean) as string[])),
    [reviewerIds.join("|")],
  );
  const idsKey = ids.join("|");

  useEffect(() => {
    let active = true;
    const missingIds = ids.filter((id) => !names[id]);

    missingIds.forEach((id) => {
      getAdminUser(id)
        .then((user) => {
          if (!active) return;
          setNames((current) => ({ ...current, [id]: user.fullName }));
        })
        .catch(() => {
          if (!active) return;
          setNames((current) => ({ ...current, [id]: "Không xác định" }));
        });
    });

    return () => {
      active = false;
    };
  }, [idsKey]);

  return names;
}
