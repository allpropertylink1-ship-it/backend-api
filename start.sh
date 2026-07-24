#!/bin/bash
set -e
echo "Running prisma db push..."
npx prisma db push --accept-data-loss
echo "Running prisma db seed..."
npx prisma db seed
echo "Starting server..."
exec node dist/index.js