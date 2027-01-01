import { prismaClient } from "@repo/db/client";

/**
 * Finds a user whatever capitals they type. New emails are stored in lowercase. The exact match
 * comes first for older accounts that still have capitals because the lowercase address was taken.
 */
export async function findUserByEmail(email: string) {
  const typed = email.trim();
  return (
    (await prismaClient.user.findUnique({ where: { email: typed } })) ??
    (await prismaClient.user.findUnique({ where: { email: typed.toLowerCase() } }))
  );
}
