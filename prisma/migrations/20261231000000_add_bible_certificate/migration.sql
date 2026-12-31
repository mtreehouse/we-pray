-- 통독 완주 증서. 한 사람이 한 성경방에서 받는 증서는 하나이고,
-- serial 은 처음 발급할 때 한 번 정해져 다시 발급해도 바뀌지 않는다.
CREATE TABLE "BibleCertificate" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "serial" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BibleCertificate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BibleCertificate_serial_key" ON "BibleCertificate"("serial");
CREATE UNIQUE INDEX "BibleCertificate_roomId_userId_key" ON "BibleCertificate"("roomId", "userId");
CREATE INDEX "BibleCertificate_userId_idx" ON "BibleCertificate"("userId");

ALTER TABLE "BibleCertificate" ADD CONSTRAINT "BibleCertificate_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "BibleRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BibleCertificate" ADD CONSTRAINT "BibleCertificate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
