import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const database = globalThis as typeof globalThis & { statesyncPrisma?: PrismaClient };

export function createDatabase(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }), log: [] });
}

export function getDatabase(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing.");
  return database.statesyncPrisma ??= createDatabase(url);
}