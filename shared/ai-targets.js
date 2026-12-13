export const AI_TARGETS = [
  {
    id: 'gemini',
    label: 'Gemini',
    displayLabel: 'Gemini',
    url: 'https://gemini.google.com/app',
    matchPattern: 'https://gemini.google.com/*',
    btnClass: 'gemini',
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    displayLabel: 'ChatGPT',
    url: 'https://chatgpt.com/',
    matchPattern: 'https://chatgpt.com/*',
    btnClass: 'chatgpt',
  },
  {
    id: 'claude',
    label: 'Claude',
    displayLabel: 'Claude',
    url: 'https://claude.ai/new',
    matchPattern: 'https://claude.ai/*',
    btnClass: 'claude',
  },
  {
    id: 'aistudio',
    label: 'AI Studio',
    displayLabel: 'Google AI Studio',
    url: 'https://aistudio.google.com/prompts/new_chat',
    matchPattern: 'https://aistudio.google.com/*',
    btnClass: 'aistudio',
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    displayLabel: 'Perplexity',
    url: 'https://www.perplexity.ai/',
    matchPattern: 'https://*.perplexity.ai/*',
    btnClass: 'perplexity',
  },
  {
    id: 'grok',
    label: 'Grok',
    displayLabel: 'Grok',
    url: 'https://grok.com/',
    matchPattern: 'https://grok.com/*',
    btnClass: 'grok',
  },
];

export const AI_TARGETS_BY_ID = Object.fromEntries(
  AI_TARGETS.map((target) => [target.id, target])
);
