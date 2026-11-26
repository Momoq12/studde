CREATE TABLE "studde_roles" (
  "email" TEXT PRIMARY KEY NOT NULL,
  "role" TEXT NOT NULL CHECK ("role" IN ('student', 'manager', 'tutor')),
  "updated_at" INTEGER NOT NULL
);
