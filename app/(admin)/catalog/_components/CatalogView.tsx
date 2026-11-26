"use client";

import { useState } from "react";
import { Field, Notice, Rows, type RowItem } from "@/components/ui";
import { badgesResponseSchema, normalizeBadges } from "@/lib/storefront/schemas";
import ConfigForm from "../../_components/ConfigForm";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

function isEmpty(data: unknown): boolean {
  return normalizeBadges(data as Parameters<typeof normalizeBadges>[0]).length === 0;
}

export default function CatalogView() {
  const badgesResource = useAdminResource({ path: "/api/admin/badges", schema: badgesResponseSchema, isEmpty });
  const [productId, setProductId] = useState("");

  const badges = badgesResource.state.data ? normalizeBadges(badgesResource.state.data) : [];
  const items: RowItem[] = badges.map((badge, index) => ({
    id: typeof badge.id === "string" ? badge.id : String(index),
    cells: [
      String(badge.name !== undefined ? badge.name : ""),
      String(badge.tone !== undefined ? badge.tone : ""),
      String(badge.bg !== undefined ? badge.bg : ""),
    ],
  }));

  return (
    <div className="flex flex-col gap-6">
      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">Badges</h2>
        <StateNotice phase={badgesResource.state.phase} message={badgesResource.state.message} />
        {badgesResource.state.phase === "empty" ? (
          <Notice state="empty" message="No custom badges are configured." />
        ) : (
          <Rows caption="Custom badges" columns={["Name", "Tone", "Background"]} items={items} />
        )}
      </section>

      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">Product card settings</h2>
        <div className="max-w-sm">
          <Field
            label="Product id"
            name="productId"
            kind="text"
            value={productId}
            onChange={setProductId}
            placeholder="e.g. 123"
            help="Card settings are loaded per product from the storefront BFF."
          />
        </div>
        {productId.trim().length === 0 ? (
          <Notice state="empty" message="Enter a product id to load its card settings." />
        ) : (
          <div className="mt-4">
            <ConfigForm
              key={productId}
              path={`/api/admin/products/${encodeURIComponent(productId)}/card-settings`}
              screen="product-card"
              method="PATCH"
            />
          </div>
        )}
      </section>
    </div>
  );
}
