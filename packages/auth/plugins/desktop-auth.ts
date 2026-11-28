import { bearer, deviceAuthorization } from "better-auth/plugins";

export const DESKTOP_CLIENT_ID = "copyfast-desktop";

export function desktopAuthPlugins(appUrl: string, cleanup?: () => Promise<unknown>) {
	return [
		bearer(),
		deviceAuthorization({
			verificationUri: new URL("/device", appUrl).toString(),
			expiresIn: "5m",
			interval: "3s",
			onDeviceAuthRequest: async () => {
				await cleanup?.();
			},
			validateClient: (clientId) => clientId === DESKTOP_CLIENT_ID,
		}),
	] as const;
}
