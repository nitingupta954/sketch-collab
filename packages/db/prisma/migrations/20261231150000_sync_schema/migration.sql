-- Brings databases built from the first two migrations up to the schema that was
-- previously only applied with `prisma db push`. Existing rows are kept.

-- Integer ids become text ids
ALTER TABLE "Chat" DROP CONSTRAINT "Chat_roomId_fkey";

-- AlterTable: createdAt replaces the serial id as the event order, so derive it from that id
ALTER TABLE "Chat" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "Chat" SET "createdAt" = CURRENT_TIMESTAMP - ((SELECT MAX("id") FROM "Chat") - "id") * INTERVAL '1 millisecond';

ALTER TABLE "Chat" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "id" SET DATA TYPE TEXT USING "id"::TEXT,
ALTER COLUMN "roomId" SET DATA TYPE TEXT USING "roomId"::TEXT;
DROP SEQUENCE IF EXISTS "Chat_id_seq";

ALTER TABLE "Room" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "id" SET DATA TYPE TEXT USING "id"::TEXT;
DROP SEQUENCE IF EXISTS "Room_id_seq";

-- AlterTable: existing rooms are named after their slug
ALTER TABLE "Room" ADD COLUMN "name" TEXT,
ADD COLUMN "passcode" TEXT NOT NULL DEFAULT '';
UPDATE "Room" SET "name" = "slug";
ALTER TABLE "Room" ALTER COLUMN "name" SET NOT NULL;

-- CreateTable
CREATE TABLE "Collaborator" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "canEdit" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Collaborator_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Collaborator_roomId_userId_key" ON "Collaborator"("roomId", "userId");

-- AddForeignKey
ALTER TABLE "Chat" ADD CONSTRAINT "Chat_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Collaborator" ADD CONSTRAINT "Collaborator_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Collaborator" ADD CONSTRAINT "Collaborator_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
