import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
const prisma = new PrismaClient();
async function main() {
  const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 10) throw new Error('Set SEED_ADMIN_PASSWORD to a password of at least 10 characters in server/.env before seeding.');
  await prisma.user.upsert({ where: { username }, update: {}, create: { username, passwordHash: await bcrypt.hash(password, 12) } });
  console.log(`Admin account ensured for username: ${username}`);
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
