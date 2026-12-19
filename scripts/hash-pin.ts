import { hashPin } from '../server/auth.js';

const pin = process.argv[2];
if (!pin) {
  console.error('Pakai: npm run hash-pin -- 123456');
  process.exit(1);
}
try {
  console.log(hashPin(pin));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Gagal membuat hash PIN.');
  process.exit(1);
}
