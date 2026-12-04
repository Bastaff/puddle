export const SHARE_PARTS = [
  { id: 'today', title: 'Today', line: 'How long your agents worked today, next to a usual day', on: true },
  { id: 'when', title: 'When', line: 'The hours and days you work', on: true },
  { id: 'prompts', title: 'Prompting', line: 'How far each prompt runs on its own', on: false },
  { id: 'tokens', title: 'Tokens', line: 'Tokens used, by kind', on: false },
  { id: 'code', title: 'Code', line: 'Lines added and removed, without project names', on: true },
  { id: 'models', title: 'Models', line: 'The models you work with', on: false },
  { id: 'plugins', title: 'Plugins', line: 'The skills, plugins and tools you use', on: false },
];

export const OLD_PARTS = { calendar: 'when', work: 'when', lines: 'code', hands: 'prompts' };
