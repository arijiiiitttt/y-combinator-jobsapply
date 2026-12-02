import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DIR = process.env.YCA_HOME || path.join(os.homedir(), '.yc-apply');
const FILE = path.join(DIR, 'data.json');

export const STATUSES = ['saved', 'drafted', 'applied', 'interview', 'offer', 'rejected', 'ghosted'];

const empty = () => ({ profile: null, jobs: [], nextId: 1 });

export function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return empty();
  }
}

export function save(data) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

export function findJob(data, id) {
  return data.jobs.find((j) => j.id === Number(id));
}

export function draftsDir() {
  const d = path.join(DIR, 'drafts');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
