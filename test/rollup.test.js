import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../collector/db.js';
import { rollupCases } from './rollup-cases.js';

rollupCases('sqlite', async () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-rollup-')); const s = openDb(path.join(dir, 'r.db'), { rollup: true }); return { store: s, db: s.db, close: () => { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } }; });
