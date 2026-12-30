-- AlterTable
ALTER TABLE "BibleReflection" ADD COLUMN "verses" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- 기존 묵상은 한 절만 가리킨다.
UPDATE "BibleReflection" SET "verses" = ARRAY["verse"];
