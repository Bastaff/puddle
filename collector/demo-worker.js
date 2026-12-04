import { parentPort, workerData } from 'node:worker_threads';
import { buildDemoFile } from './demo.js';

parentPort.postMessage(buildDemoFile(workerData.file, workerData));
