import { DeviceApproval } from "@auth/components/DeviceApproval";
import { getSession } from "@auth/lib/server";
import { redirectWithLocale } from "@i18n/redirect";
import { auth } from "@repo/auth";
import { AuthWrapper } from "@shared/components/AuthWrapper";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
	const t = await getTranslations("desktopLogin");
	return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function DevicePage({
	searchParams,
}: {
	searchParams: Promise<{ user_code?: string }>;
}) {
	const { user_code: userCode } = await searchParams;
	const session = await getSession();
	let valid = false;
	if (userCode && /^[A-Za-z0-9-]{8,20}$/.test(userCode)) {
		try {
			const request = await auth.api.deviceVerify({ query: { user_code: userCode } });
			valid = request.status === "pending";
		} catch {
			valid = false;
		}
	}
	if (valid && !session) {
		await redirectWithLocale(
			`/login?redirectTo=${encodeURIComponent(`/device?user_code=${userCode}`)}`,
		);
	}
	return (
		<AuthWrapper>
			<DeviceApproval
				userCode={userCode ?? ""}
				valid={valid}
				user={session ? { name: session.user.name, email: session.user.email } : null}
			/>
		</AuthWrapper>
	);
}
