// Exposes an embedded Postgres over the real wire protocol so the production
// `pg` driver can be exercised without installing a server. Test tooling only.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: Number(process.env.PORT || 5433), host: '127.0.0.1' });
await server.start();
console.log('wire server ready');
