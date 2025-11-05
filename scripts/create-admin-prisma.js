#!/usr/bin/env node

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

async function main() {
  const prisma = new PrismaClient();
  try {
    const email = process.env.ADMIN_EMAIL || 'diego@larroyd.ind.br';
    const password = process.env.ADMIN_PASSWORD || '123123';
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.upsert({
      where: { email },
      update: { username: email, passwordHash, isActive: true },
      create: {
        username: email,
        email,
        passwordHash,
        phoneNumber: '+5511999999999',
        isActive: true
      }
    });

    console.log('OK admin upserted', user.id, user.email);
  } catch (err) {
    console.error('ERROR', err.message);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}


