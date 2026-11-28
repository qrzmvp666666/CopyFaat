import {
	BadgeCheck,
	CheckCircle2,
	ExternalLink,
	LoaderCircle,
	LogOut,
	Monitor,
	RefreshCw,
} from "lucide-react";
import { useEffect, useState } from "react";

import type { AccountState, AccountUser } from "../../shared/contracts";

interface AccountPanelProps {
	account: AccountState;
	onAccountChange(this: void, account: AccountState): void;
}

export function AccountPanel({ account, onAccountChange }: AccountPanelProps) {
	const bridgeAvailable = typeof window.copyfast.onAccountState === "function";
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		if (account.status !== "pending") return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [account.status]);
	async function act(action: () => Promise<AccountState>) {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		try {
			onAccountChange(await action());
		} catch {
			setError("操作失败，请重试。");
		} finally {
			setBusy(false);
		}
	}
	const waiting = account.status === "pending" || account.status === "starting";
	const seconds = account.expiresAt
		? Math.max(0, Math.ceil((new Date(account.expiresAt).getTime() - now) / 1000))
		: 0;
	if (!bridgeAvailable)
		return <p role="status">账号登录服务已更新，请重启 CopyFast 桌面端后登录。</p>;

	return (
		<div className="desktop-account" aria-busy={busy || account.status === "loading"}>
			{account.status === "signed-in" && account.user ? (
				<>
					<div className="desktop-account-identity">
						<AccountAvatar user={account.user} size={38} />
						<div>
							<strong>{account.user.name || "CopyFast 用户"}</strong>
							<span>{account.user.email}</span>
						</div>
					</div>
					<div className="desktop-account-status">
						<CheckCircle2 size={13} />
						{account.offline ? "等待联网验证" : "已登录 CopyFast"}
					</div>
					<div className="desktop-account-actions">
						<button
							disabled={busy}
							onClick={() => void act(() => window.copyfast.accountRefresh())}
						>
							<RefreshCw size={13} />
							刷新账号
						</button>
						<button
							disabled={busy}
							onClick={() => void act(() => window.copyfast.accountLogout())}
						>
							<LogOut size={13} />
							退出登录
						</button>
					</div>
				</>
			) : waiting ? (
				<>
					<div className="desktop-account-status">
						<LoaderCircle className="account-spinner" size={14} />
						{account.status === "starting" ? "正在发起登录…" : "等待浏览器确认"}
					</div>
					{account.userCode && (
						<>
							<div className="desktop-account-code">{account.userCode}</div>
							<p>核对浏览器中的配对码，确认账号后允许登录。</p>
							<p>
								请求将在 {Math.floor(seconds / 60)}:
								{String(seconds % 60).padStart(2, "0")} 后过期
							</p>
						</>
					)}
					<div className="desktop-account-actions">
						{account.status === "pending" && (
							<button
								disabled={busy}
								onClick={() => void act(() => window.copyfast.accountReopen())}
							>
								<ExternalLink size={13} />
								重新打开浏览器
							</button>
						)}
						<button
							onClick={() =>
								void window.copyfast
									.accountCancel()
									.then(onAccountChange)
									.catch(() => setError("取消失败，请重试。"))
							}
						>
							取消登录
						</button>
					</div>
				</>
			) : account.status === "loading" ? (
				<div className="desktop-account-status">
					<LoaderCircle className="account-spinner" size={14} />
					正在读取账号…
				</div>
			) : (
				<>
					<div className="desktop-account-status">
						<Monitor size={15} />
						登录你的 CopyFast 账号
					</div>
					<p>在浏览器确认账号，完成后桌面端会自动登录。</p>
					<button
						className="desktop-account-primary"
						disabled={busy}
						onClick={() => void act(() => window.copyfast.accountLogin())}
					>
						通过浏览器登录
						<ExternalLink size={13} />
					</button>
				</>
			)}
			{(error || account.message) && (
				<p className="desktop-account-notice" role="status">
					{error || account.message}
				</p>
			)}
		</div>
	);
}

interface MembershipPanelProps {
	account: AccountState;
	onLogin(): void;
	onRefresh(): void;
}

export function MembershipPanel({ account, onLogin, onRefresh }: MembershipPanelProps) {
	if (account.status !== "signed-in") {
		return (
			<div className="membership-panel">
				<p>登录 CopyFast 账号后，可查看当前套餐与权益。</p>
				<button type="button" onClick={onLogin}>登录账号</button>
			</div>
		);
	}

	if (account.offline || account.entitlement?.status === "unavailable") {
		return (
			<div className="membership-panel">
				<p>暂时无法从 SaaS 服务同步权益，请检查网络后重试。</p>
				<button type="button" onClick={onRefresh}>刷新权益</button>
			</div>
		);
	}

	if (!account.entitlement) {
		return (
			<div className="membership-panel" role="status">
				<LoaderCircle className="account-spinner" size={14} />
				<span>正在同步会员权益…</span>
			</div>
		);
	}

	const planNames: Record<string, string> = {
		free: "免费版",
		pro: "Pro",
		lifetime: "终身版",
	};
	const planName = account.entitlement.planId
		? planNames[account.entitlement.planId] ?? account.entitlement.planId
		: "暂无有效套餐";
	const statusText = account.entitlement.planStatus === "trialing" ? "试用中" : "已生效";

	return (
		<div className="membership-panel">
			<div className="membership-plan">
				<BadgeCheck size={18} />
				<div>
					<strong>{planName}</strong>
					<span>{account.entitlement.planId ? statusText : "当前账号没有有效套餐"}</span>
				</div>
			</div>
			{account.entitlement.expiresAt && (
				<p>权益有效至 {new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(account.entitlement.expiresAt))}</p>
			)}
			<button type="button" onClick={onRefresh}>刷新权益</button>
		</div>
	);
}

export function AccountAvatar({ user, size }: { user: AccountUser; size: number }) {
	return (
		<div className="account-avatar" style={{ width: size, height: size }} aria-hidden="true">
			{user.image ? (
				<img src={user.image} alt="" referrerPolicy="no-referrer" />
			) : (
				<span>{(user.name || user.email).trim().slice(0, 1).toUpperCase()}</span>
			)}
		</div>
	);
}
