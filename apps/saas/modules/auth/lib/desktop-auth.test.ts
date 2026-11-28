import { desktopAuthPlugins } from "@repo/auth/plugins/desktop-auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it } from "vitest";

const origin = "http://localhost:4100";
function fixture() {
	const data = { user: [], session: [], account: [], verification: [], deviceCode: [] };
	const auth = betterAuth({
		baseURL: origin,
		secret: "copyfast-device-auth-integration-test-secret-only",
		database: memoryAdapter(data),
		emailAndPassword: { enabled: true },
		plugins: [...desktopAuthPlugins(origin)],
	});
	async function call(path: string, body?: object, headers: Record<string, string> = {}) {
		const response = await auth.handler(
			new Request(`${origin}/api/auth/${path}`, {
				method: body ? "POST" : "GET",
				headers: { Origin: origin, "Content-Type": "application/json", ...headers },
				...(body ? { body: JSON.stringify(body) } : {}),
			}),
		);
		return { response, json: await response.json() };
	}
	return { auth, call, data };
}
async function start(f: ReturnType<typeof fixture>) {
	const signup = await f.call("sign-up/email", {
		name: "Device User",
		email: "device@example.com",
		password: "test-password-12345",
	});
	expect(signup.response.ok).toBe(true);
	const cookie = signup.response.headers.get("set-cookie")!.split(";")[0];
	const device = await f.call("device/code", { client_id: "copyfast-desktop" });
	expect(device.response.ok).toBe(true);
	return { cookie, ...device.json };
}
describe("CopyFast device authorization integration", () => {
	it("requires browser consent, yields an independent bearer session and revokes only that session", async () => {
		const f = fixture();
		const device = await start(f);
		const tokenBody = {
			grant_type: "urn:ietf:params:oauth:grant-type:device_code",
			device_code: device.device_code,
			client_id: "copyfast-desktop",
		};
		expect((await f.call("device/token", tokenBody)).json.error).toBe("authorization_pending");
		expect(
			(await f.call("device/approve", { userCode: device.user_code })).response.status,
		).toBe(401);
		expect(
			(
				await f.call(
					"device/approve",
					{ userCode: device.user_code },
					{ Cookie: device.cookie },
				)
			).response.ok,
		).toBe(true);
		// The server enforces the advertised poll interval; advance its persisted timestamp.
		Object.assign(f.data.deviceCode[0], { lastPolledAt: new Date(0) });
		const token = await f.call("device/token", tokenBody);
		expect(token.response.ok).toBe(true);
		const desktopHeaders = { Authorization: `Bearer ${token.json.access_token}` };
		expect((await f.call("get-session", undefined, desktopHeaders)).json.user.email).toBe(
			"device@example.com",
		);
		expect((await f.call("device/token", tokenBody)).response.ok).toBe(false);
		expect((await f.call("sign-out", {}, desktopHeaders)).response.ok).toBe(true);
		expect((await f.call("get-session", undefined, desktopHeaders)).json).toBeNull();
		expect(
			(await f.call("get-session", undefined, { Cookie: device.cookie })).json.user.email,
		).toBe("device@example.com");
	});
	it("rejects other clients, browser rejection, and expired requests", async () => {
		const f = fixture();
		expect((await f.call("device/code", { client_id: "unknown-client" })).response.ok).toBe(
			false,
		);
		const device = await start(f);
		expect(
			(await f.call("device/deny", { userCode: device.user_code }, { Cookie: device.cookie }))
				.response.ok,
		).toBe(true);
		const tokenBody = {
			grant_type: "urn:ietf:params:oauth:grant-type:device_code",
			device_code: device.device_code,
			client_id: "copyfast-desktop",
		};
		expect((await f.call("device/token", tokenBody)).json.error).toBe("access_denied");
		const expired = await f.call("device/code", { client_id: "copyfast-desktop" });
		Object.assign(f.data.deviceCode[0], { expiresAt: new Date(0) });
		expect(
			(
				await f.call(
					"device/approve",
					{ userCode: expired.json.user_code },
					{ Cookie: device.cookie },
				)
			).response.ok,
		).toBe(false);
		expect(
			(await f.call("device/token", { ...tokenBody, device_code: expired.json.device_code }))
				.json.error,
		).toBe("expired_token");
	});
});
