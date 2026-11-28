import { db } from "../client";

export async function deleteExpiredDeviceCodes() {
	return db.deviceCode.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
