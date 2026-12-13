// Create a user or reset a password:
//   npm run user -- <username> <password>
import { upsertUser } from '../db.js';

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: npm run user -- <username> <password>');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password minimal 8 karakter.');
  process.exit(1);
}
console.log(`User "${username}" ${upsertUser(username, password)}.`);
