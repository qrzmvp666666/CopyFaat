import { z } from "zod";

import type { AccountState } from "../shared/contracts";

const CLIENT_ID = "copyfast-desktop";
const storedSessionSchema = z.object({
	origin: z.string(),
	token: z.string().min(1),
	expiresAt: z.string().datetime(),
	user: z.object({
		id: z.string(),
		name: z.string(),
		email: z.string(),
		image: z.string().nullish(),
	}),
});
const deviceCodeSchema = z.object({
	device_code: z.string().min(1),
	user_code: z.string().min(1),
	expires_in: z.number().positive().max(900),
	interval: z.number().positive().max(60),
});
const sessionSchema = z
	.object({
		user: storedSessionSchema.shape.user,
		session: z.object({ expiresAt: z.string().datetime() }),
	})
	.nullable();
const entitlementSchema = z.object({
	planId: z.string().nullable(),
	status: z.string(),
	expiresAt: z.string().datetime().nullable(),
});

interface AccountDependencies {
	origin: string;
	userAgent: string;
	request?: typeof fetch;
	verifyStorage(): void;
	read(): Promise<string | null>;
	write(value: string | null): Promise<void>;
	open(url: string): Promise<unknown>;
	publish(state: AccountState): void;
	now?: () => number;
}

export function accountOrigin(value: string, allowLocalHttp = false) {
	const url = new URL(value);
	const isLocal =
		["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
		url.hostname.endsWith(".localhost");
	if (
		url.username ||
		url.password ||
		(url.protocol !== "https:" && !(allowLocalHttp && isLocal && url.protocol === "http:"))
	) {
		throw new Error("账户服务需要 HTTPS 地址；开发模式允许本机 HTTP 地址。");
	}
	return url.origin;
}

export function createAccountService(deps: AccountDependencies) {
	const request = deps.request ?? fetch;
	const now = deps.now ?? Date.now;
	let state: AccountState = { status: "loading" };
	let session: z.infer<typeof storedSessionSchema> | undefined;
	let pending:
		| { deviceCode: string; url: string; expiresAt: number; interval: number }
		| undefined;
	let generation = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let refreshPromise: Promise<AccountState> | undefined;
	let logoutPromise: Promise<AccountState> | undefined;
	function publish(next: AccountState) {
		state = next;
		deps.publish(next);
		return next;
	}
	async function api(path: string, body?: object, token?: string) {
		return request(`${deps.origin}/api/${path}`, {
			method: body ? "POST" : "GET",
			headers: {
				"Content-Type": "application/json",
				"User-Agent": deps.userAgent,
				Origin: deps.origin,
				...(token ? { Authorization: `Bearer ${token}` } : {}),
			},
			...(body ? { body: JSON.stringify(body) } : {}),
			redirect: "error",
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
	}
	async function getEntitlement(token: string) {
		try {
			const response = await api("payments/desktop-entitlement", undefined, token);
			if (!response.ok) throw new Error("entitlement unavailable");
			const result = entitlementSchema.parse(await response.json());
			return {
				status: "available" as const,
				planId: result.planId,
				planStatus: result.status,
				expiresAt: result.expiresAt,
			};
		} catch {
			return { status: "unavailable" as const };
		}
	}
	function stopPending() {
		generation++;
		clearTimeout(timer);
		pending = undefined;
	}
	async function refresh() {
		if (refreshPromise) return refreshPromise;
		refreshPromise = (async () => {
			const current = session;
			const attempt = generation;
			if (!current || pending || logoutPromise) return state;
			if (new Date(current.expiresAt).getTime() <= now()) {
				session = undefined;
				await deps.write(null).catch(() => undefined);
				return publish({ status: "signed-out", message: "登录已过期，请重新登录。" });
			}
			try {
				const response = await api("auth/get-session", undefined, current.token);
				if (session !== current || attempt !== generation) return state;
				if (response.status === 401) {
					session = undefined;
					await deps.write(null).catch(() => undefined);
					return publish({ status: "signed-out", message: "登录已失效，请重新登录。" });
				}
				if (!response.ok) throw new Error("unavailable");
				const result = sessionSchema.parse(await response.json());
				if (session !== current || attempt !== generation) return state;
				if (!result) {
					session = undefined;
					await deps.write(null).catch(() => undefined);
					return publish({ status: "signed-out", message: "登录已失效，请重新登录。" });
				}
				const refreshedSession = {
					...current,
					user: result.user,
					expiresAt: result.session.expiresAt,
				};
				session = refreshedSession;
				await deps.write(JSON.stringify(session));
				if (attempt !== generation) return state;
				const entitlement = await getEntitlement(current.token);
				if (session !== refreshedSession || attempt !== generation) return state;
				return publish({ status: "signed-in", user: result.user, entitlement });
			} catch {
				if (
					attempt !== generation ||
					(session !== current && session?.token !== current.token)
				)
					return state;
				return publish({
					status: "signed-in",
					user: current.user,
					entitlement: { status: "unavailable" },
					offline: true,
					message: "暂时无法连接账户服务，恢复网络后将重新验证。",
				});
			}
		})();
		try {
			return await refreshPromise;
		} finally {
			refreshPromise = undefined;
		}
	}
	async function poll(attempt: number) {
		const current = pending;
		if (!current || attempt !== generation) return;
		if (now() >= current.expiresAt) {
			stopPending();
			publish({ status: "signed-out", message: "登录请求已过期，请重新发起。" });
			return;
		}
		try {
			const response = await api("auth/device/token", {
				client_id: CLIENT_ID,
				device_code: current.deviceCode,
				grant_type: "urn:ietf:params:oauth:grant-type:device_code",
			});
			const result = await response.json();
			if (attempt !== generation) {
				if (response.ok && typeof result.access_token === "string")
					await api("auth/sign-out", {}, result.access_token);
				return;
			}
			if (response.ok) {
				const token = z
					.object({ access_token: z.string().min(1), expires_in: z.number().positive() })
					.parse(result);
				let account: z.infer<typeof sessionSchema>;
				try {
					const check = await api("auth/get-session", undefined, token.access_token);
					if (!check.ok) throw new Error("session verification failed");
					account = sessionSchema.parse(await check.json());
				} catch {
					await api("auth/sign-out", {}, token.access_token).catch(() => undefined);
					if (attempt === generation) {
						stopPending();
						publish({
							status: "signed-out",
							message: "授权已确认，但无法验证桌面会话，请重新登录。",
						});
					}
					return;
				}
				if (!account || attempt !== generation) {
					await api("auth/sign-out", {}, token.access_token).catch(() => undefined);
					if (attempt === generation) {
						stopPending();
						publish({ status: "signed-out", message: "登录会话已失效，请重新登录。" });
					}
					return;
				}
				const next = {
					origin: deps.origin,
					token: token.access_token,
					expiresAt: account.session.expiresAt,
					user: account.user,
				};
				try {
					await deps.write(JSON.stringify(next));
				} catch {
					await api("auth/sign-out", {}, token.access_token).catch(() => undefined);
					if (attempt === generation) {
						stopPending();
						publish({
							status: "signed-out",
							message: "无法安全保存登录状态，请检查系统钥匙串后重试。",
						});
					}
					return;
				}
				if (attempt !== generation) {
					await api("auth/sign-out", {}, token.access_token).catch(() => undefined);
					return;
				}
				session = next;
				stopPending();
				const completedGeneration = generation;
				const entitlement = await getEntitlement(token.access_token);
				if (completedGeneration !== generation || session !== next) return;
				publish({ status: "signed-in", user: account.user, entitlement });
				return;
			}
			if (result.error === "slow_down") current.interval += 5000;
			else if (
				result.error !== "authorization_pending" &&
				response.status < 500 &&
				response.status !== 429
			) {
				stopPending();
				publish({
					status: "signed-out",
					message:
						result.error === "access_denied"
							? "已在浏览器取消授权。"
							: "登录请求已失效，请重新发起。",
				});
				return;
			}
		} catch {
			if (attempt !== generation) return;
			// Preserve the request through transient outages until its original deadline.
		}
		if (attempt === generation && pending)
			timer = setTimeout(
				() => void poll(attempt),
				Math.min(current.interval, Math.max(0, current.expiresAt - now())),
			);
	}
	return {
		state: () => state,
		async initialize() {
			try {
				const raw = await deps.read();
				const parsed = raw ? storedSessionSchema.safeParse(JSON.parse(raw)) : undefined;
				if (parsed?.success && parsed.data.origin === deps.origin) session = parsed.data;
				else if (raw) await deps.write(null);
			} catch {
				await deps.write(null).catch(() => undefined);
			}
			if (session) return refresh();
			return publish({ status: "signed-out" });
		},
		async login() {
			if (session || logoutPromise || state.status === "loading") return state;
			if (!deps.origin)
				return publish({
					status: "signed-out",
					message: "未配置有效的 SaaS 地址，请设置 COPYFAST_SAAS_URL 后重启。",
				});
			stopPending();
			const attempt = generation;
			publish({ status: "starting" });
			try {
				deps.verifyStorage();
			} catch {
				return publish({
					status: "signed-out",
					message: "系统安全存储不可用，请检查 macOS 钥匙串状态后重试。",
				});
			}
			let response: Response;
			try {
				response = await api("auth/device/code", { client_id: CLIENT_ID });
			} catch {
				return publish({
					status: "signed-out",
					message: "无法连接账户服务，请检查网络或稍后重试。",
				});
			}
			if (attempt !== generation) return state;
			if (response.status === 404) {
				return publish({
					status: "signed-out",
					message: "账户服务尚未启用桌面端登录接口，请更新并重启 SaaS 服务后重试。",
				});
			}
			if (!response.ok) {
				return publish({
					status: "signed-out",
					message:
						response.status === 429
							? "登录请求过于频繁，请稍后重试。"
							: response.status >= 500
								? "账户服务暂时异常，请稍后重试。"
								: `账户服务拒绝了登录请求（HTTP ${response.status}），请检查服务配置。`,
				});
			}
			const parsedCode = deviceCodeSchema.safeParse(await response.json().catch(() => null));
			if (!parsedCode.success) {
				return publish({
					status: "signed-out",
					message: "账户服务返回了无法识别的登录响应，请检查 SaaS 服务版本。",
				});
			}
			const code = parsedCode.data;
			const url = new URL("/zh/device", deps.origin);
			url.searchParams.set("user_code", code.user_code);
			pending = {
				deviceCode: code.device_code,
				url: url.toString(),
				expiresAt: now() + code.expires_in * 1000,
				interval: code.interval * 1000,
			};
			publish({
				status: "pending",
				userCode: code.user_code,
				expiresAt: new Date(pending.expiresAt).toISOString(),
			});
			timer = setTimeout(() => void poll(attempt), pending.interval);
			try {
				await deps.open(pending.url);
			} catch {
				if (attempt === generation)
					publish({ ...state, message: "浏览器未能打开，请点击重新打开浏览器。" });
			}
			return state;
		},
		cancel() {
			stopPending();
			// Queue deletion immediately, before a subsequent login can persist a new session.
			if (!session) void deps.write(null).catch(() => undefined);
			return publish(
				session
					? { status: "signed-in", user: session.user }
					: { status: "signed-out", message: "已取消本次桌面登录。" },
			);
		},
		async reopen() {
			if (pending) {
				try {
					await deps.open(pending.url);
				} catch {
					return publish({
						...state,
						message: "浏览器未能打开，请检查系统默认浏览器后重试。",
					});
				}
			}
			return state;
		},
		refresh,
		async logout() {
			if (logoutPromise) return logoutPromise;
			stopPending();
			logoutPromise = (async () => {
				try {
					if (session) {
					const response = await api("auth/sign-out", {}, session.token);
						if (!response.ok && response.status !== 401)
							throw new Error("revoke failed");
					}
					await deps.write(null);
					session = undefined;
					return publish({ status: "signed-out" });
				} catch {
					return publish(
						session
							? {
									status: "signed-in",
									user: session.user,
									message: "退出失败，请联网后重试。",
								}
							: { status: "signed-out" },
					);
				}
			})();
			try {
				return await logoutPromise;
			} finally {
				logoutPromise = undefined;
			}
		},
		dispose: stopPending,
	};
}
