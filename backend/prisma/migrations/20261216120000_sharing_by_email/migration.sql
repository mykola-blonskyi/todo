-- Sharing by exact email address (docs/decisions.md ADR-019).
--
-- Every existing identitySub is cleared: some hold a login `sub`, others the
-- hub id an invite wrote before anyone signed in, and nothing here can tell
-- them apart. Each row becomes an unclaimed stub that the next sign-in with
-- its address claims by email, Lists and shares intact.

-- Emails are about to be compared lower-cased. Two rows that differ only in
-- case would become one address with two owners, so stop and let a human
-- merge them rather than guess which one wins.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "users" GROUP BY lower(btrim("email")) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'users.email: two or more rows share an address once trimmed and lower-cased. Merge them by hand, then re-run this migration.';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "identitySub" DROP NOT NULL;

UPDATE "users" SET "identitySub" = NULL, "email" = lower(btrim("email"));

-- Not expressible in schema.prisma, so `prisma migrate diff` will not list it.
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized" CHECK ("email" = lower(btrim("email")));

-- AlterTable: collaborators added before ADR-019 count as accepted (Rule 14);
-- new ones start pending.
ALTER TABLE "template_collaborators" ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "status" "ListShareStatus" NOT NULL DEFAULT 'accepted';

ALTER TABLE "template_collaborators" ALTER COLUMN "status" SET DEFAULT 'pending';

-- AlterTable: the address the Owner typed (Rule 4). Rows from before this
-- migration take the invitee's address as normalized above.
ALTER TABLE "list_shares" ADD COLUMN "invitedEmail" TEXT;
ALTER TABLE "template_collaborators" ADD COLUMN "invitedEmail" TEXT;

UPDATE "list_shares" s SET "invitedEmail" = u."email" FROM "users" u WHERE u."id" = s."userId";
UPDATE "template_collaborators" c SET "invitedEmail" = u."email" FROM "users" u WHERE u."id" = c."userId";

ALTER TABLE "list_shares" ALTER COLUMN "invitedEmail" SET NOT NULL;
ALTER TABLE "template_collaborators" ALTER COLUMN "invitedEmail" SET NOT NULL;

-- CreateTable
CREATE TABLE "invitation_sends" (
    "id" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "senderId" TEXT NOT NULL,

    CONSTRAINT "invitation_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invitation_sends_senderId_sentAt_idx" ON "invitation_sends"("senderId", "sentAt");

-- CreateIndex
CREATE INDEX "template_collaborators_userId_status_idx" ON "template_collaborators"("userId", "status");

-- AddForeignKey
ALTER TABLE "invitation_sends" ADD CONSTRAINT "invitation_sends_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
