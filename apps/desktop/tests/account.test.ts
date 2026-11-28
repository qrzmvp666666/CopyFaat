import { afterEach, describe, expect, it, vi } from "vitest";

import { accountOrigin, createAccountService } from "../src/main/account";

const user = { id: "user-1", name: "测试用户", email: "test@example.com" };
const expiresAt = "2027-01-01T00:00:00.000Z";
function fixture() {
	let stored: string | null = null;
	const request = vi.fn<typeof fetch>();
	const write = vi.fn(async (value: string | null) => {
		stored = value;
	});
	const open = vi.fn(async () => undefined);
	const service = createAccountService({
		origin: "https://accounts.example.com",
		userAgent: "CopyFast Desktop/test",
		request,
		verifyStorage: vi.fn(),
		read: async () => stored,
		write,
		open,
		publish: vi.fn(),
	});
	return { service, request, write, open, stored: () => stored };
}
function code() {
	return Response.json({
		device_code: "private-device-code",
		user_code: "ABCD1234",
		expires_in: 300,
		interval: 3,
	});
}
function session() {
	return Response.json({ user, session: { expiresAt } });
}
async function completeLogin(f: ReturnType<typeof fixture>) {
	await f.service.initialize();
	f.request
		.mockResolvedValueOnce(code())
		.mockResolvedValueOnce(Response.json({ access_token: "private-token", expires_in: 3600 }))
		.mockResolvedValueOnce(session())
		.mockResolvedValueOnce(
			Response.json({ planId: "pro", status: "active", expiresAt: null }),
		);
	await f.service.login();
	await vi.advanceTimersByTimeAsync(3000);
}
afterEach(() => {
	vi.useRealTimers();
});
describe("desktop account", () => {
	it("opens a trusted browser URL and completes login without exposing credentials", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await completeLogin(f);
		expect(f.open).toHaveBeenCalledWith(
			"https://accounts.example.com/zh/device?user_code=ABCD1234",
		);
		expect(f.service.state()).toEqual({
			status: "signed-in",
			user,
			entitlement: {
				status: "available",
				planId: "pro",
				planStatus: "active",
				expiresAt: null,
			},
		});
		expect(JSON.stringify(f.service.state())).not.toMatch(/private-token|private-device-code/);
		expect(JSON.parse(f.stored()!).token).toBe("private-token");
		expect(f.request.mock.calls[2][1]?.headers).toMatchObject({
			Authorization: "Bearer private-token",
		});
		expect(f.request.mock.calls[3][0]).toBe(
			"https://accounts.example.com/api/payments/desktop-entitlement",
		);
		f.service.dispose();
	});
	it("keeps polling pending requests, respects slow_down, and expires locally", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		f.request
			.mockResolvedValueOnce(
				Response.json({
					device_code: "secret",
					user_code: "ABCD1234",
					expires_in: 12,
					interval: 3,
				}),
			)
			.mockResolvedValueOnce(
				Response.json({ error: "authorization_pending" }, { status: 400 }),
			)
			.mockResolvedValueOnce(Response.json({ error: "slow_down" }, { status: 400 }));
		await f.service.login();
		await vi.advanceTimersByTimeAsync(6000);
		expect(f.request).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(6000);
		expect(f.service.state().status).toBe("signed-out");
		expect(f.service.state().message).toContain("过期");
		expect(f.request).toHaveBeenCalledTimes(3);
	});
	it("stops polling on cancellation and does not persist a late token", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		let finish!: (response: Response) => void;
		f.request
			.mockResolvedValueOnce(code())
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						finish = resolve;
					}),
			)
			.mockResolvedValueOnce(Response.json({ success: true }));
		await f.service.login();
		await vi.advanceTimersByTimeAsync(3000);
		f.service.cancel();
		finish(Response.json({ access_token: "late-token", expires_in: 3600 }));
		await vi.advanceTimersByTimeAsync(0);
		expect(f.stored()).toBeNull();
		expect(f.service.state().status).toBe("signed-out");
		expect(f.request.mock.calls.at(-1)?.[0]).toContain("sign-out");
	});
	it("handles browser denial and allows a fresh request", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		f.request
			.mockResolvedValueOnce(code())
			.mockResolvedValueOnce(Response.json({ error: "access_denied" }, { status: 400 }))
			.mockResolvedValueOnce(code());
		await f.service.login();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.service.state().message).toContain("取消授权");
		await f.service.login();
		expect(f.service.state().status).toBe("pending");
		f.service.dispose();
	});
	it("restores an independent session and handles offline and revoked sessions", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await completeLogin(f);
		f.service.dispose();
		const restored = createAccountService({
			origin: "https://accounts.example.com",
			userAgent: "test",
			request: f.request,
			verifyStorage: vi.fn(),
			read: async () => f.stored(),
			write: f.write,
			open: f.open,
			publish: vi.fn(),
		});
		f.request.mockRejectedValueOnce(new Error("offline"));
		await restored.initialize();
		expect(restored.state()).toMatchObject({ status: "signed-in", offline: true, user });
		f.request.mockResolvedValueOnce(Response.json(null));
		await restored.refresh();
		expect(restored.state().status).toBe("signed-out");
		expect(f.stored()).toBeNull();
	});
	it("revokes only its own token before clearing storage, preserving login on failed logout", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await completeLogin(f);
		f.request.mockRejectedValueOnce(new Error("offline"));
		await f.service.logout();
		expect(f.service.state().status).toBe("signed-in");
		f.request.mockResolvedValueOnce(Response.json({ success: true }));
		await f.service.logout();
		expect(f.service.state().status).toBe("signed-out");
		expect(f.stored()).toBeNull();
		expect(f.request.mock.calls.at(-1)?.[1]?.headers).toMatchObject({
			Authorization: "Bearer private-token",
		});
	});
	it("fails visibly if a consumed authorization cannot be validated", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		f.request
			.mockResolvedValueOnce(code())
			.mockResolvedValueOnce(
				Response.json({ access_token: "unconfirmed-token", expires_in: 3600 }),
			)
			.mockResolvedValueOnce(Response.json(null))
			.mockResolvedValueOnce(Response.json({ success: true }));
		await f.service.login();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.service.state()).toMatchObject({ status: "signed-out" });
		expect(f.stored()).toBeNull();
		expect(f.request.mock.calls.at(-1)?.[0]).toContain("sign-out");
	});
	it("revokes an acquired token when secure persistence fails", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		f.write.mockImplementation(async (value) => {
			if (value) throw new Error("keychain locked");
		});
		f.request
			.mockResolvedValueOnce(code())
			.mockResolvedValueOnce(
				Response.json({ access_token: "unpersisted-token", expires_in: 3600 }),
			)
			.mockResolvedValueOnce(session())
			.mockResolvedValueOnce(Response.json({ success: true }));
		await f.service.login();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.service.state()).toMatchObject({ status: "signed-out" });
		expect(f.service.state().message).toContain("安全保存");
		expect(f.stored()).toBeNull();
	});
	it("keeps a pending request available when opening the browser fails", async () => {
		vi.useFakeTimers();
		const f = fixture();
		await f.service.initialize();
		f.open.mockRejectedValueOnce(new Error("no default browser"));
		f.request.mockResolvedValueOnce(code());
		await f.service.login();
		expect(f.service.state()).toMatchObject({ status: "pending" });
		expect(f.service.state().message).toContain("浏览器未能打开");
		await f.service.reopen();
		expect(f.open).toHaveBeenCalledTimes(2);
		f.service.dispose();
	});
	it("explains when the running SaaS server does not expose desktop login", async () => {
		const f = fixture();
		await f.service.initialize();
		f.request.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
		await f.service.login();
		expect(f.service.state().message).toContain("尚未启用桌面端登录接口");
		expect(f.stored()).toBeNull();
	});
	it("checks secure storage without deleting credentials before login", async () => {
		const f = fixture();
		await f.service.initialize();
		f.write.mockClear();
		f.request.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
		await f.service.login();
		expect(f.write).not.toHaveBeenCalled();
	});

	it("rejects untrusted origins and accepts loopback HTTP only in development", () => {
		expect(() => accountOrigin("http://example.com", true)).toThrow();
		expect(() => accountOrigin("https://name:password@example.com")).toThrow();
		expect(() => accountOrigin("http://localhost:4100")).toThrow();
		expect(accountOrigin("http://signalfast.localhost:4100", true)).toBe(
			"http://signalfast.localhost:4100",
		);
	});
});
