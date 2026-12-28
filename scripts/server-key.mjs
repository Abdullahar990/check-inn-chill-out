// npm run server-key : a new key between the app's server and its one database function. Redeploy afterwards.
import { createHash, randomBytes } from 'node:crypto';
import { save, sql } from './setup.mjs';

const key = randomBytes(32).toString('base64url');
save('CHECKINN_SERVER_KEY', key);
const hash = createHash('sha256').update(key).digest('hex');
sql(`insert into checkinn.server_key (hash) values ('\\x${hash}') on conflict (only_row) do update set hash = excluded.hash`);
console.log('The database knows the hash of the new key.');
