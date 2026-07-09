process.env.DATABASE_URL = 'postgresql://postgres:KzlIOAceTjbeZRVvxmgLvfwcFvfpCiAu@hayabusa.proxy.rlwy.net:41445/railway';
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
async function main() {
  const u = await p.user.update({
    where: { email: 'admin@allpropertylink.com' },
    data: { kycStatus: 'VERIFIED' }
  });
  console.log('OK', u.id, u.kycStatus, u.accountStatus);
  await p.$disconnect();
}
main().catch(e => { console.error(e.message); process.exit(1); });
