#!/bin/bash
set -e
npx prisma db push --accept-data-loss
npx prisma db seed
npx tsx scripts/fresh-transfer.ts
exec node dist/index.js