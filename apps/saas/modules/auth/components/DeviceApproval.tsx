"use client";

import { localizePath } from "@i18n/routing";
import { authClient } from "@repo/auth/client";
import type { Locale } from "@repo/i18n";
import { Button } from "@repo/ui/components/button";
import { CheckCircle2, Monitor, XCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

interface DeviceApprovalProps {
	userCode: string;
	valid: boolean;
	user: { name: string; email: string } | null;
}

export function DeviceApproval({ userCode, valid, user }: DeviceApprovalProps) {
	const t = useTranslations("desktopLogin");
	const locale = useLocale() as Locale;
	const [result, setResult] = useState<"approved" | "denied" | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	async function decide(action: "approve" | "deny") {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		try {
			const response = await fetch(`/api/auth/device/${action}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ userCode }),
			});
			if (!response.ok) throw new Error("approval failed");
			setResult(action === "approve" ? "approved" : "denied");
		} catch {
			setError(t("error"));
		} finally {
			setBusy(false);
		}
	}
	async function switchAccount() {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		try {
			const response = await authClient.signOut();
			if (response.error) throw new Error("sign out failed");
			const returnTo = `/device?user_code=${encodeURIComponent(userCode)}`;
			window.location.assign(
				`${localizePath("/login", locale)}?redirectTo=${encodeURIComponent(returnTo)}`,
			);
		} catch {
			setError(t("error"));
			setBusy(false);
		}
	}
	if (result || !valid || !user) {
		const approved = result === "approved";
		const Icon = approved ? CheckCircle2 : XCircle;
		return (
			<div className="space-y-4 text-center" role="status">
				<Icon className="size-10 mx-auto text-muted-foreground" />
				<h1 className="text-xl font-semibold">
					{t(
						approved
							? "approvedTitle"
							: result === "denied"
								? "deniedTitle"
								: "invalidTitle",
					)}
				</h1>
				<p className="text-sm text-muted-foreground">
					{t(
						approved
							? "approvedDescription"
							: result === "denied"
								? "deniedDescription"
								: "invalidDescription",
					)}
				</p>
			</div>
		);
	}
	return (
		<div className="space-y-6">
			<div className="space-y-2 text-center">
				<Monitor className="mb-4 size-10 mx-auto text-muted-foreground" />
				<h1 className="text-xl font-semibold">{t("title")}</h1>
				<p className="text-sm text-muted-foreground">{t("description")}</p>
			</div>
			<div className="p-4 rounded-lg border text-center">
				<p className="text-sm text-muted-foreground">{t("codeLabel")}</p>
				<p className="mt-2 font-mono text-2xl font-semibold tracking-widest">{userCode}</p>
				<p className="mt-3 text-xs text-muted-foreground">{t("codeHint")}</p>
			</div>
			<div className="space-y-1 text-center">
				<p className="text-sm font-medium">{user.name}</p>
				<p className="text-sm break-all text-muted-foreground">{user.email}</p>
				<button
					type="button"
					className="text-xs underline underline-offset-4 disabled:opacity-50"
					disabled={busy}
					onClick={() => void switchAccount()}
				>
					{t("switchAccount")}
				</button>
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<div className="space-y-2">
				<Button
					className="bg-white text-black hover:bg-white/90 w-full"
					disabled={busy}
					onClick={() => void decide("approve")}
				>
					{t(busy ? "working" : "approve")}
				</Button>
				<Button
					className="w-full border-foreground/25 text-foreground hover:bg-foreground/5"
					variant="outline"
					disabled={busy}
					onClick={() => void decide("deny")}
				>
					{t("deny")}
				</Button>
			</div>
			<p className="text-xs text-muted-foreground">{t("securityHint")}</p>
		</div>
	);
}
