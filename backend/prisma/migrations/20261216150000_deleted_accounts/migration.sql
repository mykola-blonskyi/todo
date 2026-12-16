-- CreateTable
CREATE TABLE "deleted_accounts" (
    "identitySub" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deleted_accounts_pkey" PRIMARY KEY ("identitySub")
);
