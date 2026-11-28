CREATE TABLE "device_code" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "deviceCode" TEXT NOT NULL,
    "userCode" TEXT NOT NULL,
    "userId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "lastPolledAt" TIMESTAMP(3),
    "pollingInterval" INTEGER,
    "clientId" TEXT,
    "scope" TEXT
);
CREATE UNIQUE INDEX "device_code_deviceCode_key" ON "device_code"("deviceCode");
CREATE UNIQUE INDEX "device_code_userCode_key" ON "device_code"("userCode");
CREATE INDEX "device_code_expiresAt_idx" ON "device_code"("expiresAt");
ALTER TABLE "device_code" ENABLE ROW LEVEL SECURITY;
