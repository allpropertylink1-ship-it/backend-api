#!/bin/bash
set -e
npx prisma db seed
exec node dist/index.js