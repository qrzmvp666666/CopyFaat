import { getEntitlementGrantsByUserId, getPurchasesByUserId } from "@repo/database";
import { createPurchasesHelper } from "@repo/payments/lib/helper";
import { z } from "zod";

import { protectedProcedure } from "../../../orpc/procedures";

export const getDesktopEntitlement = protectedProcedure
	.route({
		method: "GET",
		path: "/payments/desktop-entitlement",
		tags: ["Payments"],
		summary: "Get current desktop plan",
	})
	.input(z.object({}))
	.handler(async ({ context: { user } }) => {
		const [purchases, entitlementGrants] = await Promise.all([
			getPurchasesByUserId(user.id),
			getEntitlementGrantsByUserId(user.id),
		]);
		const { activePlan } = createPurchasesHelper(purchases, entitlementGrants);

		return {
			planId: activePlan?.id ?? null,
			status: activePlan?.status ?? "inactive",
			expiresAt:
				activePlan && "expiresAt" in activePlan && activePlan.expiresAt
					? new Date(activePlan.expiresAt).toISOString()
					: null,
		};
	});
