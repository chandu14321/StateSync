-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "DraftMutationOperation" AS ENUM ('CREATE', 'UPDATE', 'RESOLVE', 'SUBMIT', 'DELETE');

-- CreateTable
CREATE TABLE "Draft" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "status" "DraftStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL,
    "checkpoint" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DraftRevision" (
    "draftId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "checkpoint" JSONB NOT NULL,

    CONSTRAINT "DraftRevision_pkey" PRIMARY KEY ("draftId","revision")
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" UUID NOT NULL,
    "draftId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "checkpoint" JSONB NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MutationReceipt" (
    "ownerId" UUID NOT NULL,
    "mutationId" UUID NOT NULL,
    "draftId" UUID NOT NULL,
    "operation" "DraftMutationOperation" NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "outcome" JSONB NOT NULL,

    CONSTRAINT "MutationReceipt_pkey" PRIMARY KEY ("ownerId","mutationId")
);

-- CreateTable
CREATE TABLE "DeletedDraft" (
    "draftId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DeletedDraft_pkey" PRIMARY KEY ("draftId")
);

-- CreateIndex
CREATE INDEX "Draft_ownerId_updatedAt_id_idx" ON "Draft"("ownerId", "updatedAt" DESC, "id");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_draftId_key" ON "Submission"("draftId");

-- CreateIndex
CREATE INDEX "MutationReceipt_ownerId_draftId_idx" ON "MutationReceipt"("ownerId", "draftId");

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftRevision" ADD CONSTRAINT "DraftRevision_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "Draft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "Draft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MutationReceipt" ADD CONSTRAINT "MutationReceipt_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletedDraft" ADD CONSTRAINT "DeletedDraft_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

